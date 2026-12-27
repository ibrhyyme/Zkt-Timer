import i18n from '../../i18n/i18n';
import {getTimeString} from '../time';
import {getSetting} from '../../db/settings/query';
import {loadCardFonts, loadCardImage, loadVideoFrame, renderPresetForCard, renderScramblePicture} from '../../lib/pb_share/card_assets';
import {drawPbCard, PbCardData, PB_CARD_HEIGHT, PB_CARD_WIDTH} from '../../lib/pb_share/render_card';
import {normalizePbCardTemplates, resolveCardBackground, resolveCardPreset} from '../../lib/pb_share/card_style';
import {phaseLabel} from '../../lib/pb_share/solve_data';
import {resolveCardColors} from '../../components/timer/pb_share/useCardLook';
import {isPresetBackgroundId} from '../../components/timer/timer_background/presets/preset_shaders';
import {resolveTimerBackground, TimerBackgroundRowLike} from '../../../shared/timer_background';
import type {GyroSample} from '../../../shared/smart_cube/gyro_rotations';
import {getStorageURL} from '../storage';
import {getStore} from '../../components/store';
import {DEFAULT_NXN_COLORS, DEFAULT_OUTLINE_COLOR, migrateLegacyNxnColors, sanitizeColor, sanitizeColors} from '../cube_colors/palette';
import {crossRotationForState} from '../../components/solve_info/util/cross_rotation';
import {getStepCaseName} from '../../components/solve_info/util/consts';
import type {SolutionReading} from '../../components/solve_info/util/solution_reading';
import {createReelTimeline, ReelPhase} from './timeline';
import {drawSolveFrame, drawEndFrame, drawOutroFrame, ReelLook, REEL_W, REEL_H} from './draw';
import {OUTRO_CLIP_URL, OUTRO_SEC, OUTRO_SOUND_GAIN, OUTRO_SOUND_URL} from './outro';
import {createReelCube, ReelCube} from './cube3d';
import {movesByPhase} from './moves_panel';
import {clickTimes} from './turn_sound';
import {loadComposer} from './compose';

export interface StepRow {
	step_name: string;
	parent_name?: string | null;
	step_index?: number | null;
	total_time: number;
	turn_count?: number | null;
	skipped?: boolean;
	oll_case_key?: string | null;
	pll_case_key?: string | null;
}

export interface ReelSolve {
	moves: {turn: string; completedAt: number}[];
	/** When the timer started, on the moves' clock; the first move when left out. */
	startAt?: number;
	timeMs: number;
	/** The cube's own measure, without the user's added time. */
	measuredMs: number;
	startState: string;
	scramble: string;
	size: 2 | 3;
	isPro: boolean;
	username: string;
	avatarUrl: string | null;
	/** The user's timer background row: the card's ground can be the timer's photo. */
	timerBackground: TimerBackgroundRowLike | null;
	/** The breakdown rows (Pro), read after the stop: they are worked out a moment later. */
	stepRows?: () => StepRow[] | null | undefined;
	/** The single PB of this cube type before this solve, in seconds. */
	prevPbSec: number | null;
	/** The penalty on the solve, read when the card is drawn: a +2 can come after the stop. */
	penalty: () => {dnf: boolean; plusTwo: boolean};
	/** The day on the video, today when left out. */
	date?: Date;
	/** Read when the last frame is drawn: the save decides it a moment after the stop. */
	isNewPb: () => boolean;
}

/** The user's sticker colours, read and repaired the way the on-screen 3D cube reads them (useCubePalette). */
function faceColors(): string[] {
	return migrateLegacyNxnColors(sanitizeColors(getSetting('cube_face_colors'), DEFAULT_NXN_COLORS));
}

/** "f2l_3" reads "F2L 3"; a step the card names (cross, block_1) keeps that name. */
function stepLabel(key: string): string {
	const named = phaseLabel(key);
	if (named !== key.toUpperCase()) return named;
	const m = /^(.+)_(\d+)$/.exec(key);
	return m ? `${phaseLabel(m[1])} ${m[2]}` : phaseLabel(key);
}

/**
 * The breakdown as the video lists it: every step that has no steps of its own, in solve order,
 * so F2L shows as its four pairs (owner, 2026-12-21).
 */
function phasesFrom(rows: StepRow[] | null | undefined): {phases: ReelPhase[]; labels: string[]; cases: (string | null)[]} {
	const steps = (rows || []).filter((r) => r.step_name && r.step_name !== 'inspection' && r.step_name !== 'full');
	const parents = new Set(steps.map((r) => r.parent_name).filter(Boolean));
	const leaves = steps.filter((r) => !parents.has(r.step_name)).sort((a, b) => (a.step_index ?? 0) - (b.step_index ?? 0));
	if (leaves.length < 2) return {phases: [], labels: [], cases: []};
	return {
		phases: leaves.map((r) => ({key: r.step_name, durationMs: Math.round(Math.max(0, r.total_time) * 1000), skipped: !!r.skipped})),
		labels: leaves.map((r) => stepLabel(r.step_name)),
		cases: leaves.map((r) => (r.skipped ? null : getStepCaseName(r as any))),
	};
}

/** The user's share card look (the template last picked), resolved the way the card resolves it. */
async function cardLook(timerBackground: TimerBackgroundRowLike | null) {
	const saved = normalizePbCardTemplates(getSetting('pb_card_templates'));
	const style = saved.templates.find((t) => t.id === saved.selected)?.style || {};
	const presetSetting = getSetting('timer_bg_preset');
	const mobile = !!getStore()?.getState()?.general?.mobile_mode;
	const upload = resolveTimerBackground(timerBackground, mobile ? 'mobile' : 'desktop');
	const timerState = {preset: isPresetBackgroundId(presetSetting) ? presetSetting : null, hasUpload: !!upload};
	const background = resolveCardBackground(style, timerState);
	let backgroundImage: CanvasImageSource | null = null;
	if (background === 'preset') {
		backgroundImage = renderPresetForCard(resolveCardPreset(style, timerState));
	} else if (background === 'photo' && upload) {
		const url = getStorageURL(upload.storage_path);
		backgroundImage = upload.is_video ? await loadVideoFrame(url) : await loadCardImage(url);
	}
	const colors = resolveCardColors(style, background);
	const font = style.font || 'archivo';
	// Archivo as well: the closing scene writes the brand in it whatever the card's face.
	const [logo] = await Promise.all([loadCardImage(colors.logoPath), loadCardFonts(font), loadCardFonts('archivo')]);
	return {style, font, background, backgroundImage, bgColor: colors.bgColor, textColor: colors.textColor, accentColor: colors.accentColor, logo};
}

export interface MakeReelOptions {
	/** The camera's recording, the solve starting `startSec` into it; null for the cube video. */
	footage: {blob: Blob; startSec: number; trimStart: number; trimEnd: number} | null;
	/** Gyro readings, `t` in ms from the timer's start; empty without a gyro. */
	gyro: GyroSample[];
	/** The solve as its card writes it, 0 the timer's start; its moves are shown under the cube video's cube (Pro). */
	reading?: SolutionReading | null;
	onProgress?: (progress: number) => void;
	hold?: () => Promise<void> | null;
	signal?: AbortSignal;
}

const END_CARD_SEC = 2.5;
// The cube video's seconds before the first turn and after the stop.
const CUBE_PRE_ROLL_SEC = 1.2;
const CUBE_POST_ROLL_SEC = 1.4;

/** Makes a solve's video: around the camera's footage, or with the 3D cube in its place. */
export async function makeReelVideo(solve: ReelSolve, opts: MakeReelOptions): Promise<Blob> {
	const {footage} = opts;
	const startSec = footage?.startSec ?? 0;
	const trimStart = footage?.trimStart ?? -CUBE_PRE_ROLL_SEC;
	const trimEnd = footage?.trimEnd ?? solve.timeMs / 1000 + CUBE_POST_ROLL_SEC;
	const startAt = solve.startAt ?? solve.moves[0].completedAt;
	let cube: ReelCube | null = null;
	try {
		const {phases, labels, cases} = phasesFrom(solve.isPro ? solve.stepRows?.() : null);
		const tl = createReelTimeline({
			startState: solve.startState,
			turns: solve.moves.map((m) => ({turn: m.turn, atMs: m.completedAt - startAt})),
			timeMs: solve.timeMs,
			measuredMs: solve.measuredMs,
			phases,
		});
		const rotation = solve.size === 3 ? tl.states.map(crossRotationForState).find((r) => r !== null) ?? '' : '';
		const lang = i18n.language;
		const upper = (key: string) => i18n.t(key).toLocaleUpperCase(lang);
		// The cube video writes a Pro solve's moves under the cube.
		const moves = opts.reading && phases.length ? movesByPhase(opts.reading, phases.map((p) => p.key)) : null;
		cube = await createReelCube({
			size: solve.size,
			faceColors: faceColors(),
			turns: solve.moves.map((m) => ({turn: m.turn, completedAt: m.completedAt - startAt})),
			crossRotation: rotation,
			gyro: opts.gyro,
			reading: opts.reading,
		});
		// The camera's video can go without its corner cube, this one is nothing without it.
		if (!cube && !footage) throw new Error('3D cube unavailable');
		const {style, ...ground} = await cardLook(solve.timerBackground);
		const puzzle = solve.size === 3 ? '3x3' : '2x2';
		const date = (solve.date || new Date()).toLocaleDateString(lang, {day: 'numeric', month: 'short', year: 'numeric'});
		const avatar = await loadCardImage(solve.avatarUrl);
		const look: ReelLook = {
			...ground,
			cube,
			moves,
			pro: solve.isPro,
			cubeLabel: puzzle.toUpperCase(),
			username: solve.username,
			date,
			avatar,
			formatTime: (ms) => getTimeString(ms / 1000),
			formatPhase: (ms) => getTimeString(ms / 1000, 2),
			phaseLabels: labels,
			phaseSkipped: phases.map((p) => p.skipped),
			phaseCases: cases,
			skipLabel: i18n.t('pb_share.card_skip'),
		};
		const showScramble = style.showScramble !== false && !!solve.scramble;
		const scrambleView = style.scrambleView || '2d';
		const scrambleImage =
			showScramble && scrambleView !== 'none'
				? await renderScramblePicture(scrambleView, solve.size, solve.scramble, faceColors(), sanitizeColor(getSetting('cube_outline_color'), DEFAULT_OUTLINE_COLOR))
				: null;

		// The share card with this solve's numbers, drawn once when the footage ends: the PB is
		// known by then (the save decides it a moment after the stop).
		let card: HTMLCanvasElement | null = null;
		const endCard = () => {
			const {dnf, plusTwo} = solve.penalty();
			const finalSec = solve.timeMs / 1000 + (plusTwo ? 2 : 0);
			// A +2 given after the save can take the record back.
			const isPb = !dnf && solve.isNewPb() && (solve.prevPbSec === null || finalSec < solve.prevPbSec);
			// Times show cut to the user's decimals (12.034 reads 12.03), so the gap is taken
			// between the shown values: 12.03 and 5.12 must read -6.91, not -6.90.
			const f = 10 ** (getSetting('timer_decimal_points') ?? 2);
			const shown = (sec: number) => Math.floor(sec * f + 1e-6);
			const diff = isPb && solve.prevPbSec !== null ? (shown(solve.prevPbSec) - shown(finalSec)) / f : null;
			const subtitle = isPb
				? [puzzle, solve.prevPbSec !== null ? i18n.t('solve_reel.prev_pb', {time: getTimeString(solve.prevPbSec)}) : null, diff !== null && diff > 0 ? `-${getTimeString(diff)}` : null]
				: [i18n.t('pb_share.record_single')];
			const data: PbCardData = {
				kind: 'single',
				time: dnf ? 'DNF' : getTimeString(finalSec) + (plusTwo ? '+' : ''),
				puzzle,
				scramble: solve.scramble || undefined,
				username: solve.username || undefined,
				date,
				stats:
					solve.isPro && style.showStats !== false
						? [
								{value: String(tl.totalMoves), label: upper('pb_share.card_turns')},
								{value: tl.finalTps.toFixed(2), label: upper('pb_share.card_tps')},
							]
						: undefined,
				phases:
					solve.isPro && style.showPhases !== false && phases.length
						? phases.map((p, i) => ({
								// Step names are English in every language: Turkish casing would write EOLİNE.
								label: labels[i].toUpperCase(),
								value: p.skipped ? i18n.t('pb_share.card_skip') : getTimeString(p.durationMs / 1000, 2),
								weight: p.durationMs,
							}))
						: undefined,
				labels: {
					title: isPb ? upper('pb_share.card_record') : puzzle,
					subtitle: subtitle.filter(Boolean).join(' · '),
					scramble: upper('pb_share.card_scramble'),
					solves: upper('pb_share.card_solves'),
				},
			};
			const c = document.createElement('canvas');
			c.width = PB_CARD_WIDTH;
			c.height = PB_CARD_HEIGHT;
			drawPbCard(c.getContext('2d')!, data, {
				...ground,
				showScramble,
				showName: style.showName !== false,
				showDate: style.showDate !== false,
				avatar,
				scrambleImage,
			});
			return c;
		};
		// The footage's last frame, so the card fades in over the cube where the tail left it.
		const last = tl.at((trimEnd - startSec) * 1000);

		const composer = await loadComposer();
		return await composer.compose({
			blob: footage?.blob ?? null,
			trimStart,
			trimEnd,
			endSec: END_CARD_SEC + OUTRO_SEC,
			soundUrl: OUTRO_SOUND_URL,
			soundSec: END_CARD_SEC,
			soundGain: OUTRO_SOUND_GAIN,
			clicks: footage ? undefined : clickTimes(solve.moves.map((m) => (m.completedAt - startAt) / 1000)),
			width: REEL_W,
			height: REEL_H,
			bitrate: 6e6,
			drawFrame: (g, video, fileSec) => drawSolveFrame(g, video, tl.at((fileSec - startSec) * 1000), look),
			outroUrl: OUTRO_CLIP_URL,
			outroSec: END_CARD_SEC,
			drawEnd: (g, video, sec, outro) => {
				card ??= endCard();
				if (sec < END_CARD_SEC) drawEndFrame(g, card, video, last, look, sec);
				else drawOutroFrame(g, card, look, sec - END_CARD_SEC, outro);
			},
			onProgress: opts.onProgress,
			hold: opts.hold,
			signal: opts.signal,
		});
	} finally {
		cube?.dispose();
	}
}
