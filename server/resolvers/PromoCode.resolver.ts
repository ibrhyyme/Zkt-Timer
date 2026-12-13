import {Arg, Authorized, Ctx, Mutation, Query, Resolver} from 'type-graphql';
import {GraphQLContext} from '../@types/interfaces/server.interface';
import {Role} from '../middlewares/auth';
import GraphQLError from '../util/graphql_error';
import {ErrorCode} from '../constants/errors';
import {PromoCode, CreatePromoCodeInput, RedeemPromoCodeResult, PromoCodeRedemptionInfo} from '../schemas/PromoCode.schema';
import {getPrisma} from '../database';
import {getUserByIdWithSettings, updateUserAccountWithParams} from '../models/user_account';
import MembershipGrantedNotification from '../resources/notification_types/membership_granted';
import {sendPushToUser} from '../services/push';
import {checkRateLimit} from '../services/rate_limit';
import {extractIp} from '../util/request';
import {logger} from '../services/logger';
import {expiryAtLeast, isPremiumActive, isProActive} from '../util/pro_gift_rules';
import {recordAdminAction} from '../services/admin_audit';

@Resolver()
export class PromoCodeResolver {
	@Authorized([Role.ADMIN])
	@Query(() => [PromoCode])
	async getPromoCodes() {
		return getPrisma().promoCode.findMany({
			orderBy: {created_at: 'desc'},
		});
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => PromoCode)
	async createPromoCode(@Ctx() context: GraphQLContext, @Arg('input') input: CreatePromoCodeInput) {
		const code = input.code.trim().toUpperCase();

		if (!code) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Code cannot be empty');
		}

		if (!['pro', 'premium'].includes(input.membership_type)) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Membership type must be "pro" or "premium"');
		}

		if (input.duration_minutes === 0 || input.duration_minutes < -1) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Invalid duration');
		}

		if (!Number.isInteger(input.max_uses) || input.max_uses < 1) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'max_uses must be a positive integer');
		}

		const existing = await getPrisma().promoCode.findUnique({where: {code}});
		if (existing) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'A promo code with this name already exists');
		}

		const promo = await getPrisma().promoCode.create({
			data: {
				code,
				membership_type: input.membership_type,
				duration_minutes: input.duration_minutes,
				max_uses: input.max_uses,
				created_by_id: context.user.id,
			},
		});
		await recordAdminAction({
			actorId: context.user.id,
			action: 'promo_create',
			targetLabel: code,
			details: {membership_type: input.membership_type, duration_minutes: input.duration_minutes, max_uses: input.max_uses},
		});
		return promo;
	}

	@Authorized([Role.LOGGED_IN])
	@Mutation(() => RedeemPromoCodeResult)
	async redeemPromoCode(@Ctx() context: GraphQLContext, @Arg('code') code: string) {
		const normalizedCode = code.trim().toUpperCase();
		const userId = context.user.id;

		// Brute force protection: 10 attempts per user per hour, 30 attempts per IP per hour
		// Using meaningful codes (ZKT2026, VIP, etc.) prevents automated bot testing
		const userLimit = await checkRateLimit(`promo:user:${userId}`, 10, 3600);
		if (!userLimit.allowed) {
			logger.warn('Promo code rate limit (user)', {userId, count: userLimit.count});
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Cok fazla promo kodu denemesi. Lutfen daha sonra tekrar deneyin.');
		}
		const ip = extractIp(context.req);
		if (ip) {
			const ipLimit = await checkRateLimit(`promo:ip:${ip}`, 30, 3600);
			if (!ipLimit.allowed) {
				logger.warn('Promo code rate limit (ip)', {ip, count: ipLimit.count});
				throw new GraphQLError(ErrorCode.BAD_INPUT, 'Cok fazla promo kodu denemesi. Lutfen daha sonra tekrar deneyin.');
			}
		}

		const promoCode = await getPrisma().promoCode.findUnique({
			where: {code: normalizedCode},
		});

		if (!promoCode) {
			throw new GraphQLError(ErrorCode.NOT_FOUND, 'invalid_code');
		}

		if (!promoCode.is_active) {
			throw new GraphQLError(ErrorCode.FORBIDDEN, 'invalid_code');
		}

		if (promoCode.expires_at && new Date() > new Date(promoCode.expires_at)) {
			throw new GraphQLError(ErrorCode.FORBIDDEN, 'invalid_code');
		}

		if (promoCode.current_uses >= promoCode.max_uses) {
			throw new GraphQLError(ErrorCode.FORBIDDEN, 'max_uses');
		}

		const existingRedemption = await getPrisma().promoCodeRedemption.findUnique({
			where: {
				promo_code_id_user_id: {
					promo_code_id: promoCode.id,
					user_id: userId,
				},
			},
		});

		if (existingRedemption) {
			throw new GraphQLError(ErrorCode.FORBIDDEN, 'already_used');
		}

		// The code's own end date, then never shorter than what the member already
		// has: a lifetime buyer redeeming a 7-day code used to end up with 7 days
		// and lose Pro to the expiry cron.
		const codeExpiry =
			promoCode.duration_minutes > 0 ? new Date(Date.now() + promoCode.duration_minutes * 60000) : null;
		const current = await getPrisma().userAccount.findUnique({
			where: {id: userId},
			select: {is_pro: true, pro_expires_at: true, is_premium: true, premium_expires_at: true},
		});
		const expires_at =
			promoCode.membership_type === 'pro'
				? expiryAtLeast(isProActive(current), current?.pro_expires_at ?? null, codeExpiry)
				: expiryAtLeast(isPremiumActive(current), current?.premium_expires_at ?? null, codeExpiry);

		// Apply membership + create redemption atomically
		await getPrisma().$transaction([
			getPrisma().promoCodeRedemption.create({
				data: {
					promo_code_id: promoCode.id,
					user_id: userId,
				},
			}),
			getPrisma().promoCode.update({
				where: {id: promoCode.id},
				data: {current_uses: {increment: 1}},
			}),
		]);

		// Apply Pro/Premium
		if (promoCode.membership_type === 'pro') {
			await updateUserAccountWithParams(userId, {
				is_pro: true,
				pro_expires_at: expires_at,
			});
		} else {
			await updateUserAccountWithParams(userId, {
				is_premium: true,
				premium_expires_at: expires_at,
				is_pro: false,
				pro_expires_at: null,
			});
		}

		// Send membership notification
		const user = await getUserByIdWithSettings(userId);
		if (user) {
			try {
				const notification = new MembershipGrantedNotification(
					{user, triggeringUser: user, sendEmail: false},
					promoCode.membership_type as 'pro' | 'premium',
					expires_at
				);
				await notification.send();
				await sendPushToUser(user.id, notification.subject(), notification.inAppMessage(), {
					type: 'membership_granted',
					membershipType: promoCode.membership_type,
				});
			} catch (error) {
				console.error('[MembershipNotification] Failed to send:', error);
			}
		}

		return {
			success: true,
			membership_type: promoCode.membership_type,
			expires_at,
		};
	}

	@Authorized([Role.ADMIN])
	@Query(() => [PromoCodeRedemptionInfo])
	async getPromoCodeRedemptions(@Arg('promoCodeId') promoCodeId: string) {
		const redemptions = await getPrisma().promoCodeRedemption.findMany({
			where: {promo_code_id: promoCodeId},
			orderBy: {redeemed_at: 'desc'},
			include: {
				user: {
					select: {id: true, username: true},
				},
			},
		});

		return redemptions.map((r) => ({
			id: r.id,
			username: r.user.username,
			redeemed_at: r.redeemed_at,
		}));
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => PromoCode)
	async togglePromoCodeActive(@Arg('id') id: string, @Arg('isActive') isActive: boolean, @Ctx() context: GraphQLContext) {
		const promo = await getPrisma().promoCode.update({
			where: {id},
			data: {is_active: isActive},
		});
		await recordAdminAction({
			actorId: context.user.id,
			action: isActive ? 'promo_activate' : 'promo_deactivate',
			targetLabel: promo.code,
		});
		return promo;
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => Boolean)
	async deletePromoCode(@Arg('id') id: string, @Ctx() context: GraphQLContext) {
		const deleted = await getPrisma().promoCode.delete({where: {id}});
		await recordAdminAction({
			actorId: context.user.id,
			action: 'promo_delete',
			targetLabel: deleted.code,
			details: {uses: deleted.current_uses, max_uses: deleted.max_uses},
		});
		return true;
	}
}
