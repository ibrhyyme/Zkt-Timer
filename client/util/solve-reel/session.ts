import {useSyncExternalStore} from 'react';
import i18n from '../../i18n/i18n';
import {getTimeString} from '../time';
import {getSetting} from '../../db/settings/query';
import {shareImage} from '../save-file';
import {saveVideoToGallery, SaveVideoResult} from '../media-saver';
import {countReel} from './count';
import {loadCardFonts, loadCardImage, loadVideoFrame, renderPresetForCard, renderScramblePicture} from '../../lib/pb_share/card_assets';
import {drawPbCard, PbCardData, PB_CARD_HEIGHT, PB_CARD_WIDTH} from '../../lib/pb_share/render_card';
import {normalizePbCardTemplates, resolveCardBackground, resolveCardPreset} from '../../lib/pb_share/card_style';
import {phaseLabel} from '../../lib/pb_share/solve_data';
import {resolveCardColors} from '../../components/timer/pb_share/useCardLook';
import {isPresetBackgroundId} from '../../components/timer/timer_background/presets/preset_shaders';
import {resolveTimerBackground, TimerBackgroundRowLike} from '../../../shared/timer_background';
import {getStorageURL} from '../storage';
import {getStore} from '../../components/store';
import {DEFAULT_NXN_COLORS, DEFAULT_OUTLINE_COLOR, migrateLegacyNxnColors, sanitizeColor, sanitizeColors} from '../cube_colors/palette';
import {gyroSamplesBetween} from '../smart_cube/gyro_recorder';
import {crossRotationForState} from '../../components/solve_info/util/cross_rotation';
import {arm, disarm, Facing, markSolveStart, takeSolveRecording, cancelSolve, recorderSupported} from './recorder';
import {createReelTimeline, ReelPhase} from './timeline';
import {drawSolveFrame, drawEndFrame, drawOutroFrame, ReelLook, REEL_W, REEL_H} from './draw';
import {OUTRO_CLIP_URL, OUTRO_SEC, OUTRO_SOUND_GAIN, OUTRO_SOUND_URL} from './outro';
import {createReelCube, ReelCube} from './cube3d';
import {findTurnOnset} from './audio_anchor';
import {loadComposer} from './compose';

export interface ReelState {
	armed: boolean;
	arming: boolean;
	silent: boolean;
	facing: Facing;
	error: 'denied' | 'unsupported' | 'failed' | null;
	solving: boolean;
	/** Make a video of every solve; off, a solve only offers one and makeReel() starts it. */
	auto: boolean;
	job: null | {status: 'offered' | 'recording' | 'composing' | 'ready' | 'failed'; progress: number; blob?: Blob; pro?: boolean; saved?: boolean};
	/** The job was thrown away and can still be brought back with undoDiscard() for UNDO_MS; its work waits meanwhile. */
	discarded: boolean;
}

export interface StepRow {
	step_name: string;
	parent_name?: string | null;
	step_index?: number | null;
	total_time: number;
	turn_count?: number | null;
	skipped?: boolean;
}

export interface ReelSolve {
	/** Moves with fitted epoch timestamps, first move = timer start. */
	moves: {turn: string; completedAt: number}[];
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
	/** Read when the last frame is drawn: the save decides it a moment after the stop. */
	isNewPb: () => boolean;
}

const IDLE_OFF_MS = 5 * 60 * 1000;
// Seconds of video before the start, and of footage kept after the stop (owner, 2026-12-21:
// the video should not cut the moment the cube is solved).
const PRE_ROLL_SEC = 2;
const POST_ROLL_SEC = 1.8;
const TAIL_MS = 2000;
const END_CARD_SEC = 2.5;
// Where the start lands when the turn's click is not found in the sound.
const DEFAULT_LAG_SEC = 0.15;
/** How long a thrown away video can be brought back. */
export const UNDO_MS = 5000;

const AUTO_KEY = 'zkt_solve_reel_auto';

function readAuto(): boolean {
	try {
		return localStorage.getItem(AUTO_KEY) === '1';
	} catch {
		return false;
	}
}

let state: ReelState = {armed: false, arming: false, silent: false, facing: 'user', error: null, solving: false, auto: readAuto(), job: null, discarded: false};
const listeners = new Set<() => void>();
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let jobId = 0;
// Stops the running job's video work; replaced with each job.
let jobAbort: AbortController | null = null;
let discardTimer: ReturnType<typeof setTimeout> | null = null;
// Pending while a thrown away video can still come back: the job waits on it, so scrambling for
// the next solve has the phone to itself.
let hold: Gate | null = null;
// Pending while a solve's video is offered and not asked for: the footage waits, nothing is made.
let offer: Gate | null = null;
// Wall-clock time the timer started; the recording is stamped on the same clock.
let solveStartWall: number | null = null;

interface Gate {
	done: Promise<void>;
	release: () => void;
}

function gate(): Gate {
	let release = () => {};
	const done = new Promise<void>((resolve) => (release = resolve));
	return {done, release};
}

function set(patch: Partial<ReelState>) {
	state = {...state, ...patch};
	listeners.forEach((l) => l());
}

export function useReelState(): ReelState {
	return useSyncExternalStore(
		(l) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
		() => state,
		() => state
	);
}

export function reelAvailable(): boolean {
	return typeof window !== 'undefined' && recorderSupported();
}

function touchIdle() {
	if (idleTimer) clearTimeout(idleTimer);
	idleTimer = setTimeout(() => {
		if (!state.solving) stopCamera();
	}, IDLE_OFF_MS);
}

/** Turns the camera on. Resolves with what went wrong, or null. */
export async function startReel(facing: Facing = state.facing): Promise<ReelState['error']> {
	if (state.arming) return null;
	set({arming: true, error: null, facing});
	// Lost mid solve: `solving` stays on, and reelSolveEnded shows that no video came of it.
	const r = await arm(facing, () => set({armed: false}));
	if (r.cancelled) return null;
	set({arming: false, armed: r.ok, silent: !!r.silent, error: r.ok ? null : r.error || 'failed'});
	if (!r.ok) return state.error;
	touchIdle();
	// Fetch the composer while the user inspects and solves, so the bar moves as soon as the solve ends.
	void loadComposer().catch(() => {});
	return null;
}

/** Drops the current job for good: its video work stops and a pending discard settles. */
function endJob() {
	jobId++;
	jobAbort?.abort();
	jobAbort = null;
	offer?.release();
	offer = null;
	settleDiscard();
}

/** Ends the undo window; a job waiting on it goes on (or stops, when it was aborted first). */
function settleDiscard() {
	if (discardTimer) clearTimeout(discardTimer);
	discardTimer = null;
	hold?.release();
	hold = null;
}

/**
 * Turns the camera off. A video ready or being made stays until the user drops it or the next
 * solve starts: the cube going to sleep or the idle switch-off must not take it away.
 */
export function stopCamera() {
	if (idleTimer) clearTimeout(idleTimer);
	idleTimer = null;
	solveStartWall = null;
	disarm();
	set({arming: false, armed: false, solving: false});
}

/** Turns the camera off and drops the video. */
export function stopReel() {
	stopCamera();
	endJob();
	set({job: null, discarded: false});
}

export function flipCamera() {
	return startReel(state.facing === 'user' ? 'environment' : 'user');
}

export function reelSolveStarted(wallMs: number) {
	endJob();
	set({solving: state.armed, job: null, discarded: false});
	if (!state.armed) return;
	solveStartWall = wallMs;
	markSolveStart(wallMs);
}

export function reelSolveAbandoned() {
	solveStartWall = null;
	set({solving: false});
	if (!state.armed) return;
	cancelSolve();
	touchIdle();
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
function phasesFrom(rows: StepRow[] | null | undefined): {phases: ReelPhase[]; labels: string[]} {
	const steps = (rows || []).filter((r) => r.step_name && r.step_name !== 'inspection' && r.step_name !== 'full');
	const parents = new Set(steps.map((r) => r.parent_name).filter(Boolean));
	const leaves = steps.filter((r) => !parents.has(r.step_name)).sort((a, b) => (a.step_index ?? 0) - (b.step_index ?? 0));
	if (leaves.length < 2) return {phases: [], labels: []};
	return {
		phases: leaves.map((r) => ({key: r.step_name, durationMs: Math.round(Math.max(0, r.total_time) * 1000), skipped: !!r.skipped})),
		labels: leaves.map((r) => stepLabel(r.step_name)),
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

async function decodeLag(blob: Blob, expectedSec: number): Promise<number | null> {
	try {
		// Offline: it only decodes, and unlike a live context there is nothing to leave open on a failure.
		const buf = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer());
		const onset = findTurnOnset(buf.getChannelData(0), buf.sampleRate, expectedSec + 0.1);
		if (onset === null) return null;
		const lag = onset - expectedSec;
		return lag > -0.2 && lag < 0.6 ? lag : null;
	} catch {
		return null;
	}
}

export async function reelSolveEnded(solve: ReelSolve) {
	if (!state.armed) {
		// The camera went away during the solve.
		if (state.solving) set({solving: false, job: {status: 'failed', progress: 0}});
		return;
	}
	endJob();
	const id = jobId;
	const abort = (jobAbort = new AbortController());
	// Turn stamps are on the cube driver's clock (performance.now on some cubes), not the wall
	// clock the recording uses: only their spacing is used, the start comes from the timer.
	const startWall = solveStartWall ?? Date.now() - solve.timeMs;
	solveStartWall = null;
	if (!state.auto) offer = gate();
	set({solving: false, job: {status: state.auto ? 'recording' : 'offered', progress: 0}});
	touchIdle();

	let cube: ReelCube | null = null;
	try {
		const rec = await takeSolveRecording(TAIL_MS);
		// Read now: the recorder's buffer moves on while the video waits to be asked for.
		const gyro = gyroSamplesBetween(startWall - 2000, startWall + solve.timeMs + TAIL_MS + 500);
		await offer?.done;
		await hold?.done;
		if (id !== jobId) return;
		if (!rec) throw new Error('no recording');
		set({job: {status: 'composing', progress: 0}});
		const firstTurnAt = solve.moves[0].completedAt;
		const expected = (startWall - rec.startedAt) / 1000;
		const lag = state.silent ? null : await decodeLag(rec.blob, expected);
		const startSec = expected + (lag ?? DEFAULT_LAG_SEC);
		const trimStart = Math.max(0, startSec - PRE_ROLL_SEC);
		const trimEnd = Math.min(rec.lengthSec, startSec + solve.timeMs / 1000 + POST_ROLL_SEC);
		console.debug('[solve-reel]', {expected, lag, trimStart, trimEnd, length: rec.lengthSec});

		const {phases, labels} = solve.isPro ? phasesFrom(solve.stepRows?.()) : {phases: [], labels: []};
		const tl = createReelTimeline({
			startState: solve.startState,
			turns: solve.moves.map((m) => ({turn: m.turn, atMs: m.completedAt - firstTurnAt})),
			timeMs: solve.timeMs,
			measuredMs: solve.measuredMs,
			phases,
		});
		const rotation = solve.size === 3 ? tl.states.map(crossRotationForState).find((r) => r !== null) ?? '' : '';
		const lang = i18n.language;
		const upper = (key: string) => i18n.t(key).toLocaleUpperCase(lang);
		cube = await createReelCube({
			size: solve.size,
			faceColors: faceColors(),
			turns: solve.moves.map((m) => ({turn: m.turn, completedAt: m.completedAt - firstTurnAt})),
			crossRotation: rotation,
			gyro: gyro.map((g) => ({...g, t: g.t - startWall})),
		});
		const {style, ...ground} = await cardLook(solve.timerBackground);
		const puzzle = solve.size === 3 ? '3x3' : '2x2';
		const date = new Date().toLocaleDateString(lang, {day: 'numeric', month: 'short', year: 'numeric'});
		const avatar = await loadCardImage(solve.avatarUrl);
		const look: ReelLook = {
			...ground,
			cube,
			pro: solve.isPro,
			cubeLabel: puzzle.toUpperCase(),
			username: solve.username,
			date,
			avatar,
			formatTime: (ms) => getTimeString(ms / 1000),
			formatPhase: (ms) => getTimeString(ms / 1000, 2),
			phaseLabels: labels,
			phaseSkipped: phases.map((p) => p.skipped),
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
		const blob = await composer.compose({
			blob: rec.blob,
			trimStart,
			trimEnd,
			endSec: END_CARD_SEC + OUTRO_SEC,
			soundUrl: OUTRO_SOUND_URL,
			soundSec: END_CARD_SEC,
			soundGain: OUTRO_SOUND_GAIN,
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
			onProgress: (p) => {
				if (id === jobId) set({job: {status: 'composing', progress: p}});
			},
			hold: () => hold && hold.done,
			signal: abort.signal,
		});
		if (id !== jobId) return;
		set({job: {status: 'ready', progress: 1, blob, pro: solve.isPro}});
	} catch (e) {
		if (abort.signal.aborted) return;
		console.warn('[solve-reel] failed', e);
		if (id === jobId) set({job: {status: 'failed', progress: 0}});
	} finally {
		cube?.dispose();
	}
}

/** Makes the video the last solve offered. */
export function makeReel() {
	if (state.job?.status !== 'offered') return;
	set({job: {status: 'recording', progress: 0}});
	offer?.release();
	offer = null;
}

/** Remembers on this device whether every solve gets a video; turned on, a waiting offer is taken. */
export function setReelAuto(auto: boolean) {
	try {
		localStorage.setItem(AUTO_KEY, auto ? '1' : '0');
	} catch {
		// Storage full or blocked: the choice lasts for this visit only.
	}
	set({auto});
	if (auto) makeReel();
}

function reelFileName(): string {
	return `zkt-timer-${Date.now()}.mp4`;
}

export async function shareReel() {
	const blob = state.job?.blob;
	if (!blob) return;
	const result = await shareImage(blob, reelFileName());
	if (result === 'shared') countReel('shared');
	else if (result === 'downloaded') countReel('saved');
}

export async function saveReel(): Promise<SaveVideoResult | null> {
	const blob = state.job?.blob;
	if (!blob) return null;
	const result = await saveVideoToGallery(blob, reelFileName());
	// A browser download is the save there (Android shows it in the gallery).
	if (result === 'saved' || result === 'downloaded') {
		countReel('saved');
		// Kept with the video, so it still reads saved after a discard and undo.
		if (state.job?.blob === blob) set({job: {...state.job, saved: true}});
	} else if (result === 'shared') countReel('shared');
	return result;
}

/** Hides the video and holds its work; it is dropped after UNDO_MS unless undoDiscard() brings it back. */
export function discardReel() {
	if (!state.job || state.discarded) return;
	set({discarded: true});
	hold = gate();
	discardTimer = setTimeout(() => {
		endJob();
		set({job: null, discarded: false});
	}, UNDO_MS);
}

/** Brings back a discarded video where it stood: the work goes on, or it is ready. */
export function undoDiscard() {
	if (!state.discarded) return;
	settleDiscard();
	set({discarded: false});
}
