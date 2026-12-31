import React, { createContext, ReactNode, useEffect, useState, useMemo, useRef } from 'react';
import { useDispatch, useSelector, shallowEqual } from 'react-redux';
import { useTranslation } from 'react-i18next';
import './Timer.scss';
import HeaderControl from './header_control/HeaderControl';
import TimerFooter from './footer/TimerFooter';
import TimerTiles from './tiles/TimerTiles';
import TimeDisplay from './time_display/TimeDisplay';
import TimerScramble from './time_display/timer_scramble/TimerScramble';
import KeyWatcher from './key_watcher/KeyWatcher';
import { TimerProps } from './@types/interfaces';
import { selectStableTimerStore, StableTimerStore } from './helpers/fast_timer_fields';
import { getStorageURL } from '../../util/storage';
import block from '../../styles/bem';
import { useGeneral } from '../../util/hooks/useGeneral';
import { useMe } from '../../util/hooks/useMe';
import { canUseStreamerMode } from '../../lib/streamer-mode';
import { initTimer } from './helpers/init';
import { stopAllTimers, clearInspectionTimers } from './helpers/timers';
import { useSettings } from '../../util/hooks/useSettings';
import TimerVideoBackground from './timer_background/TimerVideoBackground';
import PresetBackground from './timer_background/presets/PresetBackground';
import FeatureTip from './feature_tip/FeatureTip';
import WelcomeCard from './welcome_card/WelcomeCard';
import LanguageSwitchCard from './language_switch_card/LanguageSwitchCard';
import OtherDevicesCard from './other_devices_card/OtherDevicesCard';
import FirstRunLabels from './first_run/FirstRunLabels';
import HomeInfo from './home_info/HomeInfo';
import PhoneAd from './guest_ad/PhoneAd';
import DesktopAd from './guest_ad/DesktopAd';
import { isPresetBackgroundId } from './timer_background/presets/preset_shaders';
import { resolveTimerBackground } from '../../../shared/timer_background';
import { smartCubePuzzleFor } from './helpers/util';
import { useNormalizeTimerType } from './helpers/timer_type_support';
import { virtualCubeSupports } from '../../util/virtual_cube/size';
import { useVirtualCubeSize } from '../../util/virtual_cube/useVirtualCubeSize';
import { useTimeRowFit } from './helpers/useTimeRowFit';
import { TimerScaleContext, useTimerScaleControl } from './helpers/useTimerScale';
import VirtualCube from './virtual_cube/VirtualCube';
import { listenForPbEvents } from './helpers/pb';
import { useShortcutHint } from './helpers/shortcut_hint';
import { useStableViewportHeight } from '../../util/hooks/useStableViewportHeight';
import SmartCube from './smart_cube/SmartCube';
import DailyGoalProgressBar from '../daily-goal/DailyGoalProgressBar';
import { keepScreenAwake, allowScreenSleep } from '../../util/native-plugins';
// New mobile layout components
import TimerControls from './TimerControls';
import Dashboard from './Dashboard';
import StatsBar from './StatsBar';
import MobileTimerScramble from './MobileTimerScramble';
import BannerSlot from '../layout/app_banner/BannerSlot';
import { isCancelSwipe } from './helpers/touch_gesture';
import StreamerOverlay from './streamer/StreamerOverlay';
import { useStreamerSide } from './streamer/useStreamerSide';
import { useMagnetReversed } from '../../util/magnet-start/useMagnetReversed';
import { readerDelta, REVERSED_BODY_CLASS, STREAMER_TURNED_BODY_CLASS } from '../../util/reversed-ui';
import { TOUCH_GUARD_AFTER_MAGNET_MS } from '../../util/magnet-start/config';
import { getLastMagnetActionAt, touchGuardedAfterMagnet } from '../../util/magnet-start/touch_guard';
import { useCameraTimerOwnsInput } from '../../util/camera-timer/useCameraTimerOwnsInput';
import { CameraViewSlot } from './time_display/camera/view_slot';

const b = block('timer');

// How long the page stays still after a solve when there is text under the timer: the hands that
// hit the keys or the screen to stop it are still there, and an arrow key among them would scroll.
const SCROLL_UNLOCK_DELAY_MS = 500;

// Everything except the fields that change on every smart cube move or inspection tick
// (see FAST_TIMER_FIELDS). Those are read with useTimerStore / getTimerStore instead.
export interface ITimerContext extends TimerProps, StableTimerStore { }

export const TimerContext = createContext<ITimerContext>(null);

export default function Timer(props: TimerProps) {
	const { t } = useTranslation();
	useStableViewportHeight(!!props.infoBelow);
	const dispatch = useDispatch();
	const _mobileMode = useGeneral('mobile_mode');
	const mobileMode = props.forceMobileLayout ?? _mobileMode;

	const [loading, setLoading] = useState(true);
	// Not the whole slice: a move would then re-render this component and, through the
	// context, the entire timer page.
	const timerStore = useSelector(selectStableTimerStore, shallowEqual);
	const cubeType = useSettings('cube_type');
	const hideMobileTimerFooter = useSettings('hide_mobile_timer_footer');
	const timerType = useSettings('timer_type');
	const manualEntry = useSettings('manual_entry');
	const scrambleSubset = useSettings('scramble_subset');
	const scrambleTopColor = useSettings('scramble_top_color');
	const streamerMode = useSettings('streamer_mode');
	// Read unconditionally, then pick: `props.timerLayout || useSettings(...)` skipped the
	// hook whenever the prop was set, so mounting the timer with and without the prop ran a
	// different number of hooks.
	const settingsTimerLayout = useSettings('timer_layout');
	const timerLayout = props.timerLayout || settingsTimerLayout;

	const me = useMe();

	// Where the finger landed on the full-screen overlay, for the swipe-up that cancels
	// inspection. Kept in a ref rather than stamped onto the DOM node, so a value left
	// over from an earlier gesture can never be read as this one's starting point.
	const overlayTouchStart = useRef<{ x: number; y: number } | null>(null);

	// The element the module zones are measured against. Everything the drag layer needs
	// to know about the page comes from this one rect plus the two stored sizes.
	const wrapperRef = useRef<HTMLDivElement>(null);

	// Streamer Mode strips the page down to scramble + giant timer + corner
	// mini-history. Gate the live flag once so the root class, the body class
	// (used to hide chrome that lives OUTSIDE this component) and the overlay all
	// agree.
	const isStreamer = !!streamerMode && canUseStreamerMode(me);

	// Reversed use (magnet lift-to-start): the phone lies upside down on the table, so the
	// page is drawn rotated 180° (see util/reversed-ui.ts).
	const reversed = useMagnetReversed({
		mobileLayout: mobileMode && !props.inModal,
		inModal: !!props.inModal,
		matchMode: !!props.matchMode,
		streamer: isStreamer,
	});

	// All default values from the settings should go here - Memoized to prevent re-renders
	const context: ITimerContext = useMemo(() => ({
		cubeType,
		scrambleSubset,
		scrambleTopColor,
		...timerStore,
		...props,
		timerLayout,
	}), [cubeType, scrambleSubset, scrambleTopColor, timerStore, props, timerLayout]);

	// Event listeners for single and AVG PBs
	listenForPbEvents(context);
	// "There was a shortcut" card after a 3x3 solve (helpers/shortcut_hint.tsx).
	useShortcutHint(context);

	// Switching to a puzzle the selected input cannot handle resets the input to the
	// keyboard, so the pickers always show something real as selected. The smart cube is
	// released by the connection manager, which watches the timer_type write itself: this
	// page's SmartCube no longer disconnects on unmount, because navigation unmounts it too.
	useNormalizeTimerType(cubeType, scrambleSubset);

	// Initiating timer stuff
	useEffect(() => {
		initTimer(dispatch, context);
		keepScreenAwake();

		setLoading(false);

		// Go back to the default settings when user leaves page
		return () => {
			stopAllTimers();
			allowScreenSleep();
			dispatch({
				type: 'RESET_TIMER_PARAMS',
			});
			toggleHtmlOverflow('unset');
		};
	}, []);

	function toggleHtmlOverflow(value: string) {
		const html = document.querySelector('html');

		if (html) {
			html.style.overflow = value;
		}
	}

	// Toggle a body class while Streamer Mode is on. The desktop header nav and the
	// portaled mobile edge-drawers live OUTSIDE this component's DOM subtree, so a
	// class on the timer root can't reach them — a body-level signal can.
	useEffect(() => {
		document.body.classList.toggle('streamer-mode-active', isStreamer);
		return () => {
			document.body.classList.remove('streamer-mode-active');
		};
	}, [isStreamer]);

	// Same body-level signal for reversed use: modals, toasts and the scramble overlays are
	// rendered outside this subtree and turn with it, and code outside React reads it.
	useEffect(() => {
		document.body.classList.toggle(REVERSED_BODY_CLASS, reversed);
		return () => {
			document.body.classList.remove(REVERSED_BODY_CLASS);
		};
	}, [reversed]);

	// Desktop-only immersive background: when the user has an uploaded timer background,
	// let it bleed up behind the global HeaderNav (which lives OUTSIDE this component's
	// subtree, so only a body-level class can reach it) — makes the whole screen feel
	// covered instead of the image starting below the nav bar. Mobile is handled
	// separately by the timer's own in-subtree header, so scope this to desktop.
	// Desktop and mobile layouts each read their own slot of the account's background row;
	// the mobile layout follows the desktop slot until "use the same on mobile" is off.
	const backgroundMedia = resolveTimerBackground(me?.timer_background, mobileMode ? 'mobile' : 'desktop');
	// A ready-made background (free, drawn live in the theme colours) wins over an upload.
	// Read after mount only: the setting lives on the device, so the server render cannot
	// know it, and drawing it in the first pass would not match the server's markup.
	const presetSetting = useSettings('timer_bg_preset');
	const presetMotion = useSettings('timer_bg_motion');
	const [clientReady, setClientReady] = useState(false);
	useEffect(() => {
		setClientReady(true);
	}, []);
	const backgroundPreset = clientReady && isPresetBackgroundId(presetSetting) ? presetSetting : null;
	const hasBackgroundImage = !!backgroundMedia || !!backgroundPreset;
	useEffect(() => {
		const immersive = hasBackgroundImage && !mobileMode;
		document.body.classList.toggle('timer-immersive-bg', immersive);
		return () => {
			document.body.classList.remove('timer-immersive-bg');
		};
	}, [hasBackgroundImage, mobileMode]);

	const smartActive = timerType === 'smart' && smartCubePuzzleFor(cubeType, scrambleSubset) !== null && !manualEntry;
	// The virtual cube only implements NxN, so a non-cube bucket falls back to the
	// plain timer exactly as an unsupported smart cube bucket already does.
	const virtualActive =
		timerType === 'virtual' && virtualCubeSupports(cubeType, scrambleSubset) && !manualEntry;

	// Arming the virtual cube counts as started. Once Space applies the scramble the attempt has
	// effectively begun, and the solver should be looking at the cube and nothing else: the same
	// chrome-free screen the running timer already produces.
	const started = !!context.timeStartedAt || (virtualActive && !!context.virtualArmed);
	const infoHidden = started || !!context.inInspection;

	// The phone's ad has taken the place of the module boxes (guest_ad/PhoneAd.tsx).
	const [adShown, setAdShown] = useState(false);
	const guestAd = !!props.guestAd && !isStreamer && !reversed;

	// The timer page does not scroll. With text under it (infoBelow) it does while nothing runs.
	const modalOpen = !!useGeneral('modals')?.length;
	const scrollLocked = !props.infoBelow || infoHidden || modalOpen;
	useEffect(() => {
		if (scrollLocked) {
			toggleHtmlOverflow('hidden');
			return undefined;
		}
		const unlock = setTimeout(() => toggleHtmlOverflow(''), SCROLL_UNLOCK_DELAY_MS);
		return () => clearTimeout(unlock);
	}, [scrollLocked]);

	let smartCubeVisual: ReactNode = null;
	if (smartActive) {
		smartCubeVisual = <SmartCube />;
	}

	// Streamer Mode on a phone: the wide screen with only the scramble and the time. Not for the
	// virtual cube, which is turned by finger, nor for typed times, whose keyboard stays upright.
	const streamerSide = useStreamerSide(
		isStreamer && mobileMode && !props.inModal && !virtualActive && !manualEntry
	);
	useEffect(() => {
		document.body.classList.toggle(STREAMER_TURNED_BODY_CLASS, streamerSide.turned);
		return () => {
			document.body.classList.remove(STREAMER_TURNED_BODY_CLASS);
		};
	}, [streamerSide.turned]);

	const virtualFocus = virtualActive && (!!context.virtualArmed || !!context.timeStartedAt);
	// Drawn smaller on a small screen, larger on a big one (helpers/timer_scale.ts). Streamer
	// Mode has its own full-screen layout, a timer in a modal the modal's.
	const timerScale = useTimerScaleControl(
		!mobileMode && !props.inModal && !isStreamer,
		!!context.timeStartedAt || virtualFocus
	);
	const virtualCubeSize = useVirtualCubeSize(mobileMode, timerScale, virtualFocus);

	// Desktop: how the digits and the cube or connect control beside them fit the centre
	// column. Held still during a solve, and while the virtual cube is armed (it leaves the
	// row for the middle of the screen then).
	const timeRowRef = useRef<HTMLDivElement>(null);
	const timeRowFit = useTimeRowFit(
		timeRowRef,
		!!context.timeStartedAt || virtualFocus,
		`${timerType}|${smartActive}|${virtualActive}|${mobileMode}|${loading}`,
		timerScale
	);

	// Kamera Timer: the middle of the screen splits in two, the camera picture in a module-style
	// panel on the left and the timer on the right (owner, 2026-11-03). Timer only places the
	// panel; CameraTimer, which owns the camera, renders into it through a portal.
	const cameraOwnsInput = useCameraTimerOwnsInput();
	// Same conditions as TimeDisplay's cameraOwns (plus desktop), or the left half sits empty.
	const cameraPanel = cameraOwnsInput && !props.inModal && !props.matchMode && !mobileMode;
	const [cameraSlot, setCameraSlot] = useState<HTMLDivElement | null>(null);

	let virtualCubeVisual: ReactNode = null;
	if (virtualActive) {
		virtualCubeVisual = <VirtualCube stacked={!mobileMode && timeRowFit.stacked} />;
	}

	if (loading) {
		return null;
	}

	// Main timer area for desktop
	const timeBar = (
		<div className={b('main', { mobile: mobileMode })}>
			<div className={b('main-center')}>
				<TimerScramble />
				<div
					ref={timeRowRef}
					className={b('main-time', {
						smart: smartActive,
						virtual: virtualActive,
						camera: cameraPanel,
						stacked: timeRowFit.stacked,
						folded: timeRowFit.folded,
					})}
					// The layout places the digits against the cube's left edge, so it
					// needs the cube's actual size. Same number the cube renders at,
					// from the same helper, so the two can never drift apart.
					style={
						virtualActive
							? ({ '--zt-vc-size': `${virtualCubeSize}px` } as React.CSSProperties)
							: undefined
					}
				>
					{cameraPanel && <div ref={setCameraSlot} className={b('camera-view')} />}
					<TimeDisplay />
					{smartCubeVisual}
					{virtualCubeVisual}
				</div>
			</div>
		</div>
	);

	// New vertical layout for mobile
	const mobileTimeBar = (
		<div className={b('mobile-container', { ad: adShown })}>
			{/* Scrollable content area */}
			<div className={b('mobile-layout', { manual: manualEntry })}>
				{/* The page strip (app / signed-out). Wrapper skips it here: this fixed layer
				    would cover it. In the flow under the header, kept in place during a solve. */}
				<div className={b('mobile-banner')}>
					<BannerSlot />
				</div>

				{/* Scramble area - text only, click to copy */}
				<MobileTimerScramble />

				{/* The time area. It owns the free height (shared with the scramble above), so
				    nothing below it moves when its content changes. */}
				<div className={b('mobile-stage', { smart: smartActive, manual: manualEntry })}>
					{/* PB badge: an overlay on top of the time area, never in the flow. It used to
					    sit in a 44px in-flow zone that appeared with the badge and went away at the
					    next start, so the time dropped and jumped back on every PB (feedback 2.1-a).
					    It stays non-interactive (`pointer-events: none` on .zt-timer-notif). */}
					{timerStore.notification && (
						<div className={b('notification-zone')}>
							{timerStore.notification}
						</div>
					)}

					{/* Smart cube: LEFT=narrow analysis portal, RIGHT=cube+timer stuck together */}
					{smartActive ? (
						<div className={b('mobile-smart-grid')}>
							<div className={b('mobile-smart-grid-left')}>
								<div id="mobile-smart-phases-container"></div>
							</div>
							<div className={b('mobile-smart-grid-right')}>
								<div className={b('mobile-smart-grid-cube')}>
									{smartCubeVisual}
								</div>
								<div className={`${b('mobile-smart-grid-time')} ${b('main', { mobile: true })}`}>
									<TimeDisplay />
								</div>
							</div>
						</div>
					) : virtualActive ? (
						/* Virtual cube uses the SAME wrapper the desktop layout does, and
						   carries the same size variable. One set of rules then covers both
						   platforms — mounting it somewhere else meant none of the virtual
						   cube's layout rules matched on mobile at all. */
						<div
							className={`${b('main-time', { virtual: true })} ${b('main', { mobile: true })}`}
							style={{ '--zt-vc-size': `${virtualCubeSize}px` } as React.CSSProperties}
						>
							<TimeDisplay />
							{virtualCubeVisual}
						</div>
					) : (
						/* Normal mode - timer full width */
						<div className={`${b('mobile-timer', { manual: manualEntry })} ${b('main', { mobile: true })}`}>
							<TimeDisplay />
						</div>
					)}
				</div>

				{/* Smart cube NOT active - portal in old spot (timer_type=smart but not 3x3 or manual entry) */}
				{mobileMode && timerType === 'smart' && !smartActive && (
					<div id="mobile-smart-phases-container" style={{ width: '100%', padding: '0 10px' }}></div>
				)}

				{/* Daily goal first, then the action row right on top of the modules
				    (feedback 1.8-d/e): the row is a card of its own and belongs with them. */}
				<DailyGoalProgressBar cubeType={cubeType} scrambleSubset={scrambleSubset} compact />

				{/* +2 / DNF / lock / previous / next */}
				<TimerControls />

				{/* Middle panel - Last solves and Scramble visual. A visitor's ad takes its place,
				    under the averages; nothing over them moves. */}
				{!adShown && <Dashboard />}
				{guestAd && (
					<PhoneAd shown={adShown} busy={infoHidden} running={started} onShown={setAdShown} />
				)}
			</div>

			{/* Fixed bottom stats bar */}
			<StatsBar />
		</div>
	);

	// Desktop: timer + daily-goal bar travel together as a single "timer side" so the
	// row layouts (left/right) stay a clean 2-column flex (timer-side | footer) and the
	// full-width daily-goal bar never wedges itself between the columns.
	const timerSide = (
		<div className={b('timer-side')}>
			{timeBar}
			<DailyGoalProgressBar cubeType={cubeType} scrambleSubset={scrambleSubset} />
		</div>
	);

	// In mobile mode, TimeBar should always be at top, Footer at bottom.
	// In 'left' layout the footer column comes first (left), timer side second (right).
	const renderFirst = (mobileMode || timerLayout !== 'left') ? timerSide : <TimerFooter />;
	const renderSecond = (mobileMode || timerLayout !== 'left') ? <TimerFooter /> : timerSide;

	// Desktop places its modules itself: a rail on either side of the timer, a bar under
	// it, and a free layer above. Mobile and the in-modal timer keep the single footer
	// column, which is a different layout problem with no room to drag anything.
	const useTiles = !mobileMode && !props.inModal;

	let body = useTiles ? (
		<TimerTiles stageRef={wrapperRef}>{timerSide}</TimerTiles>
	) : (
		<>
			{renderFirst}
			{renderSecond}
		</>
	);

	// In mobile mode, use new layout (use PC layout in match mode)
	if (mobileMode && !props.inModal) {
		body = mobileTimeBar;
	}

	let background: ReactNode = null;
	if (backgroundPreset) {
		background = (
			<PresetBackground
				preset={backgroundPreset}
				moving={presetMotion !== false}
				paused={!!context.timeStartedAt}
				className={b('background', { preset: true })}
			/>
		);
	} else if (backgroundMedia) {
		const backgroundUrl = getStorageURL(backgroundMedia.storage_path);
		background = backgroundMedia.is_video ? (
			<TimerVideoBackground
				src={backgroundUrl}
				paused={!!context.timeStartedAt}
				className={b('background')}
			/>
		) : (
			<img alt="Timer background" src={backgroundUrl} className={b('background')} />
		);
	}

	return (
		<>
			<h1 className="sr-only">{t('seo.timer_title')}</h1>
			<div
				className={b({
					started,
					mobile: mobileMode && !props.inModal,
					reversed,
					streamerMode: isStreamer,
					streamerSide: streamerSide.side,
					streamerTurned: streamerSide.turned,
					// 'left' layout mirrors the header selectors to the right (above the timer column)
					layoutLeft: timerLayout === 'left' && !mobileMode && !props.inModal,
					scaled: timerScale !== 1,
					withInfo: props.infoBelow,
				})}
				style={timerScale !== 1 ? ({ '--zt-timer-scale': timerScale } as React.CSSProperties) : undefined}
			>
				<TimerScaleContext.Provider value={timerScale}>
				<CameraViewSlot.Provider value={cameraPanel ? cameraSlot : null}>
				<TimerContext.Provider value={context}>
					<KeyWatcher>
						<HeaderControl />
						{isStreamer && <StreamerOverlay phone={streamerSide.side} />}
						{/* "New feature" bubble (lib/feature_tips). Only on the plain timer, gone
						    the moment a solve or inspection starts. */}
						{!props.inModal && (
							<FeatureTip blocked={!!context.timeStartedAt || !!context.inInspection || isStreamer} />
						)}
						{/* A signed-out visitor's welcome cards (lib/welcome_cards), in the same spot,
						    never in the same app open as a feature tip. */}
						{!props.inModal && (
							<WelcomeCard blocked={!!context.timeStartedAt || !!context.inInspection || isStreamer} />
						)}
						{/* Once, after the app moved a visitor off English to their own language
						    (shared/language_switch.ts): same spot, never with the cards above. */}
						{!props.inModal && (
							<LanguageSwitchCard blocked={!!context.timeStartedAt || !!context.inInspection || isStreamer} />
						)}
						{/* A Basic device that started from nothing: what stayed on the other devices,
						    with Pro or a move (server/util/device_scope.ts). Same spot, never with the
						    cards above. */}
						{!props.inModal && (
							<OtherDevicesCard blocked={!!context.timeStartedAt || !!context.inInspection || isStreamer} />
						)}
						{/* Names the two edge menus to a newcomer, one at a time (lib/first_run). */}
						{mobileMode && !props.inModal && !props.onSolve && (
							<FirstRunLabels blocked={!!context.timeStartedAt || !!context.inInspection || isStreamer} />
						)}
						{/* Mobile: catches touches across the whole screen while the timer runs or
							inspection counts down, so KeyWatcher sees them wherever they land. Its
							own handler does one thing: the swipe that abandons inspection. */}
						{mobileMode && (
							<div
								// Never active for the virtual cube. This overlay is a full-screen
								// pointer-events trap at z-index 9999, and for a cube you turn with
								// your finger it is wrong in both states it covers: during the solve
								// it swallows every move, and during inspection it blocks the very
								// rotations inspection exists for. Its own handler only implements
								// the swipe that abandons inspection, and stopping is KeyWatcher's
								// job — which already stands down for this input.
								className={b('touch-overlay', {
									active: (!!context.timeStartedAt || !!context.inInspection) && !virtualActive,
								})}
								onTouchStart={(e) => {
									// Right after a magnet start the grabbing hand brushes the
									// screen; that brush must not become an inspection-cancel swipe.
									if (touchGuardedAfterMagnet(getLastMagnetActionAt(), Date.now(), TOUCH_GUARD_AFTER_MAGNET_MS)) {
										overlayTouchStart.current = null;
										return;
									}
									if (context.inInspection) {
										// Store start point for swipe
										overlayTouchStart.current = {
											x: e.touches[0].clientX,
											y: e.touches[0].clientY,
										};
									}
								}}
								onTouchEnd={(e) => {
									const start = overlayTouchStart.current;
									overlayTouchStart.current = null;

									// Stopping is NOT handled here. KeyWatcher already ends the solve
									// on touchstart, and it is the only place that knows about phase
									// splits: this handler used to end the solve on the release of the
									// very press KeyWatcher had just consumed as a split, so on mobile
									// the first phase press finished the whole solve.
									if (context.inInspection && start) {
										// Swipe up to abandon the inspection, at the same distance that
										// drops a primed hold (see helpers/touch_gesture).
										const end = e.changedTouches[0];
										const [dx, dy] = readerDelta(end.clientX - start.x, end.clientY - start.y);
										if (isCancelSwipe(dx, dy)) {
											clearInspectionTimers(true, true);
										}
									}
								}}
							/>
						)}
						<div
							ref={wrapperRef}
							className={b('wrapper', {
								[timerLayout || 'bottom']: true,
								tiles: useTiles,
								mobileFooterHidden: hideMobileTimerFooter && mobileMode,
								mobileNewLayout: mobileMode,
							})}
						>
							{body}
							</div>
						</KeyWatcher>
				</TimerContext.Provider>
				</CameraViewSlot.Provider>
				</TimerScaleContext.Provider>
				{background}
			</div>
			{guestAd && !mobileMode && <DesktopAd stageRef={wrapperRef} busy={infoHidden} />}
			{props.infoBelow && <HomeInfo strip={mobileMode} hidden={infoHidden} />}
		</>
	);
}
