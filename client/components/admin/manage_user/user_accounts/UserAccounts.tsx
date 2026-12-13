import React from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../../styles/bem';
import {getLongDate} from '../../../../util/dates';
import {countryName} from '../../../../util/country-name';
import InfoRows, {InfoRow} from '../info_rows/InfoRows';
import {ManagedUser, ManagedUserDetail} from '../manage_user_query';
import {platformLabel} from '../manage_user_util';

const b = block('manage-user');

interface Props {
	user: ManagedUser;
	detail: ManagedUserDetail | null;
}

function Identity({name, avatar}: {name?: string | null; avatar?: string | null}) {
	if (!name) return <>—</>;
	return (
		<span className={b('linked-identity')}>
			{avatar ? (
				<img
					src={avatar}
					alt=""
					className={b('linked-avatar')}
					onError={(e) => {
						e.currentTarget.style.display = 'none';
					}}
				/>
			) : null}
			{name}
		</span>
	);
}

/** Linked sign-ins (WCA, ZKT, Google, Apple), e-mail, devices and the signup record. */
export default function UserAccounts(props: Props) {
	const {user, detail} = props;
	const {t, i18n} = useTranslation('translation', {keyPrefix: 'admin_users.manage_user'});

	const wca = user.integrations?.find((int) => int.service_name === 'wca');
	const zkt = user.integrations?.find((int) => int.service_name === 'zkt');
	const google = user.social_identities?.find((s) => s.provider === 'google');
	const apple = user.social_identities?.find((s) => s.provider === 'apple');

	const linkedOn = (date: Date | string) => t('linked_on', {date: getLongDate(date)});

	const wcaRows: InfoRow[] = wca
		? [
				{label: t('identity_name'), value: <Identity name={wca.wca_name} avatar={wca.wca_avatar_url} />},
				{
					label: t('wca_id'),
					value: wca.wca_id ? (
						<a href={`https://www.worldcubeassociation.org/persons/${wca.wca_id}`} target="_blank" rel="noreferrer">
							{wca.wca_id}
						</a>
					) : (
						'—'
					),
					mono: true,
				},
				{label: t('wca_user_id'), value: wca.wca_user_id || '—', mono: true},
				{label: t('linked_at'), value: wca.created_at ? getLongDate(wca.created_at) : '—'},
		  ]
		: [{label: t('membership_status'), value: t('not_linked')}];

	// A member number exists from signup; the ZKT ID only after their first published
	// result, so "—" there means "linked, has not competed yet".
	const zktRows: InfoRow[] = zkt
		? [
				{label: t('identity_name'), value: <Identity name={zkt.zkt_name} avatar={zkt.zkt_avatar_url} />},
				{label: t('zkt_id'), value: zkt.zkt_id || '—', mono: true},
				{label: t('zkt_member_no'), value: zkt.zkt_member_no ?? '—', mono: true},
				{label: t('linked_at'), value: zkt.created_at ? getLongDate(zkt.created_at) : '—'},
		  ]
		: [{label: t('membership_status'), value: t('not_linked')}];

	const signInRows: InfoRow[] = [
		{label: 'Google', value: google ? linkedOn(google.created_at) : t('not_linked')},
		{label: 'Apple', value: apple ? linkedOn(apple.created_at) : t('not_linked')},
		{label: t('email'), value: user.email},
		{label: t('email_status'), value: user.email_verified ? t('email_verified') : t('email_not_verified')},
	];

	const seen = user.platforms_seen || [];
	const pushDevices = detail?.push_devices || [];
	const deviceRows: InfoRow[] = [
		{label: t('last_platform'), value: user.last_platform ? platformLabel(user.last_platform, t) : '—'},
		{
			label: t('platforms_seen'),
			value: seen.length ? seen.map((p) => platformLabel(p, t)).join(', ') : t('platforms_seen_none'),
		},
		...(pushDevices.length
			? pushDevices.map((d) => ({
					label: t('push_device', {platform: platformLabel(d.platform, t)}),
					value: t('push_device_value', {count: d.token_count, date: getLongDate(d.updated_at)}),
			  }))
			: [{label: t('push_title'), value: t('push_none')}]),
	];

	const signupRows: InfoRow[] = [
		{label: t('joined_at'), value: getLongDate(user.created_at)},
		{
			label: t('join_country'),
			value: user.join_country ? countryName(user.join_country, i18n.language) : '—',
		},
		{label: t('join_ip'), value: user.join_ip || '—', mono: true},
	];

	return (
		<div className={b('grid')}>
			<InfoRows title="WCA" rows={wcaRows} />
			<InfoRows title="ZKT" rows={zktRows} />
			<InfoRows title={t('sign_in_title')} rows={signInRows} />
			<InfoRows title={t('devices_title')} rows={deviceRows} />
			<InfoRows title={t('signup_title')} rows={signupRows} />
		</div>
	);
}
