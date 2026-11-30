import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch } from 'react-redux';
import { setSetting, toggleSetting } from '../../../db/settings/update';
import { VIRTUAL_PROGRESS_METHODS } from '../../../../shared/util/solve/virtual_progress';
import { useSettings } from '../../../util/hooks/useSettings';
import { useGeneral } from '../../../util/hooks/useGeneral';
import { useMe } from '../../../util/hooks/useMe';
import { isProEnabled, isNotPro } from '../../../lib/pro';
import { openProOnlyModal } from '../../common/pro_only/openProOnlyModal';
import { isNative } from '../../../util/platform';
import { Minus, Plus } from 'phosphor-react';
import ProTag from '../../common/pro_tag/ProTag';
import Switch from '../../common/switch/Switch';
import FancyDropdown from '../../timer/header_control/FancyDropdown';
import { useSlamStop } from '../../../util/slam-stop/settings';
import { MULTI_PHASE_MAX_COUNT, MULTI_PHASE_MIN_COUNT } from '../../../../shared/util/solve/multiphase';
import { canUseStreamerMode } from '../../../lib/streamer-mode';
import { isSlamDetectorAvailable } from '../../../util/slam-stop/plugin';
import SlamSensitivitySlider from './SlamSensitivitySlider';
import MagnetPanel from './MagnetPanel';
import WatchReadyHoldSlider from './WatchReadyHoldSlider';
import { useWatchTimerOwnsInput } from '../../../util/watch-timer/useWatchTimerOwnsInput';
import CubeSelectRow from '../cube_select/CubeSelectRow';
import { useMagnetStartSettings } from '../../../util/magnet-start/settings';
import { useMagnetTimerOwnsInput } from '../../../util/magnet-start/useMagnetTimer';
import { useWarmupThreshold } from '../../../lib/warmup/useWarmupThreshold';

interface ExtrasNumberInputProps {
	label: string;
	value: number;
	step: number;
	min: number;
	hidden?: boolean;
	onChange: (val: number) => void;
}

function ExtrasNumberInput({ label, value, step, min, hidden, onChange }: ExtrasNumberInputProps) {
	if (hidden) return null;

	const decrement = () => {
		const next = Math.round((value - step) * 100) / 100;
		if (next >= min) onChange(next);
	};

	const increment = () => {
		onChange(Math.round((value + step) * 100) / 100);
	};

	return (
		<div className="group flex items-center justify-between gap-3 py-4 px-4 rounded-xl bg-text/[0.035] border border-text/[0.09] hover:border-text/[0.15] transition-all duration-200">
			{/* One line: the label used to wrap into three lines in the narrow mobile panel. */}
			<span className="min-w-0 truncate font-medium text-text/80 group-hover:text-text transition-colors">
				{label}
			</span>
			<div className="shrink-0 flex items-center space-x-2">
				<button
					type="button"
					onClick={decrement}
					disabled={value <= min}
					className={`h-7 w-7 rounded-lg flex items-center justify-center transition-all duration-200 border ${value <= min
						? 'bg-transparent border-dashed border-text/[0.14] text-text/70 cursor-not-allowed'
						: 'bg-text/[0.08] border-transparent text-text hover:bg-text/[0.12] cursor-pointer'
					}`}
				>
					<Minus weight="bold" size={12} />
				</button>
				<span className="zt-quick-extras__value text-sm font-medium text-primary min-w-[40px] text-center tabular-nums">
					{value.toFixed(1)}
				</span>
				<button
					type="button"
					onClick={increment}
					className="h-7 w-7 rounded-lg flex items-center justify-center bg-text/[0.08] border border-transparent text-text hover:bg-text/[0.12] transition-all duration-200 cursor-pointer"
				>
					<Plus weight="bold" size={12} />
				</button>
			</div>
		</div>
	);
}

/**
 * Warm-up auto-save threshold of the puzzle on the timer, shown only while the setting is
 * "under a time": switch the puzzle, set its time here, without a trip to the settings page.
 * No surface of its own: both panels draw these rows as flat hairline rows (zt-quick-extras).
 * Typed text is held while focused and committed on blur or Enter, as on the settings page.
 */
function WarmupThresholdRow() {
	const { t } = useTranslation();
	const warmupThreshold = useWarmupThreshold();
	const [draft, setDraft] = useState('');
	const [focused, setFocused] = useState(false);

	if (warmupThreshold.mode !== 'threshold') return null;

	const label = t('quick_controls.warmup_threshold', { cube: warmupThreshold.cubeName });

	return (
		<label className="group flex items-center justify-between gap-3 py-4 px-4 cursor-text">
			<span className="min-w-0 truncate font-medium text-text/80 group-hover:text-text transition-colors">
				{label}
			</span>
			<input
				type="text"
				inputMode="decimal"
				value={focused ? draft : warmupThreshold.text}
				placeholder="12.99"
				maxLength={9}
				aria-label={label}
				onFocus={() => {
					setDraft(warmupThreshold.text);
					setFocused(true);
				}}
				onChange={(e) => setDraft(e.target.value)}
				onBlur={() => {
					setFocused(false);
					if (draft !== warmupThreshold.text) warmupThreshold.setFromText(draft);
				}}
				onKeyDown={(e) => {
					if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
				}}
				className="zt-quick-extras__value shrink-0 w-20 px-2 py-1.5 rounded-md bg-text/[0.08] border border-transparent text-sm text-text text-center tabular-nums focus:border-primary focus:outline-none transition-colors"
			/>
		</label>
	);
}

interface ExtrasOptionProps {
	label: string;
	isActive: boolean;
	disabled?: boolean;
	hidden?: boolean;
	onClick: () => void;
}

function ExtrasOption({ label, isActive, disabled = false, hidden = false, onClick }: ExtrasOptionProps) {
	if (hidden) {
		return null;
	}

	return (
		<div className="group flex items-center justify-between gap-3 py-4 px-4 rounded-xl bg-text/[0.035] border border-text/[0.09] hover:border-text/[0.15] transition-all duration-200">
			<span className={`min-w-0 truncate font-medium transition-colors ${disabled ? 'text-text/70' : 'text-text/80 group-hover:text-text'}`}>
				{label}
			</span>
			<Switch on={isActive} disabled={disabled} ariaLabel={label} onChange={() => onClick()} />
		</div>
	);
}

interface ExtrasSelectProps {
	label: string;
	value: string;
	options: { label: string; value: string }[];
	hidden?: boolean;
	openUp?: boolean;
	onChange: (val: string) => void;
}

function ExtrasSelect({ label, value, options, hidden, openUp, onChange }: ExtrasSelectProps) {
	if (hidden) return null;

	const selectedLabel = options.find(o => o.value === value)?.label || value;

	return (
		<div className="group flex items-center justify-between gap-3 py-4 px-4 rounded-xl bg-text/[0.035] border border-text/[0.09] transition-all duration-200 hover:border-text/[0.15]">
			<span className="min-w-0 truncate font-medium text-text/80 group-hover:text-text transition-colors">
				{label}
			</span>
			<div className="shrink-0">
				<FancyDropdown
					nested
					value={value}
					onValueChange={onChange}
					options={options}
					triggerLabel={selectedLabel}
					ariaLabel={label}
					align="end"
					side={openUp ? 'top' : 'bottom'}
					triggerMinWidth={96}
				/>
			</div>
		</div>
	);
}

interface ExtrasTabProps {
	// No longer read: the mobile module selectors left this panel (the modules are switched
	// by swiping over them). Still accepted so SettingsDropdown and the room drawer compile.
	hideMobileModules?: boolean;
	// Hide smart cube-specific settings in FriendlyRoom (multi-phase analysis, recognition times)
	// — the room's smart cube flow shows no phase ladder at all (LiveAnalysisOverlay is only
	// mounted on the timer page), so these settings would do nothing there.
	hideSmartCubeFeatures?: boolean;
	// Hide slam-to-stop in FriendlyRoom — the room stops via RoomTimerOverlay,
	// not KeyWatcher, so the setting would be ineffective there.
	hideSlamStop?: boolean;
	// Room only, and only for its owner or a moderator: the room's GIF switch, the same one
	// as in the edit window and the chat header. Undefined everywhere else.
	roomGifs?: RoomGifsControl;
}

export interface RoomGifsControl {
	enabled: boolean;
	onChange: (enabled: boolean) => void;
}

export default function ExtrasTab({
	hideSmartCubeFeatures = false,
	hideSlamStop = false,
	roomGifs,
}: ExtrasTabProps = {}) {
	const { t } = useTranslation();
	const inspection = useSettings('inspection');
	const hideTimeWhenSolving = useSettings('hide_time_when_solving');
	const hapticFeedback = useSettings('haptic_feedback');
	const soundsEnabled = useSettings('sounds_enabled');
	const timerType = useSettings('timer_type');
	const freezeTime = useSettings('freeze_time');
	const analysisMode = useSettings('smart_cube_analysis_mode');
	const solveMethod = useSettings('smart_cube_method') || 'auto';
	const multiPhaseCount = useSettings('multi_phase_count');
	const virtualCubeMultiPhase = useSettings('virtual_cube_multi_phase');
	const showRecognition = useSettings('smart_cube_show_recognition');
	const streamerMode = useSettings('streamer_mode');
	const mobileMode = useGeneral('mobile_mode');
	const manualEntry = useSettings('manual_entry');
	const slamStop = useSlamStop();
	const magnetStart = useMagnetStartSettings();
	const me = useMe();
	// The Magnet Timer is its own input now (timer_type 'magnet'): lifting the cube starts,
	// dropping it stops, both always on, so it has no toggles here. Its only option is the
	// upside-down phone. Rooms never run it (hideSlamStop marks the room panel).
	// useMagnetTimerOwnsInput checks Pro, the sensor probe and the slam detector; a Magnet
	// selection that fails one of them runs as the touch timer and gets the touch options.
	const magnetOwnsInput = useMagnetTimerOwnsInput();
	const magnetOptionsVisible = magnetOwnsInput && !hideSlamStop;
	// The Watch Timer's one option, how long a resting hand waits for ready. Not in rooms.
	const watchOptionsVisible = useWatchTimerOwnsInput() && !hideSlamStop;
	const touchType = timerType === 'keyboard' || (timerType === 'magnet' && !magnetOwnsInput);
	const dispatch = useDispatch();

	// Device-local setting (NOT a synced Redux setting) — only meaningful where
	// the touch timer + KeyWatcher stop path is active. Availability check keeps
	// it hidden on old binaries that don't ship the native plugin yet.
	const slamVisible = isSlamDetectorAvailable() && touchType && !manualEntry && !hideSlamStop;
	// Pro feature: shown to everyone (visible-but-locked), but non-Pro users get a
	// "Pro" badge + upsell modal instead of the toggle. PRO_ENABLED=false → no gate.
	const slamProGated = isProEnabled() && isNotPro(me);

	const extrasOptions = [
		{
			label: t('quick_controls.inspection'),
			isActive: inspection,
			hidden: false,
			onClick: () => toggleSetting('inspection'),
		},
		{
			label: t('quick_controls.hide_time_when_solving'),
			isActive: hideTimeWhenSolving,
			hidden: false,
			onClick: () => toggleSetting('hide_time_when_solving'),
		},
		{
			label: t('quick_controls.haptic_feedback'),
			isActive: hapticFeedback,
			hidden: !isNative(),
			onClick: () => toggleSetting('haptic_feedback'),
		},
		// The master switch over every timer sound (lib/sounds.ts); each sound's own switch
		// lives in Settings > Sounds (/settings/sounds).
		{
			label: t('quick_controls.sounds'),
			isActive: soundsEnabled,
			hidden: false,
			onClick: () => toggleSetting('sounds_enabled'),
		},
		{
			label: t('quick_controls.show_recognition_split'),
			isActive: !!showRecognition,
			// Bu ozellik desktop-only (label "(masaustu)") — mobilde de gizle
			hidden: timerType !== 'smart' || hideSmartCubeFeatures || mobileMode,
			onClick: () => toggleSetting('smart_cube_show_recognition'),
		},
		{
			label: t('quick_controls.streamer_mode'),
			isActive: !!streamerMode,
			// Desktop = header butonu; mobilde burada. Sadece izinli kullanicilara.
			hidden: !canUseStreamerMode(me) || !mobileMode,
			onClick: () => toggleSetting('streamer_mode'),
		},
	];

	const analysisOptions = [
		{ label: t('quick_controls.none'), value: 'none' },
		{ label: 'CFOP', value: 'cfop' },
		{ label: 'CF+OP', value: 'cf_plus_op' }, // Multi-phase (4 steps: Cross, F2L, OLL, PLL)
		{ label: 'CFFFFOP', value: 'cffffop' }, // F2L Split (Cross, F2L1, F2L2, F2L3, F2L4, OLL, PLL)
		{ label: 'CFFFFOOPP', value: 'cffffoopp' }, // Detailed (Cross, F2L1...4, 2-look OLL/PLL?) - User requested name.
	]
		.filter((opt) => !(mobileMode && opt.value === 'cffffoopp')) // On mobile, 11 lines don't fit, cffffoopp hidden
		// Roux and ZZ have a single ladder each, so granularity is meaningless there
		// and the list collapses to on/off. Everything else — CFOP, and Automatic,
		// which resolves to CFOP for most solvers — keeps the full set of levels.
		.filter((opt) => {
			const singleLadder = solveMethod === 'roux' || solveMethod === 'zz';
			return !singleLadder || opt.value === 'none' || opt.value === 'cffffop';
		});

	const multiPhaseOptions = [{ label: t('quick_controls.none'), value: '1' }];
	for (let c = MULTI_PHASE_MIN_COUNT; c <= MULTI_PHASE_MAX_COUNT; c++) {
		multiPhaseOptions.push({ label: t('timer_settings.multi_phase_count_n', { n: c }), value: String(c) });
	}

	// The virtual cube splits phases by watching the cube state, not by split
	// presses, so it has its own setting and its own option list.
	const virtualPhaseOptions = VIRTUAL_PROGRESS_METHODS.map((m) => ({
		label: t(`timer_settings.vrc_mp_${m}`),
		value: m,
	}));

	return (
		// zt-quick-extras: both panels flatten these rows into hairline rows, the gear panel in
		// SettingsDropdown.scss and the left drawer in TimerTypeGrid.scss.
		<div className="zt-quick-extras space-y-3">
			{/* A room setting, not a personal one, so it leads the panel where a manager
			    looking for it lands first. */}
			{roomGifs && (
				<ExtrasOption
					label={t('gif.room_setting')}
					isActive={roomGifs.enabled}
					onClick={() => roomGifs.onChange(!roomGifs.enabled)}
				/>
			)}
			{/* Slam-to-stop first (owner request, 1.6): it is the Pro option of the touch timer,
			    so members find it at once and everyone else sees what Pro adds (Pro badge, opens
			    the Pro dialog). */}
			{slamVisible && slamProGated ? (
				// Visible-but-locked: tap anywhere on the row opens the Pro upsell modal.
				// [font-size:inherit]: a button gets the browser's smaller control font and the
				// other rows (divs) the panel's; without it this label read a size smaller.
				<button
					type="button"
					onClick={() => openProOnlyModal(dispatch, t, 'slam_to_stop')}
					className="w-full group flex items-center justify-between gap-3 py-4 px-4 rounded-xl bg-text/[0.035] border border-text/[0.09] hover:border-text/[0.15] transition-all duration-200 [font-size:inherit]"
				>
					<span className="min-w-0 truncate font-medium text-text/80 group-hover:text-text transition-colors">
						{t('quick_controls.slam_to_stop')}
					</span>
					<ProTag />
				</button>
			) : (
				<>
					<ExtrasOption
						label={t('quick_controls.slam_to_stop')}
						isActive={slamStop.enabled}
						hidden={!slamVisible}
						onClick={() => slamStop.setEnabled(!slamStop.enabled)}
					/>
					{slamVisible && slamStop.enabled && <SlamSensitivitySlider />}
				</>
			)}

			{/* The cube new solves are stamped with (magnet-cubes 5.4), right after slam-to-stop
			    (first on the Magnet Timer, which has no slam row). Not in rooms (hideSlamStop
			    marks the room panel): room solves carry no cube. */}
			{!hideSlamStop && <CubeSelectRow magnetOwnsInput={magnetOwnsInput} />}

			{extrasOptions.map((option) => (
				<ExtrasOption
					key={option.label}
					label={option.label}
					isActive={option.isActive}
					hidden={option.hidden}
					onClick={option.onClick}
				/>
			))}

			{/* Warm-up mode never runs in rooms (hideSlamStop marks the room panel). */}
			{!hideSlamStop && <WarmupThresholdRow />}

			{magnetOptionsVisible && (
				<>
					{/* Phone upside down on the table: the cube rests between the user and the
						phone, and the timer page is drawn rotated (util/reversed-ui.ts). Mobile
						layout only, which counts an unfolded foldable. */}
					<ExtrasOption
						label={t('quick_controls.magnet_reversed')}
						isActive={magnetStart.reversed}
						hidden={!mobileMode}
						onClick={() => magnetStart.setReversed(!magnetStart.reversed)}
					/>
					{/* Drop-to-stop is always on in this input, so there is no switch for it, but
					    the table and the phone still decide how hard a drop must be. */}
					{isSlamDetectorAvailable() && <SlamSensitivitySlider />}
					{/* Field-test readout (live gauge, detector state, log export). Admin only:
						an open panel puts the stream in test mode, where a lift never starts. */}
					{me?.admin && <MagnetPanel />}
				</>
			)}

			{watchOptionsVisible && <WatchReadyHoldSlider />}

			<ExtrasNumberInput
				label={t('quick_controls.freeze_time')}
				value={freezeTime ?? 0.2}
				step={0.1}
				min={0}
				onChange={(val) => setSetting('freeze_time', val)}
			/>

			{/* Smart cube breakdown — derived from move data, not from split presses. */}
			<ExtrasSelect
				label={t('quick_controls.smart_analysis')}
				value={analysisMode || 'none'}
				options={analysisOptions}
				hidden={timerType !== 'smart' || hideSmartCubeFeatures}
				openUp
				onChange={(val) => setSetting('smart_cube_analysis_mode', val)}
			/>

			{/* Manual splits — keyboard/touch only; a smart cube already breaks the solve down. */}
			<ExtrasSelect
				label={t('quick_controls.multi_phase')}
				value={String(multiPhaseCount ?? 1)}
				options={multiPhaseOptions}
				hidden={!touchType || manualEntry}
				openUp
				onChange={(val) => setSetting('multi_phase_count', parseInt(val))}
			/>

			{/* The virtual cube's own phase tracking. Separate setting, separate
			    mechanism: it reads the cube state rather than split presses. Without
			    this row it was reachable only from the settings screen, so on mobile
			    there was no way to reach it at all. */}
			<ExtrasSelect
				label={t('quick_controls.virtual_phase_tracking')}
				value={virtualCubeMultiPhase || 'n'}
				options={virtualPhaseOptions}
				hidden={timerType !== 'virtual' || manualEntry}
				openUp
				onChange={(val) => setSetting('virtual_cube_multi_phase', val)}
			/>
		</div>
	);
}
