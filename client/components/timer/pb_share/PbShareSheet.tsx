import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import block from '../../../styles/bem';
import ChoiceGroup from '../../common/choice_group/ChoiceGroup';
import Switch from '../../common/switch/Switch';
import { useMe } from '../../../util/hooks/useMe';
import { getTimeString } from '../../../util/time';
import { getCubeTypeInfoById } from '../../../util/cubes/util';
import { toastError } from '../../../util/toast';
import { averageLabel, ShareCardSource } from '../../../lib/pb_share/source';
import { averagePhases, phaseLabel, sharedCubeId, smartStats, solvePhases } from '../../../lib/pb_share/solve_data';
import { solveStepRows } from '../../../db/solves/stats/step_rows';
import { cubeById } from '../../../lib/cubes/active_cube';
import { getCubeState } from '../../../lib/cubes/store';
import { getStepDisplayName, STEP_NAME_MAP } from '../../solve_info/util/consts';
import {
	averageParts,
	countedSolves,
	PbCardScrambleView,
	PB_CARD_SCRAMBLE_VIEWS,
} from '../../../lib/pb_share/card_style';
import { drawPbCard, PB_CARD_HEIGHT, PB_CARD_WIDTH, PbCardData } from '../../../lib/pb_share/render_card';
import { renderScramblePicture } from '../../../lib/pb_share/card_assets';
import { nxnSizeOfCubeType } from '../../modules/scramble/ScrambleVisual';
import type { PuzzleSize } from '../smart_cube/cube_view/render/cube_model';
import { useCubePalette } from '../../../util/cube_colors/useCubePalette';
import { useCardTemplates } from './useCardTemplates';
import { useCardLook } from './useCardLook';
import CardLookEditor from './CardLookEditor';
import { CardSheetFooter, CardTemplatePicker, exportCardCanvas } from './CardSheetParts';
import './PbShareSheet.scss';

const b = block('pb-share');

interface Props {
	/** One or more results to choose between (a PB in the single and the Ao5 offers both). */
	sources: ShareCardSource[];
	onClose?: () => void;
}

function sourceLabel(source: ShareCardSource, t: (key: string) => string): string {
	return source.kind === 'average' ? averageLabel(source.solves.length) : t('pb_share.record_single');
}

/**
 * The share panel for a single, an Ao5 or an Ao12, a fresh PB or any result. The main view is
 * short: the story card's preview, the template to wear, Customize and Share (owner,
 * 2026-12-06: the controls need not be open all the time). Customize opens the editor with
 * everything the card can change (background, scene, font, every colour, what is shown); the
 * look is saved as one of up to five named templates, kept in `pb_card_templates` with the one
 * last picked. The built-in default sets nothing, so it follows the timer's own background and
 * theme colours.
 */
export default function PbShareSheet({ sources }: Props) {
	const { t, i18n } = useTranslation();
	const me = useMe();
	const canvasRef = useRef<HTMLCanvasElement>(null);

	const templates = useCardTemplates();
	const { draft, style, update } = templates;
	const look = useCardLook(style);
	const { background, font, bgColor, textColor, accentColor, assets, fontsReady, logoImage } = look;

	const [which, setWhich] = useState(0);
	const source: ShareCardSource | undefined = sources[which];
	const [busy, setBusy] = useState(false);

	// What the solves' own records add: the cube they share, a smart cube's moves and TPS, the
	// phases (owner, 2026-12-06). An average reads them from the solves it counts, so the phases
	// add up to the time on the card (owner, 2026-12-07); mixing smart and plain solves, it counts
	// only the smart ones and says how many (smartStats), so no number pretends to cover all.
	const facts = useMemo(() => {
		const solves = source?.solves || [];
		const average = source?.kind === 'average';
		const cubeId = sharedCubeId(solves);
		const cubeName = cubeId ? cubeById(getCubeState(), cubeId)?.name || null : null;
		const counted = average ? countedSolves(solves) : solves;
		const stats = smartStats(counted);
		const phases = average ? averagePhases(counted)?.phases || [] : solvePhases(solveStepRows(solves[0]));
		return { cubeName, stats, phases };
	}, [source]);
	const showCube = style.showCube !== false && !!facts.cubeName;
	const showStats = style.showStats !== false && !!facts.stats;
	const showPhases = style.showPhases !== false && facts.phases.length > 0;
	const showPhaseDetails = showPhases && style.showPhaseDetails === true;

	const firstSolve = source?.solves?.[0];
	const displayId = firstSolve
		? firstSolve.cube_type === 'wca' && firstSolve.scramble_subset
			? firstSolve.scramble_subset
			: firstSolve.cube_type
		: '';

	// A single's scramble as a picture: 2x2 to 7x7, the ones drawn both flat and in 3D.
	const pictureScramble = source?.kind === 'single' ? firstSolve?.scramble || '' : '';
	const pictureSize = pictureScramble ? nxnSizeOfCubeType(displayId) : 0;
	const scrambleView: PbCardScrambleView = style.scrambleView || '2d';
	const cubePalette = useCubePalette();

	const data: PbCardData | null = useMemo(() => {
		const solves = source?.solves;
		if (!solves?.length) return null;
		const lang = i18n.language;
		const first = solves[0];
		const puzzle = getCubeTypeInfoById(displayId)?.name || displayId;
		const endedAt = Math.max(...solves.map((s) => Number(s.ended_at) || 0));
		const date = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(
			new Date(endedAt || Date.now())
		);
		const kindLabel = sourceLabel(source, t);
		const subtitle = [source.pb ? puzzle : null, kindLabel, showCube ? facts.cubeName : null].filter(Boolean).join(' · ');
		const labels = {
			title: source.pb ? t('pb_share.card_record').toLocaleUpperCase(lang) : puzzle,
			subtitle,
			scramble: t('pb_share.card_scramble').toLocaleUpperCase(lang),
			solves: t('pb_share.card_solves').toLocaleUpperCase(lang),
		};
		const upper = (key: string) => t(key).toLocaleUpperCase(lang);
		const average = source.kind === 'average';
		let stats: PbCardData['stats'];
		if (showStats) {
			const st = facts.stats;
			stats = [
				{ value: String(st.turns), label: upper(average ? 'pb_share.card_avg_turns' : 'pb_share.card_turns') },
				{ value: st.tps.toFixed(2), label: upper(average ? 'pb_share.card_avg_tps' : 'pb_share.card_tps') },
			];
			if (st.smartCount < st.total) stats.push({ value: `${st.smartCount}/${st.total}`, label: upper('pb_share.card_smart') });
		}
		// The case as the solve card and its copy name it ("OLL 23", "PLL N-Perm (a)"), without the
		// phase name the column already shows; a bare number keeps it ("OLL 23", not "23").
		const caseName = (p: (typeof facts.phases)[number]) => {
			if (!p.step || p.skipped) return null;
			const full = getStepDisplayName(p.step as any);
			const base = (STEP_NAME_MAP as Record<string, string>)[p.key] || p.key;
			const suffix = full.startsWith(base) ? full.slice(base.length).trim() : '';
			if (!suffix) return null;
			return /^\d+$/.test(suffix) ? `${phaseLabel(p.key)} ${suffix}` : suffix;
		};
		const phases: PbCardData['phases'] = showPhases
			? facts.phases.map((p) => ({
					label: phaseLabel(p.key).toUpperCase(), // English in every language: Turkish casing writes EOLİNE
					value: p.skipped ? t('pb_share.card_skip') : getTimeString(p.time, 2),
					weight: p.time,
					details: showPhaseDetails
						? [p.turns != null ? t('pb_share.card_phase_turns', { n: p.turns }) : null, caseName(p)].filter(Boolean)
						: undefined,
				}))
			: undefined;
		const base = { puzzle, date, labels, stats, phases, username: me?.username || undefined };

		if (source.kind === 'average') {
			return {
				...base,
				kind: 'average',
				time: getTimeString(source.time),
				parts: averageParts(solves, (time) => getTimeString(time)),
			};
		}

		return {
			...base,
			kind: 'single',
			time: first.dnf ? 'DNF' : getTimeString(first.time) + (first.plus_two ? '+' : ''),
			scramble: first.scramble || undefined,
		};
	}, [source, displayId, facts, showCube, showStats, showPhases, showPhaseDetails, me?.username, i18n.language]);

	// Kept with what it shows, so a picture still drawing never stands in for another choice.
	const pictureKey = pictureSize && scrambleView !== 'none' ? `${scrambleView}|${pictureSize}|${pictureScramble}|${cubePalette.nxn.join(',')}|${cubePalette.outline}` : '';
	const [scramblePicture, setScramblePicture] = useState<{ key: string; image: CanvasImageSource | null }>({ key: '', image: null });
	useEffect(() => {
		if (!pictureKey) return undefined;
		let cancelled = false;
		renderScramblePicture(
			scrambleView as '2d' | '3d',
			pictureSize as PuzzleSize,
			pictureScramble,
			cubePalette.nxn,
			cubePalette.outline
		).then((image) => {
			if (!cancelled) setScramblePicture({ key: pictureKey, image });
		});
		return () => {
			cancelled = true;
		};
	}, [pictureKey]);

	// A single shows its scramble unless turned off; an average's scrambles are asked for.
	const showScramble = source?.kind === 'average' ? style.showAvgScrambles === true : style.showScramble !== false;
	const showName = style.showName !== false;
	const showDate = style.showDate !== false;
	const scrambleImage = pictureKey && scramblePicture.key === pictureKey ? scramblePicture.image : null;

	useEffect(() => {
		const canvas = canvasRef.current;
		const ctx = canvas?.getContext('2d');
		if (!ctx || !data) return;
		drawPbCard(ctx, data, {
			font,
			bgColor,
			textColor,
			accentColor,
			showScramble,
			showName,
			showDate,
			background,
			backgroundImage: assets.background,
			avatar: assets.avatar,
			scrambleImage,
			logo: logoImage,
		});
	}, [data, font, bgColor, textColor, accentColor, showScramble, showName, showDate, background, assets, fontsReady, scrambleImage, logoImage]);

	async function share() {
		const canvas = canvasRef.current;
		if (!canvas || busy) return;
		setBusy(true);
		try {
			await exportCardCanvas(canvas, `zktimer-${source?.pb ? 'pb-' : ''}${Date.now()}.png`);
		} catch (e) {
			console.warn('[PbShare] card export failed:', e);
			toastError(t('pb_share.failed'));
		} finally {
			setBusy(false);
		}
	}

	if (!data) {
		return <div className={b('empty')}>{t('pb_share.failed')}</div>;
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
					aria-label={t('pb_share.preview_alt')}
				/>
			</div>

			{draft ? (
				<div className={b('controls')}>
					<CardLookEditor draft={draft} look={look} onRename={templates.rename} onUpdate={update} />

					{pictureSize > 0 && (
						<div className={b('group')}>
							<div className={b('label')}>{t('pb_share.scramble_view')}</div>
							<ChoiceGroup<PbCardScrambleView>
								label={t('pb_share.scramble_view')}
								value={scrambleView}
								onChange={(value) => update({ scrambleView: value })}
								options={PB_CARD_SCRAMBLE_VIEWS.map((id) => ({ value: id, label: t(`pb_share.scramble_view_${id}`) }))}
							/>
						</div>
					)}

					<div className={b('group')}>
						<div className={b('label')}>{t('pb_share.show')}</div>
						<div className={b('toggles')}>
							<label className={b('toggle')}>
								<span>{t(source?.kind === 'average' ? 'pb_share.show_scrambles' : 'pb_share.show_scramble')}</span>
								<Switch
									on={showScramble}
									onChange={(on) => update(source?.kind === 'average' ? { showAvgScrambles: on } : { showScramble: on })}
								/>
							</label>
							<label className={b('toggle')}>
								<span>{t('pb_share.show_name')}</span>
								<Switch on={showName} onChange={(on) => update({ showName: on })} />
							</label>
							<label className={b('toggle')}>
								<span>{t('pb_share.show_date')}</span>
								<Switch on={showDate} onChange={(on) => update({ showDate: on })} />
							</label>
							{facts.cubeName && (
								<label className={b('toggle')}>
									<span>{t('pb_share.show_cube')}</span>
									<Switch on={style.showCube !== false} onChange={(on) => update({ showCube: on })} />
								</label>
							)}
							{facts.stats && (
								<label className={b('toggle')}>
									<span>{t('pb_share.show_stats')}</span>
									<Switch on={style.showStats !== false} onChange={(on) => update({ showStats: on })} />
								</label>
							)}
							{facts.phases.length > 0 && (
								<label className={b('toggle')}>
									<span>{t('pb_share.show_phases')}</span>
									<Switch on={style.showPhases !== false} onChange={(on) => update({ showPhases: on })} />
								</label>
							)}
							{facts.phases.length > 0 && style.showPhases !== false && (
								<label className={b('toggle')}>
									<span>{t('pb_share.show_phase_details')}</span>
									<Switch on={style.showPhaseDetails === true} onChange={(on) => update({ showPhaseDetails: on })} />
								</label>
							)}
						</div>
					</div>
				</div>
			) : (
				<div className={b('controls', { main: true })}>
					{sources.length > 1 && (
						<div className={b('group')}>
							<div className={b('label')}>{t('pb_share.record_label')}</div>
							<ChoiceGroup<number>
								label={t('pb_share.record_label')}
								value={which}
								onChange={setWhich}
								options={sources.map((s, i) => ({ value: i, label: sourceLabel(s, t) }))}
							/>
						</div>
					)}

					<CardTemplatePicker templates={templates} />
				</div>
			)}

			<CardSheetFooter templates={templates} busy={busy} onShare={share} />
		</div>
	);
}
