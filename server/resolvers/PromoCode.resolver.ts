import {Arg, Authorized, Ctx, Mutation, Query, Resolver} from 'type-graphql';
import {GraphQLContext} from '../@types/interfaces/server.interface';
import {Role} from '../middlewares/auth';
import GraphQLError from '../util/graphql_error';
import {ErrorCode} from '../constants/errors';
import {PromoCode, CreatePromoCodeInput, RedeemPromoCodeResult, PromoCodeRedemptionInfo} from '../schemas/PromoCode.schema';
import {getPrisma} from '../database';
import {getUserByIdWithSettings} from '../models/user_account';
import {lockMembership} from '../models/membership';
import MembershipGrantedNotification from '../resources/notification_types/membership_granted';
import {sendPushToUser} from '../services/push';
import {checkRateLimit, refundRateLimit} from '../services/rate_limit';
import {extractIp} from '../util/request';
import {logger} from '../services/logger';
import {decideWcaGift, expiryAtLeast, isPremiumActive, isProActive} from '../util/pro_gift_rules';
import {recordAdminAction} from '../services/admin_audit';
import {promoCodeCandidates} from '../../shared/promo_code';

@Resolver()
export class PromoCodeResolver {
	@Authorized([Role.ADMIN])
	@Query(() => [PromoCode])
	async getPromoCodes() {
		// The single-use codes of a WCA competition gift are listed on their own tab.
		return getPrisma().promoCode.findMany({
			where: {wca_gift_campaign_id: null},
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
		const userId = context.user.id;
		const now = new Date();

		// Brute force protection: 10 wrong codes per user and 30 per IP an hour. Only wrong
		// codes cost anything: a whole competition hall shares one IP. The unit is taken up
		// front and given back for a right code, so a parallel burst of guesses cannot pass.
		const userKey = `promo:user:${userId}`;
		const userLimit = await checkRateLimit(userKey, 10, 3600);
		if (!userLimit.allowed) {
			logger.warn('Promo code rate limit (user)', {userId, count: userLimit.count});
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'too_many_attempts');
		}
		const ip = extractIp(context.req);
		const ipKey = ip ? `promo:ip:${ip}` : null;
		if (ipKey) {
			const ipLimit = await checkRateLimit(ipKey, 30, 3600);
			if (!ipLimit.allowed) {
				logger.warn('Promo code rate limit (ip)', {ip, count: ipLimit.count});
				throw new GraphQLError(ErrorCode.BAD_INPUT, 'too_many_attempts');
			}
		}
		const refund = async () => {
			await refundRateLimit(userKey);
			if (ipKey) await refundRateLimit(ipKey);
		};

		const candidates = promoCodeCandidates(code);
		const found = await getPrisma().promoCode.findMany({where: {code: {in: candidates}}});
		const promoCode = candidates.map((c) => found.find((p) => p.code === c)).find(Boolean);

		if (!promoCode) {
			throw new GraphQLError(ErrorCode.NOT_FOUND, 'invalid_code');
		}

		// Their own code a second time is not a guess. A second card of the same gift and
		// kind would only burn it: the days do not add up, and it was meant for someone else.
		const ownRedemption = await getPrisma().promoCodeRedemption.findFirst({
			where: {
				user_id: userId,
				OR: [
					{promo_code_id: promoCode.id},
					...(promoCode.wca_gift_campaign_id
						? [
								{
									promo_code: {
										wca_gift_campaign_id: promoCode.wca_gift_campaign_id,
										wca_gift_audience: promoCode.wca_gift_audience,
									},
								},
						  ]
						: []),
				],
			},
			select: {promo_code_id: true},
		});
		if (ownRedemption) {
			await refund();
			const sameCode = ownRedemption.promo_code_id === promoCode.id;
			throw new GraphQLError(ErrorCode.FORBIDDEN, sameCode ? 'already_used' : 'already_used_gift');
		}

		if (!promoCode.is_active || (promoCode.expires_at && now > promoCode.expires_at)) {
			throw new GraphQLError(ErrorCode.FORBIDDEN, 'invalid_code');
		}

		// The use, the redemption and the membership land together or not at all.
		let expires_at: Date | null;
		try {
			expires_at = await getPrisma().$transaction(async (tx) => {
				const current = await lockMembership(tx, userId);

				// A printed card works once. Spent on a member whose Pro already lasts longer it
				// would be lost for the person who could use it.
				if (promoCode.wca_gift_campaign_id && current) {
					const gift = decideWcaGift(current, promoCode.duration_minutes / 1440, now);
					if (gift.action === 'skip') throw new GraphQLError(ErrorCode.FORBIDDEN, 'already_longer');
				}

				// First, so a double tap trips the unique here and reads as "already used".
				await tx.promoCodeRedemption.create({data: {promo_code_id: promoCode.id, user_id: userId}});

				// Conditional on purpose: two people sending the last use at the same moment
				// both passed every check above, and only one of them may get it.
				const used = await tx.promoCode.updateMany({
					where: {
						id: promoCode.id,
						is_active: true,
						current_uses: {lt: promoCode.max_uses},
						OR: [{expires_at: null}, {expires_at: {gt: now}}],
					},
					data: {current_uses: {increment: 1}},
				});
				if (used.count === 0) throw new GraphQLError(ErrorCode.FORBIDDEN, 'max_uses');

				// The code's own end date, then never shorter than what the member already
				// has: a lifetime buyer redeeming a 7-day code used to end up with 7 days
				// and lose Pro to the expiry cron.
				const codeExpiry =
					promoCode.duration_minutes > 0 ? new Date(now.getTime() + promoCode.duration_minutes * 60000) : null;
				if (promoCode.membership_type === 'pro') {
					const until = expiryAtLeast(isProActive(current, now), current?.pro_expires_at ?? null, codeExpiry);
					await tx.userAccount.update({where: {id: userId}, data: {is_pro: true, pro_expires_at: until}});
					return until;
				}
				const until = expiryAtLeast(isPremiumActive(current, now), current?.premium_expires_at ?? null, codeExpiry);
				await tx.userAccount.update({
					where: {id: userId},
					data: {is_premium: true, premium_expires_at: until, is_pro: false, pro_expires_at: null},
				});
				return until;
			});
		} catch (err: any) {
			// The same member's double tap: the first one holds the redemption.
			if (err?.code === 'P2002') {
				await refund();
				throw new GraphQLError(ErrorCode.FORBIDDEN, 'already_used');
			}
			if (String(err?.message).includes('already_longer')) await refund();
			throw err;
		}
		await refund();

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
