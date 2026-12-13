import React from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../../styles/bem';
import {getLongDate} from '../../../../util/dates';
import InfoRows, {InfoRow} from '../info_rows/InfoRows';
import {ManagedUser, ManagedUserDetail} from '../manage_user_query';
import {platformLabel} from '../manage_user_util';

const b = block('manage-user');

interface Props {
	user: ManagedUser;
	detail: ManagedUserDetail | null;
}

const MINUTES_PER_DAY = 24 * 60;

function dateOrDash(date: Date | string | null | undefined): string {
	return date ? getLongDate(date) : '—';
}

/** Tier and where it came from, the store subscription, promo codes and the gift offer. */
export default function UserMembership(props: Props) {
	const {user, detail} = props;
	const {t} = useTranslation();
	const tm = (key: string, vars?: Record<string, unknown>) => t(`admin_users.manage_user.${key}`, vars);

	const membership = detail?.membership;
	const tierLabel = user.is_premium ? 'Premium' : user.is_pro ? 'Pro' : 'Basic';

	const membershipRows: InfoRow[] = [{label: tm('membership_tier'), value: tierLabel}];
	if (membership) {
		const source =
			membership.source === 'other' && user.iap_product_id
				? user.iap_product_id
				: t(`admin_pro_users.source_${membership.source}`);
		membershipRows.push(
			{label: tm('membership_source'), value: source},
			{label: tm('membership_status'), value: t(`admin_pro_users.status_${membership.status}`)},
			{
				label: tm('membership_expires'),
				value: membership.expires_at ? getLongDate(membership.expires_at) : t('admin_pro_users.unlimited'),
			}
		);
		if (membership.promo_code) {
			membershipRows.push({label: tm('membership_promo'), value: membership.promo_code, mono: true});
		}
	}
	membershipRows.push({
		label: tm('gift_offer'),
		value: user.pro_gift_offered_at ? getLongDate(user.pro_gift_offered_at) : tm('gift_offer_none'),
	});

	// A store purchase leaves these columns behind even after it lapses, so they are
	// shown whenever any is set, not only while the member is Pro.
	const hasStore = !!(user.iap_platform || user.iap_product_id || user.revenuecat_user_id);
	const storeRows: InfoRow[] = hasStore
		? [
				{
					label: tm('store_platform'),
					value: user.iap_platform
						? platformLabel(user.iap_platform, (key, fallback) => tm(key, {defaultValue: fallback}))
						: '—',
				},
				{label: tm('store_product'), value: user.iap_product_id || '—', mono: true},
				{label: tm('store_last_event'), value: dateOrDash(user.iap_latest_event_at)},
				{label: tm('store_cancelled_at'), value: dateOrDash(user.iap_cancellation_at)},
				{label: tm('store_billing_issue_at'), value: dateOrDash(user.iap_billing_issue_at)},
				{label: tm('store_paused_until'), value: dateOrDash(user.iap_paused_until)},
				{label: tm('revenuecat_id'), value: user.revenuecat_user_id || '—', mono: true},
		  ]
		: [{label: tm('store_platform'), value: tm('store_none')}];

	const redemptions = detail?.promo_redemptions || [];
	const promoRows: InfoRow[] = redemptions.length
		? redemptions.map((r) => {
				const length =
					r.duration_minutes < 0
						? t('admin_pro_users.unlimited')
						: tm('days_count', {count: Math.round(r.duration_minutes / MINUTES_PER_DAY)});
				return {
					label: r.code,
					value: `${r.membership_type === 'premium' ? 'Premium' : 'Pro'} · ${length} · ${getLongDate(r.redeemed_at)}`,
				};
		  })
		: [{label: tm('promo_code'), value: tm('promo_none')}];

	return (
		<div className={b('grid')}>
			<InfoRows title={tm('membership_title')} rows={membershipRows} />
			<InfoRows title={tm('store_title')} rows={storeRows} />
			<InfoRows title={tm('promo_title')} rows={promoRows} />
		</div>
	);
}
