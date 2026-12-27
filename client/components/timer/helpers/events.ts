import { unstable_batchedUpdates } from 'react-dom';
import { v4 as uuid } from 'uuid';
import { setTimerParams } from './params';
import {
	setTimer,
	stopTimer,
	clearInspectionTimers,
	START_TIMEOUT,
	INSPECTION_TIMEOUT,
	INSPECTION_INTERVAL
} from './timers';
import { emitEvent } from '../../../util/event_handler';
import { saveSolve } from './save';
import { resetScramble, preGenerateScramble, consumePreGeneratedScramble } from './scramble';
import { ITimerContext } from '../Timer';
import { SolveInput } from '../../../../server/schemas/Solve.schema';
import { getSettings, getSetting } from '../../../db/settings/query';
import { getTimerStore } from '../../../util/store/getTimer';
import { resourceUri } from '../../../util/storage';
import { playNativeSound } from '../../../util/native-audio';
import { smartCubeSelected } from './util';
import { hapticImpact } from '../../../util/native-plugins';
import { afterNextPaint } from '../../../util/after-paint';
import { getStore } from '../../store';
import { isPro } from '../../../lib/pro';
import { serializeSmartTurnsCompact } from '../../../../shared/smart_cube/parse_turns';
import { gyroFieldsForSave } from '../../../util/smart_cube/gyro_recorder';
import { keepRecentMoves } from '../../../util/solve-reel/recent_moves';
import { countHTM } from '../../../../shared/util/solve/move_counter';
import { isMultiPhaseActive, serializePhaseSplits } from '../../../../shared/util/solve/multiphase';
import { applySmartCubeTimeOffset, timerPageAppliesSmartOffset } from './smart_time_offset';
import { getCameraTimerStatus } from '../../../util/camera-timer/status_store';
import { CAMERA_DNF_GRACE_MS } from '../../../util/camera-timer/decision';
import { soundAllowed } from '../../../lib/sounds';

let endLocked = false;

// Touch/keyboard: freeze display at endTimer — don't wait for React re-render
// Prevents 33ms interval overshoot (same pattern as smart cube freeze)
let _timerEndFinalTime: number | null = null;

export function getTimerEndFinalTime(): number | null {
	return _timerEndFinalTime;
}

// Smart cube: for sync solved detection from BLE layer
// Timer display interval controls this value — display freezes without waiting for React render
let _smartSolveEndTime: number | null = null;

export function getSmartSolveEndTime(): number | null {
	return _smartSolveEndTime;
}

export function setSmartSolveEndTime(time: number | null) {
	_smartSolveEndTime = time;
	// Immediate display update: notify TimeDisplay without waiting for 33ms interval tick
	// Without this, timer has "jump forward then drop back" effect
	if (time !== null) {
		window.dispatchEvent(new CustomEvent('smartSolveFreeze'));
	}
}

// Smart cube: clock skew correction percentage (calculated via linear regression)
// Negative = cube clock slower than real time (e.g. -0.719 → cube is 0.719% slow)
let _smartCubeClockSkew: number = 0;

export function getSmartCubeClockSkew(): number {
	return _smartCubeClockSkew;
}

export function setSmartCubeClockSkew(skew: number) {
	_smartCubeClockSkew = skew;
}

// Wall-clock start of the running inspection. The +2 flag is set by the inspection
// interval on its own 100 ms tick; an input that starts the solve from a backdated
// timestamp (magnet lift-to-start) judges +2 against this instead.
let _inspectionStartedAt: number | null = null;

export function getInspectionStartedAt(): number | null {
	return _inspectionStartedAt;
}

export function startTimer(smartStartTimestamp?: number, touchTimestamp?: number) {
	const now = Date.now();
	let timeStartedAt: Date;

	if (smartStartTimestamp) {
		timeStartedAt = new Date(smartStartTimestamp);
	} else if (touchTimestamp && (now - touchTimestamp) < 2000) {
		timeStartedAt = new Date(touchTimestamp);
	} else {
		timeStartedAt = new Date(now);
	}
	_smartSolveEndTime = null;
	_timerEndFinalTime = null;
	hapticImpact('light');

	// Close open dropdowns (hamburger, cube picker, etc)
	window.dispatchEvent(new CustomEvent('timerInteractionStart'));

	clearInspectionTimers(false, true);
	setTimerParams({
		editScramble: false,
		notification: null,
		timeStartedAt,
		solving: true,
		finalTime: 0,
		lastSmartSolveStats: null,
		dnfTime: false,
		phaseSplits: [],
	});

	emitEvent('startTimerEvent', {
		timeStartedAt,
	});

	// Pre-generate next scramble in background during solve. The subset is read the way the
	// timer context reads it (Timer.tsx: the store's value over the setting), which is what
	// the stop compares it with. The store only holds a subset once one is picked in this
	// session, so reading the store alone gave null after every page load, and for any
	// cube type with a subset (every WCA event, PLL, OLL...) the scramble made here was
	// never used: each stop made a new one in the worker and it reached the screen late.
	const cubeType = getSetting('cube_type');
	if (cubeType) {
		const scrambleSubset = getTimerStore('scrambleSubset') ?? getSetting('scramble_subset');
		const scrambleTopColor = getSetting('scramble_top_color');
		preGenerateScramble(cubeType, scrambleSubset, scrambleTopColor);
	}
}

/**
 * Stops the running solve, with everything it changes landing in a single render.
 *
 * React 17 batches state updates only inside its own event handlers, and the callers
 * here sit outside them: window key/touch listeners, hardware timer and BLE callbacks,
 * timers. Unbatched, the display freeze, the inspection reset and the timer reset each
 * re-rendered the app on their own. Batching merges them without postponing any: the
 * render still happens before this function returns.
 */
/**
 * The turns of a solve the keyboard started (use_space_with_smart_cube), where the stream
 * still holds the scramble and inspection turns. Moves up to 500 ms before the start count,
 * to catch a first turn made as the key was released. One definition for the count on
 * screen, the saved count and turns, and the smart cube page's phase analysis.
 */
export function keyboardStartedSolveTurns<T extends { completedAt?: number }>(turns: T[], startMs: number): T[] {
	return (turns || []).filter((t) => (t?.completedAt || 0) >= startMs - 500);
}

export function endTimer(context: ITimerContext, finalTimeMilli?: number, overrides?: Partial<SolveInput>, endTimestamp?: number) {
	unstable_batchedUpdates(() => stopSolve(context, finalTimeMilli, overrides, endTimestamp));
}

function stopSolve(context: ITimerContext, finalTimeMilli?: number, overrides?: Partial<SolveInput>, endTimestamp?: number) {
	hapticImpact('medium');

	if (endLocked || !context.timeStartedAt) {
		return;
	}

	endLocked = true;

	// Once the save is scheduled it releases the lock itself (see the finally below).
	// Until then nothing else would, so a throw on the way there has to.
	try {
		stopLockedSolve(context, finalTimeMilli, overrides, endTimestamp);
	} catch (e) {
		endLocked = false;
		throw e;
	}
}

function stopLockedSolve(context: ITimerContext, finalTimeMilli?: number, overrides?: Partial<SolveInput>, endTimestamp?: number) {
	const { scramble, timeStartedAt } = context;

	let finalTime = finalTimeMilli;

	// Read before the reset below clears it — saveSolve runs on a later tick.
	const phaseSplits: number[] = getTimerStore('phaseSplits') || [];
	// Same for the per-move smart cube fields, which the context does not carry at all
	// (see FAST_TIMER_FIELDS).
	const smartTurns: any[] = getTimerStore('smartTurns') || [];
	const smartPickUpTime = getTimerStore('smartPickUpTime');
	const lastSmartMoveTime = getTimerStore('lastSmartMoveTime');

	const currentTime = Date.now();
	const now = (endTimestamp && (currentTime - endTimestamp) < 2000) ? endTimestamp : currentTime;

	if (!finalTimeMilli) {
		finalTime = now - timeStartedAt.getTime();
	}

	// Smart cube: the user's "İlave süre" goes onto the time before anything shows or
	// saves it, so the frozen display, the saved solve and every list read the same
	// number. The measured time is kept for TPS below.
	const smartSolve = smartCubeSelected(context);
	const measuredTime = finalTime;
	if (smartSolve && timerPageAppliesSmartOffset()) {
		finalTime = applySmartCubeTimeOffset(finalTime, getSetting('smart_cube_time_offset'));
	}

	// Freeze display IMMEDIATELY — don't wait for Redux dispatch and React re-render
	_timerEndFinalTime = finalTime;
	window.dispatchEvent(new CustomEvent('timerEndFreeze'));

	// A smart solve's id is fixed here, at the stop, instead of when the save makes the row
	// two frames later: the finished ladder finds the stored breakdown by it
	// (lastSmartSolveStats.solveId). A caller that already chose one (SmartCube) keeps it.
	const smartSolveId = smartSolve ? (overrides?.id || uuid()) : undefined;

	// Calculate smart cube stats (before dispatch)
	let smartStats: { turns: number; tps: number; solveId?: string } | null = null;
	if (smartSolve) {
		let turnCount = 0;

		// If overrides provided (e.g. from SmartCube auto-finish), use them
		// (Already cstimer-grade HTM from SmartCube.tsx countHTM call)
		if (overrides && overrides.smart_turn_count !== undefined) {
			turnCount = overrides.smart_turn_count;
		} else {
			// cstimer-grade HTM: repeated moves on same face in consecutive parallel planes count as 1
			turnCount = countHTM(keyboardStartedSolveTurns(smartTurns, timeStartedAt.getTime()).map((t: any) => t.turn));
		}

		// Over the measured time, not the offset one: TPS is a turning speed, and the
		// offset is time in which no turn happened. The phase breakdown, built from turn
		// timestamps, leaves it out for the same reason.
		const timeInSeconds = measuredTime / 1000;
		const tps = timeInSeconds > 0 ? Number((turnCount / timeInSeconds).toFixed(2)) : 0;
		smartStats = { turns: turnCount, tps, solveId: smartSolveId };
	}

	// Timer/interval cleanup
	stopTimer(START_TIMEOUT);
	clearInspectionTimers(false, true);

	// The next scramble, when the solve made it in time (startTimer), goes into the same
	// render that ends the solve. That render brings the scramble area back from hidden, so
	// the area reappears with the new scramble already in it. Committed a step later, the
	// old scramble came back first and was replaced in front of the solver, visibly so
	// whenever the stop landed late in a frame (owner, 2026-11-28).
	const preScramble = consumePreGeneratedScramble(context.cubeType, context.scrambleSubset, getSetting('scramble_top_color'));
	const nextScrambleServed = !!preScramble && !context.scrambleLocked && !context.customScrambleFunc;

	// Single dispatch: solving state + stats + timer reset (+ the next scramble)
	setTimerParams({
		solving: false,
		finalTime,
		spaceTimerStarted: 0,
		canStart: false,
		timeStartedAt: null,
		smartTurns: [],
		smartPickUpTime: 0,
		lastSmartMoveTime: 0,
		dnfTime: false,
		addTwoToSolve: false,
		phaseSplits: [],
		...(smartStats ? { lastSmartSolveStats: smartStats } : {}),
		...(nextScrambleServed ? { scramble: preScramble, originalScramble: preScramble, smartTurnOffset: 0 } : {}),
	});

	// What the stop still owes once the display is frozen: the next scramble when the solve
	// did not have one ready (made in the worker now), then the save.
	const nextScramble = () => {
		if (!nextScrambleServed) {
			resetScramble(context);
		}
	};

	const finishStop = () => {
		const overridesCombined = { ...overrides };
		if (smartSolveId) {
			overridesCombined.id = smartSolveId;
		}

		if (smartCubeSelected(context) && !overridesCombined.is_smart_cube) {
			// The keyboard started and stopped this one (use_space_with_smart_cube). The saved
			// turns and count used to come from a stricter filter than the count on screen and
			// as a raw length instead of HTM, so the two disagreed on every such solve.
			const startTime = timeStartedAt.getTime();
			const solutionTurns = keyboardStartedSolveTurns(smartTurns, startTime);

			// is_smart_cube makes saveSolve stamp the connected cube (cube_stamp.ts), not the main.
			overridesCombined.is_smart_cube = true;
			overridesCombined.smart_turn_count = countHTM(solutionTurns.map((t: any) => t.turn));
			// Same as the cube-driven path: 'auto' lets the server infer the method.
			overridesCombined.analysis_method = getSetting('smart_cube_method') || 'auto';

			// Pro user: moves serialized to compact format + server creates method_steps.
			// Free user: smart_turns stays null, method_steps not created, doesn't store in DB.
			const me = getStore()?.getState()?.account?.me;
			// The lenient window can include a move stamped just before the start; offsets
			// are taken from whichever is earlier so none of them is negative.
			const baseMs = Math.min(startTime, solutionTurns[0]?.completedAt ?? startTime);
			const turnsForSave = solutionTurns.map((t: any) => ({ turn: t.turn, completedAt: t.completedAt }));
			const compactTurns = serializeSmartTurnsCompact(turnsForSave, baseMs);
			const gyroFields = gyroFieldsForSave(turnsForSave, baseMs);
			// In memory only, on either plan: the solve card's video is made from them.
			if (smartSolveId) keepRecentMoves(smartSolveId, compactTurns, gyroFields.smart_gyro);
			if (isPro(me)) {
				overridesCombined.smart_turns = compactTurns;
				Object.assign(overridesCombined, gyroFields);
			} else {
				overridesCombined.smart_turns = null;
				overridesCombined.smart_rotations = null;
				overridesCombined.smart_gyro = null;
			}
		}

		// Multi-phase splits recorded during the solve. Stored as one string on the solve
		// rather than as method steps — see shared/util/solve/multiphase.ts.
		//
		// Skipped when the caller already supplied splits. The virtual cube detects its
		// phases automatically and passes them in `overrides`, and this block runs after
		// the spread — without the guard it would overwrite them with the manual
		// system's labels. Unreachable today only because the manual producer is gated
		// off for that input, which is a thin thing to rely on.
		if (
			!overridesCombined.phase_splits &&
			phaseSplits.length &&
			isMultiPhaseActive(getSetting('multi_phase_count'))
		) {
			// Custom labels are written into the solve, not looked up from settings later:
			// otherwise editing them would relabel every solve already recorded.
			const serialized = serializePhaseSplits(
				phaseSplits,
				getSetting('multi_phase_method'),
				getSetting('multi_phase_custom_labels')
			);
			if (serialized) {
				overridesCombined.phase_splits = serialized;
			}
		}

		const useSpaceWithSmart = getSetting('use_space_with_smart_cube');
		if (useSpaceWithSmart) {
			if (smartPickUpTime) {
				overridesCombined.smart_pick_up_time = smartPickUpTime;
			}

			if (lastSmartMoveTime) {
				let pd = (now - lastSmartMoveTime) / 1000;
				if (pd < 0) pd = 0;
				overridesCombined.smart_put_down_time = pd;
			}
		}

		saveSolve(context, finalTime, scramble, timeStartedAt.getTime(), now, false, false, overridesCombined);
	};

	// Two steps, each batched for the same reason as endTimer. A scramble the stop render did
	// not already carry goes first, in a render of its own, and reaches the screen before the
	// save: the save re-renders the
	// modules (solve list, averages, charts), and with the scramble in that same render the
	// next scramble showed up only once all of them were done, about half a second after the
	// stop on a phone (owner, 2026-10-13). afterNextPaint never waits for a hidden page.
	//
	// The lock comes off once the save has run, in a finally. If the work throws (a save that
	// fails, a scramble that cannot be generated) the error still surfaces, but a lock left
	// set would refuse every later stop until the page was reloaded. A scramble that fails
	// does not cost the solve: the save is scheduled before its error is rethrown.
	setTimeout(() => {
		let scrambleError: unknown = null;
		try {
			unstable_batchedUpdates(nextScramble);
		} catch (e) {
			scrambleError = e;
		}

		afterNextPaint(() => unstable_batchedUpdates(() => {
			try {
				finishStop();
			} finally {
				endLocked = false;
			}
		}));

		if (scrambleError) {
			throw scrambleError;
		}
	}, 10);
}

export function resetTimerParams(context: ITimerContext, skipScramble?: boolean) {
	// skipScramble: in cases like inspection-DNF, user keeps puzzle scrambled
	// — giving new scramble contradicts WCA logic and user might accidentally save
	// old scramble's solve with new scramble.
	if (!skipScramble) {
		resetScramble(context);
	}
	stopTimer(START_TIMEOUT);
	clearInspectionTimers(true, true);
	setTimerParams({
		spaceTimerStarted: 0,
		solving: false,
		canStart: false,
		smartCanStart: false,
		timeStartedAt: null,
		phaseSplits: [],
		// Reset smart cube data
		smartTurns: [],
		smartPickUpTime: 0,
		lastSmartMoveTime: 0,
	});
}

export function cancelInspection() {
	clearInspectionTimers(true, true);
}

/**
 * @param startedAt wall-clock ms the inspection really began, when the input confirms it late:
 * the Kamera Timer sees the hands leave the pads a few frames before it is sure. The countdown
 * and the DNF deadline start that much in, so the 15 s are counted from the lift. Default: now.
 */
export function startInspection(context: ITimerContext, startedAt?: number) {
	// "Except BLD": on blind subsets (333ni/444bld/555bld/r3ni) skip inspection and start the timer directly.
	if (getSetting('inspection_except_bld') && /(ni|bld)$/.test(context.scrambleSubset || '')) {
		startTimer();
		return;
	}

	const now = Date.now();
	_inspectionStartedAt = startedAt !== undefined ? Math.min(startedAt, now) : now;
	const ageMs = now - _inspectionStartedAt;

	// Close open dropdowns
	window.dispatchEvent(new CustomEvent('timerInteractionStart'));
	hapticImpact('medium');

	const {
		inspection_delay: inspectionDelay,
		inspection_auto_start: inspectionAutoStart,
		play_inspection_sound: playInspectionSound,
		timer_type: timerType
	} = getSettings();

	// StackMat and QYtoys are one input now (shared audio path, vendor/stackmat.js).
	const stackMatOn = timerType === 'stackmat';
	// Hardware timers (GAN Timer + QiYi Timer) disable inspection auto-start
	const ganTimerOn = timerType === 'gantimer' || timerType === 'qiyitimer';
	// So does the Kamera Timer while its camera runs: the hands leaving the pads start the
	// solve, and an inspection nobody ended is a DNF, as with a StackMat.
	const cameraOn = timerType === 'camera' && getCameraTimerStatus().engaged;

	setTimerParams({
		inInspection: true,
		inspectionTimer: inspectionDelay + 2 - ageMs / 1000,
		addTwoToSolve: false,
		dnfTime: false,
	});

	setTimer(
		INSPECTION_TIMEOUT,
		setTimeout(() => {
			if (inspectionAutoStart && !ganTimerOn && !stackMatOn && !cameraOn) {
				startTimer();
				return;
			}

			// DNF logic
			const now = Date.now();

			setTimerParams({
				dnfTime: true,
				addTwoToSolve: false,
			});

			saveSolve(context, 0, context.scramble, now, now, true, false);

			setTimeout(() => {
				// Inspection-DNF: don't change scramble (user keeps puzzle scrambled same way,
				// should be able to retry). For new scramble, user presses ArrowRight or UI button.
				resetTimerParams(context, true);
			}, 2000);
		// The camera confirms a lift a few frames late: one just before the deadline must not lose
		// to the DNF (decideOnCameraStart judges it by the onset).
		}, inspectionDelay * 1000 + 2000 - ageMs + (cameraOn ? CAMERA_DNF_GRACE_MS : 0))
	);

	setTimer(
		INSPECTION_INTERVAL,
		setInterval(() => {
			const insTimer = getTimerStore('inspectionTimer');
			if (playInspectionSound && soundAllowed('play_inspection_sound')) {
				// Play sounds at 8 and 12 seconds (inspectionDelay - remaining time)
				const elapsed = inspectionDelay + 2 - insTimer;
				if (elapsed >= 8 && elapsed < 8.1) {
					if (!playNativeSound('8_sec', 2.3)) {
						const audio = new Audio(resourceUri('/audio/8_sec.mp3'));
						audio.playbackRate = 2.3;
						audio.play();
					}
				} else if (elapsed >= 12 && elapsed < 12.1) {
					if (!playNativeSound('12_sec', 2.3)) {
						const audio = new Audio(resourceUri('/audio/12_sec.mp3'));
						audio.playbackRate = 2.3;
						audio.play();
					}
				}
			}
			let addTwoToSolve = false;
			if (insTimer <= 2) {
				addTwoToSolve = true;
			}
			setTimerParams({
				inspectionTimer: Math.max(insTimer - 0.1, 0), // Decrement by 0.1 for smooth display
				addTwoToSolve,
			});
		}, 100) // Update every 100ms for smooth decimal display
	);

}
