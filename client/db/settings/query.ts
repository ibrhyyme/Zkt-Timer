import { getSettingsDb, SettingValue } from './init';
import { CustomCubeType } from '../../@types/generated/graphql';
import { TimerModuleType } from '../../components/timer/@types/enums';
import { APP_THEME_PRESETS } from '../../util/themes/theme_consts';
import { MultiPhaseMethod } from '../../../shared/util/solve/multiphase';
import { TILE_LIMITS } from '../../components/timer/tiles/layout';
import type { TileMap } from '../../components/timer/tiles/layout';
import type { TimerSize } from '../../components/timer/helpers/timer_scale';
import { effectiveTimerType } from '../../components/timer/helpers/timer_type_catalog';
import type { WiredBrand } from '../../components/timer/helpers/timer_type_catalog';
import { getDeviceProfile } from '../../util/device-profile';
import type { WarmupAutoSaveMode, WarmupThresholds } from '../../lib/warmup/auto_save';
import {
	DEFAULT_NXN_COLORS,
	DEFAULT_SQ1_COLORS,
	DEFAULT_CLOCK_COLORS,
	DEFAULT_FTO_COLORS,
	DEFAULT_OUTLINE_COLOR,
} from '../../util/cube_colors/palette';

export type TimerLayoutPosition = 'bottom' | 'left' | 'right';

export interface AllSettings {
	// Backend
	focus_mode: boolean;
	freeze_time: number;
	inspection: boolean;
	manual_entry: boolean;
	inspection_delay: number;
	inverse_time_list: boolean;
	hide_time_when_solving: boolean;
	inspection_auto_start: boolean;
	nav_collapsed: boolean;
	timer_decimal_points: number;
	pb_confetti: boolean;
	play_inspection_sound: boolean;
	zero_out_time_after_solve: boolean;
	confirm_delete_solve: boolean;
	confirm_delete_season: boolean;
	use_space_with_smart_cube: boolean;
	use_2d_scramble_visual: boolean;
	require_period_in_manual_time_entry: boolean;
	cube_type: string;
	session_id: string;
	custom_cube_types: CustomCubeType[];
	locked_scramble: string;
	locked_scramble_bucket: string | null; // Cube type and subset it was locked in (scramble_lock.ts)
	/** Desktop timer size per screen, by screenKey ('1920x1080'). No entry: DEFAULT_TIMER_SIZE (timer/helpers/timer_scale.ts). */
	timer_size_by_screen: Record<string, TimerSize>;
	smart_cube_size: number;
	stackmat_auto_inspection: number; // 0 = off, >0 = delay time (seconds)
	stackmat_auto_inspection_warning_shown: boolean; // Was warning modal shown?
	qiyi_auto_inspection: boolean; // QiYi Timer restart one-click inspection combined start
	qiyi_auto_inspection_warning_shown: boolean; // Was warning modal shown?

	// Local
	haptic_feedback: boolean;
	// 'magnet' is the Magnet Timer (native app only). What a stored value means on the current
	// device is decided on read by timer_type_catalog.ts effectiveTimerType.
	timer_type: 'keyboard' | 'smart' | 'stackmat' | 'gantimer' | 'qiyitimer' | 'virtual' | 'magnet' | 'camera' | 'watch';
	/**
	 * Which wired timer the desktop dropdown shows as checked. Both run on the StackMat engine
	 * (timer_type 'stackmat'); the brand only picks the label. A platform setting (prefs blob),
	 * so no schema change.
	 */
	wired_timer_brand: WiredBrand;
	/**
	 * Hold a keyboard Space release back for a moment, so a remote desktop or streaming
	 * tool that forwards a held key's auto-repeat as keyup + keydown pairs cannot start
	 * and stop the timer by itself. Off by default because it delays every start. A
	 * platform setting (prefs blob), so no schema change. See
	 * components/timer/helpers/key_release.ts.
	 */
	remote_input_compat: boolean;
	/**
	 * After a 3x3 solve, say when the scramble hid an unusually short cross or XCross
	 * (components/timer/helpers/shortcut_hint.tsx). On by default. A platform setting
	 * (prefs blob), so no schema change.
	 */
	shortcut_hint: boolean;
	/** The hint also speaks its punch (public/audio/shortcut/). Platform setting, on. */
	shortcut_hint_voice: boolean;
	/**
	 * Master switch over every sound the timer makes: inspection calls, the shortcut hint
	 * voice and the smart cube scramble beep. Off silences all of them whatever their own
	 * setting says (lib/sounds.ts). Platform setting, on.
	 */
	sounds_enabled: boolean;
	/** The beep when a smart cube scramble is complete. Platform setting, on. */
	smart_cube_scramble_sound: boolean;
	/** The Kamera Timer's click at the start and beep at the camera's stop. Platform setting, on. */
	camera_timer_sound: boolean;
	/**
	 * Warm-up mode auto-save (rules in lib/warmup/auto_save.ts). 'pb' saves a warm-up solve
	 * that would be a new single PB; 'threshold' also saves one at or under the bucket's time
	 * in `warmup_auto_save_thresholds`. Platform settings (prefs blob), so no schema change.
	 */
	warmup_auto_save: WarmupAutoSaveMode;
	/** Seconds per bucket, keyed by warmupBucketKey (cube type + subset). */
	warmup_auto_save_thresholds: WarmupThresholds;

	// Virtual cube (cstimer's vrc* options). All platform settings, so they live
	// in the desktop_prefs / mobile_prefs blob and need no schema change.
	/** Animation duration per move in ms. 0 means no animation at all. */
	virtual_cube_speed: number;
	/** Starting camera orientation, cstimer's vrcOri: '6,12' is UF, '10,11' is URF. */
	virtual_cube_orientation: string;
	/** Which method the solve is split into for phase timing, cstimer's vrcMP. */
	virtual_cube_multi_phase: string;
	/** Two bits (colours, borders) for greying a huge cube's interior, cstimer's vrcAH. */
	virtual_cube_big_visibility: string;
	/** Keyboard layout the move keys are mapped through, cstimer's vrcKBL. */
	virtual_cube_keyboard_layout: string;
	/** Rendered side length in CSS pixels. */
	virtual_cube_size: number;
	timer_layout: TimerLayoutPosition;
	timer_module_count: number;
	/**
	 * Desktop module placement, one entry per module: which zone it sits in (left rail,
	 * right rail, bottom bar, or floating) and, when floating, its box in CSS pixels.
	 *
	 * Null means "nothing has been dragged yet" and the layout is derived from the older
	 * `timer_layout` + `timer_modules` + `timer_module_count` instead, so shipping this
	 * never rearranges a timer somebody already arranged. See components/timer/tiles.
	 */
	timer_tiles: TileMap | null;
	/** Width of the side rails in CSS pixels. Dragged from the rail's inner edge. */
	timer_rail_width: number;
	/** Height of the bottom module bar in CSS pixels. Dragged from its top edge. */
	timer_dock_height: number;
	stackmat_id: string;
	timer_time_size: number;
	timer_scramble_size: number;
	/**
	 * Sticker colours, one array per puzzle family, in the face order documented in
	 * `util/cube_colors/palette.ts`. Every drawing surface reads these; the settings screen
	 * under Colours is the only thing that writes them.
	 */
	cube_face_colors: string[];
	sq1_face_colors: string[];
	clock_colors: string[];
	fto_face_colors: string[];
	/** Outline every net and dial is drawn with. Settable because a dark sticker on a black
	 * outline loses its borders, which is what happens the moment a user picks black. */
	cube_outline_color: string;
	primary_color: string;
	secondary_color: string;
	text_color: string;
	background_color: string;
	module_color: string;
	button_color: string;
	timer_modules: TimerModuleType[];
	mobile_timer_modules: TimerModuleType[];
	/**
	 * Average columns of the desktop solves grid, as window sizes ([5, 12] = ao5, ao12).
	 * Platform setting (prefs blob), so no schema change. Read through
	 * sanitizeHistoryColumns (modules/history/history_columns.ts).
	 */
	history_columns: number[];
	/**
	 * Rows of the timer's stats table, as window sizes ([3, 5, 12] = mo3, ao5, ao12). Null
	 * until the user picks: then the old stats blocks or the default decide (resolveTableRows
	 * in modules/quick_stats/stats_table.ts). Platform setting, no schema change.
	 */
	stats_table_rows: number[] | null;
	/** Extra columns of the stats table (worst, bpa, wpa, target). Null works as for the rows. */
	stats_table_columns: string[] | null;

	hide_mobile_timer_footer: boolean;
	timer_avg_main: string;
	timer_avg_1: string;
	timer_avg_2: string;
	timer_avg_3: string;
	timer_avg_4: string;
	timer_avg_5: string;
	timer_avg_6: string;
	scramble_subset: string | null;
	scramble_top_color: string | null;
	scramble_monospace: boolean;
	scramble_alignment: 'left' | 'center' | 'right';
	scramble_click_action: 'none' | 'copy' | 'next';
	scramble_color_neutral: 'none' | 'dual' | 'six';
	highlight_pbs: 'off' | 'color' | 'bold';
	/**
	 * Ready-made timer background (Appearance), an id from
	 * components/timer/timer_background/presets, or null for none. Overrides an uploaded
	 * background while set. Platform setting (prefs blob), so a phone and a computer each
	 * keep their own and no schema change is needed.
	 */
	timer_bg_preset: string | null;
	/** Whether the ready-made background moves. Off, it is drawn once as a still picture. */
	timer_bg_motion: boolean;
	/**
	 * The share card's saved templates and the one last picked (lib/pb_share/card_style.ts, read
	 * through normalizePbCardTemplates). Null: none saved, the built-in default (follows the
	 * timer) is used. A platform setting (prefs blob), so no schema change.
	 */
	pb_card_templates: Record<string, unknown> | null;
	/**
	 * Klima Kavgası in friendly rooms: the frost / heat effects and the AC beep on this
	 * screen. Platform settings (prefs blob): a phone and a computer each keep their own.
	 */
	room_climate_effects: boolean;
	room_climate_sound: boolean;
	/**
	 * Solve list colours (Appearance > Lists), RGB triplets like the theme colours. Null
	 * follows the theme: the list keeps the secondary colour for a time and the primary
	 * colour for a PB, which is what it always used. Platform settings (prefs blob), so
	 * no schema change. Applied as CSS variables by components/layout/themes.ts.
	 */
	solve_time_color: string | null;
	solve_pb_color: string | null;
	inspection_except_bld: boolean;
	// Manual phase splitting on the keyboard/touch timer. 1 = off, 2-6 = number of
	// phases the solve is split into. See shared/util/solve/multiphase.ts.
	multi_phase_count: number;
	multi_phase_method: MultiPhaseMethod;
	// Only read when the method is 'custom'. One entry per phase, empty means "Phase N".
	multi_phase_custom_labels: string[];
	smart_cube_analysis_mode: string;
	smart_cube_method: string;
	smart_cube_show_recognition: boolean;
	smart_cube_show: boolean;
	/**
	 * Finish a solve when the cube reported two turns in the wrong order (see
	 * client/util/smart_cube/move_order_fix.ts). Off by default: it ends the solve on
	 * inference rather than on a state the cube confirmed, so a wrong call costs a real
	 * attempt. cstimer ships the same heuristic the same way.
	 */
	smart_cube_move_order_fix: boolean;
	/**
	 * +2 when a turn right after the solving one leaves the cube unsolved. Only where the cube
	 * stops the timer; solve_engine.ts decides.
	 */
	smart_cube_overturn_penalty: boolean;
	/**
	 * Seconds added to every smart cube solve ("İlave süre", 0 to 5 in hundredths), for
	 * users who do not trust the cube's own stop. Not a penalty and not stored anywhere
	 * else: the recorded time simply includes it. A platform setting, so no schema
	 * change. See components/timer/helpers/smart_time_offset.ts.
	 */
	smart_cube_time_offset: number;
	/**
	 * Watch Timer: seconds the hand rests still on the table before the watch turns ready
	 * (1.0 to 3.0, the watch's own default 1.5). Sent to the watch in its application context.
	 * A platform setting (prefs blob), so no schema change.
	 */
	watch_ready_hold: number;

	// Streamer Mode: mirror only the time display (scaleX(-1)) so a streamer's
	// front camera flips it back to readable. Gated to admin + one streamer in UI.
	streamer_mode: boolean;

	// User's custom defaults — current value is saved here with "Set Default" button.
	// "Reset" button returns to this first, or to factory default if not set.
	timer_scramble_size_user_default: number | null;
	timer_time_size_user_default: number | null;
	smart_cube_size_user_default: number | null;

	/**
	 * Algorithm trainer settings (Standard and Smart Cube modes) as one JSON blob, see
	 * client/util/trainer/trainer_options_sync.ts. A GLOBAL setting with its own column, so a
	 * toggle switched off on the desktop is off on the phone too. Null until the user first
	 * changes a trainer setting.
	 */
	trainer_options: string | null;
}

const defaultSettings: AllSettings = {
	focus_mode: false,
	freeze_time: 0.2,
	inspection: false,
	manual_entry: false,
	inspection_delay: 15,
	inverse_time_list: false,
	hide_time_when_solving: false,
	inspection_auto_start: false,
	nav_collapsed: false,
	timer_decimal_points: 2,
	pb_confetti: true,
	play_inspection_sound: false,
	zero_out_time_after_solve: false,
	confirm_delete_solve: false,
	confirm_delete_season: false,
	use_space_with_smart_cube: false,
	use_2d_scramble_visual: true,
	require_period_in_manual_time_entry: false,
	cube_type: 'wca',
	session_id: null,
	locked_scramble: null,
	locked_scramble_bucket: null,
	timer_size_by_screen: {},
	custom_cube_types: [],

	haptic_feedback: true,
	timer_type: 'keyboard',
	wired_timer_brand: 'stackmat',
	remote_input_compat: false,
	shortcut_hint: true,
	shortcut_hint_voice: true,
	sounds_enabled: true,
	smart_cube_scramble_sound: true,
	camera_timer_sound: true,
	warmup_auto_save: 'pb',
	warmup_auto_save_thresholds: {},
	timer_module_count: 3,
	timer_layout: 'bottom',
	timer_tiles: null,
	timer_rail_width: TILE_LIMITS.railDefault,
	timer_dock_height: TILE_LIMITS.dockDefault,
	stackmat_id: '',
	timer_time_size: 90,
	timer_scramble_size: 19,
	timer_modules: [
		TimerModuleType.HISTORY,
		TimerModuleType.STATS,
		TimerModuleType.SCRAMBLE,
		TimerModuleType.LAST_SOLVE,
		TimerModuleType.TIME_DISTRO,
		TimerModuleType.CONSISTENCY,
		TimerModuleType.SOLVE_GRAPH,
	],
	mobile_timer_modules: [
		TimerModuleType.HISTORY,
		TimerModuleType.SCRAMBLE,
	],
	history_columns: [5, 12],
	stats_table_rows: null,
	stats_table_columns: null,

	// Face orders are documented in util/cube_colors/palette.ts. Sourced from there rather
	// than retyped, so a default only ever changes in one place.
	cube_face_colors: DEFAULT_NXN_COLORS,
	sq1_face_colors: DEFAULT_SQ1_COLORS,
	clock_colors: DEFAULT_CLOCK_COLORS,
	fto_face_colors: DEFAULT_FTO_COLORS,
	cube_outline_color: DEFAULT_OUTLINE_COLOR,

	// User-defined values
	...APP_THEME_PRESETS.dark.values,

	hide_mobile_timer_footer: true,
	timer_avg_main: 'pb',
	timer_avg_1: 'avg',
	timer_avg_2: 'worst',
	timer_avg_3: 'ao5',
	timer_avg_4: 'ao5pb',
	timer_avg_5: 'ao10',
	timer_avg_6: 'ao50',

	smart_cube_size: 400,

	// Virtual cube. Defaults mirror cstimer's own (vrcSpeed 100 = "10", UF view,
	// no phase splitting, everything visible on huge cubes).
	virtual_cube_speed: 100,
	virtual_cube_orientation: '6,12',
	virtual_cube_multi_phase: 'n',
	virtual_cube_big_visibility: '11',
	virtual_cube_keyboard_layout: 'qwerty',
	virtual_cube_size: 400,

	stackmat_auto_inspection: 0, // 0 = off, default 2 seconds when active
	stackmat_auto_inspection_warning_shown: false,
	qiyi_auto_inspection: true, // default on (device restart one-click reset + inspection combined)
	qiyi_auto_inspection_warning_shown: false,
	scramble_subset: '333',
	scramble_top_color: null, // 'U' | 'D' | 'F' | 'B' | 'R' | 'L' | null (default white/U)
	scramble_monospace: true,
	scramble_alignment: 'center',
	scramble_click_action: 'none',
	scramble_color_neutral: 'none',
	highlight_pbs: 'color',
	timer_bg_preset: null,
	timer_bg_motion: true,
	pb_card_templates: null,
	room_climate_effects: true,
	room_climate_sound: true,
	solve_time_color: null,
	solve_pb_color: null,
	inspection_except_bld: false,
	multi_phase_count: 1,
	multi_phase_method: 'cfop',
	multi_phase_custom_labels: [],
	// How finely the breakdown is displayed. Purely a view preference — changing
	// it never alters stored data, which is why it lives in quick settings.
	smart_cube_analysis_mode: 'cffffop', // 'none' | 'cfop' | 'cf_plus_op' | 'cffffop' | 'cffffoopp'
	// Which method the user solves with, written onto every solve as method_name.
	// Defaults to 'auto': the method is inferred from the solve itself, because a
	// setting can be stale while the states the cube passed through cannot lie.
	smart_cube_method: 'auto', // 'auto' | 'cfop' | 'roux' | 'zz'
	smart_cube_show_recognition: false,
	smart_cube_show: true,
	smart_cube_move_order_fix: false,
	smart_cube_overturn_penalty: true,
	smart_cube_time_offset: 0,
	watch_ready_hold: 1.5,
	streamer_mode: false,

	timer_scramble_size_user_default: null,
	timer_time_size_user_default: null,
	smart_cube_size_user_default: null,

	trainer_options: null,
};

// Responsive default values for mobile devices
const mobileDefaultOverrides: Partial<AllSettings> = {
	timer_time_size: 60,
	timer_scramble_size: 17,
	smart_cube_size: 185,
	virtual_cube_size: 185,
};

function isMobileViewport(): boolean {
	// Same breakpoint as HeaderNav and Nav: < 1024 (folded phone open screen included)
	// or short landscape (innerHeight <= 500 — landscape phone)
	if (typeof window === 'undefined') return false;
	return window.innerWidth < 1024 || window.innerHeight <= 500;
}

export function getDefaultSetting<T extends keyof AllSettings>(key: T): AllSettings[T] {
	if (isMobileViewport() && key in mobileDefaultOverrides) {
		return mobileDefaultOverrides[key] as AllSettings[T];
	}
	return defaultSettings[key];
}

export const viewportDependentKeys = new Set<keyof AllSettings>(
	Object.keys(mobileDefaultOverrides) as (keyof AllSettings)[]
);

export { isMobileViewport };

export function getDefaultSettings() {
	if (isMobileViewport()) {
		return { ...defaultSettings, ...mobileDefaultOverrides };
	}
	return defaultSettings;
}

/**
 * @param raw skip the per-device reading of timer_type (effectiveTimerType). Only the sync
 *   layer passes it: the prefs blob must carry the stored value, or a tablet would overwrite
 *   the desktop's wired timer and mobile web the app's Magnet Timer with 'keyboard'.
 */
export function getSettings(raw = false): AllSettings {
	const settingsDb = getSettingsDb();
	const settings: Partial<AllSettings> = {};

	let settingsData: any = settingsDb?.data;
	if (!settingsDb || !settingsData) {
		settingsData = Object.keys(defaultSettings).map((key) => ({ id: key, value: getDefaultSetting(key as keyof AllSettings) }));
	}
	settingsData.forEach((setting) => {
		settings[setting.id] = setting.value;
	});

	// Migration: 'moyutimer' timer type removed — coerce legacy value.
	if (settings.timer_type === ('moyutimer' as AllSettings['timer_type'])) {
		settings.timer_type = 'keyboard';
	}

	// Migration: 'qiyiwired' merged into 'stackmat'. QYtoys speaks the same 1200 Hz
	// protocol on the same audio input and shares the same stackmat_id, so the two
	// values never carried any runtime difference — only a label. Coerced on read so
	// a stored QYtoys selection keeps working rather than falling back to keyboard.
	if (settings.timer_type === ('qiyiwired' as AllSettings['timer_type'])) {
		settings.timer_type = 'stackmat';
		// A QYtoys selection from before the merge: keep showing it as the QiYi wired timer.
		if (!settings.wired_timer_brand) settings.wired_timer_brand = 'qiyi';
	}

	if (!raw && settings.timer_type) {
		settings.timer_type = effectiveTimerType(settings.timer_type, getDeviceProfile());
	}

	return settings as AllSettings;
}

export function getSetting<T extends keyof AllSettings>(key: T): AllSettings[T] {
	const settingsDb = getSettingsDb();

	if (!key) {
		return null;
	}

	const defaultValue = getDefaultSetting(key);
	if (!settingsDb) {
		return defaultValue;
	}

	const result: SettingValue = settingsDb.findOne({
		id: key,
	});

	if (!result && key === 'wired_timer_brand') {
		// A QYtoys selection from before the merge carries no brand: show it as the QiYi wired timer.
		const stored: SettingValue = settingsDb.findOne({ id: 'timer_type' });
		if (stored?.value === 'qiyiwired') return 'qiyi' as AllSettings[T];
	}

	if (!result) {
		return defaultValue;
	}

	// Migration: the 'moyutimer' timer type was removed.
	// Coerce any legacy stored value to 'keyboard' on read so old users aren't stuck on a dead type.
	if (key === 'timer_type' && result.value === 'moyutimer') {
		return 'keyboard' as AllSettings[T];
	}

	// Migration: 'qiyiwired' merged into 'stackmat' (same protocol, same device id).
	if (key === 'timer_type' && result.value === 'qiyiwired') {
		return effectiveTimerType('stackmat', getDeviceProfile()) as AllSettings[T];
	}

	// What the stored input means on this device (read only, never written back).
	if (key === 'timer_type') {
		return effectiveTimerType(result.value as AllSettings['timer_type'], getDeviceProfile()) as AllSettings[T];
	}

	return result?.value;
}

// --- Platform-aware settings sync ---
//
// Settings split into three buckets:
//  - GLOBAL: one value shared across all devices (stored in Setting columns).
//  - LOCAL_ONLY: never leaves the device (transient state, e.g. locked scramble).
//  - PLATFORM (everything else): synced to the server BUT separated per platform
//    (desktop_prefs / mobile_prefs JSON blobs). PC settings sync across PCs,
//    mobile settings across mobiles.
//
// `getSetting`/`setSetting` signatures are unchanged — bucketing happens in the
// load (getAllSettings) and write (setSettingApi) layers.

// Shared across all devices — "state/data" rather than per-device preference.
// NOTE: `locale` is NOT here because it isn't an AllSettings key (i18n handles it).
export const GLOBAL_SETTING_KEYS = new Set<keyof AllSettings>([
	'session_id',
	'cube_type',
	'scramble_subset',
	'scramble_top_color',
	'custom_cube_types',
	'trainer_options',
]);

// Device-local state — never synced to the server (transient, or about this computer's screens).
export const LOCAL_ONLY_SETTING_KEYS = new Set<keyof AllSettings>([
	'locked_scramble',
	'locked_scramble_bucket',
	'timer_size_by_screen',
]);

export function isGlobalSetting(key: keyof AllSettings): boolean {
	return GLOBAL_SETTING_KEYS.has(key);
}

export function isLocalOnlySetting(key: keyof AllSettings): boolean {
	return LOCAL_ONLY_SETTING_KEYS.has(key);
}

// A platform setting is anything that is neither global nor local-only.
export function isPlatformSetting(key: keyof AllSettings): boolean {
	return !GLOBAL_SETTING_KEYS.has(key) && !LOCAL_ONLY_SETTING_KEYS.has(key);
}

// Which JSON column the active platform writes to.
export function getPlatformPrefsKey(): 'desktop_prefs' | 'mobile_prefs' {
	return isMobileViewport() ? 'mobile_prefs' : 'desktop_prefs';
}

// Collect the current values of all PLATFORM settings from LokiJS into a plain
// object, ready to be JSON-stringified into desktop_prefs / mobile_prefs.
export function collectPlatformPrefs(): Record<string, any> {
	// Raw: the stored timer_type, not what it means on this device (see getSettings).
	const all = getSettings(true);
	const prefs: Record<string, any> = {};
	for (const key of Object.keys(all)) {
		if (isPlatformSetting(key as keyof AllSettings)) {
			prefs[key] = all[key];
		}
	}
	return prefs;
}
