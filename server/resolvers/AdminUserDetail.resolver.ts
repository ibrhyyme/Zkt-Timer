import {Arg, Authorized, Query, Resolver} from 'type-graphql';
import {Role} from '../middlewares/auth';
import {getPrisma} from '../database';
import GraphQLError from '../util/graphql_error';
import {ErrorCode} from '../constants/errors';
import {AdminUserDetail, AdminUserPushDevice} from '../schemas/AdminUserDetail.schema';
import {classifyMembership} from '../util/pro_membership';

@Resolver()
export class AdminUserDetailResolver {
	/**
	 * The admin user page's membership and device data: where the member's Pro comes
	 * from (the same rules as the Pro list), every promo code they used, and the
	 * platforms they can receive a push on. Returns no token, email or IP.
	 */
	@Authorized([Role.ADMIN])
	@Query(() => AdminUserDetail)
	async adminUserDetail(@Arg('userId') userId: string): Promise<AdminUserDetail> {
		const user = await getPrisma().userAccount.findUnique({
			where: {id: userId},
			select: {
				is_pro: true,
				is_premium: true,
				pro_expires_at: true,
				premium_expires_at: true,
				iap_product_id: true,
				iap_cancellation_at: true,
				iap_billing_issue_at: true,
				iap_latest_event_at: true,
				promo_code_redemptions: {
					orderBy: {redeemed_at: 'desc'},
					select: {
						redeemed_at: true,
						promo_code: {select: {code: true, membership_type: true, duration_minutes: true}},
					},
				},
				competition_pro_gifts: {
					where: {status: 'granted'},
					select: {granted_at: true, pro_until: true},
				},
				wca_pro_gift: {select: {granted_at: true, pro_until: true}},
				pushTokens: {select: {platform: true, updatedAt: true}},
			},
		});

		if (!user) {
			throw new GraphQLError(ErrorCode.NOT_FOUND);
		}

		let membership: AdminUserDetail['membership'] = null;
		if (user.is_pro || user.is_premium) {
			const info = classifyMembership({
				...user,
				redemptions: user.promo_code_redemptions,
				competition_gifts: [...user.competition_pro_gifts, ...(user.wca_pro_gift ? [user.wca_pro_gift] : [])],
			});
			membership = {
				tier: info.tier,
				source: info.source,
				status: info.status,
				expires_at: info.expires_at ?? undefined,
				last_event_at: info.last_event_at ?? undefined,
				promo_code: info.promo_code ?? undefined,
			};
		}

		const devices = new Map<string, AdminUserPushDevice>();
		for (const token of user.pushTokens) {
			const row = devices.get(token.platform);
			if (!row) {
				devices.set(token.platform, {platform: token.platform, token_count: 1, updated_at: token.updatedAt});
				continue;
			}
			row.token_count += 1;
			if (token.updatedAt > row.updated_at) row.updated_at = token.updatedAt;
		}

		return {
			membership,
			promo_redemptions: user.promo_code_redemptions.map((r) => ({
				code: r.promo_code.code,
				membership_type: r.promo_code.membership_type,
				duration_minutes: r.promo_code.duration_minutes,
				redeemed_at: r.redeemed_at,
			})),
			push_devices: [...devices.values()],
		};
	}
}
