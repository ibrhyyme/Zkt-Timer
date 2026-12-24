import React, {useCallback, useEffect, useMemo, useState} from 'react';
import SelectMenu from '../../common/select_menu/SelectMenu';
import {useDispatch} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {useHistory} from 'react-router-dom';
import {CaretLeft, Trash, Plus, Bell, Crown, Info} from 'phosphor-react';
import {WCA_EVENT_IDS, WCA_CONTINENTS, WCA_COUNTRIES, COUNTRY_TO_CONTINENT} from '../../../../shared/wca_geo';
import {Consts} from '../../../../shared/consts';
import {useMe} from '../../../util/hooks/useMe';
import {isPro} from '../../../lib/pro';
import {openProOnlyModal} from '../../common/pro_only/openProOnlyModal';
import {toastError, toastSuccess} from '../../../util/toast';
import {countryName} from '../../../util/country-name';
import {continentKey} from './competition-region';
import {b, I18N_LOCALE_MAP, EventIcon, getEventShortName, countryFlag} from './shared';
import {
	RecordWatchEntry,
	fetchRecordWatches,
	saveRecordWatch,
	setRecordWatchEnabled,
	deleteRecordWatch,
	sendTestRecordNotification,
} from './recordWatchApi';
import RecentRecordsFeed from './RecentRecordsFeed';
import Switch from '../../common/switch/Switch';

type Scope = 'WR' | 'CR' | 'NR';
type Tab = 'recent' | 'watches';

/**
 * Country used to preselect a national-record watch. WCA first, then the ZKT
 * link — a member who only connected ZKT used to get an empty country here, so
 * the "NR" scope opened with nothing chosen and looked broken to them.
 */
function useMyWcaCountry(): string {
	const me = useMe();
	return useMemo(() => {
		const wca = me?.integrations?.find((i: any) => i.service_name === 'wca');
		const zkt = me?.integrations?.find((i: any) => i.service_name === 'zkt');
		return (wca?.wca_country_iso2 || zkt?.zkt_country_iso2 || '').toUpperCase();
	}, [me]);
}

export default function RecordRadar() {
	const {t, i18n} = useTranslation();
	const dispatch = useDispatch();
	const history = useHistory();
	const me = useMe();
	const myCountry = useMyWcaCountry();

	const [tab, setTab] = useState<Tab>('recent');
	const [watches, setWatches] = useState<RecordWatchEntry[] | null>(null);
	// The list could not be loaded; "no notifications yet" would be a false answer.
	const [watchesFailed, setWatchesFailed] = useState(false);
	const [saving, setSaving] = useState(false);

	// New-watch builder state
	const [events, setEvents] = useState<Set<string>>(new Set());
	const [scope, setScope] = useState<Scope>('WR');
	const [region, setRegion] = useState<string>('');

	const loadWatches = useCallback(() => {
		setWatchesFailed(false);
		return fetchRecordWatches()
			.then(setWatches)
			.catch(() => setWatchesFailed(true));
	}, []);

	useEffect(() => {
		if (me?.id) loadWatches();
		else setWatches([]);
	}, [me?.id, loadWatches]);

	const locale = I18N_LOCALE_MAP[i18n.language] || i18n.language;
	const countryOptions = useMemo(
		() =>
			WCA_COUNTRIES.map((c) => ({value: c.iso2, label: countryName(c.iso2, locale)})).sort((x, y) =>
				x.label.localeCompare(y.label, locale)
			),
		[locale]
	);

	// When scope changes, seed a sensible default region.
	function onScopeChange(next: Scope) {
		setScope(next);
		if (next === 'WR') {
			setRegion('');
		} else if (next === 'NR') {
			setRegion(myCountry && COUNTRY_TO_CONTINENT[myCountry] ? myCountry : '');
		} else if (next === 'CR') {
			const myContinent = myCountry ? COUNTRY_TO_CONTINENT[myCountry] : '';
			setRegion(myContinent || WCA_CONTINENTS[0].id);
		}
	}

	function toggleEvent(code: string) {
		setEvents((prev) => {
			const next = new Set(prev);
			next.has(code) ? next.delete(code) : next.add(code);
			return next;
		});
	}

	async function handleSave() {
		if (saving) return;

		if (!me) {
			toastError(t('my_schedule.radar_login_required'));
			return;
		}
		// Free user → Pro upsell
		if (!isPro(me)) {
			openProOnlyModal(dispatch, t, 'record_alerts');
			return;
		}
		if (events.size === 0) {
			toastError(t('my_schedule.radar_no_events'));
			return;
		}
		if ((scope === 'CR' || scope === 'NR') && !region) {
			toastError(t('my_schedule.radar_no_region'));
			return;
		}
		if ((watches?.length || 0) >= Consts.MAX_RECORD_WATCHES) {
			toastError(t('my_schedule.radar_limit_reached', {max: Consts.MAX_RECORD_WATCHES}));
			return;
		}

		setSaving(true);
		try {
			const created = await saveRecordWatch({
				events: Array.from(events),
				scope,
				region: scope === 'WR' ? undefined : region,
			});
			if (watches) setWatches([...watches, created]);
			else loadWatches();
			setEvents(new Set());
			setScope('WR');
			setRegion('');
			toastSuccess(t('my_schedule.radar_saved'));
		} catch (err: any) {
			toastError(err?.message || t('my_schedule.radar_save_error'));
		} finally {
			setSaving(false);
		}
	}

	async function handleSendTest(source: 'WCA' | 'ZKT') {
		try {
			await sendTestRecordNotification(i18n.language, source);
			toastSuccess(t('my_schedule.radar_test_sent'));
		} catch (err: any) {
			toastError(err?.message || t('my_schedule.radar_save_error'));
		}
	}

	async function handleToggle(w: RecordWatchEntry) {
		const nextEnabled = !w.enabled;
		setWatches((prev) => prev?.map((x) => (x.id === w.id ? {...x, enabled: nextEnabled} : x)) || null);
		try {
			await setRecordWatchEnabled(w.id, nextEnabled);
		} catch {
			// revert on failure
			setWatches((prev) => prev?.map((x) => (x.id === w.id ? {...x, enabled: w.enabled} : x)) || null);
			toastError(t('my_schedule.radar_save_error'));
		}
	}

	async function handleDelete(w: RecordWatchEntry) {
		setWatches((prev) => prev?.filter((x) => x.id !== w.id) || null);
		try {
			await deleteRecordWatch(w.id);
		} catch {
			toastError(t('my_schedule.radar_save_error'));
			// reload authoritative state
			loadWatches();
		}
	}

	function scopeRegionLabel(w: RecordWatchEntry): React.ReactNode {
		if (w.scope === 'WR') return t('my_schedule.radar_scope_wr');
		if (w.scope === 'CR') {
			return `${t('my_schedule.radar_scope_cr')} · ${t(continentKey(w.region))}`;
		}
		// NR
		return (
			<>
				{t('my_schedule.radar_scope_nr')} · {countryFlag(w.region)} {countryName(w.region, locale)}
			</>
		);
	}

	const notPro = me && !isPro(me);

	return (
		<div className={b('content')}>
				<button className={b('back')} onClick={() => history.push('/competitions')}>
					<CaretLeft size={18} weight="bold" />
					{t('my_schedule.back_to_list')}
				</button>

				<h1 className={b('radar-title')}>
					<Bell size={22} weight="fill" style={{marginRight: 8, color: 'rgb(var(--primary-color))'}} />
					{t('my_schedule.radar_title')}
				</h1>

				<div className={b('radar-tabs')}>
					<button
						className={b('radar-tab', {active: tab === 'recent'})}
						onClick={() => setTab('recent')}
					>
						{t('my_schedule.tab_recent')}
					</button>
					<button
						className={b('radar-tab', {active: tab === 'watches'})}
						onClick={() => setTab('watches')}
					>
						{t('my_schedule.tab_watches')}
					</button>
				</div>

				{me?.admin && (
					<>
						{/* One button per authority: the wording and the deep link differ,
						    so previewing one says nothing about the other. */}
						<button className={b('radar-test-btn')} onClick={() => handleSendTest('WCA')}>
							<Bell size={14} weight="fill" />
							{t('my_schedule.radar_test_send')} (WCA)
						</button>
						<button className={b('radar-test-btn')} onClick={() => handleSendTest('ZKT')}>
							<Bell size={14} weight="fill" />
							{t('my_schedule.radar_test_send')} (ZKT)
						</button>
					</>
				)}

				{tab === 'recent' && <RecentRecordsFeed />}

				{tab === 'watches' && (
				<>
				<p className={b('radar-desc')}>{t('my_schedule.radar_desc')}</p>

				{notPro && (
					<button type="button" className={b('radar-pro-banner')} onClick={() => openProOnlyModal(dispatch, t, 'record_alerts')}>
						<Crown weight="fill" />
						{t('my_schedule.radar_pro_hint')}
					</button>
				)}

				{/* Builder */}
				<div className={b('radar-builder')}>
					<span className={b('radar-builder-label')}>{t('my_schedule.radar_select_events')}</span>
					<div className={b('event-filter-chips')}>
						{WCA_EVENT_IDS.map((code) => (
							<button
								key={code}
								className={b('event-chip', {active: events.has(code)})}
								onClick={() => toggleEvent(code)}
								title={getEventShortName(code)}
								aria-pressed={events.has(code)}
							>
								<EventIcon eventId={code} size={16} />
							</button>
						))}
					</div>

					<span className={b('radar-builder-label')}>{t('my_schedule.radar_select_scope')}</span>
					<div className={b('radar-scope-seg')}>
						{(['WR', 'CR', 'NR'] as Scope[]).map((s) => (
							<button
								key={s}
								className={b('radar-scope-btn', {active: scope === s})}
								onClick={() => onScopeChange(s)}
							>
								{t(`my_schedule.radar_scope_${s.toLowerCase()}`)}
							</button>
						))}
					</div>

					{scope === 'CR' && (
						<SelectMenu
							fullWidth
							value={region}
							onChange={setRegion}
							ariaLabel={t('my_schedule.radar_scope_cr')}
							options={WCA_CONTINENTS.map((c) => ({value: c.id, label: t(continentKey(c.id))}))}
						/>
					)}

					{scope === 'NR' && (
						<SelectMenu
							fullWidth
							value={region}
							onChange={setRegion}
							ariaLabel={t('my_schedule.radar_select_country')}
							options={[
								{value: '', label: t('my_schedule.radar_select_country')},
								...countryOptions,
							]}
						/>
					)}

					<button className={b('radar-save-btn')} onClick={handleSave} disabled={saving}>
						<Plus size={16} weight="bold" />
						{t('my_schedule.radar_add')}
					</button>
				</div>

				{/* Existing watches */}
				<h3 className={b('section-title')}>{t('my_schedule.radar_my_watches')}</h3>
				{watchesFailed ? (
					<div className={b('info-banner', {error: true})}>
						<Info size={18} />
						<div className={b('info-banner-body')}>
							<span>{t('my_schedule.radar_save_error')}</span>
							<button className={b('info-banner-retry')} onClick={loadWatches}>
								{t('my_schedule.retry')}
							</button>
						</div>
					</div>
				) : watches === null ? (
					<p className={b('my-competitions-empty')}>{t('my_schedule.loading')}</p>
				) : watches.length === 0 ? (
					<p className={b('empty')}>{t('my_schedule.radar_empty')}</p>
				) : (
					<div className={b('radar-list')}>
						{watches.map((w) => (
							<div key={w.id} className={b('radar-item', {disabled: !w.enabled})}>
								<div className={b('radar-item-main')}>
									<div className={b('radar-item-events')}>
										{w.events.map((ev) => (
											<EventIcon key={ev} eventId={ev} size={16} />
										))}
									</div>
									<span className={b('radar-item-scope')}>{scopeRegionLabel(w)}</span>
								</div>
								<div className={b('radar-item-actions')}>
									<Switch small on={w.enabled} ariaLabel={t('my_schedule.radar_my_watches')} onChange={() => handleToggle(w)} />
									<button
										className={b('radar-item-delete')}
										onClick={() => handleDelete(w)}
										aria-label={t('my_schedule.radar_delete')}
										title={t('my_schedule.radar_delete')}
									>
										<Trash size={16} />
									</button>
								</div>
							</div>
						))}
					</div>
				)}
				</>
				)}
			</div>
	);
}
