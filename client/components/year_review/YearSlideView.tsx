import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import block from '../../styles/bem';
import Button from '../common/button/Button';
import ScrambleVisual, { nxnSizeOfCubeType } from '../modules/scramble/ScrambleVisual';
import { STEP_NAME_MAP } from '../solve_info/util/consts';
import { renderScramblePicture } from '../../lib/pb_share/card_assets';
import { useCubePalette } from '../../util/cube_colors/useCubePalette';
import type { PuzzleSize } from '../timer/smart_cube/cube_view/render/cube_model';
import {
	allCompEvents,
	allComps,
	biggestDrop,
	busiestIndex,
	calendarLevels,
	medalTotals,
	progressLines,
	splitDuration,
	trimmedIndexes,
	YearReviewData,
	YearSlide,
} from '../../lib/year_review/slides';
import {
	dayLabel,
	formatCount,
	formatSolveTime,
	hourLabel,
	MEDAL_COLORS,
	monthName,
	shortDayLabel,
	weekdayName,
	yearEventName,
} from '../../lib/year_review/format';

const b = block('year');

interface Props {
	slide: YearSlide;
	review: YearReviewData;
	username: string;
	onStart: () => void;
	onShare: () => void;
	onReplay: () => void;
	onTimer: () => void;
}

const COUNT_MS = 900;
/** Rows a list card shows before "and N more". */
const LIST_ROWS = 6;

/** A number that counts up from zero once, when its card opens. Still under reduced motion. */
function useCountUp(target: number): number {
	const [value, setValue] = useState(target);
	useEffect(() => {
		if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || target <= 0) {
			setValue(target);
			return undefined;
		}
		let frame = 0;
		const start = performance.now();
		const tick = (now: number) => {
			const p = Math.min(1, (now - start) / COUNT_MS);
			setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
			if (p < 1) frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [target]);
	return value;
}

function BigCount({ value, unit }: { value: number; unit?: string }) {
	const { i18n } = useTranslation();
	const shown = useCountUp(value);
	return (
		<div className={b('big')}>
			<span className={b('big-number')}>{formatCount(i18n.language, shown)}</span>
			{unit && <span className={b('big-unit')}>{unit}</span>}
		</div>
	);
}

function Bars({ counts, labels, highlight }: { counts: number[]; labels: string[]; highlight: number | null }) {
	const max = Math.max(1, ...counts);
	return (
		<div className={b('bars')} aria-hidden="true">
			{counts.map((n, i) => (
				<div key={i} className={b('bar-col')}>
					<div className={b('bar-track')}>
						<div
							className={b('bar-fill', { top: i === highlight })}
							style={{ transform: `scaleY(${Math.max(n > 0 ? 0.03 : 0.01, n / max)})`, animationDelay: `${i * 30}ms` }}
						/>
					</div>
					<span className={b('bar-label')}>{labels[i]}</span>
				</div>
			))}
		</div>
	);
}

function Stat({ value, label, color }: { value: string; label: string; color?: string }) {
	return (
		<div className={b('stat')}>
			<span className={b('stat-value')}>
				{color && <span className={b('medal')} style={{ background: color }} />}
				{value}
			</span>
			<span className={b('stat-label')}>{label}</span>
		</div>
	);
}

const CHART_W = 300;
const CHART_H = 140;

/**
 * Lines over twelve (or any number of) slots, a gap where a slot has no value: the year's
 * monthly means and bests, or the rating after each match. Higher is slower for times.
 */
function LineChart({ series, labels }: { series: { values: (number | null)[]; strong?: boolean }[]; labels?: string[] }) {
	const all = series.flatMap((s) => s.values.filter((v): v is number => v != null));
	if (all.length < 2) return null;
	const min = Math.min(...all);
	const max = Math.max(...all);
	const span = max - min || 1;
	const slots = Math.max(...series.map((s) => s.values.length));
	const x = (i: number) => (slots <= 1 ? CHART_W / 2 : (i * CHART_W) / (slots - 1));
	const y = (v: number) => 8 + ((max - v) / span) * (CHART_H - 16);
	return (
		<div className={b('chart')} aria-hidden="true">
			<svg viewBox={`-6 0 ${CHART_W + 12} ${CHART_H}`} className={b('chart-svg')} preserveAspectRatio="none">
				{series.map((s, si) => {
					// A month without solves breaks the line instead of bridging it.
					const runs: number[][][] = [[]];
					s.values.forEach((v, i) => {
						if (v == null) runs.push([]);
						else runs[runs.length - 1].push([x(i), y(v)]);
					});
					const drawn = runs.filter((run) => run.length > 0);
					if (drawn.reduce((n, run) => n + run.length, 0) < 2) return null;
					return (
						<g key={si} className={b('chart-line', { strong: !!s.strong })}>
							{drawn.map((run, ri) => (
								// A lone month repeats its point: the round cap draws it as a dot.
								<polyline
									key={ri}
									points={(run.length > 1 ? run : [run[0], run[0]]).map((p) => p.join(',')).join(' ')}
									vectorEffect="non-scaling-stroke"
								/>
							))}
						</g>
					);
				})}
			</svg>
			{labels && (
				<div className={b('chart-labels')}>
					{labels.map((l, i) => (
						<span key={i}>{l}</span>
					))}
				</div>
			)}
		</div>
	);
}

/** The year as twelve rows of days, each shaded by how much was solved. */
function Calendar({ year, counts }: { year: number; counts: number[] }) {
	const { i18n } = useTranslation();
	const levels = calendarLevels(counts);
	let offset = 0;
	return (
		<div className={b('calendar')} aria-hidden="true">
			{Array.from({ length: 12 }, (_, m) => {
				const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
				const start = offset;
				offset += days;
				return (
					<div key={m} className={b('cal-row')}>
						<span className={b('cal-month')}>{monthName(i18n.language, m + 1, 'narrow')}</span>
						{Array.from({ length: 31 }, (__, d) => (
							<span key={d} className={b('cal-day', { [`l${levels[start + d] || 0}`]: d < days, none: d >= days })} />
						))}
					</div>
				);
			})}
		</div>
	);
}

/** Rows of name, bar and value: events by count, CFOP steps by time. */
function BarRows({ rows }: { rows: { key: string; name: string; value: number; label: string; detail?: string }[] }) {
	const max = Math.max(1e-9, ...rows.map((r) => r.value));
	return (
		<div className={b('rows')}>
			{rows.map((r, i) => (
				<div key={r.key} className={b('row-wrap')}>
					<div className={b('row')}>
						<span className={b('row-name')}>{r.name}</span>
						<span className={b('row-track')}>
							<span
								className={b('row-fill', { top: r.value === max })}
								style={{ transform: `scaleX(${r.value / max})`, animationDelay: `${i * 60}ms` }}
							/>
						</span>
						<span className={b('row-value')}>{r.label}</span>
					</div>
					{r.detail && <span className={b('row-detail')}>{r.detail}</span>}
				</div>
			))}
		</div>
	);
}

/** The scramble of the year's best as the flat net the share picture uses (other puzzles: their own view). */
function ScramblePicture({ cubeType, subset, scramble }: { cubeType: string; subset: string | null; scramble: string }) {
	const display = cubeType === 'wca' && subset ? subset : cubeType;
	const size = nxnSizeOfCubeType(display);
	const palette = useCubePalette();
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		if (!size) return undefined;
		let live = true;
		renderScramblePicture('2d', size as PuzzleSize, scramble, palette.nxn, palette.outline).then((canvas) => {
			if (live && canvas) setUrl(canvas.toDataURL('image/png'));
		});
		return () => {
			live = false;
		};
	}, [size, scramble, palette]);
	if (!size) {
		return (
			<div className={b('picture')}>
				<ScrambleVisual cubeType={display} scramble={scramble} still compact />
			</div>
		);
	}
	return <div className={b('picture')}>{url && <img src={url} alt="" />}</div>;
}

function stepName(step: string): string {
	return (STEP_NAME_MAP as Record<string, string>)[step] || step;
}

export default function YearSlideView({ slide, review, username, onStart, onShare, onReplay, onTimer }: Props) {
	const { t, i18n } = useTranslation();
	const lang = i18n.language;
	const year = review.year;
	const timer = review.timer;
	const top = timer?.events[0];
	const duration = (minutes: number) => {
		const { hours, minutes: rest } = splitDuration(minutes * 60);
		return hours > 0 ? t('year_review.duration_hm', { hours, minutes: rest }) : t('year_review.duration_m', { minutes: rest });
	};
	const pct = (part: number, whole: number) => `${formatCount(lang, Math.round((part / Math.max(1, whole)) * 1000) / 10)}%`;

	switch (slide) {
		case 'intro':
			return (
				<div className={b('slide', { intro: true })}>
					<span className={b('eyebrow')}>{t('year_review.brand', { year })}</span>
					<h1 className={b('title', { xl: true })}>{t('year_review.intro_title', { name: username, year })}</h1>
					<p className={b('text')}>{t('year_review.intro_text')}</p>
					<div className={b('cta')}>
						<Button large white text={t('year_review.intro_start')} onClick={onStart} />
					</div>
				</div>
			);

		case 'total': {
			const { hours, minutes } = splitDuration(timer.total_seconds);
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.total_eyebrow', { year })}</span>
					<BigCount value={timer.total_solves} unit={t('year_review.total_unit')} />
					<p className={b('text')}>{t('year_review.total_time', { hours, minutes })}</p>
					<div className={b('stats')}>
						<Stat value={formatCount(lang, timer.active_days)} label={t('year_review.total_stat_days')} />
						<Stat
							value={formatCount(lang, Math.round(timer.total_solves / Math.max(1, timer.active_days)))}
							label={t('year_review.total_stat_per_day')}
						/>
						<Stat value={pct(timer.dnf_count, timer.total_solves)} label={t('year_review.total_stat_dnf')} />
					</div>
					{timer.longest_session_solves >= 5 && (
						<p className={b('text', { muted: true })}>
							{t('year_review.total_session', {
								n: formatCount(lang, timer.longest_session_solves),
								time: duration(timer.longest_session_minutes),
							})}
						</p>
					)}
				</div>
			);
		}

		case 'calendar':
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.calendar_eyebrow', { year })}</span>
					<h2 className={b('title')}>{t('year_review.calendar_title', { days: timer.active_days })}</h2>
					<Calendar year={year} counts={timer.day_counts} />
					{timer.busiest_day && (
						<p className={b('text')}>
							{t('year_review.busiest_day', { date: dayLabel(lang, timer.busiest_day), n: timer.busiest_day_count })}
						</p>
					)}
					{timer.first_solve_day && (
						<p className={b('text', { muted: true })}>
							{t('year_review.calendar_first', { date: dayLabel(lang, timer.first_solve_day) })}
						</p>
					)}
				</div>
			);

		case 'events': {
			const events = timer.events.slice(0, 5);
			const detail = (e: (typeof events)[number]) =>
				[
					[t('year_review.events_single'), e.best_single],
					['Ao5', e.best_ao5],
					['Ao12', e.best_ao12],
					['Ao100', e.best_ao100],
					[t('year_review.events_mean'), e.mean],
				]
					.filter(([, v]) => v != null)
					.map(([label, v]) => `${label} ${formatSolveTime(v as number)}`)
					.join('  ·  ');
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.events_eyebrow')}</span>
					<h2 className={b('title')}>{t('year_review.events_title', { event: yearEventName(t, events[0].event) })}</h2>
					<BarRows
						rows={events.map((e) => ({
							key: e.event,
							name: yearEventName(t, e.event),
							value: e.count,
							label: formatCount(lang, e.count),
							detail: detail(e),
						}))}
					/>
				</div>
			);
		}

		case 'months': {
			const busiest = busiestIndex(timer.months);
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.months_eyebrow')}</span>
					<h2 className={b('title')}>{t('year_review.months_title', { month: monthName(lang, busiest + 1) })}</h2>
					<Bars
						counts={timer.months}
						labels={timer.months.map((_, i) => monthName(lang, i + 1, 'narrow'))}
						highlight={busiest}
					/>
					<p className={b('text')}>
						{t('year_review.months_text', { month: monthName(lang, busiest + 1), n: formatCount(lang, timer.months[busiest]) })}
					</p>
				</div>
			);
		}

		case 'clock': {
			const hour = busiestIndex(timer.hours);
			const weekday = busiestIndex(timer.weekdays);
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.clock_eyebrow')}</span>
					<h2 className={b('title')}>{t('year_review.clock_title', { hour: hourLabel(lang, hour) })}</h2>
					<Bars
						counts={timer.hours}
						labels={timer.hours.map((_, i) => (i % 6 === 0 ? String(i).padStart(2, '0') : ''))}
						highlight={hour}
					/>
					<p className={b('text')}>{t('year_review.clock_weekday', { weekday: weekdayName(lang, weekday) })}</p>
					{timer.longest_streak >= 2 && (
						<p className={b('text', { muted: true })}>{t('year_review.clock_streak', { n: timer.longest_streak })}</p>
					)}
				</div>
			);
		}

		case 'best': {
			const best = timer.best_solve;
			const name = yearEventName(t, best.event);
			const stepTotal = best.steps.reduce((a, s) => a + s.time, 0);
			return (
				<div className={b('slide', { dense: true })}>
					<span className={b('eyebrow')}>{t('year_review.best_eyebrow', { event: name })}</span>
					<div className={b('hero-time', { md: true })}>{formatSolveTime(best.time)}</div>
					{best.day && <span className={b('hero-label')}>{dayLabel(lang, best.day)}</span>}
					{best.scramble && (
						<div className={b('scramble')}>
							<span className={b('stat-label')}>{t('year_review.best_scramble')}</span>
							<p className={b('scramble-text')}>{best.scramble}</p>
							<ScramblePicture cubeType={best.cube_type || best.event} subset={best.scramble_subset} scramble={best.scramble} />
						</div>
					)}
					{best.is_smart_cube && best.turns != null && (
						<div className={b('stats')}>
							<Stat value={formatCount(lang, best.turns)} label={t('year_review.best_turns')} />
							{best.tps != null && <Stat value={best.tps.toFixed(2)} label="TPS" />}
						</div>
					)}
					{stepTotal > 0 && (
						<div className={b('steps')} aria-hidden="true">
							{best.steps.map((s) => (
								<div key={s.step} className={b('step')} style={{ flexGrow: s.time / stepTotal }}>
									<span className={b('step-bar')} />
									<span className={b('step-name')}>{stepName(s.step)}</span>
									<span className={b('step-time')}>{formatSolveTime(s.time)}</span>
								</div>
							))}
						</div>
					)}
				</div>
			);
		}

		case 'averages': {
			const name = yearEventName(t, top.event);
			const trimmed = trimmedIndexes(top.best_ao5_solves);
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.averages_eyebrow', { event: name })}</span>
					<div className={b('hero-time')}>{formatSolveTime(top.best_ao5)}</div>
					<span className={b('hero-label')}>{t('year_review.averages_label')}</span>
					{top.best_ao5_solves.length > 0 && (
						<div className={b('times')}>
							{top.best_ao5_solves.map((v, i) => {
								const text = v < 0 ? 'DNF' : formatSolveTime(v);
								return <span key={i}>{trimmed.has(i) ? `(${text})` : text}</span>;
							})}
						</div>
					)}
					{top.best_ao5_day && (
						<p className={b('text', { muted: true })}>{t('year_review.averages_day', { date: dayLabel(lang, top.best_ao5_day) })}</p>
					)}
					<div className={b('stats')}>
						{top.best_ao12 != null && <Stat value={formatSolveTime(top.best_ao12)} label="Ao12" />}
						{top.best_ao100 != null && <Stat value={formatSolveTime(top.best_ao100)} label="Ao100" />}
						{top.mean != null && <Stat value={formatSolveTime(top.mean)} label={t('year_review.averages_mean')} />}
						{top.pb_singles > 0 && <Stat value={formatCount(lang, top.pb_singles)} label={t('year_review.progress_pbs')} />}
					</div>
				</div>
			);
		}

		case 'progress': {
			const name = yearEventName(t, top.event);
			const lines = progressLines(top);
			const drop = biggestDrop(top.month_means);
			const improved = top.first_month != null && top.last_month != null && top.last_month_mean < top.first_month_mean;
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.progress_eyebrow', { event: name })}</span>
					{improved && (
						<h2 className={b('title')}>
							{formatSolveTime(top.first_month_mean)} → {formatSolveTime(top.last_month_mean)}
						</h2>
					)}
					<LineChart
						series={[{ values: lines.bests }, { values: lines.means, strong: true }]}
						labels={Array.from({ length: 12 }, (_, i) => monthName(lang, i + 1, 'narrow'))}
					/>
					<div className={b('legend')}>
						<span className={b('legend-item', { strong: true })}>{t('year_review.progress_legend_mean')}</span>
						<span className={b('legend-item')}>{t('year_review.progress_legend_best')}</span>
					</div>
					{top.first_month != null && top.last_month != null && (
						<p className={b('text')}>
							{t('year_review.progress_from_to', {
								from: monthName(lang, top.first_month),
								a: formatSolveTime(top.first_month_mean),
								to: monthName(lang, top.last_month),
								b: formatSolveTime(top.last_month_mean),
							})}
						</p>
					)}
					{drop && (
						<p className={b('text', { muted: true })}>
							{t('year_review.progress_drop', { month: monthName(lang, drop.month), s: formatSolveTime(drop.drop) })}
						</p>
					)}
					{top.milestones.length > 0 && (
						<ul className={b('list')}>
							{top.milestones.map((m) => (
								<li key={m.seconds} className={b('list-row')}>
									<span className={b('list-main')}>{t('year_review.progress_milestone', { n: m.seconds })}</span>
									<span className={b('list-side')}>{dayLabel(lang, m.day)}</span>
								</li>
							))}
						</ul>
					)}
				</div>
			);
		}

		case 'smart':
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.smart_eyebrow')}</span>
					<BigCount value={timer.smart_turns} unit={t('year_review.smart_unit')} />
					<div className={b('stats')}>
						<Stat value={formatCount(lang, timer.smart_solves)} label={t('year_review.smart_solves_label')} />
						{timer.avg_tps != null && <Stat value={timer.avg_tps.toFixed(2)} label={t('year_review.smart_avg_tps')} />}
						{timer.best_tps != null && <Stat value={timer.best_tps.toFixed(2)} label={t('year_review.smart_best_tps')} />}
					</div>
					{timer.step_means.length > 0 && (
						<>
							<span className={b('eyebrow')}>{t('year_review.smart_steps')}</span>
							<BarRows
								rows={timer.step_means.map((s) => ({
									key: s.step,
									name: stepName(s.step),
									value: s.time,
									label: formatSolveTime(s.time),
								}))}
							/>
						</>
					)}
				</div>
			);

		case 'trainer':
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.trainer_eyebrow')}</span>
					<BigCount value={timer.trainer_solves} unit={t('year_review.trainer_unit')} />
					<p className={b('text')}>{t('year_review.trainer_text')}</p>
				</div>
			);

		case 'battle': {
			const battle = review.battle;
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.battle_eyebrow')}</span>
					<BigCount value={battle.matches} unit={t('year_review.battle_unit')} />
					<div className={b('stats')}>
						<Stat value={formatCount(lang, battle.wins)} label={t('year_review.battle_wins')} />
						<Stat value={pct(battle.wins, battle.matches)} label={t('year_review.battle_rate')} />
						{battle.longest_win_streak >= 2 && (
							<Stat value={formatCount(lang, battle.longest_win_streak)} label={t('year_review.battle_streak')} />
						)}
						{battle.rating != null && <Stat value={String(battle.rating)} label={t('year_review.battle_rating')} />}
						{battle.peak_rating != null && <Stat value={String(battle.peak_rating)} label={t('year_review.battle_peak')} />}
					</div>
					{battle.rating_points.length >= 2 && (
						<>
							<span className={b('eyebrow')}>{t('year_review.battle_chart')}</span>
							<LineChart series={[{ values: battle.rating_points, strong: true }]} />
						</>
					)}
				</div>
			);
		}

		case 'competitions': {
			const comps = (review.wca?.competitions || 0) + (review.zkt?.competitions || 0);
			const medals = medalTotals(review);
			const records = (review.wca?.records || 0) + (review.zkt?.records || 0);
			const pbs = (review.wca?.pb_events || 0) + (review.zkt?.pb_events || 0);
			const firstYear = (!review.wca || review.wca.first_year) && (!review.zkt || review.zkt.first_year);
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.comps_eyebrow')}</span>
					<BigCount value={comps} unit={t('year_review.comps_unit')} />
					<div className={b('stats')}>
						{review.wca && <Stat value={formatCount(lang, review.wca.competitions)} label="WCA" />}
						{review.zkt && <Stat value={formatCount(lang, review.zkt.competitions)} label="ZKT" />}
						<Stat value={String(medals.gold)} label={t('profile.cuber_card_stat_gold')} color={MEDAL_COLORS.gold} />
						<Stat value={String(medals.silver)} label={t('profile.cuber_card_stat_silver')} color={MEDAL_COLORS.silver} />
						<Stat value={String(medals.bronze)} label={t('profile.cuber_card_stat_bronze')} color={MEDAL_COLORS.bronze} />
						{records > 0 && <Stat value={String(records)} label={t('year_review.comps_records')} />}
						{pbs > 0 && <Stat value={String(pbs)} label={t('year_review.comps_pbs')} />}
					</div>
					{firstYear && <p className={b('text')}>{t('year_review.comps_first')}</p>}
				</div>
			);
		}

		case 'comp_list': {
			const list = allComps(review);
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.comp_list_eyebrow')}</span>
					<ul className={b('list')}>
						{list.slice(0, LIST_ROWS).map((c) => (
							<li key={`${c.source}:${c.name}:${c.date}`} className={b('list-row', { tall: true })}>
								<span className={b('list-date')}>{shortDayLabel(lang, c.date)}</span>
								<span className={b('list-body')}>
									<span className={b('list-main')}>{c.name}</span>
									<span className={b('list-tags')}>
										<span className={b('tag')}>{c.source}</span>
										{c.pbs > 0 && <span className={b('tag')}>{t('year_review.comp_pbs', { n: c.pbs })}</span>}
										{c.records > 0 && <span className={b('tag')}>{t('year_review.comp_records', { n: c.records })}</span>}
									</span>
								</span>
								<span className={b('list-medals')}>
									{(['gold', 'silver', 'bronze'] as const).flatMap((k) =>
										Array.from({ length: c[k] }, (_, i) => (
											<span key={`${k}${i}`} className={b('medal', { lg: true })} style={{ background: MEDAL_COLORS[k] }} />
										))
									)}
								</span>
							</li>
						))}
					</ul>
					{list.length > LIST_ROWS && (
						<p className={b('text', { muted: true })}>{t('year_review.comp_list_more', { n: list.length - LIST_ROWS })}</p>
					)}
				</div>
			);
		}

		case 'comp_events': {
			const rows = allCompEvents(review);
			const both = !!review.wca && !!review.zkt;
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.comp_events_eyebrow')}</span>
					<div className={b('table')}>
						<div className={b('table-row', { head: true })}>
							<span />
							<span>{t('year_review.events_single')}</span>
							<span>{t('year_review.events_mean')}</span>
						</div>
						{rows.slice(0, LIST_ROWS + 1).map((e) => (
							<div key={`${e.source}:${e.event}`} className={b('table-row')}>
								<span className={b('table-name')}>
									{yearEventName(t, e.event)}
									<span className={b('table-sub')}>
										{both && `${e.source} `}
										{e.final_pos != null && t('year_review.comp_final', { n: e.final_pos })}
									</span>
								</span>
								<span className={b('table-value')}>{e.single || '-'}</span>
								<span className={b('table-value')}>{e.average || '-'}</span>
							</div>
						))}
					</div>
				</div>
			);
		}

		case 'community':
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.community_eyebrow')}</span>
					<div className={b('big')}>
						<span className={b('big-number')}>{t('year_review.community_top', { p: review.top_percent })}</span>
					</div>
					<p className={b('text')}>
						{t('year_review.community_text', { n: formatCount(lang, review.solvers), p: review.top_percent, year })}
					</p>
				</div>
			);

		case 'persona':
			return (
				<div className={b('slide', { persona: true })}>
					<span className={b('eyebrow')}>{t('year_review.persona_eyebrow', { year })}</span>
					<h2 className={b('title', { xl: true })}>{t(`year_review.persona_${review.persona}_title`)}</h2>
					<p className={b('text')}>{t(`year_review.persona_${review.persona}_text`)}</p>
				</div>
			);

		case 'share':
			return (
				<div className={b('slide', { share: true })}>
					<span className={b('eyebrow')}>{t('year_review.brand', { year })}</span>
					<h2 className={b('title')}>{t('year_review.share_title')}</h2>
					<p className={b('text')}>{t('year_review.share_text')}</p>
					<div className={b('cta')}>
						<Button large primary text={t('year_review.share_button')} onClick={onShare} />
						<Button large gray text={t('year_review.replay')} onClick={onReplay} />
					</div>
				</div>
			);

		case 'empty':
		default:
			return (
				<div className={b('slide')}>
					<span className={b('eyebrow')}>{t('year_review.brand', { year })}</span>
					<h2 className={b('title')}>{t('year_review.empty_title', { year })}</h2>
					<p className={b('text')}>{t('year_review.empty_text')}</p>
					<div className={b('cta')}>
						<Button large primary text={t('year_review.empty_button')} onClick={onTimer} />
					</div>
				</div>
			);
	}
}
