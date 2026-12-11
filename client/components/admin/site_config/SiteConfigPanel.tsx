import React, {useState, useEffect} from 'react';
import {useTranslation} from 'react-i18next';
import {Link} from 'react-router-dom';
import {Warning, Wrench, Database, CaretDown, CaretUp} from 'phosphor-react';
import {useQuery} from '@apollo/client';
import {gqlMutate, gqlMutateTyped, gqlQueryTyped} from '../../api';
import {toastError} from '../../../util/toast';
import {
	UpdateSiteConfigDocument,
	SiteConfigDocument,
	OnlineStatsDocument,
	OnlineStatsQuery,
	OnlineUsersDocument,
	OnlineUsersQuery,
	AdminWelcomeStatsDocument,
} from '../../../@types/generated/graphql';
import gql from 'graphql-tag';
import {setSiteConfigCache, SiteConfigData} from '../../../util/hooks/useSiteConfig';
import AvatarImage from '../../common/avatar/avatar_image/AvatarImage';
import Switch from '../../common/switch/Switch';
import FeatureAccessControl from './FeatureAccessControl';
import block from '../../../styles/bem';
import './SiteConfigPanel.scss';

const b = block('site-config-panel');

/** What new members answered under the welcome message, shown under its switch. */
function WelcomeStats() {
	const {t} = useTranslation();
	const {data} = useQuery(AdminWelcomeStatsDocument, {fetchPolicy: 'no-cache'});
	const stats = data?.adminWelcomeStats;
	if (!stats) return null;

	return (
		<div className={b('welcome-stats')}>
			<div className={b('row-desc')}>
				{t('site_config.welcome_stats_summary', {sent: stats.sent, answered: stats.answered})}
			</div>
			{stats.sources.length > 0 && (
				<div className={b('stats-grid')}>
					{stats.sources.map((s) => (
						<div key={s.source} className={b('stat-card')}>
							<div className={b('stat-label')}>{t(`welcome_message.sources.${s.source}`)}</div>
							<div className={b('stat-value')}>
								{s.count}
								<span className={b('stat-share')}> %{Math.round((s.count / stats.answered) * 100)}</span>
							</div>
						</div>
					))}
				</div>
			)}
		</div>
	);
}

const BACKFILL_WCA_IDS = gql`mutation { backfillWcaIds { total filled tokenFailed revoked noWcaId rateLimited error recordsTotal recordsFilled recordsError } }`;
const BACKFILL_ZKT_IDS = gql`mutation { backfillZktIds { total filled stillNull conflict error } }`;
const REINDEX_STATUS_FIELDS = 'totalCandidates processed filled skippedNoTurns downgraded error methodChanged running startedAt finishedAt';
const REINDEX_METHOD_STEPS = gql`mutation { reindexSmartCubeMethodSteps { ${REINDEX_STATUS_FIELDS} } }`;
const REINDEX_METHOD_STEPS_STATUS = gql`query { methodStepsReindexStatus { ${REINDEX_STATUS_FIELDS} } }`;

// The reindex runs as a background job; this is what the panel shows of it.
function describeReindex(r: any): string {
	if (!r) return '';
	const progress = `${r.processed}/${r.totalCandidates || '?'} islendi`;
	if (r.running) {
		return `Calisiyor: ${progress}`;
	}
	const parts = [progress];
	if (r.filled > 0) parts.push(`${r.filled} step kaydi yeniden olusturuldu`);
	if (r.methodChanged > 0) parts.push(`${r.methodChanged} cozumun yontemi degisti`);
	if (r.skippedNoTurns > 0) parts.push(`${r.skippedNoTurns} smart_turns yok (atlandi)`);
	if (r.downgraded > 0) parts.push(`${r.downgraded} downgrade edildi`);
	if (r.error > 0) parts.push(`${r.error} hata`);
	if (r.finishedAt) parts.push(`bitti: ${new Date(r.finishedAt).toLocaleString()}`);
	return parts.join(' | ');
}
const REINDEX_LL_CASE_KEYS = gql`mutation { reindexLLCaseKeys { total scanned ollUpdated pllUpdated failed } }`;
const WCA_STATS = gql`query { wcaStats { totalUsers wcaConnected wcaWithId wcaWithoutId wcaWithoutUserId wcaRevoked wcaBackfillPending zktConnected zktWithId zktWithoutId zktRevoked bothConnected } }`;
const TEST_WCA_NOTIFICATION = gql`mutation TestWcaNotification($wcaId: String!) { testWcaNotification(wcaId: $wcaId) }`;
const MY_PUSH_TOKENS = gql`query { adminMyPushTokens { platform } }`;

type FeatureKey = 'maintenance_mode' | 'trainer_enabled' | 'community_enabled' | 'leaderboards_enabled' | 'rooms_enabled' | 'battle_enabled' | 'messaging_enabled' | 'presence_enabled' | 'pro_enabled' | 'wca_backfill_enabled' | 'zkt_backfill_enabled' | 'smart_telemetry_enabled' | 'magnet_telemetry_enabled' | 'online_battle_enabled' | 'welcome_message_enabled' | 'social_login_enabled';

// labelKey / descriptionKey (translated) win over the plain label / description when set.
const PAGE_TOGGLES: {key: FeatureKey; label: string; description: string; labelKey?: string; descriptionKey?: string}[] = [
	{key: 'trainer_enabled', label: 'Trainer', description: 'Algorithm trainer page'},
	{key: 'community_enabled', label: 'Competitions', description: 'WCA competitions page + WCA Live'},
	{key: 'rooms_enabled', label: 'Rooms', description: 'Multiplayer rooms page'},
	{key: 'battle_enabled', label: 'Battle', description: '1v1 battle mode (mobile)'},
	{key: 'messaging_enabled', label: 'Messaging', description: 'Direct messages. Off blocks sending and hides the inbox; existing messages are kept.'},
	{key: 'presence_enabled', label: 'Online status', description: 'The green dot in messages. Off keeps messaging fully working and only drops the live presence traffic. First thing to shed if the server is struggling.'},
	{
		key: 'welcome_message_enabled',
		label: 'Welcome message',
		description: '',
		labelKey: 'site_config.welcome_message_enabled',
		descriptionKey: 'site_config.welcome_message_enabled_desc',
	},
	{key: 'leaderboards_enabled', label: 'Rankings', description: 'Online Battle ranking page (hidden until launch)'},
	{
		key: 'online_battle_enabled',
		label: 'Online Battle',
		description: '',
		labelKey: 'site_config.online_battle_enabled',
		descriptionKey: 'site_config.online_battle_enabled_desc',
	},
	{key: 'pro_enabled', label: 'Pro Membership', description: 'Pro subscription sales page + paywall. Keep off if payment not ready.'},
	{
		key: 'social_login_enabled',
		label: 'Google + Apple',
		description: '',
		labelKey: 'site_config.social_login_enabled',
		descriptionKey: 'site_config.social_login_enabled_desc',
	},
];

export default function SiteConfigPanel() {
	const {t} = useTranslation();
	const [config, setConfig] = useState<SiteConfigData | null>(null);
	const [saving, setSaving] = useState<FeatureKey | null>(null);

	const [error, setError] = useState<string | null>(null);
	const [backfillLoading, setBackfillLoading] = useState(false);
	const [backfillResult, setBackfillResult] = useState<string | null>(null);
	const [zktBackfillLoading, setZktBackfillLoading] = useState(false);
	const [zktBackfillResult, setZktBackfillResult] = useState<string | null>(null);

	const [reindexLoading, setReindexLoading] = useState(false);
	const [reindexResult, setReindexResult] = useState<string | null>(null);
	// Polled only while a run is in progress; the first read on mount also shows the last
	// run's result, or a run started from another tab or by another admin.
	const [reindexPolling, setReindexPolling] = useState(false);
	const {data: reindexStatusData} = useQuery(REINDEX_METHOD_STEPS_STATUS, {
		pollInterval: reindexPolling ? 3000 : 0,
		fetchPolicy: 'no-cache',
	});
	const reindexStatus = reindexStatusData?.methodStepsReindexStatus;
	const reindexRunning = Boolean(reindexStatus?.running);
	useEffect(() => {
		if (!reindexStatus) return;
		setReindexPolling(reindexStatus.running);
		setReindexResult(describeReindex(reindexStatus));
	}, [reindexStatus]);

	const [reindexLLLoading, setReindexLLLoading] = useState(false);
	const [reindexLLResult, setReindexLLResult] = useState<string | null>(null);

	const [wcaIdInput, setWcaIdInput] = useState('');
	const [testPushLoading, setTestPushLoading] = useState(false);
	const [testPushResult, setTestPushResult] = useState<string | null>(null);

	const [tokenCheckLoading, setTokenCheckLoading] = useState(false);
	const [tokenCheckResult, setTokenCheckResult] = useState<string | null>(null);

	const {data: wcaStatsData, refetch: refetchWcaStats, loading: wcaStatsLoading} = useQuery<{
		wcaStats: {
			totalUsers: number;
			wcaConnected: number;
			wcaWithId: number;
			wcaWithoutId: number;
			wcaWithoutUserId: number;
			wcaRevoked: number;
			wcaBackfillPending: number;
			zktConnected: number;
			zktWithId: number;
			zktWithoutId: number;
			zktRevoked: number;
			bothConnected: number;
		};
	}>(WCA_STATS, {fetchPolicy: 'no-cache'});

	// Live online counter — poll every 10 seconds
	const {data: onlineData} = useQuery<OnlineStatsQuery>(OnlineStatsDocument, {
		pollInterval: 10000,
		fetchPolicy: 'no-cache',
	});

	// Online user list — poll only when expanded
	const [showOnlineList, setShowOnlineList] = useState(false);
	const {data: onlineUsersData, error: onlineUsersError} = useQuery<OnlineUsersQuery>(OnlineUsersDocument, {
		pollInterval: showOnlineList ? 10000 : 0,
		fetchPolicy: 'no-cache',
		skip: !showOnlineList,
	});

	useEffect(() => {
		if (onlineUsersError) {
			console.warn('[SiteConfigPanel] onlineUsers query error:', onlineUsersError);
		}
	}, [onlineUsersError]);

	// Fetch once on mount (own state, not hook-dependent)
	useEffect(() => {
		gqlQueryTyped(SiteConfigDocument, {}, {fetchPolicy: 'no-cache'})
			.then((res) => {
				const data = res?.data?.siteConfig;
				if (data) {
					setConfig(data as SiteConfigData);
				} else {
					setError('siteConfig query returned empty data');
				}
			})
			.catch((err) => {
				console.error('[SiteConfigPanel] fetch error:', err);
				setError(err?.message || 'Unknown error');
			});
	}, []);

	if (error) {
		return <div className={b('loading')} style={{color: '#f55'}}>Error: {error}</div>;
	}

	if (!config) {
		return <div className={b('loading')}>Loading...</div>;
	}

	async function handleToggle(key: FeatureKey, currentValue: boolean) {
		const newValue = !currentValue;

		// Confirm for maintenance mode
		if (key === 'maintenance_mode' && newValue === true) {
			if (!window.confirm('All users will see maintenance page. Only you (admin) can access. Continue?')) {
				return;
			}
		}

		// Turning Online Battle on is the public launch (menu entry, /ranks indexed, sitemap).
		if (key === 'online_battle_enabled' && newValue === true) {
			if (!window.confirm(t('site_config.online_battle_enable_confirm'))) {
				return;
			}
		}

		// Optimistic local update — UI toggles immediately
		if (config) {
			setConfig({...config, [key]: newValue} as SiteConfigData);
		}
		setSaving(key);
		try {
			const res = await gqlMutateTyped(UpdateSiteConfigDocument, {
				input: {[key]: newValue},
			});
			const updated = res?.data?.updateSiteConfig;
			if (updated) {
				setSiteConfigCache(updated as SiteConfigData);
				setConfig(updated as SiteConfigData);
			}
		} catch (err) {
			// Rollback on error
			if (config) {
				setConfig({...config, [key]: currentValue} as SiteConfigData);
			}
			toastError((err as any)?.message ?? 'Error');
		} finally {
			setSaving(null);
		}
	}

	function formatTime(date: Date | string): string {
		const d = new Date(date);
		const seconds = Math.floor((Date.now() - d.getTime()) / 1000);
		if (seconds < 60) return `${seconds} seconds ago`;
		const minutes = Math.floor(seconds / 60);
		if (minutes < 60) return `${minutes} minutes ago`;
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return `${hours} hours ago`;
		return d.toLocaleString('tr-TR');
	}

	return (
		<div className={b()}>
			<div className={b('header')}>
				<Wrench size={28} weight="fill" />
				<h2>Site Config Panel</h2>
			</div>

			<p className={b('hint')}>
				Toggle changes reflect to all users <strong>within max 60 seconds</strong>. You (admin) are unaffected by any closures.
			</p>

			{/* Live Activity */}
			<div className={b('section')}>
				<div className={b('section-header')}>
					<h3>Live Activity</h3>
				</div>
				<div className={b('live')}>
					<div className={b('live-main')}>
						<span className={b('live-dot')} />
						<span className={b('live-number')}>{onlineData?.onlineStats?.uniqueUsers ?? '—'}</span>
						<span className={b('live-label')}>online users</span>
					</div>
					<div className={b('live-meta')}>
						<span className={b('live-meta-item')}>
							{onlineData?.onlineStats?.anonymous ?? 0} anonim ziyaretci
						</span>
						<span className={b('live-meta-item')}>
							{onlineData?.onlineStats?.totalSockets ?? 0} toplam baglanti
						</span>
					</div>
				</div>

				{(onlineData?.onlineStats?.uniqueUsers ?? 0) > 0 && (
					<button
						className={b('list-toggle')}
						onClick={() => setShowOnlineList((v) => !v)}
					>
						{showOnlineList ? <CaretUp size={14} weight="bold" /> : <CaretDown size={14} weight="bold" />}
						<span>{showOnlineList ? 'Listeyi gizle' : 'Kimler online?'}</span>
					</button>
				)}

				{showOnlineList && (
					<div className={b('online-list')}>
						{onlineUsersError ? (
							<div className={b('online-list-empty')} style={{color: '#ef5350'}}>
								Liste yuklenemedi: {onlineUsersError.message}
							</div>
						) : !onlineUsersData ? (
							<div className={b('online-list-empty')}>Loading...</div>
						) : onlineUsersData.onlineUsers.length === 0 ? (
							<div className={b('online-list-empty')}>No logged-in users.</div>
						) : (
							onlineUsersData.onlineUsers
								.slice()
								.sort((a, b) => b.tabCount - a.tabCount)
								.map(({user, tabCount}) => (
									<Link key={user.id} to={`/user/${user.username}`} className={b('online-item')}>
										<AvatarImage user={user} small />
										<div className={b('online-item-text')}>
											<div className={b('online-item-name')}>
												{user.username}
												{user.admin && <span className={b('online-badge', {admin: true})}>admin</span>}
												{!user.admin && user.mod && <span className={b('online-badge', {mod: true})}>mod</span>}
												{user.is_premium && <span className={b('online-badge', {premium: true})}>premium</span>}
												{!user.is_premium && user.is_pro && <span className={b('online-badge', {pro: true})}>pro</span>}
												{user.verified && <span className={b('online-badge', {verified: true})}>verified</span>}
											</div>
											{tabCount > 1 && (
												<div className={b('online-item-meta')}>{tabCount} tab acik</div>
											)}
										</div>
									</Link>
								))
						)}
					</div>
				)}
			</div>

			{/* Maintenance Mode */}
			<div className={b('section', {danger: true})}>
				<div className={b('section-header')}>
					<Warning size={20} weight="fill" />
					<h3>Maintenance Mode</h3>
				</div>
				<div className={b('row')}>
					<div className={b('row-text')}>
						<div className={b('row-label')}>Full Site Maintenance</div>
						<div className={b('row-desc')}>
							All users see maintenance page. Only admin (you) can access site.
							Login/signup remain open.
						</div>
					</div>
					<Switch
						on={config.maintenance_mode}
						danger
						disabled={saving === 'maintenance_mode'}
						ariaLabel="Full Site Maintenance"
						onChange={() => handleToggle('maintenance_mode', config.maintenance_mode)}
					/>
				</div>
			</div>

			{/* Page Toggles */}
			<div className={b('section')}>
				<div className={b('section-header')}>
					<h3>Page Access</h3>
				</div>
				{PAGE_TOGGLES.map(({key, label, description, labelKey, descriptionKey}) => {
					const value = (config as any)[key];
					const override = config.featureOverrides?.find((o: any) => o.feature === key) ?? null;
					return (
						<div key={key} className={b('feature-block')}>
							<div className={b('row')}>
								<div className={b('row-text')}>
									<div className={b('row-label')}>{labelKey ? t(labelKey) : label}</div>
									<div className={b('row-desc')}>{descriptionKey ? t(descriptionKey) : description}</div>
								</div>
								<Switch
									on={value}
									disabled={saving === key}
									ariaLabel={labelKey ? t(labelKey) : label}
									onChange={() => handleToggle(key, value)}
								/>
							</div>
							{/* Not a page, so it has no access list; its answers sit here instead.
							    Sign-in buttons face visitors with no account, so no access list either. */}
							{key === 'welcome_message_enabled' ? (
								<WelcomeStats />
							) : key === 'social_login_enabled' ? null : (
								<FeatureAccessControl
									feature={key}
									currentOverride={override}
									onSaved={(updated) => {
										setSiteConfigCache(updated);
										setConfig(updated);
									}}
								/>
							)}
						</div>
					);
				})}
			</div>

			{/* Identity statistics — both federations in one grid. They answer the
			    same question ("how many members can we key results on") and reading
			    them apart hid the interesting number: the overlap. */}
			<div className={b('section')}>
				<div className={b('section-header')}>
					<Database size={20} weight="fill" />
					<h3>Identity Statistics</h3>
				</div>
				<div className={b('stats-grid')}>
					{[
						{label: 'Total Users', value: wcaStatsData?.wcaStats?.totalUsers},
						{label: 'WCA Linked', value: wcaStatsData?.wcaStats?.wcaConnected},
						{label: 'With WCA ID', value: wcaStatsData?.wcaStats?.wcaWithId},
						{label: 'Without WCA ID', value: wcaStatsData?.wcaStats?.wcaWithoutId},
						{label: 'Without User ID', value: wcaStatsData?.wcaStats?.wcaWithoutUserId},
						{label: 'WCA Revoked', value: wcaStatsData?.wcaStats?.wcaRevoked},
						{label: 'Backfill Pending', value: wcaStatsData?.wcaStats?.wcaBackfillPending},
						{label: 'ZKT Linked', value: wcaStatsData?.wcaStats?.zktConnected},
						// A ZKT ID is issued with the member's first published result,
						// so this is "linked AND has competed".
						{label: 'With ZKT ID', value: wcaStatsData?.wcaStats?.zktWithId},
						{label: 'ZKT, Not Competed', value: wcaStatsData?.wcaStats?.zktWithoutId},
						{label: 'ZKT Revoked', value: wcaStatsData?.wcaStats?.zktRevoked},
						{label: 'WCA + ZKT', value: wcaStatsData?.wcaStats?.bothConnected},
					].map(({label, value}) => (
						<div key={label} className={b('stat-card')}>
							<div className={b('stat-label')}>{label}</div>
							<div className={b('stat-value')}>{wcaStatsLoading ? '...' : (value ?? '—')}</div>
						</div>
					))}
				</div>
				<div className={b('row')} style={{marginTop: 8}}>
					<div />
					<button className={b('action-btn')} disabled={wcaStatsLoading} onClick={() => refetchWcaStats()}>
						Yenile
					</button>
				</div>
			</div>

			{/* Data Repair */}
			<div className={b('section')}>
				<div className={b('section-header')}>
					<Database size={20} weight="fill" />
					<h3>Data Repair</h3>
				</div>
				<div className={b('row')}>
					<div className={b('row-text')}>
						<div className={b('row-label')}>Automatic Backfill Cron</div>
						<div className={b('row-desc')}>
							Every night at LA 03:00 (TR 13:00) scans and auto-fills missing wca_user_id / wca_id records.
							Can disable for WCA API rate-limit or emergency.
						</div>
					</div>
					<Switch
						on={(config as any).wca_backfill_enabled !== false}
						disabled={saving === 'wca_backfill_enabled'}
						ariaLabel="Automatic Backfill Cron"
						onChange={() => handleToggle('wca_backfill_enabled', (config as any).wca_backfill_enabled !== false)}
					/>
				</div>
				<div className={b('row')}>
					<div className={b('row-text')}>
						<div className={b('row-label')}>ZKT ID Backfill Cron</div>
						<div className={b('row-desc')}>
							Every night at LA 03:15 (TR 13:15) asks the federation, in one bulk request, for the
							ZKT IDs minted since the last run. A newcomer gets their ZKT ID after their first
							competition is published without having to sign in with ZKT again.
						</div>
					</div>
					<Switch
						on={(config as any).zkt_backfill_enabled !== false}
						disabled={saving === 'zkt_backfill_enabled'}
						ariaLabel="ZKT ID Backfill Cron"
						onChange={() => handleToggle('zkt_backfill_enabled', (config as any).zkt_backfill_enabled !== false)}
					/>
				</div>
				<div className={b('row')}>
					<div className={b('row-text')}>
						<div className={b('row-label')}>Smart Cube Telemetry</div>
						<div className={b('row-desc')}>
							Records one row per smart cube solve (device model, detection path, detection lag)
							to compare how different cube models behave in the field. Meant to run for a few
							days at a time, then be switched off. Results: /admin/smart-telemetry
						</div>
					</div>
					<Switch
						on={!!(config as any).smart_telemetry_enabled}
						disabled={saving === 'smart_telemetry_enabled'}
						ariaLabel="Smart Cube Telemetry"
						onChange={() => handleToggle('smart_telemetry_enabled', !!(config as any).smart_telemetry_enabled)}
					/>
				</div>
				<div className={b('row')}>
					<div className={b('row-text')}>
						<div className={b('row-label')}>Magnet Timer Telemetry</div>
						<div className={b('row-desc')}>
							Records placements, lifts and rejected lifts of magnet lift-to-start per phone model
							(placement strength, lift latency, sensor rate), with raw sensor windows for the odd
							ones. Switch on for a study, then off again. Results: /admin/magnet-telemetry
						</div>
					</div>
					<Switch
						on={!!(config as any).magnet_telemetry_enabled}
						disabled={saving === 'magnet_telemetry_enabled'}
						ariaLabel="Magnet Timer Telemetry"
						onChange={() => handleToggle('magnet_telemetry_enabled', !!(config as any).magnet_telemetry_enabled)}
					/>
				</div>
				<div className={b('row')}>
					<div className={b('row-text')}>
						<div className={b('row-label')}>Manual Backfill</div>
						<div className={b('row-desc')}>
							Fetches from WCA API and fills users with linked WCA account but missing wca_user_id / wca_id, then fetches WCA records for users that have none yet.
							Trigger now instead of waiting for cron.
						</div>
					</div>
					<button
						className={b('action-btn')}
						disabled={backfillLoading}
						onClick={async () => {
							setBackfillLoading(true);
							setBackfillResult(null);
							try {
								const res = await gqlMutate(BACKFILL_WCA_IDS);
								const r = res?.data?.backfillWcaIds;
								if (r) {
									const parts = [`${r.filled + r.noWcaId}/${r.total} islendi`];
									if (r.filled > 0) parts.push(`${r.filled} WCA ID dolduruldu`);
									if (r.noWcaId > 0) parts.push(`${r.noWcaId} newcomer (ID yok, user_id kaydedildi)`);
									if (r.tokenFailed > 0) parts.push(`${r.tokenFailed} token transient`);
									if (r.revoked > 0) parts.push(`${r.revoked} revoked (isaretlendi)`);
									if (r.rateLimited > 0) parts.push(`${r.rateLimited} rate-limit`);
									if (r.error > 0) parts.push(`${r.error} hata`);
									parts.push(`Records: ${r.recordsFilled}/${r.recordsTotal} fetched`);
									if (r.recordsError > 0) parts.push(`${r.recordsError} record errors`);
									setBackfillResult(parts.join(' | '));
								} else {
									setBackfillResult('Sonuc alinamadi');
								}
								refetchWcaStats();
							} catch (err) {
								setBackfillResult('Hata: ' + (err as any)?.message);
							} finally {
								setBackfillLoading(false);
							}
						}}
					>
						{backfillLoading ? 'Calisiyor...' : 'Calistir'}
					</button>
				</div>
				{backfillResult && (
					<div className={b('row')}>
						<div className={b('row-text')}>
							<div className={b('row-desc')}>{backfillResult}</div>
						</div>
					</div>
				)}
				<div className={b('row')}>
					<div className={b('row-text')}>
						<div className={b('row-label')}>Manual ZKT ID Backfill</div>
						<div className={b('row-desc')}>
							Asks the federation for the ZKT IDs of every linked account still missing one.
							Run right after a competition is published instead of waiting for the 03:15 cron.
						</div>
					</div>
					<button
						className={b('action-btn')}
						disabled={zktBackfillLoading}
						onClick={async () => {
							setZktBackfillLoading(true);
							setZktBackfillResult(null);
							try {
								const res = await gqlMutate(BACKFILL_ZKT_IDS);
								const r = res?.data?.backfillZktIds;
								if (r) {
									const parts = [`${r.total} eksik kayit tarandi`];
									if (r.filled > 0) parts.push(`${r.filled} ZKT ID dolduruldu`);
									if (r.stillNull > 0) parts.push(`${r.stillNull} hala ID'siz (henuz yarismamis)`);
									if (r.conflict > 0) parts.push(`${r.conflict} cakisma (ID baska hesapta)`);
									if (r.error > 0) parts.push(`${r.error} hata`);
									setZktBackfillResult(parts.join(' | '));
								} else {
									setZktBackfillResult('Sonuc alinamadi');
								}
								refetchWcaStats();
							} catch (err) {
								setZktBackfillResult('Hata: ' + (err as any)?.message);
							} finally {
								setZktBackfillLoading(false);
							}
						}}
					>
						{zktBackfillLoading ? 'Calisiyor...' : 'Calistir'}
					</button>
				</div>
				{zktBackfillResult && (
					<div className={b('row')}>
						<div className={b('row-text')}>
							<div className={b('row-desc')}>{zktBackfillResult}</div>
						</div>
					</div>
				)}
			</div>

			{/* Smart Cube Method Steps Reindex */}
			<div className={b('section')}>
				<div className={b('section-header')}>
					<Database size={20} weight="fill" />
					<h3>Smart Cube Step Data</h3>
				</div>
				<div className={b('row')}>
					<div className={b('row-text')}>
						<div className={b('row-label')}>Method Steps Reindex</div>
						<div className={b('row-desc')}>
							Tum is_smart_cube=true solve'lari isler. Step kaydi olanlari SILIP yeniden hesaplar
							(engine algoritmasi degistiginde eski turn_count'lari duzeltir), step kaydi olmayanlari
							olusturur (eski solve'lari doldurur). Yontem cozumun kendisinden tespit edilir; emin
							olunamazsa cozumun kayitli yontemi korunur (CFOP cozenlerde degisiklik olmaz, 31 Agustos
							sonrasi CFOP diye kaydedilmis Roux/ZZ cozumleri duzelir). smart_turns hic yoksa atlar (Pro
							olmayan kullanicilarda boyle saklaniyor); var ama okunamiyorsa is_smart_cube=false olarak
							downgrade eder. Arka planda calisir: sayfayi kapatsan da devam eder, ilerlemesi burada
							gorunur, ayni anda tek kopya calisabilir.
						</div>
					</div>
					<button
						className={b('action-btn')}
						disabled={reindexLoading || reindexRunning}
						onClick={async () => {
							if (!window.confirm('Bu islem tum is_smart_cube=true solve\'larin step kayitlarini SILIP yeniden olusturur. Arka planda calisir. Devam?')) {
								return;
							}
							setReindexLoading(true);
							setReindexResult(null);
							try {
								// Returns at once: the job runs on the server and is polled above.
								// If one is already running, this returns that run instead.
								const res = await gqlMutate(REINDEX_METHOD_STEPS);
								const r = res?.data?.reindexSmartCubeMethodSteps;
								if (r) {
									setReindexResult(describeReindex(r));
									setReindexPolling(Boolean(r.running));
								} else {
									setReindexResult('Sonuc alinamadi');
								}
							} catch (err) {
								setReindexResult('Hata: ' + (err as any)?.message);
							} finally {
								setReindexLoading(false);
							}
						}}
					>
						{reindexLoading || reindexRunning ? 'Calisiyor...' : 'Calistir'}
					</button>
				</div>
				{reindexResult && (
					<div className={b('row')}>
						<div className={b('row-text')}>
							<div className={b('row-desc')}>{reindexResult}</div>
						</div>
					</div>
				)}
			</div>

			{/* OLL/PLL Case Keys Reindex */}
			<div className={b('section')}>
				<div className={b('section-header')}>
					<Database size={20} weight="fill" />
					<h3>OLL/PLL Case Recognition Reindex</h3>
				</div>
				<div className={b('row')}>
					<div className={b('row-text')}>
						<div className={b('row-label')}>OLL/PLL Case Keys Backfill</div>
						<div className={b('row-desc')}>
							Re-identifies smart cube solves with NULL case_key using new identification algorithm (cstimer-based pattern matching). DOES NOT DELETE step records — only fills missing OLL/PLL case_keys. Much faster than Method Steps Reindex.
						</div>
					</div>
					<button
						className={b('action-btn')}
						disabled={reindexLLLoading}
						onClick={async () => {
							setReindexLLLoading(true);
							setReindexLLResult(null);
							try {
								const res = await gqlMutate(REINDEX_LL_CASE_KEYS);
								const r = res?.data?.reindexLLCaseKeys;
								if (r) {
									const parts = [`${r.scanned}/${r.total} solve tarandi`];
									if (r.ollUpdated > 0) parts.push(`${r.ollUpdated} OLL guncellendi`);
									if (r.pllUpdated > 0) parts.push(`${r.pllUpdated} PLL guncellendi`);
									if (r.failed > 0) parts.push(`${r.failed} hata`);
									setReindexLLResult(parts.join(' | '));
								} else {
									setReindexLLResult('Sonuc alinamadi');
								}
							} catch (err) {
								setReindexLLResult('Error: ' + (err as any)?.message);
							} finally {
								setReindexLLLoading(false);
							}
						}}
					>
						{reindexLLLoading ? 'Running...' : 'Run'}
					</button>
				</div>
				{reindexLLResult && (
					<div className={b('row')}>
						<div className={b('row-text')}>
							<div className={b('row-desc')}>{reindexLLResult}</div>
						</div>
					</div>
				)}
			</div>

			{/* WCA Notification Test */}
			<div className={b('section')}>
				<div className={b('section-header')}>
					<Database size={20} weight="fill" />
					<h3>WCA Notification Test</h3>
				</div>
				<div className={b('row')}>
					<div className={b('row-text')}>
						<div className={b('row-label')}>Send Test Push</div>
						<div className={b('row-desc')}>
							Sends sample result and round notifications to a user with this WCA ID (fake data, no real competition needed).
						</div>
					</div>
					<div className={b('test-push-controls')}>
						<input
							className={b('test-push-input')}
							value={wcaIdInput}
							onChange={(e) => setWcaIdInput(e.target.value.toUpperCase())}
							placeholder="WCA ID"
							maxLength={10}
						/>
						<button
							className={b('action-btn')}
							disabled={testPushLoading || !wcaIdInput.trim()}
							onClick={async () => {
								setTestPushLoading(true);
								setTestPushResult(null);
								try {
									await gqlMutate(TEST_WCA_NOTIFICATION, {wcaId: wcaIdInput.trim()});
									setTestPushResult('Notifications sent.');
								} catch (err) {
									setTestPushResult('Hata: ' + (err as any)?.message);
								} finally {
									setTestPushLoading(false);
								}
							}}
						>
							{testPushLoading ? 'Sending...' : 'Send'}
						</button>
					</div>
				</div>
				{testPushResult && (
					<div className={b('row')}>
						<div className={b('row-text')}>
							<div className={b('row-desc')}>{testPushResult}</div>
						</div>
					</div>
				)}
				<div className={b('row')}>
					<div className={b('row-text')}>
						<div className={b('row-label')}>My Registered Tokens</div>
						<div className={b('row-desc')}>
							Which platforms have a push token in DB? No iOS → register() failed.
						</div>
					</div>
					<button
						className={b('action-btn')}
						disabled={tokenCheckLoading}
						onClick={async () => {
							setTokenCheckLoading(true);
							setTokenCheckResult(null);
							try {
								const res = await gqlQueryTyped(MY_PUSH_TOKENS, {}, {fetchPolicy: 'no-cache'});
								const tokens: {platform: string}[] = res?.data?.adminMyPushTokens ?? [];
								if (tokens.length === 0) {
									setTokenCheckResult('No tokens — register() never ran.');
								} else {
									setTokenCheckResult(tokens.map((t) => t.platform).join(', '));
								}
							} catch (err) {
								setTokenCheckResult('Hata: ' + (err as any)?.message);
							} finally {
								setTokenCheckLoading(false);
							}
						}}
					>
						{tokenCheckLoading ? 'Checking...' : 'Check'}
					</button>
				</div>
				{tokenCheckResult && (
					<div className={b('row')}>
						<div className={b('row-text')}>
							<div className={b('row-desc')}>{tokenCheckResult}</div>
						</div>
					</div>
				)}
			</div>

			<div className={b('footer')}>
				Last updated: {formatTime(config.updated_at)}
			</div>
		</div>
	);
}
