import { isPresetBackgroundId, PresetBackgroundId } from '../../components/timer/timer_background/presets/preset_shaders';
import { getTrimCount } from '../../db/solves/stats/solves/average/window_math';

/**
 * How the user dresses the share card (owner, 2026-12-06: "kullanıcı ne isterse öyle yapsın").
 * A look is kept as a template: up to five, named, saved in the platform setting
 * `pb_card_templates` with the one last picked, so a phone and a computer each keep their own
 * and no schema change is needed. Every field of a look is optional: an unset one follows the
 * timer (its background, the theme's colours), and the built-in default sets none, so a user who
 * never customizes gets a card that looks like their own timer.
 */

export type PbCardBackground = 'theme' | 'preset' | 'photo';
export type PbCardFont = 'archivo' | 'mono' | 'serif' | 'round';
export type PbCardScrambleView = 'none' | '2d' | '3d';

export interface PbCardStyle {
	/** Unset: what the timer shows (a ready-made scene, else the upload, else the theme). */
	background?: PbCardBackground;
	/** Unset: the timer's own scene, else the first one. */
	preset?: PresetBackgroundId;
	/** Hex. Unset: the theme background. Only drawn with the 'theme' background. */
	bgColor?: string;
	/** Hex. Unset: the theme text colour (white over a photo). */
	textColor?: string;
	/** Hex. Unset: the theme primary colour. */
	accentColor?: string;
	font?: PbCardFont;
	/** A single's scramble. Unset: shown. */
	showScramble?: boolean;
	/**
	 * A single's scramble as a picture, a 2D net or the 3D cube, for 2x2 to 7x7 (owner,
	 * 2026-12-09: the user picks, 2D by default). Unset: 2D.
	 */
	scrambleView?: PbCardScrambleView;
	/** Each solve's scramble under an average (owner, 2026-12-06: for those who want them). Unset: hidden. */
	showAvgScrambles?: boolean;
	showName?: boolean;
	showDate?: boolean;
	/** The cube the solve was stamped with (an average's, when all share one). Unset: shown. */
	showCube?: boolean;
	/** A smart cube's moves and TPS. Unset: shown. */
	showStats?: boolean;
	/** A smart cube solve's phases (Cross, F2L, OLL, PLL...). Unset: shown. */
	showPhases?: boolean;
	/** Under each phase its moves and, on a single, the case (OLL 23, N-Perm). Unset: hidden. */
	showPhaseDetails?: boolean;
}

export const PB_CARD_FONTS: PbCardFont[] = ['archivo', 'mono', 'serif', 'round'];
export const PB_CARD_SCRAMBLE_VIEWS: PbCardScrambleView[] = ['none', '2d', '3d'];

/** Canvas font-family stacks; the files are self-hosted (styles/fonts.scss, fonts-google.scss). */
export const PB_CARD_FONT_FAMILY: Record<PbCardFont, string> = {
	archivo: "'Archivo', system-ui, sans-serif",
	mono: "'Roboto Mono', ui-monospace, monospace",
	serif: "'Source Serif 4', Georgia, serif",
	round: "'Nunito', system-ui, sans-serif",
};

/** The weight each face is drawn bold in: the one weight self-hosted for it. */
export const PB_CARD_FONT_WEIGHT: Record<PbCardFont, number> = {
	archivo: 800,
	mono: 700,
	serif: 700,
	round: 800,
};

export const PB_CARD_TEXT_SWATCHES = ['#ffffff', '#111111', '#f5d06f', '#9ad1ff', '#ffb4a2', '#b8f2c4', '#d9c2ff'];
export const PB_CARD_ACCENT_SWATCHES = ['#246bfd', '#41b058', '#ee6a26', '#e23343', '#a259ff', '#f5c518', '#00c2c7'];
export const PB_CARD_BG_SWATCHES = ['#12141c', '#000000', '#1b2a41', '#2d1b3d', '#ffffff', '#f3ede2', '#e8f0ff'];

const HEX = /^#[0-9a-f]{6}$/i;

function hexOrUndefined(value: unknown): string | undefined {
	return typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : undefined;
}

function boolOrUndefined(value: unknown): boolean | undefined {
	return typeof value === 'boolean' ? value : undefined;
}

/** The stored setting, with anything malformed or unknown dropped (it then follows the timer). */
export function normalizePbCardStyle(raw: unknown): PbCardStyle {
	if (!raw || typeof raw !== 'object') return {};
	const r = raw as Record<string, unknown>;
	const style: PbCardStyle = {};
	if (r.background === 'theme' || r.background === 'preset' || r.background === 'photo') style.background = r.background;
	if (isPresetBackgroundId(r.preset)) style.preset = r.preset;
	if (PB_CARD_FONTS.includes(r.font as PbCardFont)) style.font = r.font as PbCardFont;
	if (PB_CARD_SCRAMBLE_VIEWS.includes(r.scrambleView as PbCardScrambleView)) style.scrambleView = r.scrambleView as PbCardScrambleView;
	const bgColor = hexOrUndefined(r.bgColor);
	const textColor = hexOrUndefined(r.textColor);
	const accentColor = hexOrUndefined(r.accentColor);
	if (bgColor) style.bgColor = bgColor;
	if (textColor) style.textColor = textColor;
	if (accentColor) style.accentColor = accentColor;
	for (const key of ['showScramble', 'showAvgScrambles', 'showName', 'showDate', 'showCube', 'showStats', 'showPhases', 'showPhaseDetails'] as const) {
		const value = boolOrUndefined(r[key]);
		if (value !== undefined) style[key] = value;
	}
	return style;
}

/** Saved templates on top of the built-in default (owner, 2026-12-06: "en fazla beş"). */
export const PB_CARD_MAX_TEMPLATES = 5;
export const PB_CARD_TEMPLATE_NAME_MAX = 24;

export interface PbCardTemplate {
	id: string;
	name: string;
	style: PbCardStyle;
}

export interface PbCardTemplates {
	templates: PbCardTemplate[];
	/** The template last picked; null (or one since deleted) is the built-in default. */
	selected: string | null;
}

/** The stored setting, with malformed entries dropped and at most five templates kept. */
export function normalizePbCardTemplates(raw: unknown): PbCardTemplates {
	const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
	const templates: PbCardTemplate[] = [];
	const list = Array.isArray(r.templates) ? r.templates : [];
	for (const item of list) {
		if (templates.length >= PB_CARD_MAX_TEMPLATES) break;
		if (!item || typeof item !== 'object') continue;
		const t = item as Record<string, unknown>;
		if (typeof t.id !== 'string' || !t.id || templates.some((x) => x.id === t.id)) continue;
		const name = typeof t.name === 'string' ? t.name.trim().slice(0, PB_CARD_TEMPLATE_NAME_MAX) : '';
		templates.push({ id: t.id, name, style: normalizePbCardStyle(t.style) });
	}
	const selected = typeof r.selected === 'string' && templates.some((t) => t.id === r.selected) ? r.selected : null;
	return { templates, selected };
}

export interface TimerBackgroundState {
	/** The ready-made scene the timer shows, if any. */
	preset: PresetBackgroundId | null;
	/** Whether the timer has an uploaded picture or video for this kind of screen. */
	hasUpload: boolean;
}

/** The background the card is drawn on: the user's pick when it can be drawn, else the timer's. */
export function resolveCardBackground(style: PbCardStyle, timer: TimerBackgroundState): PbCardBackground {
	if (style.background === 'theme' || style.background === 'preset') return style.background;
	if (style.background === 'photo' && timer.hasUpload) return 'photo';
	if (timer.preset) return 'preset';
	if (timer.hasUpload) return 'photo';
	return 'theme';
}

export function resolveCardPreset(style: PbCardStyle, timer: TimerBackgroundState): PresetBackgroundId {
	return style.preset || timer.preset || 'aurora';
}

export interface AveragePart {
	text: string;
	/** Counted out of the average (the best and worst of an Ao5 or Ao12): shown in parentheses. */
	trimmed: boolean;
	scramble?: string;
}

interface AverageSolve {
	time: number;
	dnf?: boolean;
	ended_at?: number;
	scramble?: string | null;
}

type Timed = { time: number; dnf?: boolean | null; ended_at?: number | null };

/** The window oldest first, and which of it the average drops (the parentheses on the card). */
function trimAverage<T extends Timed>(solves: T[]): { ordered: T[]; trimmedIdx: Set<number> } {
	const ordered = [...solves].sort((a, b) => (a.ended_at || 0) - (b.ended_at || 0));
	const value = (s: T) => (s.dnf ? Infinity : s.time);
	const ranked = ordered.map((_, i) => i).sort((a, b) => value(ordered[a]) - value(ordered[b]) || a - b);
	const k = getTrimCount(ordered.length);
	return { ordered, trimmedIdx: new Set([...ranked.slice(0, k), ...ranked.slice(ranked.length - k)]) };
}

/**
 * The solves an average counts: its window without the ones it drops. The card's moves, TPS and
 * phases come from these (owner, 2026-12-07), so the phases add up to the average shown.
 */
export function countedSolves<T extends Timed>(solves: T[]): T[] {
	const { ordered, trimmedIdx } = trimAverage(solves);
	return ordered.filter((_, i) => !trimmedIdx.has(i));
}

/**
 * The times of an average, oldest first, the trimmed ones in parentheses as the WCA writes
 * them: as many from each end as the stats trim (window_math getTrimCount).
 * A DNF is the worst; of equal times the older one counts as the better.
 */
export function averageParts(solves: AverageSolve[], format: (time: number) => string): AveragePart[] {
	const { ordered, trimmedIdx } = trimAverage(solves);
	return ordered.map((s, i) => {
		const trimmed = trimmedIdx.has(i);
		const text = s.dnf ? 'DNF' : format(s.time);
		return { text: trimmed ? `(${text})` : text, trimmed, scramble: s.scramble || undefined };
	});
}

/** Hex "#rrggbb" to an rgba() string at the given alpha. */
export function hexToRgba(hex: string, alpha: number): string {
	const n = parseInt(hex.slice(1), 16);
	return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function rgbToHex([r, g, b]: [number, number, number]): string {
	return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}
