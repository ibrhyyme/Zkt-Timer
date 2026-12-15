import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import block from '../../styles/bem';
import Switch from '../common/switch/Switch';
import { useMe } from '../../util/hooks/useMe';
import { toastError } from '../../util/toast';
import { PB_CARD_HEIGHT, PB_CARD_WIDTH } from '../../lib/pb_share/render_card';
import {
	drawYearCard,
	YearCardData,
	YearCardSection,
	YearCardStat,
	yearCardSectionCost,
} from '../../lib/year_review/render_year_card';
import { calendarLevels, medalTotals, progressLines, splitDuration, YearReviewData } from '../../lib/year_review/slides';
import { dayLabel, formatCount, formatSolveTime, MEDAL_COLORS, monthName, yearEventName } from '../../lib/year_review/format';
import { renderScramblePicture } from '../../lib/pb_share/card_assets';
import { nxnSizeOfCubeType } from '../modules/scramble/ScrambleVisual';
import type { PuzzleSize } from '../timer/smart_cube/cube_view/render/cube_model';
import { useCubePalette } from '../../util/cube_colors/useCubePalette';
import { useCardTemplates } from '../timer/pb_share/useCardTemplates';
import { useCardLook } from '../timer/pb_share/useCardLook';
import CardLookEditor from '../timer/pb_share/CardLookEditor';
import { CardSheetFooter, CardTemplatePicker, exportCardCanvas } from '../timer/pb_share/CardSheetParts';
import '../timer/pb_share/PbShareSheet.scss';

const b = block('pb-share');

/** What the year picture shows, kept on the device: the review is seasonal, no server setting. */
interface YearCardShow {
	name: boolean;
	persona: boolean;
	best: boolean;
	progress: boolean;
	months: boolean;
	calendar: boolean;
	competitions: boolean;
}

const SHOW_KEY = 'zt_year_card_show';
// What fits together on one picture by default; the rest is a switch away.
const SHOW_DEFAULT: YearCardShow = {
	name: true,
	persona: true,
	best: false,
	progress: true,
	months: false,
	calendar: false,
	competitions: true,
};
const SECTION_SWITCHES: (YearCardSection & keyof YearCardShow)[] = ['best', 'progress', 'months', 'calendar', 'competitions'];

function readShow(): YearCardShow {
	try {
		const raw = JSON.parse(localStorage.getItem(SHOW_KEY) || '{}');
		const out = { ...SHOW_DEFAULT };
		for (const key of Object.keys(SHOW_DEFAULT) as (keyof YearCardShow)[]) {
			if (typeof raw[key] === 'boolean') out[key] = raw[key];
		}
		return out;
	} catch {
		return { ...SHOW_DEFAULT };
	}
}

interface Props {
	review: YearReviewData;
}

/**
 * The year in review as a story picture, dressed like the result share card: the same saved
 * templates (pick one, or Customize and save a new one), plus what this picture shows
 * (name, the year's word, months, competitions) as switches in the main view.
 */
export default function YearShareSheet({ review }: Props) {
	const { t, i18n } = useTranslation();
	const me = useMe();
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const templates = useCardTemplates();
	const { draft, style } = templates;
	const look = useCardLook(style);
	const [show, setShow] = useState<YearCardShow>(readShow);
	const [busy, setBusy] = useState(false);
	const [dropped, setDropped] = useState<YearCardSection[]>([]);
	// Room left on the card: a switch whose section would not fit stays locked, so turning one on
	// never pushes another off.
	const [spare, setSpare] = useState(Infinity);
	const cubePalette = useCubePalette();

	function toggle(key: keyof YearCardShow, on: boolean) {
		const next = { ...show, [key]: on };
		setShow(next);
		try {
			localStorage.setItem(SHOW_KEY, JSON.stringify(next));
		} catch {
			// Private mode: the switches last this visit.
		}
	}

	const competed = !!review.wca || !!review.zkt;
	const hasMonths = !!review.timer && review.timer.total_solves > 0;
	const top = review.timer?.events[0];
	const best = review.timer?.best_solve;
	const lines = top ? progressLines(top) : null;
	const available: Record<YearCardSection, boolean> = {
		best: !!best,
		progress: !!lines,
		months: hasMonths,
		calendar: hasMonths,
		competitions: competed && hasMonths,
	};

	// The best single's scramble as the flat net, drawn once when the section is on.
	const netSize = best?.scramble ? nxnSizeOfCubeType(best.cube_type === 'wca' && best.scramble_subset ? best.scramble_subset : best.cube_type || '') : 0;
	const [net, setNet] = useState<HTMLCanvasElement | null>(null);
	useEffect(() => {
		if (!show.best || !netSize || !best?.scramble) return undefined;
		let live = true;
		renderScramblePicture('2d', netSize as PuzzleSize, best.scramble, cubePalette.nxn, cubePalette.outline).then((canvas) => {
			if (live) setNet(canvas);
		});
		return () => {
			live = false;
		};
	}, [show.best, netSize, best?.scramble, cubePalette]);

	const data: YearCardData = useMemo(() => {
		const lang = i18n.language;
		const upper = (s: string) => s.toLocaleUpperCase(lang);
		const timer = review.timer;
		const top = timer?.events[0];
		const stats: YearCardStat[] = [];
		if (timer && timer.total_solves > 0) {
			const { hours } = splitDuration(timer.total_seconds);
			stats.push({ value: formatCount(lang, hours), label: upper(t('year_review.card_hours')) });
			stats.push({ value: formatCount(lang, timer.active_days), label: upper(t('year_review.card_days')) });
			if (top?.best_single != null) {
				const name = yearEventName(t, top.event);
				stats.push({ value: formatSolveTime(top.best_single), label: upper(t('year_review.card_best_single', { event: name })) });
				if (top.best_ao5 != null) {
					stats.push({ value: formatSolveTime(top.best_ao5), label: upper(t('year_review.card_best_ao5', { event: name })) });
				}
			}
			if (timer.longest_streak >= 2) stats.push({ value: String(timer.longest_streak), label: upper(t('year_review.card_streak')) });
			const pbs = timer.events.reduce((a, e) => a + e.pb_singles, 0);
			if (pbs > 0) stats.push({ value: formatCount(lang, pbs), label: upper(t('year_review.card_pbs')) });
		}
		if (review.battle && stats.length < 6) {
			stats.push({ value: formatCount(lang, review.battle.matches), label: upper(t('year_review.card_battles')) });
		}

		let competitions: YearCardStat[] | null = null;
		if (competed) {
			const medals = medalTotals(review);
			const medalCount = medals.gold + medals.silver + medals.bronze;
			const records = (review.wca?.records || 0) + (review.zkt?.records || 0);
			const solves = (review.wca?.solves || 0) + (review.zkt?.solves || 0);
			competitions = [
				{
					value: formatCount(lang, (review.wca?.competitions || 0) + (review.zkt?.competitions || 0)),
					label: upper(t('year_review.card_comps')),
				},
			];
			if (medalCount > 0) {
				for (const k of ['gold', 'silver', 'bronze'] as const) {
					competitions.push({
						value: formatCount(lang, medals[k]),
						label: upper(t(`profile.cuber_card_stat_${k}`)),
						color: MEDAL_COLORS[k],
					});
				}
			} else competitions.push({ value: formatCount(lang, solves), label: upper(t('year_review.card_comp_solves')) });
			if (records > 0) competitions.push({ value: formatCount(lang, records), label: upper(t('year_review.card_records')) });
		}

		// Competitions alone (no timer solves): their count is the big number, the rest the grid.
		const onlyComps = !timer || timer.total_solves === 0;
		if (onlyComps && competitions) stats.push(...competitions.slice(1));
		const monthLabels = Array.from({ length: 12 }, (_, i) => monthName(lang, i + 1, 'narrow'));
		const eventName = top ? yearEventName(t, top.event) : '';
		return {
			title: upper(t('year_review.brand', { year: review.year })),
			subtitle: show.persona ? t(`year_review.persona_${review.persona}_title`) : '',
			total: onlyComps
				? formatCount(lang, (review.wca?.competitions || 0) + (review.zkt?.competitions || 0))
				: formatCount(lang, timer.total_solves),
			totalLabel: upper(t(onlyComps ? 'year_review.comps_unit' : 'year_review.total_unit')),
			stats,
			best:
				show.best && best
					? {
							label: upper(t('year_review.card_best', { event: yearEventName(t, best.event) })),
							time: formatSolveTime(best.time),
							day: best.day ? dayLabel(lang, best.day) : '',
							scramble: best.scramble || '',
							image: net,
						}
					: null,
			progress:
				show.progress && lines
					? { label: upper(t('year_review.card_progress', { event: eventName })), means: lines.means, bests: lines.bests, monthLabels }
					: null,
			months: show.months && hasMonths ? timer.months : null,
			monthLabels,
			calendar:
				show.calendar && hasMonths
					? { label: upper(t('year_review.card_calendar', { year: review.year })), year: review.year, levels: calendarLevels(timer.day_counts) }
					: null,
			competitions: show.competitions && !onlyComps ? competitions : null,
			competitionsLabel: upper(t('year_review.comps_eyebrow')),
			username: me?.username || undefined,
			date: t('year_review.card_footer', { year: review.year }),
		};
	}, [review, show, me?.username, i18n.language, competed, hasMonths, net, lines, best, top]);

	useEffect(() => {
		const ctx = canvasRef.current?.getContext('2d');
		if (!ctx) return;
		const drawn = drawYearCard(ctx, data, {
			font: look.font,
			bgColor: look.bgColor,
			textColor: look.textColor,
			accentColor: look.accentColor,
			showName: show.name,
			showDate: true,
			background: look.background,
			backgroundImage: look.assets.background,
			avatar: look.assets.avatar,
			logo: look.logoImage,
		});
		setDropped((prev) => (prev.join() === drawn.dropped.join() ? prev : drawn.dropped));
		setSpare(drawn.spare);
	}, [data, look.font, look.bgColor, look.textColor, look.accentColor, look.background, look.assets, look.fontsReady, look.logoImage, show.name]);

	async function share() {
		const canvas = canvasRef.current;
		if (!canvas || busy) return;
		setBusy(true);
		try {
			await exportCardCanvas(canvas, `zktimer-${review.year}-${Date.now()}.png`);
		} catch (e) {
			console.warn('[YearShare] card export failed:', e);
			toastError(t('pb_share.failed'));
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className={b({ editing: !!draft })}>
			<div className={b('preview')}>
				<canvas
					ref={canvasRef}
					width={PB_CARD_WIDTH}
					height={PB_CARD_HEIGHT}
					className={b('canvas')}
					role="img"
					aria-label={t('year_review.share_sheet_title', { year: review.year })}
				/>
			</div>

			{draft ? (
				<div className={b('controls')}>
					<CardLookEditor draft={draft} look={look} onRename={templates.rename} onUpdate={templates.update} />
				</div>
			) : (
				<div className={b('controls', { main: true })}>
					<CardTemplatePicker templates={templates} />

					<div className={b('group')}>
						<div className={b('label')}>{t('pb_share.show')}</div>
						<div className={b('toggles')}>
							<label className={b('toggle')}>
								<span>{t('pb_share.show_name')}</span>
								<Switch on={show.name} onChange={(on) => toggle('name', on)} />
							</label>
							<label className={b('toggle')}>
								<span>{t('year_review.show_persona')}</span>
								<Switch on={show.persona} onChange={(on) => toggle('persona', on)} />
							</label>
							{SECTION_SWITCHES.filter((key) => available[key]).map((key) => {
								const locked = !show[key] && yearCardSectionCost(key) > spare;
								return (
									<label key={key} className={b('toggle', { locked })}>
										<span>{t(`year_review.show_${key}`)}</span>
										<Switch on={show[key]} disabled={locked} onChange={(on) => toggle(key, on)} />
									</label>
								);
							})}
						</div>
						{dropped.length > 0 ? (
							<p className={b('hint')}>
								{t('year_review.card_no_room', { list: dropped.map((k) => t(`year_review.show_${k}`)).join(', ') })}
							</p>
						) : (
							SECTION_SWITCHES.some((key) => available[key] && !show[key] && yearCardSectionCost(key) > spare) && (
								<p className={b('hint')}>{t('year_review.card_full')}</p>
							)
						)}
					</div>
				</div>
			)}

			<CardSheetFooter templates={templates} busy={busy} onShare={share} />
		</div>
	);
}
