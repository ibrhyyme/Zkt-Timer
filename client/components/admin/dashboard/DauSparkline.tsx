import React from 'react';
import {useTranslation} from 'react-i18next';
import {summarizeSeries} from './dashboard_delta';

export interface DailyCount {
	day: string;
	count: number;
}

interface Props {
	/** Members per day. */
	series: DailyCount[];
	/** Anonymous devices per day, the same days. The main line is members plus these. */
	anonSeries: DailyCount[];
}

// Drawing units; the SVG stretches to the card width, the stroke keeps 2px.
const W = 300;
const H = 64;
const PAD_Y = 4;

function dayLabel(day: string, locale: string): string {
	const [y, m, d] = day.split('-').map(Number);
	try {
		return new Intl.DateTimeFormat(locale, {day: 'numeric', month: 'short', weekday: 'short', timeZone: 'UTC'}).format(
			new Date(Date.UTC(y, m - 1, d))
		);
	} catch {
		return day;
	}
}

// Thirty days of daily users: the total as the line, members as a quieter line under it.
// Static: it draws once per load, and the hover point only moves while the pointer or
// the arrow keys move it.
export default function DauSparkline({series, anonSeries}: Props) {
	const {t, i18n} = useTranslation();
	const [active, setActive] = React.useState<number | null>(null);
	const plotRef = React.useRef<HTMLDivElement>(null);

	const anonOf = (i: number) => anonSeries[i]?.count ?? 0;
	const counts = series.map((d, i) => d.count + anonOf(i));
	const {max, average} = summarizeSeries(counts);
	const top = Math.max(max, 1);
	const last = series.length - 1;

	const x = (i: number) => (last > 0 ? (i / last) * W : W / 2);
	const y = (v: number) => H - PAD_Y - (v / top) * (H - PAD_Y * 2);
	const line = (values: number[]) => values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
	const path = line(counts);
	const membersPath = line(series.map((d) => d.count));

	function indexAt(clientX: number): number {
		const rect = plotRef.current?.getBoundingClientRect();
		if (!rect || rect.width === 0 || last <= 0) return last;
		const ratio = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
		return Math.round(ratio * last);
	}

	function onKeyDown(e: React.KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		const from = active ?? last;
		setActive(Math.min(Math.max(from + (e.key === 'ArrowLeft' ? -1 : 1), 0), last));
	}

	if (series.length === 0) return null;

	const shown = active ?? last;
	const point = series[shown];
	const pointStyle = {left: `${(x(shown) / W) * 100}%`, top: `${(y(counts[shown]) / H) * 100}%`};

	return (
		<div className="zt-admin-dashboard__spark">
			<div className="zt-admin-dashboard__spark-head">
				<span className="zt-admin-dashboard__spark-title">{t('admin_dashboard.dau_30_days')}</span>
				<span className="zt-admin-dashboard__spark-stats">
					{t('admin_dashboard.spark_peak', {n: max})} · {t('admin_dashboard.spark_average', {n: average})}
				</span>
			</div>
			<div
				ref={plotRef}
				className="zt-admin-dashboard__spark-plot"
				tabIndex={0}
				role="img"
				aria-label={t('admin_dashboard.spark_aria', {peak: max, average})}
				onPointerMove={(e) => setActive(indexAt(e.clientX))}
				onPointerLeave={() => setActive(null)}
				onBlur={() => setActive(null)}
				onKeyDown={onKeyDown}
			>
				<svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
					<line className="zt-admin-dashboard__spark-base" x1={0} x2={W} y1={H - PAD_Y} y2={H - PAD_Y} />
					<path className="zt-admin-dashboard__spark-line zt-admin-dashboard__spark-line--members" d={membersPath} />
					<path className="zt-admin-dashboard__spark-line" d={path} />
				</svg>
				{active !== null && <span className="zt-admin-dashboard__spark-guide" style={{left: pointStyle.left}} />}
				<span className="zt-admin-dashboard__spark-dot" style={pointStyle} />
				{active !== null && (
					<span
						className={`zt-admin-dashboard__spark-tip${shown > last / 2 ? ' zt-admin-dashboard__spark-tip--left' : ''}`}
						style={{left: pointStyle.left}}
					>
						<span className="zt-admin-dashboard__spark-tip-day">{dayLabel(point.day, i18n.language)}</span>
						<span className="zt-admin-dashboard__spark-tip-value">{t('admin_dashboard.spark_users', {n: counts[shown]})}</span>
						<span className="zt-admin-dashboard__spark-tip-day">
							{t('admin_dashboard.visitors_split', {members: point.count, anon: anonOf(shown)})}
						</span>
					</span>
				)}
			</div>
			<div className="zt-admin-dashboard__spark-axis" aria-hidden="true">
				<span>{dayLabel(series[0].day, i18n.language)}</span>
				<span className="zt-admin-dashboard__spark-legend">
					<span className="zt-admin-dashboard__spark-key">{t('admin_dashboard.spark_legend_total')}</span>
					<span className="zt-admin-dashboard__spark-key zt-admin-dashboard__spark-key--members">
						{t('admin_dashboard.spark_legend_members')}
					</span>
				</span>
				<span>{t('admin_dashboard.today')}</span>
			</div>
			{/* The same numbers as a table, for a screen reader. */}
			<table className="sr-only">
				<caption>{t('admin_dashboard.dau_30_days')}</caption>
				<tbody>
					{series.map((d, i) => (
						<tr key={d.day}>
							<th scope="row">{d.day}</th>
							<td>{t('admin_dashboard.visitors_split', {members: d.count, anon: anonOf(i)})}</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
