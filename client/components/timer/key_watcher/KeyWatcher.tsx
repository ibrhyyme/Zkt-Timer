import React, { ReactNode, useContext, useEffect } from 'react';
import { HOTKEY_MAP } from '../../../util/timer/hotkeys';
import { GlobalHotKeys } from 'react-hotkeys';
import {
	clearInspectionTimers,
	getTimer,
	INSPECTION_GRACE_PERIOD_TIMEOUT,
	setTimer,
	START_TIMEOUT,
	stopTimer,
} from '../helpers/timers';
import { getCubeTypeInfoById } from '../../../util/cubes/util';
import { shortcutsBlocked } from '../helpers/hotkeys';
import { TimerContext } from '../Timer';
import { smartCubeSelected } from '../helpers/util';
import { virtualCubeSelected } from '../helpers/virtual_cube';
import { setTimerParam, setTimerParams } from '../helpers/params';
import block from '../../../styles/bem';
import { endTimer, resetTimerParams, startTimer, startInspection } from '../helpers/events';
import { isWarmupActive } from '../../../lib/warmup/store';
import { useDocumentListener, useWindowListener } from '../../../util/hooks/useListener';
import { hapticImpact } from '../../../util/native-plugins';
import { isMultiPhaseActive } from '../../../../shared/util/solve/multiphase';
import { useSettings } from '../../../util/hooks/useSettings';
import { useGeneral } from '../../../util/hooks/useGeneral';
import { getSetting, getSettings } from '../../../db/settings/query';
import { getActiveSessionId } from '../../../db/sessions/active';
import { getTimerStore } from '../../../util/store/getTimer';
import { fetchLastSolve, buildBucketFilter } from '../../../db/solves/query';
import { deleteAllSolvesInSessionDb, deleteSolveDb } from '../../../db/solves/update';
import { toggleDnfSolveDb, togglePlusTwoSolveDb } from '../../../db/solves/operations';
import { useSlamToStop } from '../../../util/slam-stop/useSlamToStop';
import { useMagnetStart } from '../../../util/magnet-start/useMagnetStart';
import { useMagnetTimerOwnsInput } from '../../../util/magnet-start/useMagnetTimer';
import { useCameraTimerOwnsInput } from '../../../util/camera-timer/useCameraTimerOwnsInput';
import { useWatchTimerOwnsInput } from '../../../util/watch-timer/useWatchTimerOwnsInput';
import { magnetService } from '../../../util/magnet-start/service';
import { useLegacyMagnetNotice } from '../time_display/magnet/LegacyMagnetNotice';
import { magnetDebugLog } from '../../../util/magnet-start/debug_log';
import { magnetTelemetry } from '../../../util/magnet-start/telemetry';
import { TOUCH_GUARD_AFTER_MAGNET_MS } from '../../../util/magnet-start/config';
import {
	getLastMagnetActionAt,
	magnetOwnsTouchStart,
	touchGuardedAfterMagnet,
} from '../../../util/magnet-start/touch_guard';
import {
	canBeginHoldStop,
	holdStopMoved,
	holdStopPressedAt,
	holdStopRemainingMs,
	holdStopTimestamp,
} from '../../../util/magnet-start/hold_stop';
import { beginHoldStopPress, clearHoldStopPress } from '../../../util/magnet-start/hold_stop_store';
import { markMagnetHoldHintSeen } from '../../../util/magnet-start/settings';
import { readerDelta } from '../../../util/reversed-ui';
import { eventWallTime } from '../../../util/event-time';
import { classifyTouchTarget } from '../helpers/touch_target';
import { hardwareTimerHoldsTime, spaceStartsHardwareInspection } from '../helpers/hardware_timer_space';
import { isTimerLinkConnected, TimerLink } from '../../../util/timer_link_state';
import { isCancelSwipe, isEdgeSwipe } from '../helpers/touch_gesture';
import {
	cancelPendingRelease,
	deferRelease,
	deferredReleaseStart,
	releaseEndsStopBlock,
	releaseOutlivedByStart,
	shouldDeferKeyRelease,
	SPACE_KEY_CODE,
} from '../helpers/key_release';
import { claimSpaceForTimer, readingBelowTimer, releaseFocusedButton, spaceOwnedByControl } from '../helpers/space_target';

const timerClass = block('timer');

// Hoisted so the identity is stable. useElementListener keys its registration effect on
// the options object, so a fresh literal per render detaches and re-attaches all three
// touch listeners on every render — and inspection re-renders ten times a second.
const PASSIVE_FALSE: AddEventListenerOptions = { passive: false };

// Width of the left/right notch strips the EdgeDrawer owns. A press that lands here is
// reaching for the menu, not the timer — but only where starting is concerned.
const EDGE_DEAD_ZONE_PX = 20;

// Streamer Mode takes the side menus off the page (Timer.scss), so their strips are free. On a
// phone they are the top and bottom of the turned screen, where a finger lands to start.
function edgeMenusHidden(): boolean {
	return document.body.classList.contains('streamer-mode-active');
}

// A touch the magnet's touch guard swallowed: kept in the admin log and, outside the admin
// test panel, counted in the field study (how often the guard steps in, per phone model).
function logMagnetTouchIgnored(reason: string): void {
	magnetDebugLog.record('touch_ignored', { reason });
	if (!magnetService.isTestMode()) magnetTelemetry.record({ event_type: 'touch_ignored', detail: reason });
}

interface Props {
	children: ReactNode;
}

export default function KeyWatcher(props: Props) {
	const context = useContext(TimerContext);
	const {
		cubeType,
		disabled,
		timerDisabled,
		editScramble,
		timeStartedAt,
		inModal,
		inInspection,
		spaceTimerStarted,
		startEnabled,
		infoBelow,
	} = context;

	const HOTKEY_HANDLERS = {
		RESET_INSPECTION: () => {
			clearInspectionTimers(true, true);
		},
	};

	const modals = useGeneral('modals');
	const mobileMode = useGeneral('mobile_mode');
	// Mirrors the branch Timer uses to pick its body, so the touch rules always match
	// the DOM that is actually on screen.
	const mobileLayout = (context.forceMobileLayout ?? mobileMode) && !inModal;
	const timerType = useSettings('timer_type');
	// StackMat and QYtoys are one input now (shared audio path, vendor/stackmat.js).
	const stackMatOn = timerType === 'stackmat';
	// Hardware timers (GAN Timer + QiYi Timer) disable keyboard
	const ganTimerOn = timerType === 'gantimer' || timerType === 'qiyitimer';
	const inspection = useSettings('inspection');
	const manualEntry = useSettings('manual_entry');
	const useSpaceWithSmartCube = useSettings('use_space_with_smart_cube');
	const multiPhaseCount = useSettings('multi_phase_count');

	// Slam-to-stop: native-only stop trigger (touch timer option, always on for the Magnet Timer)
	useSlamToStop(context);
	// Magnet Timer: lifting the cube starts inspection or the solve (native app, Pro)
	useMagnetStart(context);
	// While the Magnet Timer drives the timer, touch and Space neither start nor stop it.
	const magnetOwnsInput = useMagnetTimerOwnsInput();
	// The Kamera Timer starts from the hands leaving the pads; Space only stops a running solve
	// (the way out when the camera misses the stop).
	const cameraOwnsInput = useCameraTimerOwnsInput();
	// The Watch Timer starts from the watch; touch and Space only stop a running solve (the way
	// out of a solve the watch does not end, like the Kamera Timer's). WatchTimer.tsx then drops
	// the watch's own copy of that solve.
	const watchOwnsInput = useWatchTimerOwnsInput();
	// Members who had the old lift-to-start switch on get told once where it went.
	useLegacyMagnetNotice(!inModal && !context.matchMode);

	// While the timer is on screen, header pickers closing do not hand focus back to their
	// trigger, so the next Space starts a solve instead of reopening the picker.
	useEffect(() => claimSpaceForTimer(), []);

	// A hold to stop never outlives its solve (stopped by the drop meanwhile), the Magnet
	// Timer owning the input, or the page.
	useEffect(() => {
		if (!timeStartedAt || !magnetOwnsInput) cancelHoldStop();
	}, [timeStartedAt, magnetOwnsInput]);
	useEffect(() => () => cancelHoldStop(), []);

	useWindowListener('keyup', keyupSpace);
	useWindowListener('keydown', keydownSpace);
	useWindowListener('keydown', handleGlobalShortcuts);
	useDocumentListener('keyup', escapePressed);
	// Touch start/move/end needs passive: false to allow e.preventDefault()
	useWindowListener('touchstart', touchStart, [], PASSIVE_FALSE);
	useWindowListener('touchend', touchEnd, [], PASSIVE_FALSE);

	useEffect(() => {
		setTimerParam('startEnabled', true);
	}, []);

	const touchStartX = React.useRef<number | null>(null);
	const touchStartY = React.useRef<number | null>(null);

	// Magnet Timer only: where a finger landed during inspection, for the swipe up that
	// abandons it (the one touch gesture that input keeps).
	const magnetSwipeStartRef = React.useRef<{ x: number; y: number } | null>(null);

	// Magnet Timer only: the still one-finger press that stops a running solve after
	// HOLD_STOP_MS, the escape for a drop the slam detector missed (magnet-start/hold_stop.ts).
	const holdStopRef = React.useRef<{
		identifier: number;
		x: number;
		y: number;
		pressedAt: number;
		timeout: ReturnType<typeof setTimeout>;
	} | null>(null);
	// The hold completes in a timeout, after renders the press did not see.
	const contextRef = React.useRef(context);
	contextRef.current = context;

	// Set when a hold is dropped mid-gesture (moved too far, or the OS cancelled it), so
	// the release that follows can't still start a solve.
	const touchPrimingCancelledRef = React.useRef(false);

	// True from the moment a key press stops the timer until every key is released again.
	// Without it, the same physical press that stopped the timer keeps producing keydown
	// events (OS auto-repeat, or a second key still held down), which re-primes the timer
	// and restarts it on release.
	const stopKeyHeldRef = React.useRef(false);
	// A Space press that will open inspection on its release while a Bluetooth timer is on.
	const hardwareSpaceArmedRef = React.useRef(false);
	// keyCode of the press that set stopKeyHeldRef. Only its release (or Space's) lifts
	// the block, see releaseEndsStopBlock.
	const stopKeyCodeRef = React.useRef<number | null>(null);

	// The touch counterpart of stopKeyHeldRef: true from the touch that stops the timer
	// until every finger is off the screen. endTimer clears timeStartedAt synchronously,
	// so a second finger landing right after the stopping one would otherwise take the
	// priming path, and lifting both would start a new solve. With freeze time at 0 that
	// happened on every two-finger stop.
	const touchStopGuardRef = React.useRef(false);

	// Window blur (alt-tab) swallows the keyup, so clear the flags defensively
	useWindowListener('blur', () => {
		stopKeyHeldRef.current = false;
		touchStopGuardRef.current = false;
		cancelHoldStop();

		// A Space release waiting out the remote-input grace window. Once the window is
		// gone, whatever the remote tool sends next says nothing about the key, so drop
		// the release and the hold with it rather than start a solve nobody is watching.
		if (cancelPendingRelease()) {
			disarmPriming();
		}
	});

	function handleContextMenu(e) {
		let target = e.target;
		while (target && target !== document) {
			if (target.classList && target.classList.contains(timerClass())) {
				e.preventDefault();
				return;
			}
			target = target.parentNode;
		}
	}

	useWindowListener('contextmenu', handleContextMenu);
	useWindowListener('touchmove', touchMove, [], PASSIVE_FALSE);
	useWindowListener('touchcancel', touchCancel);

	/** Within a notch strip reserved for the left/right EdgeDrawer swipe. */
	function inEdgeDeadZone(touch: { clientX: number } | undefined): boolean {
		if (!touch || edgeMenusHidden()) return false;
		return touch.clientX < EDGE_DEAD_ZONE_PX || window.innerWidth - touch.clientX < EDGE_DEAD_ZONE_PX;
	}

	function touchStart(e) {
		// The edge dead zones reserve the EdgeDrawer notches so a swipe for the menu can
		// never start a solve. They must not apply to a running solve: stopping is
		// permissive by design, and a stop the timer refuses to take costs a real time.
		if (!getTimerStore('timeStartedAt') && inEdgeDeadZone(e.touches?.[0])) {
			return;
		}

		// Capture the touch moment BEFORE DOM traversal, on the Date.now() clock the running
		// display counts on (see util/event-time for why the event's own clock is not used).
		const eventTs = eventWallTime(e.timeStamp);

		if (magnetOwnsInput) {
			magnetTouchStart(e, eventTs);
			return;
		}

		if (!touchDrivesTimer(e.target)) {
			return;
		}

		// Magnet lift-to-start: the hand that places or lifts the cube passes by the screen.
		// Checked after touchDrivesTimer so header, stats and drawer taps are never touched.
		if (magnetTouchIgnored()) {
			e.preventDefault();
			return;
		}

		// The page stands at the text under the timer and the finger landed on what still shows of
		// the timer: it is on its way back up. Bring the timer back instead of priming it, or the
		// swipe down that was meant to scroll starts a solve on release.
		if (!getTimerStore('timeStartedAt') && readingBelowTimer(infoBelow)) {
			window.scrollTo({ top: 0 });
			return;
		}

		touchPrimingCancelledRef.current = false;

		if (e.touches && e.touches[0]) {
			touchStartX.current = e.touches[0].clientX;
			touchStartY.current = e.touches[0].clientY;
		}
		keydownSpace(e, true, eventTs);
	}

	/**
	 * Whether a touch on this element may drive the timer.
	 *
	 * Stopping stays permissive: while a solve runs, any touch inside the timer ends it.
	 * Starting one is restricted to the timer's own surface on the desktop layout, where
	 * the footer modules, the scramble and the 3D cube live in the same subtree — that
	 * shared subtree is what made tablets start solves on a stats tap. Gesture islands
	 * (scramble, 3D cube) never prime in either layout: dragging a cube around is never
	 * an intent to start a solve.
	 */
	function touchDrivesTimer(target: any): boolean {
		// The virtual cube is turned by gestures on its own canvas and armed by a tap
		// outside it, so the generic touch-to-start path must not also fire.
		if (virtualCubeSelected(context)) {
			return false;
		}

		const { blocked, insideTimer, onStartSurface, inNonStartIsland } = classifyTouchTarget(target);

		if (blocked || !insideTimer) {
			return false;
		}

		// Redux, not the render closure: a release can land before React delivered the
		// state the press produced, and a stale `timeStartedAt` would misclassify it.
		if (!getTimerStore('timeStartedAt') && (inNonStartIsland || (!mobileLayout && !onStartSurface))) {
			return false;
		}

		return true;
	}

	function touchEnd(e) {
		// Hold to stop (Magnet Timer): a finger lifting before the hold completed drops it.
		cancelHoldStop();

		// A finger is still down — this is the first thumb of a two-thumb start lifting,
		// so the hold stays armed and the LAST release is the one that counts. The bails
		// below are the opposite case: no finger left, so they must disarm. Leaving them
		// armed used to strand the timer green with nothing on screen, unable to start
		// until the user pressed a second time.
		if (e.touches && e.touches.length > 0) return;

		// Every finger is off the screen, so a gesture that stopped the solve is over and
		// the next press may prime again. Cleared before the bails below, which would
		// otherwise leave it set and swallow the next start.
		touchStopGuardRef.current = false;

		if (magnetOwnsInput) {
			magnetTouchEnd(e);
			return;
		}

		// Same rule as touchStart: the notch zones only guard against starting.
		if (!getTimerStore('timeStartedAt') && inEdgeDeadZone(e.changedTouches?.[0])) {
			return abandonTouch();
		}

		// Touch moment on the Date.now() clock (see util/event-time).
		const eventTs = eventWallTime(e.timeStamp);

		touchStartX.current = null;
		touchStartY.current = null;

		// The hold was already dropped mid-gesture — this release is not a start
		const primingCancelled = touchPrimingCancelledRef.current;
		touchPrimingCancelledRef.current = false;
		if (primingCancelled) {
			return;
		}

		if (!touchDrivesTimer(e.target)) {
			return abandonTouch();
		}

		keyupSpace(e, true, eventTs);
	}

	/**
	 * The Magnet Timer owns the start and the stop: a touch starts nothing and stops nothing
	 * (the hand placing or grabbing the cube brushes the screen all the time). The only touch
	 * gesture kept is the swipe up that abandons an inspection, the same one the touch timer
	 * has, so a lift that started an inspection by accident is not forced into a DNF.
	 * Buttons (the hint's re-learn button among them) are left to their own click.
	 * While a solve runs, a still one-finger press held for a second stops it (hold to stop).
	 */
	function magnetTouchStart(e, eventTs: number) {
		magnetSwipeStartRef.current = null;
		// Any new finger ends a hold in progress: a second finger is not a still press.
		cancelHoldStop();
		disarmPriming();
		if (getTimerStore('timeStartedAt')) {
			beginHoldStop(e, eventTs);
			return;
		}
		const touch = e.touches?.[0];
		if (!touch || !getTimerStore('inInspection')) return;
		if (classifyTouchTarget(e.target).blocked) return;
		// The hand that just lifted the cube brushes the screen: not a swipe.
		if (touchGuardedAfterMagnet(getLastMagnetActionAt(), Date.now(), TOUCH_GUARD_AFTER_MAGNET_MS)) return;
		magnetSwipeStartRef.current = { x: touch.clientX, y: touch.clientY };
	}

	function magnetTouchEnd(e) {
		const start = magnetSwipeStartRef.current;
		magnetSwipeStartRef.current = null;
		const end = e.changedTouches?.[0];
		if (!start || !end || !getTimerStore('inInspection')) return;
		// In the reader's frame: with the page rotated for reversed use, physically down is up.
		const [dx, dy] = readerDelta(end.clientX - start.x, end.clientY - start.y);
		if (isCancelSwipe(dx, dy)) {
			clearInspectionTimers(true, true);
		}
	}

	/**
	 * Hold to stop, the Magnet Timer's escape for a missed drop: one finger, held still on the
	 * timer for HOLD_STOP_MS while a solve runs. The solve is recorded as ending when the
	 * press began, which is closer to the real finish than the end of the hold.
	 */
	function beginHoldStop(e, eventTs: number) {
		const touch = e.touches?.[0];
		if (!touch) return;
		const target = classifyTouchTarget(e.target);
		const allowed = canBeginHoldStop({
			solving: !!getTimerStore('timeStartedAt'),
			touchCount: e.touches.length,
			blocked: target.blocked,
			insideTimer: target.insideTimer,
			inEdgeZone: inEdgeDeadZone(touch),
			guardedAfterMagnet: touchGuardedAfterMagnet(getLastMagnetActionAt(), Date.now(), TOUCH_GUARD_AFTER_MAGNET_MS),
		});
		if (!allowed) return;

		const now = Date.now();
		const pressedAt = holdStopPressedAt(eventTs, now);
		beginHoldStopPress(pressedAt);
		holdStopRef.current = {
			identifier: touch.identifier,
			x: touch.clientX,
			y: touch.clientY,
			pressedAt,
			timeout: setTimeout(completeHoldStop, holdStopRemainingMs(pressedAt, now)),
		};
	}

	function completeHoldStop() {
		const hold = holdStopRef.current;
		holdStopRef.current = null;
		clearHoldStopPress();
		const startedAt = getTimerStore('timeStartedAt');
		if (!hold || !startedAt) return;

		magnetDebugLog.record('hold_stop', { held_ms: Date.now() - hold.pressedAt });
		// The user found the escape, so the line that teaches it has done its job.
		markMagnetHoldHintSeen();
		// endTimer gives the stop haptic, same as a drop or a tap stop.
		endTimer(contextRef.current, undefined, undefined, holdStopTimestamp(hold.pressedAt, startedAt.getTime()));
	}

	function holdStopTouchMove(e) {
		const hold = holdStopRef.current;
		if (!hold) return;
		const touches = e.touches || [];
		for (let i = 0; i < touches.length; i++) {
			const touch = touches[i];
			if (touch.identifier !== hold.identifier) continue;
			if (holdStopMoved(hold, touch.clientX, touch.clientY)) cancelHoldStop();
			return;
		}
	}

	/** Drops a hold to stop in progress. Safe to call any time. */
	function cancelHoldStop() {
		const hold = holdStopRef.current;
		if (!hold) return;
		holdStopRef.current = null;
		clearTimeout(hold.timeout);
		clearHoldStopPress();
	}

	/**
	 * Whether a timer touch must be ignored because of magnet lift-to-start (see
	 * magnet-start/touch_guard.ts). Only ever true for admins with the feature on: without
	 * it no magnet action is recorded and the stream never runs.
	 */
	function magnetTouchIgnored(): boolean {
		// Right after the magnet started inspection or a solve, the grabbing hand brushes
		// the screen: a brush would stop the solve at ~0.1 s.
		if (touchGuardedAfterMagnet(getLastMagnetActionAt(), Date.now(), TOUCH_GUARD_AFTER_MAGNET_MS)) {
			logMagnetTouchIgnored('after_magnet');
			return true;
		}
		// While the cube rests at the hot spot or is being placed or lifted, the magnet owns
		// the start. The stream is off during a solve, so stopping is never blocked here.
		if (!getTimerStore('timeStartedAt') && magnetOwnsTouchStart(magnetService.touchInput())) {
			logMagnetTouchIgnored('magnet_owns_start');
			return true;
		}
		return false;
	}

	/**
	 * Gives up on a touch without starting anything, leaving no armed state behind.
	 * Used by every `touchEnd` bail: the finger is gone, so a hold that was priming the
	 * timer must not survive it.
	 */
	function abandonTouch() {
		touchStartX.current = null;
		touchStartY.current = null;
		touchPrimingCancelledRef.current = false;
		disarmPriming();
	}

	function touchMove(e) {
		holdStopTouchMove(e);
		if (touchStartX.current === null || touchStartY.current === null) return;
		if (!getTimerStore('spaceTimerStarted') && !getTimerStore('inInspection')) return;

		const touch = e.touches[0];
		if (!touch) return;

		// A thumb reaching for a side menu from beside its notch: the swipe that follows must
		// not start a solve on release.
		if (!edgeMenusHidden() && isEdgeSwipe(
			touchStartX.current,
			touch.clientX - touchStartX.current,
			touch.clientY - touchStartY.current,
			window.innerWidth
		)) {
			cancelPriming();
			touchStartX.current = null;
			touchStartY.current = null;
			return;
		}

		// In the reader's frame: with the page rotated for reversed use, physically down is up.
		const [diffX, diffY] = readerDelta(
			touch.clientX - touchStartX.current,
			touch.clientY - touchStartY.current
		);

		// Sliding the finger UP is how a cuber says "not this one after all". Movement in
		// any other direction is just the hand settling or lifting, and must never cost
		// the solve. Surfaces that own their gestures (scramble, 3D cube, dashboard) are
		// kept out of priming by classifyTouchTarget, so distance alone is not needed as
		// a second line of defence here.
		if (isCancelSwipe(diffX, diffY)) {
			cancelPriming();

			touchStartX.current = null;
			touchStartY.current = null;
		}
	}

	/**
	 * Drops a hold that was priming the timer. The press itself is over as far as the
	 * timer is concerned, so the release that follows starts nothing.
	 */
	function cancelPriming() {
		// Only swallow the coming release if there was actually a hold to drop, otherwise
		// an idle drag across the screen would eat the next legitimate start.
		if (!disarmPriming()) {
			return;
		}

		// The release lands in the same gesture, possibly before a re-render delivered
		// the cleared state, so the ref is what keyupSpace's caller trusts.
		touchPrimingCancelledRef.current = true;
	}

	/**
	 * Clears the primed state and its pending green light. Returns whether anything was
	 * actually armed. Reads Redux rather than the captured closure, because a press and
	 * its release can share a frame.
	 */
	function disarmPriming(): boolean {
		if (!getTimerStore('spaceTimerStarted')) {
			return false;
		}

		setTimerParams({
			spaceTimerStarted: 0,
			canStart: false,
		});

		if (getTimer(START_TIMEOUT)) {
			stopTimer(START_TIMEOUT);
		}

		return true;
	}

	/**
	 * The OS can swallow a touch mid-hold (system gesture, incoming call, palm
	 * rejection). Without this the priming state would stay armed with no finger on
	 * screen, leaving the timer green until some unrelated release started a solve.
	 */
	function touchCancel() {
		cancelHoldStop();
		cancelPriming();

		// Nothing says a finger of the stopping gesture is still down after the OS took
		// the gesture away, and a guard left set would swallow the next real start.
		touchStopGuardRef.current = false;

		touchStartX.current = null;
		touchStartY.current = null;
	}

	/**
	 * Records a mid-solve phase split. Returns true when the press was consumed as a
	 * split, meaning the timer must keep running.
	 */
	function recordPhaseSplit(eventTimestamp?: number): boolean {
		// Store, not context — keydownSpace decided a solve was running from the store,
		// so this has to agree with it or a split press falls through and stops the solve.
		const timeStartedAt = getTimerStore('timeStartedAt');
		if (!isMultiPhaseActive(multiPhaseCount) || !timeStartedAt) {
			return false;
		}

		// A smart cube derives its own breakdown from move data, which is both finer and
		// free of reaction time. Hardware timers never reach this handler at all.
		if (smartCubeSelected(context)) {
			return false;
		}

		// Never swallow the stop press in a head-to-head solve: a forgotten setting would
		// otherwise cost the user the round.
		if (context.matchMode) {
			return false;
		}

		// Read from the store rather than context: two presses can land inside a single
		// React render, and a stale array would overwrite the previous split.
		const splits = getTimerStore('phaseSplits') || [];
		if (splits.length >= multiPhaseCount - 1) {
			return false;
		}

		const now = Date.now();
		const pressedAt = (eventTimestamp && (now - eventTimestamp) < 2000) ? eventTimestamp : now;
		const previous = splits.length ? splits[splits.length - 1] : 0;
		// Splits must stay strictly ascending — the display and the duration maths both
		// assume it, and a clock adjustment mid-solve could otherwise invert two entries.
		const elapsed = Math.max(pressedAt - timeStartedAt.getTime(), previous + 1);

		setTimerParam('phaseSplits', [...splits, elapsed]);
		hapticImpact('light');
		return true;
	}

	function hardwareSpaceAllowed(): boolean {
		return spaceStartsHardwareInspection({
			inspection: !!getSetting('inspection'),
			connected: isTimerLinkConnected(timerType as TimerLink),
			deviceHoldsTime: hardwareTimerHoldsTime(),
			inInspection: !!getTimerStore('inInspection'),
			solving: !!getTimerStore('timeStartedAt'),
		});
	}

	function keydownSpace(e, touch = false, eventTimestamp?: number) {
		const freezeTime = getSettings().freeze_time;

		// Timer state comes from the store, not the render closure. A press and its
		// release can both land before React has re-rendered KeyWatcher and swapped the
		// listener's saved handler (useListener does that in a passive effect), which is
		// why the values destructured at the top of this component can be a gesture
		// behind. That is invisible while freeze_time forces a long hold, and constant
		// with freeze_time at 0 where the whole press lasts a few milliseconds.
		const timeStartedAt = getTimerStore('timeStartedAt');
		const spaceTimerStarted = getTimerStore('spaceTimerStarted');
		const inInspection = getTimerStore('inInspection');

		if (e.key === 'Escape') return;

		// Remote-input compatibility: a Space press inside the grace window after a release
		// is the remote tool's auto-repeat pair, not a new press. The key never came up, so
		// the release is dropped and the hold carries on untouched (spaceTimerStarted was
		// never cleared). A release is only ever held back while the setting is on. Checked
		// before `repeat`, which a tool may or may not set on the pair's keydown.
		if (!touch && e.keyCode === SPACE_KEY_CODE && cancelPendingRelease()) {
			e.preventDefault();
			return;
		}

		// OS auto-repeat while a key stays held down — never a new user intent
		if (e.repeat) return;

		const solveOpen = modals.length > 1 || (!inModal && modals.length);

		// Bluetooth timers (GAN, QiYi) run the solve themselves; Space only opens inspection,
		// on its release, the way csTimer does. Touch stays off: a stray tap must not start it.
		if (ganTimerOn) {
			const target = e.target as HTMLElement;
			const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
			if (!touch && e.keyCode === SPACE_KEY_CODE && !typing && !solveOpen && startEnabled && !timerDisabled && !disabled && !spaceOwnedByControl(e) && !readingBelowTimer(infoBelow) && hardwareSpaceAllowed()) {
				e.preventDefault();
				// The connect button keeps focus after the click; its keyup would disconnect.
				releaseFocusedButton(e);
				hardwareSpaceArmedRef.current = true;
			}
			return;
		}

		// Checking for various conditions where we don't want to start the timer
		// The virtual cube handles Space itself, in both the idle and the armed case:
		// there it applies the scramble and arms rather than priming a hold, and it
		// never stops the timer. So this handler must never see it.
		// The Magnet Timer is started by lifting the cube and stopped by dropping it; a Space
		// press (Bluetooth keyboard) must not do either.
		if (magnetOwnsInput || ganTimerOn || stackMatOn || solveOpen || !startEnabled || timerDisabled || disabled || editScramble || virtualCubeSelected(context) || (smartCubeSelected(context) && !useSpaceWithSmartCube)) {
			return;
		}
		if ((cameraOwnsInput || watchOwnsInput) && !getTimerStore('timeStartedAt')) return;

		// Don't trigger if user is typing in an input
		const target = e.target as HTMLElement;
		if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
			return;
		}

		const validCubeType = getCubeTypeInfoById(cubeType);

		if (!validCubeType) {
			return;
		}

		if (timeStartedAt) {
			e.preventDefault();
			// Block re-priming until the key that stopped the timer is released
			if (!touch) {
				stopKeyHeldRef.current = true;
				stopKeyCodeRef.current = e.keyCode;
				// A button still focused from before the solve must not fire on the keyup.
				releaseFocusedButton(e);
			}

			// Multi-phase: the first count-1 presses close a phase and leave the timer
			// running. Only the last press falls through and stops the solve.
			if (recordPhaseSplit(eventTimestamp)) {
				return;
			}

			// Hold touch priming off until every finger of this gesture has lifted. Set
			// only for a real stop: a split leaves the solve running, so there is nothing
			// a second finger could restart.
			if (touch) {
				touchStopGuardRef.current = true;
			}

			endTimer(context, undefined, undefined, eventTimestamp);

			if (inspection) {
				setTimer(
					INSPECTION_GRACE_PERIOD_TIMEOUT,
					setTimeout(() => {
						stopTimer(INSPECTION_GRACE_PERIOD_TIMEOUT);
					}, 250)
				);
			}

			return;
		}

		// 32 is for space
		if ((e.keyCode !== 32 && !touch) || manualEntry) {
			return;
		}
		if (stackMatOn) return;

		// A key from the press that just stopped the timer is still down — ignore it
		if (!touch && stopKeyHeldRef.current) return;

		// An open picker or menu, or a focused control that already acted on this Space,
		// owns the press. Priming as well made one press choose "Klavye" in the timer type
		// picker and start a solve.
		if (!touch && spaceOwnedByControl(e)) return;
		if (!touch && readingBelowTimer(infoBelow)) return;

		e.preventDefault();
		// The press is the timer's: a button left focused by a mouse click (+2, DNF) must
		// not be activated by it when the key comes up.
		if (!touch) releaseFocusedButton(e);

		// Same for a finger: one from the gesture that stopped the solve, or a second one
		// landing while that gesture is still down. After preventDefault on purpose, so the
		// swallowed touch still gets no synthetic click or zoom, as a priming touch would not.
		if (touch && touchStopGuardRef.current) return;

		if (!spaceTimerStarted) {
			const now = new Date();

			if (inspection && !inInspection) {
				if (getTimer(INSPECTION_GRACE_PERIOD_TIMEOUT)) return;

				setTimerParams({
					spaceTimerStarted: now.getTime(),
					canStart: true,
				});

				return;
			}

			setTimerParams({
				spaceTimerStarted: now.getTime(),
			});

			setTimer(
				START_TIMEOUT,
				setTimeout(() => {
					// Priming may have been cancelled while this was pending (timer stopped,
					// escape, swipe cancel). Reading Redux instead of the captured closure keeps
					// canStart from ever going green without a live spaceTimerStarted — keyup
					// bails out on !spaceTimerStarted, so that combination is a green light
					// that can never start the timer.
					if (!getTimerStore('spaceTimerStarted')) {
						return;
					}

					setTimerParams({
						canStart: true,
					});
				}, freezeTime * 1000)
			);
		}
	}

	function keyupSpace(e, touch = false, eventTimestamp?: number) {
		// Remote-input compatibility (off by default): a keyboard Space release waits out
		// a short grace window before it counts, and a Space press inside the window
		// cancels it (keydownSpace). The deferred run gets the instant the key came up, so
		// neither the freeze-time check nor the recorded time includes the wait.
		if (shouldDeferKeyRelease({
			enabled: !!getSetting('remote_input_compat'),
			touch,
			keyCode: e.keyCode,
			primed: !!getTimerStore('spaceTimerStarted'),
			stopKeyHeld: stopKeyHeldRef.current,
		})) {
			deferRelease({ releasedAtMs: Date.now(), eventTimestamp }, (pending) => {
				handleRelease(e, touch, deferredReleaseStart(pending), pending.releasedAtMs);
			});
			return;
		}

		handleRelease(e, touch, eventTimestamp);
	}

	/**
	 * Everything a key or finger release does. `releasedAtMs` is passed only by a release
	 * that waited out the remote-input grace window: the instant the key really came up,
	 * which the freeze-time check uses instead of now. Without it this is the release as
	 * it has always run.
	 */
	function handleRelease(e, touch: boolean, eventTimestamp?: number, releasedAtMs?: number) {
		const freezeTime = getSettings().freeze_time;

		if (ganTimerOn && hardwareSpaceArmedRef.current && !touch && e.keyCode === SPACE_KEY_CODE) {
			hardwareSpaceArmedRef.current = false;
			if (hardwareSpaceAllowed()) {
				startInspection(context);
			}
		}

		// Read through the store for the same reason keydownSpace does — this is the
		// half that actually starts the solve, so a stale `spaceTimerStarted` here means
		// a press that primed the timer, turned it green, and then started nothing.
		const spaceTimerStarted = getTimerStore('spaceTimerStarted');
		const inInspection = getTimerStore('inInspection');

		// Releasing the key that stopped the timer (or Space, or a finger) ends the
		// "stopped the timer with this press" block. An unrelated key coming up while the
		// stopping key is still held does not.
		if (releaseEndsStopBlock(touch, e.keyCode, stopKeyCodeRef.current)) {
			stopKeyHeldRef.current = false;
		}

		// Don't trigger if user is typing in an input
		const target = e.target as HTMLElement;
		if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
			// The release is gone but the hold is not: disarm, or the timer sits green
			// with nothing pressed and refuses to start on the next press.
			disarmPriming();
			return;
		}

		// Modes where this handler can never start a solve: a hold left over from before
		// the mode changed has to be cleared, not left glowing.
		if (magnetOwnsInput || cameraOwnsInput || watchOwnsInput || ganTimerOn || stackMatOn || manualEntry || virtualCubeSelected(context)) {
			disarmPriming();
			return;
		}

		// Releasing some other key while space is held is not the end of the hold, so this
		// one must stay a plain bail.
		if ((e.keyCode !== 32 && !touch) || !spaceTimerStarted) return;

		// A palm that primed before the cube came within the magnet's reach and lifts while
		// the cube is being placed or rests at the hot spot: that was the hand placing the
		// cube. With freeze_time 0 any such brush would otherwise start a solve.
		if (touch && magnetOwnsTouchStart(magnetService.touchInput())) {
			disarmPriming();
			logMagnetTouchIgnored('release_magnet_owns_start');
			return;
		}

		// The solve is already running under this hold: inspection ran out and auto-started
		// it while the key or finger was still down. The hold is spent, and carrying on
		// would open a fresh inspection on top of the running solve (or, with inspection
		// off, restart it from the release). Nothing else can reach here with a solve
		// running: a press during one stops it instead of priming.
		if (releaseOutlivedByStart({ primed: !!spaceTimerStarted, solveRunning: !!getTimerStore('timeStartedAt') })) {
			disarmPriming();
			return;
		}

		if (getTimer(START_TIMEOUT)) {
			stopTimer(START_TIMEOUT);
		}

		if (inspection && !inInspection) {
			startInspection(context);
			setTimerParams({
				spaceTimerStarted: 0,
				canStart: false,
			});
			return;
		}

		const now = new Date();
		setTimerParams({
			spaceTimerStarted: 0,
			canStart: false,
		});

		// Ignore events where space was held for less than .5s. A deferred release is
		// measured to when the key came up, so the grace window never tips a short press
		// over the freeze time.
		if ((releasedAtMs ?? now.getTime()) - spaceTimerStarted < freezeTime * 1000) return;

		if (inInspection || !inspection) {
			if (inInspection && getTimerStore('dnfTime')) {
				return;
			}
			startTimer(undefined, eventTimestamp);
		}
	}

	/**
	 * When escape key is pressed
	 * - End timer if it has started
	 * - If in inspection countdown, stop inspection
	 * - Reset scramble
	 * - Reset timer state data (startedAt, endedAt, etc.)
	 *
	 * @param e
	 */
	function escapePressed(e) {
		if (e.code !== 'Escape' && e.keyCode !== 27) {
			return;
		}

		// The virtual cube's Escape has to record a DNF with the elapsed time, which
		// this handler would silently discard by resetting the timer instead.
		if (virtualCubeSelected(context)) {
			return;
		}
		// If hardware timer (GAN/QiYi) running doesn't respond to device reset button,
		// user can cancel Zkt-Timer with Escape. Subsequently, STOPPED/record_time event
		// from device will be ignored by endTimer's `!timeStartedAt` check.

		e.preventDefault();

		// Case 1: Priming (Holding space/touch to start)
		if (spaceTimerStarted) {
			if (getTimer(START_TIMEOUT)) {
				stopTimer(START_TIMEOUT);
			}
			setTimerParams({
				spaceTimerStarted: 0,
				canStart: false,
			});
			return;
		}

		// Case 2: Inspection
		if (inInspection) {
			clearInspectionTimers(true, true);
			return;
		}

		// Case 3: Timing (or Smart Cube solving)
		if (smartCubeSelected(context) || timeStartedAt) {
			resetTimerParams(context);
			return;
		}

	}

	function handleGlobalShortcuts(e) {
		if (modals.length > 0) return;

		// This press may be the one that just stopped the timer (keydownSpace runs first).
		if (shortcutsBlocked()) return;

		const target = e.target;
		if (target.nodeName === 'INPUT' || target.nodeName === 'TEXTAREA' || target.isContentEditable) return;

		// Warm-up solves are not in the database, so "the last solve" would be an older, real one.
		if (isWarmupActive()) {
			return;
		}

		const settings = getSettings();
		const sessId = getActiveSessionId();

		// All shortcuts operate on the current bucket's last solve (cube_type +
		// subset), not the session-global last solve — otherwise switching cube
		// type/subset would target a solve from a different bucket's view.
		const bucketFilter = buildBucketFilter({
			session_id: sessId,
			cube_type: settings.cube_type,
			scramble_subset: settings.scramble_subset,
		});

		// +2
		if (e.key === '2') {
			const lastSolve = fetchLastSolve(bucketFilter);
			if (lastSolve) togglePlusTwoSolveDb(lastSolve);
		}
		// DNF
		else if (e.key.toLowerCase() === 'd') {
			const lastSolve = fetchLastSolve(bucketFilter);
			if (lastSolve) toggleDnfSolveDb(lastSolve);
		}
		// Delete (Backspace)
		else if (e.key === 'Backspace') {
			if (e.ctrlKey) {
				deleteAllSolvesInSessionDb(sessId);
			} else {
				const lastSolve = fetchLastSolve(bucketFilter);
				if (lastSolve) deleteSolveDb(lastSolve);
			}
		}
	}

	return (
		<GlobalHotKeys handlers={HOTKEY_HANDLERS} keyMap={HOTKEY_MAP}>
			{props.children}
		</GlobalHotKeys>
	);
}
