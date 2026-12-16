import {Arg, Authorized, Ctx, Int, Mutation, Query, Resolver} from 'type-graphql';
import {GraphQLContext} from '../@types/interfaces/server.interface';
import {Role} from '../middlewares/auth';
import GraphQLError from '../util/graphql_error';
import {ErrorCode} from '../constants/errors';
import {getPrisma} from '../database';
import {logger} from '../services/logger';
import {recordAdminAction} from '../services/admin_audit';
import {WcaApiService} from '../services/WcaApiService';
import {
	campaignFieldsFromWcif,
	createGiftCodes,
	GiftAudience,
	grantFromRoster,
	isGiftOpen,
	parseWcaCompetitionId,
	setGiftOpen,
} from '../services/wca_pro_gift';
import {WcaProGiftCampaignInfo, WcaProGiftCode, WcaProGiftInfo, WcaProGiftInput} from '../schemas/WcaProGift.schema';

// Admin side of the WCA competition Pro gift (admin > Promo > WCA). The hand-out itself
// is services/wca_pro_gift.ts; here the admin opens a gift, makes codes and reads numbers.

const MAX_DAYS = 365;
const MAX_CODES = 200;
const AUDIENCES: GiftAudience[] = ['family', 'staff'];

function inRange(n: number, min: number, max: number): boolean {
	return Number.isInteger(n) && n >= min && n <= max;
}

function assertCodes(count: number, days: number, min: number) {
	if (!inRange(count, min, MAX_CODES)) throw new GraphQLError(ErrorCode.BAD_INPUT, 'invalid_count');
	if (!inRange(days, 1, MAX_DAYS)) throw new GraphQLError(ErrorCode.BAD_INPUT, 'invalid_days');
}

async function campaignOrThrow(id: string) {
	const campaign = await getPrisma().wcaProGiftCampaign.findUnique({where: {id}});
	if (!campaign) throw new GraphQLError(ErrorCode.NOT_FOUND, 'campaign_not_found');
	return campaign;
}

/** Members who already have a linked WCA account get theirs now; the admin does not wait for it. */
function grantInBackground(campaign: Parameters<typeof grantFromRoster>[0]) {
	grantFromRoster(campaign).catch((err: any) =>
		logger.warn('[WcaProGift] first grant failed', {campaign: campaign.id, err: err?.message})
	);
}

@Resolver()
export class WcaProGiftResolver {
	@Authorized([Role.ADMIN])
	@Query(() => [WcaProGiftCampaignInfo])
	async wcaProGiftCampaigns(): Promise<WcaProGiftCampaignInfo[]> {
		const prisma = getPrisma();
		const now = new Date();
		const campaigns = await prisma.wcaProGiftCampaign.findMany({orderBy: {start_date: 'desc'}});
		const gifts = await prisma.wcaProGift.groupBy({by: ['campaign_id', 'status'], _count: {_all: true}});
		const codes = await prisma.promoCode.groupBy({
			by: ['wca_gift_campaign_id', 'wca_gift_audience'],
			where: {wca_gift_campaign_id: {not: null}},
			_count: {_all: true},
			_sum: {current_uses: true},
		});
		return campaigns.map((c) => {
			const given = (status: string) =>
				gifts.find((g) => g.campaign_id === c.id && g.status === status)?._count._all ?? 0;
			const group = (audience: GiftAudience) =>
				codes.find((g) => g.wca_gift_campaign_id === c.id && g.wca_gift_audience === audience);
			return {
				id: c.id,
				competition_id: c.competition_id,
				competition_name: c.competition_name,
				start_date: c.start_date,
				end_date: c.end_date,
				closes_at: c.closes_at,
				closed_by_hand: c.closed_at !== null,
				is_open: isGiftOpen(c, now),
				days: c.days,
				registered_count: c.roster_count,
				roster_synced_at: c.roster_synced_at ?? undefined,
				granted_count: given('granted'),
				waiting_count: given('deferred_store'),
				skipped_count: given('skipped'),
				family_codes: group('family')?._count._all ?? 0,
				family_used: group('family')?._sum.current_uses ?? 0,
				staff_codes: group('staff')?._count._all ?? 0,
				staff_used: group('staff')?._sum.current_uses ?? 0,
			};
		});
	}

	@Authorized([Role.ADMIN])
	@Query(() => [WcaProGiftInfo])
	async wcaProGifts(@Arg('campaignId') campaignId: string): Promise<WcaProGiftInfo[]> {
		const gifts = await getPrisma().wcaProGift.findMany({
			where: {campaign_id: campaignId},
			orderBy: {created_at: 'desc'},
			include: {user: {select: {username: true}}},
		});
		return gifts.map((g) => ({
			id: g.id,
			username: g.user?.username ?? undefined,
			wca_id: g.wca_id ?? undefined,
			status: g.status,
			skip_reason: g.skip_reason ?? undefined,
			pro_until: g.pro_until ?? undefined,
		}));
	}

	@Authorized([Role.ADMIN])
	@Query(() => [WcaProGiftCode])
	async wcaProGiftCodes(@Arg('campaignId') campaignId: string): Promise<WcaProGiftCode[]> {
		const codes = await getPrisma().promoCode.findMany({
			where: {wca_gift_campaign_id: campaignId},
			orderBy: [{wca_gift_audience: 'asc'}, {created_at: 'asc'}, {code: 'asc'}],
			include: {redemptions: {select: {user: {select: {username: true}}}}},
		});
		return codes.map((c) => ({
			code: c.code,
			audience: c.wca_gift_audience as string,
			days: Math.round(c.duration_minutes / (24 * 60)),
			expires_at: c.expires_at ?? undefined,
			used: c.current_uses > 0,
			used_by: c.redemptions[0]?.user.username,
		}));
	}

	/** Open a gift for a WCA competition that is not over, with its first codes. */
	@Authorized([Role.ADMIN])
	@Mutation(() => Boolean)
	async createWcaProGift(@Ctx() context: GraphQLContext, @Arg('input') input: WcaProGiftInput): Promise<boolean> {
		if (!inRange(input.days, 1, MAX_DAYS)) throw new GraphQLError(ErrorCode.BAD_INPUT, 'invalid_days');
		assertCodes(input.family_count, input.family_days, 0);
		assertCodes(input.staff_count, input.staff_days, 0);

		const competitionId = parseWcaCompetitionId(input.competition);
		if (!competitionId) throw new GraphQLError(ErrorCode.BAD_INPUT, 'competition_not_found');

		const now = new Date();
		const wcif = await WcaApiService.fetchCompetitionWcif(competitionId);
		const fields = wcif && campaignFieldsFromWcif(wcif, now);
		if (!fields) throw new GraphQLError(ErrorCode.NOT_FOUND, 'competition_not_found');
		if (fields.closes_at <= now) throw new GraphQLError(ErrorCode.FORBIDDEN, 'competition_over');

		// The id as WCA spells it: the API answers any letter case, the unique does not.
		const canonicalId = String(wcif.id);
		const prisma = getPrisma();
		const existing = await prisma.wcaProGiftCampaign.findUnique({where: {competition_id: canonicalId}});
		if (existing) throw new GraphQLError(ErrorCode.BAD_INPUT, 'campaign_exists');

		const campaign = await prisma.wcaProGiftCampaign.create({
			data: {competition_id: canonicalId, days: input.days, created_by_id: context.user.id, ...fields},
		});
		await createGiftCodes(campaign, 'family', input.family_count, input.family_days, context.user.id);
		await createGiftCodes(campaign, 'staff', input.staff_count, input.staff_days, context.user.id);
		grantInBackground(campaign);

		await recordAdminAction({
			actorId: context.user.id,
			action: 'promo_create',
			targetLabel: `WCA: ${campaign.competition_name}`,
			details: {...input, competition: canonicalId},
		});
		return true;
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => Boolean)
	async addWcaProGiftCodes(
		@Ctx() context: GraphQLContext,
		@Arg('campaignId') campaignId: string,
		@Arg('audience') audience: string,
		@Arg('count', () => Int) count: number,
		@Arg('days', () => Int) days: number
	): Promise<boolean> {
		if (!AUDIENCES.includes(audience as GiftAudience)) throw new GraphQLError(ErrorCode.BAD_INPUT);
		assertCodes(count, days, 1);
		const campaign = await campaignOrThrow(campaignId);
		if (!isGiftOpen(campaign)) throw new GraphQLError(ErrorCode.FORBIDDEN, 'gift_closed');
		await createGiftCodes(campaign, audience as GiftAudience, count, days, context.user.id);
		await recordAdminAction({
			actorId: context.user.id,
			action: 'promo_create',
			targetLabel: `WCA: ${campaign.competition_name}`,
			details: {audience, count, days},
		});
		return true;
	}

	/** Close a gift early, or open it again before its last day. Given Pro is never taken back. */
	@Authorized([Role.ADMIN])
	@Mutation(() => Boolean)
	async setWcaProGiftOpen(
		@Ctx() context: GraphQLContext,
		@Arg('campaignId') campaignId: string,
		@Arg('open', () => Boolean) open: boolean
	): Promise<boolean> {
		const campaign = await campaignOrThrow(campaignId);
		if (campaign.closes_at <= new Date()) throw new GraphQLError(ErrorCode.FORBIDDEN, 'competition_over');
		await setGiftOpen(campaignId, open);
		if (open) grantInBackground(campaign);
		await recordAdminAction({
			actorId: context.user.id,
			action: open ? 'promo_activate' : 'promo_deactivate',
			targetLabel: `WCA: ${campaign.competition_name}`,
		});
		return true;
	}

	/** Remove a gift opened by mistake. One that reached anybody stays: it is the once-in-a-life record. */
	@Authorized([Role.ADMIN])
	@Mutation(() => Boolean)
	async deleteWcaProGift(@Ctx() context: GraphQLContext, @Arg('campaignId') campaignId: string): Promise<boolean> {
		const campaign = await campaignOrThrow(campaignId);
		const res = await getPrisma().wcaProGiftCampaign.deleteMany({
			where: {id: campaignId, gifts: {none: {}}, codes: {none: {current_uses: {gt: 0}}}},
		});
		if (res.count === 0) throw new GraphQLError(ErrorCode.FORBIDDEN, 'gift_in_use');
		await recordAdminAction({
			actorId: context.user.id,
			action: 'promo_delete',
			targetLabel: `WCA: ${campaign.competition_name}`,
		});
		return true;
	}
}
