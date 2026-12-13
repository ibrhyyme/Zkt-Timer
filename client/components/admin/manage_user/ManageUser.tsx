import React from 'react';
import {useQuery} from '@apollo/client';
import {Link, useHistory, useLocation, useParams} from 'react-router-dom';
import {CaretLeft} from 'phosphor-react';
import {useTranslation} from 'react-i18next';
import './ManageUser.scss';
import {NO_CACHE} from '../../api';
import Loading from '../../common/loading/Loading';
import AvatarImage from '../../common/avatar/avatar_image/AvatarImage';
import Empty from '../../common/empty/Empty';
import TabBar from '../../common/tab_bar/TabBar';
import {getDateFromNow, getLongDate} from '../../../util/dates';
import {countryName} from '../../../util/country-name';
import block from '../../../styles/bem';
import UserActions, {UserDangerZone} from './user_actions/UserActions';
import UserSummary from './user_summary/UserSummary';
import UserDailyActivity from './user_daily_activity/UserDailyActivity';
import UserMembership from './user_membership/UserMembership';
import UserAccounts from './user_accounts/UserAccounts';
import UserModeration from './user_moderation/UserModeration';
import {GET_USER_DETAIL_FOR_ADMIN, GET_USER_FOR_ADMIN, ManagedUser, ManagedUserDetail} from './manage_user_query';
import {ManageUserLocationState, platformLabel} from './manage_user_util';
import {useIsMobile} from '../../../util/hooks/useIsMobile';

const b = block('manage-user');

type Section = 'summary' | 'membership' | 'accounts' | 'moderation';

const DEFAULT_BACK = '/admin/users';

/**
 * /admin/users/:userId. Who the member is first (identity, tier, roles, ban, sign-ins,
 * devices, last seen, signup), then the everyday actions, then the detail by topic,
 * and ban and delete last.
 */
export default function ManageUser() {
	const {userId} = useParams<{userId: string}>();
	const history = useHistory();
	const location = useLocation<ManageUserLocationState>();
	const {t, i18n} = useTranslation('translation', {keyPrefix: 'admin_users.manage_user'});
	const [section, setSection] = React.useState<Section>('summary');
	// The large avatar takes half a phone's width beside the name.
	const isMobile = useIsMobile();

	const {data, loading, refetch} = useQuery<{getUserAccountForAdmin: ManagedUser}>(GET_USER_FOR_ADMIN, {
		variables: {userId},
		fetchPolicy: NO_CACHE,
	});
	const detailQuery = useQuery<{adminUserDetail: ManagedUserDetail}>(GET_USER_DETAIL_FOR_ADMIN, {
		variables: {userId},
		fetchPolicy: NO_CACHE,
	});

	const backTo = location.state?.from || DEFAULT_BACK;
	const user = data?.getUserAccountForAdmin;
	const detail = detailQuery.data?.adminUserDetail ?? null;

	const refetchAll = React.useCallback(() => {
		refetch();
		detailQuery.refetch();
	}, [refetch, detailQuery.refetch]);

	const backLink = (
		<Link to={backTo} className={b('back')}>
			<CaretLeft weight="bold" />
			{t('back_to_list')}
		</Link>
	);

	if (loading) {
		return (
			<div className={b()}>
				{backLink}
				<Loading />
			</div>
		);
	}

	if (!user) {
		return (
			<div className={b()}>
				{backLink}
				<Empty text={t('user_not_found')} />
			</div>
		);
	}

	const banned = user.banned_forever || user.banned_until;
	// countryName gives '-' for a missing or unknown code.
	const country = countryName(user.join_country || '', i18n.language);
	const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ');

	const wca = user.integrations?.some((int) => int.service_name === 'wca');
	const zkt = user.integrations?.some((int) => int.service_name === 'zkt');
	const signIns = [
		wca && 'WCA',
		zkt && 'ZKT',
		user.social_identities?.some((s) => s.provider === 'google') && 'Google',
		user.social_identities?.some((s) => s.provider === 'apple') && 'Apple',
	].filter(Boolean) as string[];

	// Device tracking began late: before it, the push token platforms are the only record.
	const seen = user.platforms_seen?.length
		? user.platforms_seen
		: (detail?.push_devices || []).map((d) => d.platform);
	const devices = seen.map((p) => platformLabel(p, t)).join(', ');

	const tier = user.is_premium ? 'Premium' : user.is_pro ? 'Pro' : 'Basic';
	const tierEnds = user.is_premium ? user.premium_expires_at : user.is_pro ? user.pro_expires_at : null;

	const moderationCount = (user.bans?.length || 0) + (user.reports_for?.length || 0);
	const tabs: {id: Section; label: string}[] = [
		{id: 'summary', label: t('tab_summary')},
		{id: 'membership', label: t('tab_membership')},
		{id: 'accounts', label: t('tab_accounts')},
		{id: 'moderation', label: moderationCount ? `${t('tab_moderation')} (${moderationCount})` : t('tab_moderation')},
	];

	let body: React.ReactNode;
	if (section === 'membership') body = <UserMembership user={user} detail={detail} />;
	else if (section === 'accounts') body = <UserAccounts user={user} detail={detail} />;
	else if (section === 'moderation') body = <UserModeration user={user} />;
	else
		body = (
			<div className={b('stack')}>
				<UserSummary summary={user.summary} />
				<UserDailyActivity userId={user.id} />
			</div>
		);

	return (
		<div className={b()}>
			{backLink}

			<header className={b('header')}>
				<div className={b('identity')}>
					<div className={b('avatar')}>
						<AvatarImage large={!isMobile} user={user as any} profile={user.profile as any} />
					</div>
					<div className={b('who')}>
						<div className={b('name-row')}>
							<a href={`/user/${user.username}`} target="_blank" rel="noreferrer" className={b('username')}>
								{user.username}
							</a>
							{/* Whether this person pays is the first thing to know before writing to
							    them or offering a gift (owner, 2026-12-09), so the tier is always
							    shown, Basic included. A lapsed Basic expiry date is never shown. */}
							<span className={b('tier-tag', {basic: tier === 'Basic'})}>{tier}</span>
							{tierEnds && <span className={b('muted')}>{t('tier_until', {date: getLongDate(tierEnds)})}</span>}
						</div>
						<div className={b('tags')}>
							{user.admin && <span className={b('tag')}>{t('role_admin')}</span>}
							{user.mod && <span className={b('tag')}>{t('role_mod')}</span>}
							{user.verified && <span className={b('tag')}>{t('role_verified')}</span>}
							{banned && (
								<span className={b('tag', {danger: true})}>
									{user.banned_forever
										? t('banned_forever')
										: t('banned_until', {date: getLongDate(user.banned_until)})}
								</span>
							)}
						</div>
						<div className={b('contact')}>
							{fullName && <span>{fullName}</span>}
							<span className={b('email')}>{user.email}</span>
							<span className={b('muted')}>
								{user.email_verified ? t('email_verified') : t('email_not_verified')}
							</span>
						</div>
					</div>
				</div>

				<dl className={b('facts')}>
					<div className={b('fact')}>
						<dt>{t('fact_sign_in')}</dt>
						<dd>{signIns.length ? signIns.join(', ') : t('email')}</dd>
					</div>
					<div className={b('fact')}>
						<dt>{t('fact_devices')}</dt>
						<dd>{devices || '—'}</dd>
					</div>
					<div className={b('fact')}>
						<dt>{t('fact_last_seen')}</dt>
						<dd title={user.last_seen_at ? getLongDate(user.last_seen_at) : undefined}>
							{user.last_seen_at ? getDateFromNow(user.last_seen_at) : t('never')}
						</dd>
					</div>
					<div className={b('fact')}>
						<dt>{t('fact_joined')}</dt>
						<dd>
							{getLongDate(user.created_at)}
							{country !== '-' ? ` · ${country}` : ''}
						</dd>
					</div>
				</dl>
			</header>

			<UserActions user={user} onChanged={refetchAll} />

			<div className={b('sections')}>
				<TabBar
					tabs={tabs}
					value={section}
					onChange={(id) => setSection(id as Section)}
					label={t('tabs_label')}
					className={b('tabs')}
				/>
				<div className={b('section-body')}>{body}</div>
			</div>

			<UserDangerZone user={user} onChanged={refetchAll} onDeleted={() => history.push(backTo)} />
		</div>
	);
}
