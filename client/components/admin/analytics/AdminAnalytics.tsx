import React from 'react';
import {gql} from '@apollo/client';
import {useTranslation} from 'react-i18next';
import {gqlQuery, gqlQueryTyped} from '../../api';
import {AdminWelcomeStatsDocument} from '../../../@types/generated/graphql';
import ChoiceGroup from '../../common/choice_group/ChoiceGroup';
import Button from '../../common/button/Button';
import {ArrowClockwise} from 'phosphor-react';
import {retentionShade, featureRows, shareOf, FeatureRow, FeaturePeriod} from './analytics_view';
import './AdminAnalytics.scss';

interface RetentionCell {
	offset: number;
	active: number | null;
	rate: number | null;
}

interface RetentionRow {
	week: string;
	size: number;
	cells: RetentionCell[];
}

interface Analytics {
	retention: RetentionRow[];
	features: FeatureRow[];
	devices: {kind: string; count: number}[];
	visitors: VisitorStats[];
}

interface VisitorStats {
	days: number;
	devices: number;
	solved_1: number;
	solved_5: number;
	solved_20: number;
	returned: number;
	opened_signup: number;
	joined: number;
	pages: {category: string; count: number}[];
}

interface WelcomeStats {
	sent: number;
	answered: number;
	sources: {source: string; count: number}[];
}

const ANALYTICS_QUERY = gql`
	query AdminAnalytics {
		adminAnalytics {
			retention {
				week
				size
				cells {
					offset
					active
					rate
				}
			}
			features {
				category
				minutes_7
				members_7
				minutes_30
				members_30
			}
			devices {
				kind
				count
			}
			visitors {
				days
				devices
				solved_1
				solved_5
				solved_20
				returned
				opened_signup
				joined
				pages {
					category
					count
				}
			}
		}
	}
`;

const OFFSETS = [1, 2, 4, 8];

function useFormat() {
	const {i18n} = useTranslation();
	return React.useMemo(() => {
		let number: Intl.NumberFormat;
		let week: Intl.DateTimeFormat;
		try {
			number = new Intl.NumberFormat(i18n.language);
			week = new Intl.DateTimeFormat(i18n.language, {day: 'numeric', month: 'short', timeZone: 'UTC'});
		} catch {
			number = new Intl.NumberFormat();
			week = new Intl.DateTimeFormat(undefined, {day: 'numeric', month: 'short', timeZone: 'UTC'});
		}
		return {
			n: (v: number) => number.format(v),
			pct: (rate: number) => `${Math.round(rate * 100)}%`,
			week: (key: string) => {
				const [y, m, d] = key.split('-').map(Number);
				return week.format(new Date(Date.UTC(y, m - 1, d)));
			},
		};
	}, [i18n.language]);
}

interface MeterItem {
	key: string;
	label: string;
	value: number;
	/** The figure printed at the end of the row. */
	figure: string;
}

/** Named rows, each a bar against the largest value, its figure always printed. */
function MeterList({items, ariaLabel}: {items: MeterItem[]; ariaLabel: string}) {
	const max = Math.max(...items.map((i) => i.value), 1);
	return (
		<ul className="zt-admin-analytics__meters" aria-label={ariaLabel}>
			{items.map((item) => (
				<li key={item.key} className="zt-admin-analytics__meter">
					<span className="zt-admin-analytics__meter-name">{item.label}</span>
					<span className="zt-admin-analytics__meter-track" aria-hidden="true">
						<span className="zt-admin-analytics__meter-fill" style={{width: `${(item.value / max) * 100}%`}} />
					</span>
					<span className="zt-admin-analytics__meter-figure">{item.figure}</span>
				</li>
			))}
		</ul>
	);
}

function Retention({rows}: {rows: RetentionRow[]}) {
	const {t} = useTranslation();
	const f = useFormat();
	const maxRate = Math.max(0, ...rows.flatMap((r) => r.cells.map((c) => c.rate ?? 0)));

	return (
		<section className="zt-admin-analytics__block">
			<h2 className="zt-admin-analytics__block-title">{t('admin_analytics.retention_title')}</h2>
			<p className="zt-admin-analytics__note">{t('admin_analytics.retention_note')}</p>
			<div className="zt-admin-analytics__scroll">
				<table className="zt-admin-analytics__retention">
					<thead>
						<tr>
							<th scope="col">{t('admin_analytics.col_signup_week')}</th>
							<th scope="col" className="zt-admin-analytics__num">
								{t('admin_analytics.col_size')}
							</th>
							{OFFSETS.map((o) => (
								<th key={o} scope="col" className="zt-admin-analytics__num">
									{t('admin_analytics.col_week_after', {n: o})}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{[...rows].reverse().map((row) => (
							<tr key={row.week}>
								<th scope="row">{f.week(row.week)}</th>
								<td className="zt-admin-analytics__num">{f.n(row.size)}</td>
								{row.cells.map((cell) => {
									if (cell.active === null || cell.rate === null) {
										return (
											<td
												key={cell.offset}
												className="zt-admin-analytics__cell zt-admin-analytics__cell--open"
												aria-label={row.size > 0 ? t('admin_analytics.cell_open') : undefined}
											/>
										);
									}
									return (
										<td
											key={cell.offset}
											className="zt-admin-analytics__cell"
											style={{backgroundColor: retentionShade(cell.rate, maxRate)}}
											title={t('admin_analytics.cell_title', {active: cell.active, size: row.size})}
										>
											<span className="zt-admin-analytics__cell-rate">{f.pct(cell.rate)}</span>
											<span className="zt-admin-analytics__cell-count">{f.n(cell.active)}</span>
										</td>
									);
								})}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</section>
	);
}

function Features({rows}: {rows: FeatureRow[]}) {
	const {t} = useTranslation();
	const f = useFormat();
	const [period, setPeriod] = React.useState<FeaturePeriod>(7);
	const shown = featureRows(rows, period);

	return (
		<section className="zt-admin-analytics__block">
			<div className="zt-admin-analytics__block-head">
				<h2 className="zt-admin-analytics__block-title">{t('admin_analytics.features_title')}</h2>
				<ChoiceGroup<FeaturePeriod>
					label={t('admin_analytics.period')}
					value={period}
					onChange={setPeriod}
					options={[
						{value: 7, label: t('admin_analytics.last_days', {n: 7})},
						{value: 30, label: t('admin_analytics.last_days', {n: 30})},
					]}
				/>
			</div>
			<p className="zt-admin-analytics__note">{t('admin_analytics.features_note')}</p>
			{shown.length === 0 ? (
				<div className="zt-admin-analytics__empty">{t('admin_analytics.no_data')}</div>
			) : (
				<MeterList
					ariaLabel={t('admin_analytics.features_title')}
					items={shown.map((r) => ({
						key: r.category,
						label: t(`admin_analytics.categories.${r.category}`, {defaultValue: r.category}),
						value: r.minutes,
						figure: t('admin_analytics.minutes_members', {minutes: f.n(r.minutes), members: f.n(r.members)}),
					}))}
				/>
			)}
		</section>
	);
}

/** People without an account: how far they get, and which pages they open. */
function Visitors({stats}: {stats: VisitorStats[]}) {
	const {t} = useTranslation();
	const f = useFormat();
	const [period, setPeriod] = React.useState<FeaturePeriod>(7);
	const s = stats.find((row) => row.days === period);
	const row = (key: string, label: string, value: number) => ({
		key,
		label,
		value,
		figure: `${f.n(value)} · ${f.pct(shareOf(value, s.devices))}`,
	});

	return (
		<section className="zt-admin-analytics__block">
			<div className="zt-admin-analytics__block-head">
				<h2 className="zt-admin-analytics__block-title">{t('admin_analytics.visitors_title')}</h2>
				<ChoiceGroup<FeaturePeriod>
					label={t('admin_analytics.period')}
					value={period}
					onChange={setPeriod}
					options={[
						{value: 7, label: t('admin_analytics.last_days', {n: 7})},
						{value: 30, label: t('admin_analytics.last_days', {n: 30})},
					]}
				/>
			</div>
			<p className="zt-admin-analytics__note">{t('admin_analytics.visitors_note')}</p>
			{!s || s.devices === 0 ? (
				<div className="zt-admin-analytics__empty">{t('admin_analytics.no_data')}</div>
			) : (
				<>
					<MeterList
						ariaLabel={t('admin_analytics.visitors_title')}
						items={[
							row('devices', t('admin_analytics.visitors_devices'), s.devices),
							row('solved_1', t('admin_analytics.visitors_solved', {n: 1}), s.solved_1),
							row('solved_5', t('admin_analytics.visitors_solved', {n: 5}), s.solved_5),
							row('solved_20', t('admin_analytics.visitors_solved', {n: 20}), s.solved_20),
							row('returned', t('admin_analytics.visitors_returned'), s.returned),
							row('opened_signup', t('admin_analytics.visitors_signup'), s.opened_signup),
							row('joined', t('admin_analytics.visitors_joined'), s.joined),
						]}
					/>
					{s.pages.length > 0 && (
						<>
							<h3 className="zt-admin-analytics__sub-title">{t('admin_analytics.visitors_pages')}</h3>
							<MeterList
								ariaLabel={t('admin_analytics.visitors_pages')}
								items={s.pages.map((p) =>
									row(p.category, t(`admin_analytics.categories.${p.category}`, {defaultValue: p.category}), p.count)
								)}
							/>
						</>
					)}
				</>
			)}
		</section>
	);
}

function Devices({rows}: {rows: {kind: string; count: number}[]}) {
	const {t} = useTranslation();
	const f = useFormat();
	const total = rows.reduce((sum, r) => sum + r.count, 0);
	const unknown = rows.find((r) => r.kind === 'unknown')?.count ?? 0;

	return (
		<section className="zt-admin-analytics__block">
			<h2 className="zt-admin-analytics__block-title">{t('admin_analytics.devices_title')}</h2>
			<p className="zt-admin-analytics__note">
				{t('admin_analytics.devices_note', {total: f.n(total)})}
				{unknown > 0 && <> {t('admin_analytics.devices_unknown_note', {n: f.n(unknown)})}</>}
			</p>
			{total === 0 ? (
				<div className="zt-admin-analytics__empty">{t('admin_analytics.no_data')}</div>
			) : (
				<MeterList
					ariaLabel={t('admin_analytics.devices_title')}
					items={rows.map((r) => ({
						key: r.kind,
						label: t(`admin_analytics.device_${r.kind}`),
						value: r.count,
						figure: `${f.n(r.count)} · ${f.pct(shareOf(r.count, total))}`,
					}))}
				/>
			)}
		</section>
	);
}

function Sources({stats}: {stats: WelcomeStats}) {
	const {t} = useTranslation();
	const f = useFormat();

	return (
		<section className="zt-admin-analytics__block">
			<h2 className="zt-admin-analytics__block-title">{t('admin_analytics.sources_title')}</h2>
			<p className="zt-admin-analytics__note">
				{t('site_config.welcome_stats_summary', {sent: stats.sent, answered: stats.answered})}
			</p>
			{stats.sources.length === 0 ? (
				<div className="zt-admin-analytics__empty">{t('admin_analytics.no_data')}</div>
			) : (
				<MeterList
					ariaLabel={t('admin_analytics.sources_title')}
					items={stats.sources.map((s) => ({
						key: s.source,
						label: t(`welcome_message.sources.${s.source}`, {defaultValue: s.source}),
						value: s.count,
						figure: `${f.n(s.count)} · ${f.pct(shareOf(s.count, stats.answered))}`,
					}))}
				/>
			)}
		</section>
	);
}

// Loaded once when the page opens; nothing polls (owner's battery rule).
export default function AdminAnalytics() {
	const {t} = useTranslation();
	const [analytics, setAnalytics] = React.useState<Analytics | null>(null);
	const [welcome, setWelcome] = React.useState<WelcomeStats | null>(null);
	const [failed, setFailed] = React.useState(false);
	const [attempt, setAttempt] = React.useState(0);

	React.useEffect(() => {
		let cancelled = false;
		setFailed(false);
		Promise.all([
			gqlQuery<{adminAnalytics: Analytics}>(ANALYTICS_QUERY, {}, 'no-cache'),
			gqlQueryTyped(AdminWelcomeStatsDocument, {}, {fetchPolicy: 'no-cache'}),
		])
			.then(([a, w]) => {
				if (cancelled) return;
				setAnalytics(a.data.adminAnalytics);
				// Generated types mark every field optional; the schema returns all three.
				setWelcome(w.data.adminWelcomeStats as WelcomeStats);
			})
			.catch(() => {
				if (!cancelled) setFailed(true);
			});
		return () => {
			cancelled = true;
		};
	}, [attempt]);

	return (
		<div className="zt-admin-analytics">
			<h1 className="zt-admin-analytics__title">{t('admin_analytics.title')}</h1>
			<p className="zt-admin-analytics__note">{t('admin_analytics.scope_note')}</p>

			{failed && (
				<div className="zt-admin-analytics__empty">
					<p>{t('admin_dashboard.load_failed')}</p>
					<Button
						text={t('admin_dashboard.refresh')}
						icon={<ArrowClockwise weight="bold" />}
						small
						onClick={() => setAttempt((n) => n + 1)}
					/>
				</div>
			)}

			{!failed && (!analytics || !welcome) && <div className="zt-admin-analytics__empty">{t('admin_dashboard.loading')}</div>}

			{analytics && welcome && (
				<>
					<Retention rows={analytics.retention} />
					<Features rows={analytics.features} />
					<Visitors stats={analytics.visitors} />
					<div className="zt-admin-analytics__pair">
						<Devices rows={analytics.devices} />
						<Sources stats={welcome} />
					</div>
				</>
			)}
		</div>
	);
}
