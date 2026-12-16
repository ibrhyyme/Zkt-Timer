import crypto from 'crypto';
import {Prisma} from '@prisma/client';
import {getPrisma} from '../database';
import {logger} from './logger';
import {sendPushToUser} from './push';
import {WcaApiService} from './WcaApiService';
import {findPersonInWcif, WcifData, WcifIdentity, WcifPerson} from './WcifTransformer';
import {acceptedPersons, wcifDates} from './CompetitionLifecycle';
import {identitiesFor} from './CompetitionLifecycleDiscovery';
import {getUserByIdWithSettings} from '../models/user_account';
import {lockMembership} from '../models/membership';
import WcaProGiftNotification from '../resources/notification_types/wca_pro_gift';
import {decideWcaGift} from '../util/pro_gift_rules';
import {GIFT_CODE_ALPHABET, GIFT_CODE_HALF} from '../../shared/promo_code';

// WCA competition Pro gift: while a gift is open, everyone with an accepted
// registration at that competition and a linked WCA account gets Pro by themselves.
//
// Two ways in, one grant:
// - the cron re-reads the public registration list and matches linked members to it
// - signing in with WCA (or linking it) matches that one member to the stored copy
//
// Rules the database holds: once in a life per WCA account, WCA ID and Timer account
// (the three uniques on WcaProGift). The list comes from the public WCIF only: no
// user's WCA token is used, and the competition page's `cd:wca:wcif#<id>` cache key is
// never written (see cron_competition_lifecycle.ts for why).

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
/** Registrations still move in the last days; before that an hourly look is enough. */
const SYNC_NEAR_MS = 10 * MINUTE_MS;
const SYNC_FAR_MS = 60 * MINUTE_MS;
const NEAR_START_MS = 2 * DAY_MS;

export type GiftAudience = 'family' | 'staff';

export interface RosterEntry {
	registrantId: number;
	wcaId: string | null;
	wcaUserId: number;
}

type Campaign = Prisma.WcaProGiftCampaignGetPayload<{}>;

/** The gift stays open through the day after the last day (UTC), which covers every time zone. */
export function giftClosesAt(endDate: Date): Date {
	return new Date(endDate.getTime() + 2 * DAY_MS);
}

export function isGiftOpen(c: {closes_at: Date; closed_at: Date | null}, now: Date = new Date()): boolean {
	return !c.closed_at && c.closes_at > now;
}

/** A competition id as typed, or pulled out of a pasted WCA link. Null when it is neither. */
export function parseWcaCompetitionId(input: string): string | null {
	const text = input.trim();
	const fromUrl = text.match(/worldcubeassociation\.org\/competitions\/([A-Za-z0-9]+)/);
	const id = fromUrl ? fromUrl[1] : text;
	return /^[A-Za-z0-9]{4,64}$/.test(id) ? id : null;
}

function rosterFromWcif(wcif: WcifData): RosterEntry[] {
	return acceptedPersons(wcif)
		.filter((p) => p.wcaUserId)
		.map((p) => ({registrantId: p.registrantId, wcaId: p.wcaId || null, wcaUserId: p.wcaUserId}));
}

/** What a WCIF says about the competition, in the campaign's columns. Null when it has no usable dates. */
export function campaignFieldsFromWcif(wcif: any, now: Date) {
	const dates = wcifDates(wcif);
	if (!dates) return null;
	const roster = rosterFromWcif(wcif);
	return {
		competition_name: String(wcif.name || wcif.id),
		start_date: dates.start,
		end_date: dates.end,
		closes_at: giftClosesAt(dates.end),
		roster: roster as unknown as Prisma.InputJsonValue,
		roster_count: roster.length,
		roster_synced_at: now,
	};
}

async function notifyGranted(userId: string, competitionName: string, until: Date): Promise<void> {
	try {
		const user = await getUserByIdWithSettings(userId);
		if (!user) return;
		const notification = new WcaProGiftNotification({user, triggeringUser: user, sendEmail: false}, competitionName, until);
		await notification.send();
		await sendPushToUser(user.id, notification.subject(), notification.inAppMessage(), {
			type: 'membership_granted',
			membershipType: 'pro',
		});
	} catch (err: any) {
		logger.warn('[WcaProGift] notification failed', {userId, err: err?.message});
	}
}

/** Record the gift for one matched member and write the Pro. Returns the end date when Pro was given. */
async function grant(
	campaign: Pick<Campaign, 'id' | 'competition_name' | 'days'>,
	userId: string,
	person: RosterEntry,
	now: Date
): Promise<Date | null> {
	try {
		const until = await getPrisma().$transaction(async (tx) => {
			const account = await lockMembership(tx, userId);
			if (!account) return null;
			const decision = decideWcaGift(account, campaign.days, now);
			const granted = decision.action === 'grant' ? decision.until : null;
			await tx.wcaProGift.create({
				data: {
					campaign_id: campaign.id,
					wca_user_id: String(person.wcaUserId),
					wca_id: person.wcaId,
					user_id: userId,
					days: campaign.days,
					status: decision.action === 'grant' ? 'granted' : decision.action === 'defer' ? 'deferred_store' : 'skipped',
					skip_reason: decision.action === 'skip' ? decision.reason : null,
					granted_at: granted ? now : null,
					pro_until: granted,
				},
			});
			if (granted) {
				await tx.userAccount.update({where: {id: userId}, data: {is_pro: true, pro_expires_at: granted}});
			}
			return granted;
		});
		if (until) {
			logger.info('[WcaProGift] granted', {campaign: campaign.id, userId, until: until.toISOString()});
			void notifyGranted(userId, campaign.competition_name, until);
		}
		return until;
	} catch (err: any) {
		// One of the once-in-a-life uniques: this person or this account already had a gift.
		if (err?.code === 'P2002') return null;
		throw err;
	}
}

/** Match the stored registration list to linked members and give the gift to whoever has none. */
export async function grantFromRoster(
	campaign: Pick<Campaign, 'id' | 'competition_name' | 'days' | 'roster'>,
	now: Date = new Date()
): Promise<number> {
	const roster = (campaign.roster as unknown as RosterEntry[] | null) ?? [];
	if (roster.length === 0) return 0;
	const identities = await identitiesFor(roster as unknown as WcifPerson[]);
	if (identities.size === 0) return 0;

	// Saves a transaction per registrant on every tick; the uniques stay the real guard.
	const had = await getPrisma().wcaProGift.findMany({
		where: {user_id: {in: [...identities.keys()]}},
		select: {user_id: true},
	});
	const done = new Set(had.map((g) => g.user_id));

	let count = 0;
	for (const [userId, identity] of identities) {
		if (done.has(userId)) continue;
		const person = findPersonInWcif(roster, identity);
		if (!person) continue;
		try {
			if (await grant(campaign, userId, person, now)) count++;
		} catch (err: any) {
			logger.warn('[WcaProGift] grant failed', {campaign: campaign.id, userId, err: err?.message});
		}
	}
	return count;
}

/**
 * A member just signed in with WCA or linked it: hand over the gift now instead of at
 * the next tick. Reads only our own tables, and never throws: a sign-in must not fail
 * over a gift.
 */
export async function claimWcaProGift(userId: string, identity: WcifIdentity, now: Date = new Date()): Promise<void> {
	try {
		if (!identity.wcaId && !identity.wcaUserId) return;
		const prisma = getPrisma();
		const open = await prisma.wcaProGiftCampaign.findMany({
			where: {closed_at: null, closes_at: {gt: now}},
			orderBy: {start_date: 'asc'},
			select: {id: true, competition_name: true, days: true, roster: true},
		});
		if (open.length === 0) return;
		const had = await prisma.wcaProGift.findUnique({where: {user_id: userId}, select: {id: true}});
		if (had) return;
		for (const campaign of open) {
			const person = findPersonInWcif((campaign.roster as unknown as RosterEntry[] | null) ?? [], identity);
			if (!person) continue;
			await grant(campaign, userId, person, now);
			return;
		}
	} catch (err: any) {
		logger.warn('[WcaProGift] claim failed', {userId, err: err?.message});
	}
}

/** Family codes end with the gift; staff codes have no end of their own. */
async function setFamilyCodesExpiry(campaignId: string, expiresAt: Date): Promise<void> {
	await getPrisma().promoCode.updateMany({
		where: {wca_gift_campaign_id: campaignId, wca_gift_audience: 'family'},
		data: {expires_at: expiresAt},
	});
}

/** Re-read the registration list (and the dates, which organizers do move). Null when WCA did not answer. */
async function syncCampaign(campaign: Campaign, now: Date): Promise<Campaign | null> {
	const wcif = await WcaApiService.fetchCompetitionWcif(campaign.competition_id);
	const fields = wcif && campaignFieldsFromWcif(wcif, now);
	if (!fields) return null;
	// An empty list after a full one is a WCIF hiccup, not everyone withdrawing.
	if (fields.roster_count === 0 && campaign.roster_count > 0) return null;
	const fresh = await getPrisma().wcaProGiftCampaign.update({where: {id: campaign.id}, data: fields});
	if (fresh.closes_at.getTime() !== campaign.closes_at.getTime() && !fresh.closed_at) {
		await setFamilyCodesExpiry(campaign.id, fresh.closes_at);
	}
	return fresh;
}

function syncDue(c: Campaign, now: Date): boolean {
	if (!c.roster_synced_at) return true;
	const near = now.getTime() >= c.start_date.getTime() - NEAR_START_MS;
	return now.getTime() - c.roster_synced_at.getTime() >= (near ? SYNC_NEAR_MS : SYNC_FAR_MS);
}

/** A store subscriber's gift, tried again until the subscription is over. */
async function applyDeferred(
	gift: {id: string; user_id: string; days: number; campaign: {competition_name: string}},
	now: Date
): Promise<void> {
	const until = await getPrisma().$transaction(async (tx) => {
		const account = await lockMembership(tx, gift.user_id);
		if (!account) return null;
		const decision = decideWcaGift(account, gift.days, now);
		if (decision.action === 'defer') return null;
		const granted = decision.action === 'grant' ? decision.until : null;
		const claimed = await tx.wcaProGift.updateMany({
			where: {id: gift.id, status: 'deferred_store'},
			data: granted
				? {status: 'granted', granted_at: now, pro_until: granted}
				: {status: 'skipped', skip_reason: decision.action === 'skip' ? decision.reason : null},
		});
		if (claimed.count === 0 || !granted) return null;
		await tx.userAccount.update({where: {id: gift.user_id}, data: {is_pro: true, pro_expires_at: granted}});
		return granted;
	});
	if (until) {
		logger.info('[WcaProGift] granted after subscription', {gift: gift.id, userId: gift.user_id, until: until.toISOString()});
		void notifyGranted(gift.user_id, gift.campaign.competition_name, until);
	}
}

/** One tick. Exported for a script or a test. */
export async function runWcaProGiftTick(now: Date = new Date()): Promise<void> {
	const prisma = getPrisma();

	const open = await prisma.wcaProGiftCampaign.findMany({where: {closed_at: null, closes_at: {gt: now}}});
	for (const campaign of open) {
		try {
			const current = syncDue(campaign, now) ? (await syncCampaign(campaign, now)) ?? campaign : campaign;
			// The read can bring an earlier end date, and with it a gift that is already over.
			if (isGiftOpen(current, now)) await grantFromRoster(current, now);
		} catch (err: any) {
			logger.warn('[WcaProGift] campaign failed', {campaign: campaign.id, err: err?.message});
		}
	}

	const deferred = await prisma.wcaProGift.findMany({
		where: {status: 'deferred_store', user_id: {not: null}},
		select: {id: true, user_id: true, days: true, campaign: {select: {competition_name: true}}},
	});
	for (const gift of deferred) {
		try {
			await applyDeferred({...gift, user_id: gift.user_id as string}, now);
		} catch (err: any) {
			logger.warn('[WcaProGift] deferred gift failed', {gift: gift.id, err: err?.message});
		}
	}

	// The registration list is only needed while the gift is open.
	await prisma.wcaProGiftCampaign.updateMany({
		where: {closes_at: {lte: now}, roster: {not: Prisma.AnyNull}},
		data: {roster: Prisma.DbNull},
	});
}

/** Close a gift early, or open it again before its last day. Family codes follow. */
export async function setGiftOpen(campaignId: string, open: boolean, now: Date = new Date()): Promise<void> {
	const campaign = await getPrisma().wcaProGiftCampaign.update({
		where: {id: campaignId},
		data: {closed_at: open ? null : now},
	});
	await setFamilyCodesExpiry(campaignId, open ? campaign.closes_at : now);
}

function randomGiftCode(): string {
	let out = '';
	for (let i = 0; i < GIFT_CODE_HALF * 2; i++) {
		if (i === GIFT_CODE_HALF) out += '-';
		out += GIFT_CODE_ALPHABET[crypto.randomInt(GIFT_CODE_ALPHABET.length)];
	}
	return out;
}

/** Single-use Pro codes for one audience of a gift. */
export async function createGiftCodes(
	campaign: Pick<Campaign, 'id' | 'closes_at'>,
	audience: GiftAudience,
	count: number,
	days: number,
	createdById: string
): Promise<void> {
	let missing = count;
	// A clash with an existing code is skipped by the unique, so ask again for the rest.
	while (missing > 0) {
		const created = await getPrisma().promoCode.createMany({
			data: Array.from({length: missing}, () => ({
				code: randomGiftCode(),
				membership_type: 'pro',
				duration_minutes: days * 24 * 60,
				max_uses: 1,
				expires_at: audience === 'family' ? campaign.closes_at : null,
				created_by_id: createdById,
				wca_gift_campaign_id: campaign.id,
				wca_gift_audience: audience,
			})),
			skipDuplicates: true,
		});
		missing -= created.count;
	}
}
