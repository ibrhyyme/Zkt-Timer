import {gql} from '@apollo/client';

// Admin queries for the WCA competition Pro gift (server/resolvers/WcaProGift.resolver.ts).

export const GET_WCA_GIFTS = gql`
	query GetWcaProGiftCampaigns {
		wcaProGiftCampaigns {
			id
			competition_id
			competition_name
			start_date
			end_date
			closes_at
			is_open
			days
			registered_count
			granted_count
			waiting_count
			skipped_count
			family_codes
			family_used
			staff_codes
			staff_used
		}
	}
`;

export const GET_WCA_GIFT_DETAIL = gql`
	query GetWcaProGiftDetail($campaignId: String!) {
		wcaProGifts(campaignId: $campaignId) {
			id
			username
			wca_id
			status
			skip_reason
			pro_until
		}
		wcaProGiftCodes(campaignId: $campaignId) {
			code
			audience
			days
			used
			used_by
		}
	}
`;

export const CREATE_WCA_GIFT = gql`
	mutation CreateWcaProGift($input: WcaProGiftInput!) {
		createWcaProGift(input: $input)
	}
`;

export const ADD_WCA_GIFT_CODES = gql`
	mutation AddWcaProGiftCodes($campaignId: String!, $audience: String!, $count: Int!, $days: Int!) {
		addWcaProGiftCodes(campaignId: $campaignId, audience: $audience, count: $count, days: $days)
	}
`;

export const SET_WCA_GIFT_OPEN = gql`
	mutation SetWcaProGiftOpen($campaignId: String!, $open: Boolean!) {
		setWcaProGiftOpen(campaignId: $campaignId, open: $open)
	}
`;

export const DELETE_WCA_GIFT = gql`
	mutation DeleteWcaProGift($campaignId: String!) {
		deleteWcaProGift(campaignId: $campaignId)
	}
`;

export type GiftAudience = 'family' | 'staff';

/** What the admin starts from; both can be changed per competition. */
export const CARD_DEFAULTS: Record<GiftAudience, {count: number; days: number}> = {
	family: {count: 30, days: 90},
	staff: {count: 5, days: 365},
};

export interface WcaGiftCampaign {
	id: string;
	competition_id: string;
	competition_name: string;
	start_date: string;
	end_date: string;
	closes_at: string;
	is_open: boolean;
	days: number;
	registered_count: number;
	granted_count: number;
	waiting_count: number;
	skipped_count: number;
	family_codes: number;
	family_used: number;
	staff_codes: number;
	staff_used: number;
}

export interface WcaGiftPerson {
	id: string;
	username?: string | null;
	wca_id?: string | null;
	status: 'granted' | 'deferred_store' | 'skipped';
	skip_reason?: 'premium' | 'lifetime' | 'longer' | null;
	pro_until?: string | null;
}

export interface WcaGiftCode {
	code: string;
	audience: GiftAudience;
	days: number;
	used: boolean;
	used_by?: string | null;
}

// Texts the ZKT gift already has stay there.
const ERROR_KEYS: Record<string, string> = {
	invalid_days: 'admin_competition_gift.error_invalid_days',
	campaign_exists: 'admin_competition_gift.error_campaign_exists',
	invalid_count: 'admin_wca_gift.error_invalid_count',
	competition_not_found: 'admin_wca_gift.error_competition_not_found',
	competition_over: 'admin_wca_gift.error_competition_over',
	gift_closed: 'admin_wca_gift.error_gift_closed',
	gift_in_use: 'admin_wca_gift.error_gift_in_use',
};

/** Full translation key for a server error. */
export function wcaGiftErrorKey(e: any): string {
	const msg = String(e?.message ?? '');
	const code = Object.keys(ERROR_KEYS).find((k) => msg.includes(k));
	return code ? ERROR_KEYS[code] : 'admin_competition_gift.error_generic';
}
