import React, {useState, useEffect} from 'react';
import {useTranslation} from 'react-i18next';
import {useQuery} from '@apollo/client';
import {gqlMutateTyped, gqlQueryTyped} from '../../api';
import {toastError} from '../../../util/toast';
import {getDateFromNow} from '../../../util/dates';
import {UpdateSiteConfigDocument, SiteConfigDocument, AdminWelcomeStatsDocument, AdminSolveVideoCountsDocument} from '../../../@types/generated/graphql';
import {setSiteConfigCache, SiteConfigData} from '../../../util/hooks/useSiteConfig';
import Switch from '../../common/switch/Switch';
import {setAdPreview, useAdPreview} from '../../layout/guest_ad/ad_preview';
import FeatureAccessControl from './FeatureAccessControl';
import block from '../../../styles/bem';
import './SiteConfigPanel.scss';

const b = block('site-config-panel');

/** How many got the welcome message and answered it. The answers are on the Analytics page. */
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
		</div>
	);
}

/** Solve videos shared and saved, as plain totals: nothing about who or what. */
function SolveVideoStats() {
	const {t} = useTranslation();
	const {data} = useQuery(AdminSolveVideoCountsDocument, {fetchPolicy: 'no-cache'});
	const counts = data?.adminSolveVideoCounts;
	if (!counts) return null;

	return (
		<div className={b('welcome-stats')}>
			<div className={b('row-desc')}>
				{t('site_config.solve_video_stats_summary', {shared: counts.shared, saved: counts.saved})}
			</div>
		</div>
	);
}

/** The ad's places with sample boxes in them, on the admin's own screen. */
function GuestAdPreview() {
	const {t} = useTranslation();
	const on = useAdPreview();
	const label = t('site_config.guest_ads_preview');

	return (
		<div className={b('row')}>
			<div className={b('row-text')}>
				<div className={b('row-label')}>{label}</div>
				<div className={b('row-desc')}>{t('site_config.guest_ads_preview_desc')}</div>
			</div>
			<Switch on={on} ariaLabel={label} onChange={() => setAdPreview(!on)} />
		</div>
	);
}

type FeatureKey =
	| 'maintenance_mode'
	| 'trainer_enabled'
	| 'community_enabled'
	| 'leaderboards_enabled'
	| 'rooms_enabled'
	| 'battle_enabled'
	| 'messaging_enabled'
	| 'presence_enabled'
	| 'pro_enabled'
	| 'wca_backfill_enabled'
	| 'zkt_backfill_enabled'
	| 'smart_telemetry_enabled'
	| 'magnet_telemetry_enabled'
	| 'online_battle_enabled'
	| 'welcome_message_enabled'
	| 'social_login_enabled'
	| 'solve_video_enabled'
	| 'guest_ads_enabled';

/** Pages and features that can be switched off for everyone but admins. Label and
 *  description are `site_config.<key>` and `site_config.<key>_desc`. */
const PAGE_TOGGLES: FeatureKey[] = [
	'trainer_enabled',
	'community_enabled',
	'rooms_enabled',
	'battle_enabled',
	'messaging_enabled',
	'presence_enabled',
	'welcome_message_enabled',
	'leaderboards_enabled',
	'online_battle_enabled',
	'pro_enabled',
	'social_login_enabled',
	'solve_video_enabled',
	'guest_ads_enabled',
];

/** Background jobs and field studies: on/off only, no access list. The two backfill
 *  crons default to on (a missing value reads as on); the studies default to off. */
const JOB_TOGGLES: {key: FeatureKey; defaultOn: boolean}[] = [
	{key: 'wca_backfill_enabled', defaultOn: true},
	{key: 'zkt_backfill_enabled', defaultOn: true},
	{key: 'smart_telemetry_enabled', defaultOn: false},
	{key: 'magnet_telemetry_enabled', defaultOn: false},
];

export default function SiteConfigPanel() {
	const {t} = useTranslation();
	const [config, setConfig] = useState<SiteConfigData | null>(null);
	const [saving, setSaving] = useState<FeatureKey | null>(null);
	const [error, setError] = useState<string | null>(null);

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
		return <div className={b('state', {error: true})}>{t('site_config.load_error', {message: error})}</div>;
	}

	if (!config) {
		return <div className={b('state')}>{t('site_config.loading')}</div>;
	}

	function readFlag(key: FeatureKey, defaultOn = false): boolean {
		const value = (config as any)[key];
		return defaultOn ? value !== false : !!value;
	}

	async function handleToggle(key: FeatureKey, currentValue: boolean) {
		const newValue = !currentValue;

		if (key === 'maintenance_mode' && newValue && !window.confirm(t('site_config.maintenance_confirm'))) {
			return;
		}
		// Turning Online Battle on is the public launch (menu entry, /ranks indexed, sitemap).
		if (key === 'online_battle_enabled' && newValue && !window.confirm(t('site_config.online_battle_enable_confirm'))) {
			return;
		}

		// Optimistic local update: the switch moves at once.
		setConfig({...config, [key]: newValue} as SiteConfigData);
		setSaving(key);
		try {
			const res = await gqlMutateTyped(UpdateSiteConfigDocument, {input: {[key]: newValue}});
			const updated = res?.data?.updateSiteConfig;
			if (updated) {
				setSiteConfigCache(updated as SiteConfigData);
				setConfig(updated as SiteConfigData);
			}
		} catch (err) {
			setConfig({...config, [key]: currentValue} as SiteConfigData);
			toastError((err as any)?.message ?? 'Error');
		} finally {
			setSaving(null);
		}
	}

	function renderRow(key: FeatureKey, value: boolean, danger = false) {
		const label = t(`site_config.${key}`);
		return (
			<div className={b('row')}>
				<div className={b('row-text')}>
					<div className={b('row-label')}>{label}</div>
					<div className={b('row-desc')}>{t(`site_config.${key}_desc`)}</div>
				</div>
				<Switch
					on={value}
					danger={danger}
					disabled={saving === key}
					ariaLabel={label}
					onChange={() => handleToggle(key, value)}
				/>
			</div>
		);
	}

	return (
		<div className={b()}>
			<p className={b('hint')}>{t('site_config.panel_hint')}</p>

			<section className={b('section', {danger: config.maintenance_mode})}>
				<h3 className={b('section-title')}>{t('site_config.maintenance_title')}</h3>
				{renderRow('maintenance_mode', config.maintenance_mode, true)}
			</section>

			<section className={b('section')}>
				<h3 className={b('section-title')}>{t('site_config.pages_title')}</h3>
				{PAGE_TOGGLES.map((key) => {
					const value = readFlag(key);
					const override = config.featureOverrides?.find((o: any) => o.feature === key) ?? null;
					return (
						<div key={key} className={b('feature-block')}>
							{renderRow(key, value)}
							{/* Not a page, so it has no access list; its answers sit here instead.
							    Sign-in buttons face visitors with no account, so no access list either.
							    The solve video goes from admins straight to everyone: its totals instead.
							    The ad is for visitors with no account: a preview for the admin instead. */}
							{key === 'welcome_message_enabled' ? (
								<WelcomeStats />
							) : key === 'solve_video_enabled' ? (
								<SolveVideoStats />
							) : key === 'guest_ads_enabled' ? (
								<GuestAdPreview />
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
			</section>

			<section className={b('section')}>
				<h3 className={b('section-title')}>{t('site_config.jobs_title')}</h3>
				{JOB_TOGGLES.map(({key, defaultOn}) => (
					<React.Fragment key={key}>{renderRow(key, readFlag(key, defaultOn))}</React.Fragment>
				))}
			</section>

			<div className={b('footer')}>{t('site_config.last_updated', {when: getDateFromNow(config.updated_at)})}</div>
		</div>
	);
}
