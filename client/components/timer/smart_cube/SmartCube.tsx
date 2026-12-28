import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from 'react-i18next';
import './SmartCube.scss';
import SmartStats from './stats/SmartStats';
import Emblem from '../../common/emblem/Emblem';
import ConnectTrigger from '../common/ConnectTrigger';
import Battery from './battery/Battery';
import { setTimerParams } from '../helpers/params';
import { Bluetooth, Gear } from 'phosphor-react';

import { openModal, closeModal } from '../../../actions/general';
import Cube from 'cubejs';
import { v4 as uuid } from 'uuid';
import block from '../../../styles/bem';
import { TimerContext } from '../Timer';
import { useSettings } from '../../../util/hooks/useSettings';
import { soundAllowed } from '../../../lib/sounds';
import { useTimerStore } from '../../../util/hooks/useTimerStore';
import LiveAnalysisOverlay from './LiveAnalysisOverlay';
import { LIVE_ANALYSIS_SLOT_ID } from './LiveAnalysisSlot';
import { useGeneral } from '../../../util/hooks/useGeneral';
import { useDispatch } from 'react-redux';
import Dropdown from '../../common/inputs/dropdown/Dropdown';
import Button from '../../common/button/Button';
import { toastError, toastInfo } from '../../../util/toast';
import { applyOverturnPenalty } from './overturn_penalty';
import { cubeTimestampLinearFit } from '../../../util/smart_cube_timing';
import {
	analyzeCurrentState,
	effectiveAnalysisMode,
	resolveAnalysisMethod,
} from '../../../util/solve/live_analysis_core';
import { faceletsSolved, resolveAnalysisStartState } from '../../../../shared/util/solve/start_state';
import { getTimerStore } from '../../../util/store/getTimer';
import { endTimer, keyboardStartedSolveTurns, startTimer, startInspection } from '../helpers/events';
import { stopTimer, clearInspectionTimers, START_TIMEOUT } from '../helpers/timers';
import { resetScramble } from '../helpers/scramble';
import { prepareLocalStepRows } from '../../../db/solves/local-analysis';
import { saveSolve } from '../helpers/save';
import { useMe } from '../../../util/hooks/useMe';
import { isPro } from '../../../lib/pro';
import { smartTurnsForSave } from './smart_turns_payload';
import { attachGyroRecorder, gyroFieldsForSave } from '../../../util/smart_cube/gyro_recorder';
import { keepRecentMoves } from '../../../util/solve-reel/recent_moves';
import { countHTM } from '../../../../shared/util/solve/move_counter';
import AbortSolveOverlay from './abort_solve/AbortSolveOverlay';
import BluetoothErrorMessage from '../common/BluetoothErrorMessage';
import BleScanningModal from './ble_scanning_modal/BleScanningModal';
import {showBleConnectInfo} from '../common/showBleConnectInfo';
import { isNative } from '../../../util/platform';
import { resourceUri } from '../../../util/storage';
import { playNativeSound } from '../../../util/native-audio';
import { SmartSolveEngine, SmartEngineEvent, SolveResult, computeTargetFacelets } from '../../../util/smart_cube';
import { recordEngineEvent } from '../../../util/smart_cube/telemetry';
import { getSmartCubeManager } from '../../../util/smart_cube/connection_manager';
import { useSmartCubeStore } from '../../../util/hooks/useSmartCubeStore';
import SmartCubeView, { SmartCubeViewHandle } from './cube_view/SmartCubeView';
import { useSmartPuzzleMatch, smartPuzzleLabel } from '../helpers/smart_puzzle';
import StartInstructions from '../time_display/start_instructions/StartInstructions';
import { drawnCubeSize } from './cube_size';
import { SolveReelToggle, SolveReelOverlay } from './solve_reel/SolveReel';
import { reelAvailable, reelSolveStarted, reelSolveEnded, reelSolveAbandoned, stopCamera } from '../../../util/solve-reel/session';
import { getStorageURL } from '../../../util/storage';
import { getSetting } from '../../../db/settings/query';
import { applySmartCubeTimeOffset, timerPageAppliesSmartOffset } from '../helpers/smart_time_offset';
import { fetchSolve } from '../../../db/solves/query';
import { getSinglePB } from '../../../db/solves/stats/solves/single/single_pb';
import { getLastPb } from '../../../lib/pb_share/store';

const b = block('smart-cube');
const DEFAULT_SOLVED_STATE = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

// The late-scramble-move window and drop cap now live with the rule that uses them,
// in client/util/smart_cube/solve_engine.ts.

// Scramble-complete beep. On iOS, route through the native AVAudioPlayer
// (.ambient + .mixWithOthers) so background music keeps playing; fall back to
// web Audio when the native plugin is unavailable (Android — NativeAudio is
// iOS-only — and browser).
//
// The web path is preloaded once (see preloadScrambleCompleteSoundWeb below)
// instead of built fresh here: `new Audio(src)` + immediate `play()` makes the
// element fetch/decode the file on that first call, which is exactly the
// "beep comes late" users on Android hit (no native preload to fall back on
// there). Reusing one already-loaded element removes that wait.
let scrambleSoundEl: HTMLAudioElement | null = null;

function preloadScrambleCompleteSoundWeb(): void {
	if (typeof Audio === 'undefined' || scrambleSoundEl) return;
	try {
		scrambleSoundEl = new Audio(resourceUri('audio/success.mp3'));
		scrambleSoundEl.volume = 1.0;
		scrambleSoundEl.load();
	} catch (err) {
		// Audio error — not critical
	}
}

function playScrambleCompleteSound() {
	if (!soundAllowed('smart_cube_scramble_sound')) return;
	if (playNativeSound('success')) return;
	try {
		if (scrambleSoundEl) {
			scrambleSoundEl.currentTime = 0;
			scrambleSoundEl.play().catch(e => console.warn('Audio play failed:', e));
			return;
		}
		// Preload effect hasn't run yet (or failed) — same fallback as before.
		const audio = new Audio(resourceUri('audio/success.mp3'));
		audio.volume = 1.0;
		audio.play().catch(e => console.warn('Audio play failed:', e));
	} catch (err) {
		// Audio error — not critical
	}
}

// ── DEBUG LOGGING ──
// Runtime activation: set `window.__SMART_DEBUG__ = true` in browser console
const _log = (cat: string, color: string, ...args: any[]) => {
	if (typeof window === 'undefined' || !(window as any).__SMART_DEBUG__) return;
	const ts = performance.now().toFixed(1);
	console.log(`%c[SC ${cat}] %c${ts}ms`, `color:${color};font-weight:bold`, 'color:gray', ...args);
};
const dbgMove = (...a: any[]) => _log('MOVE', '#2196F3', ...a);
const dbgCorr = (...a: any[]) => _log('CORR', '#FF5722', ...a);
const dbgTimer = (...a: any[]) => _log('TIMER', '#FF9800', ...a);
const dbgReset = (...a: any[]) => _log('RESET', '#607D8B', ...a);
const dbgSync = (...a: any[]) => _log('SYNC', '#00BCD4', ...a);

export default function SmartCube() {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const context = useContext(TimerContext);

	// The link itself belongs to the app, not to this component: leaving /timer used to
	// disconnect the cube because the instance died with the page. See
	// client/util/smart_cube/connection_manager.ts.
	const manager = getSmartCubeManager();

	const scrambleCompletedAtRef = useRef<Date | null>(null);
	// Counts turns swallowed as "late scramble moves" since the current scramble was
	// completed; reset whenever a scramble completes.
	const lateScrambleDropsRef = useRef(0);
	const [domReady, setDomReady] = useState(false);

	// Where the live phase ladder goes on desktop: into the "live analysis" module when
	// the user has placed one, otherwise into its own corner of the screen. Re-looked-up
	// whenever the layout changes, because moving the module to another column gives it a
	// brand new DOM node.
	const timerTiles = useSettings('timer_tiles');
	const [liveSlot, setLiveSlot] = useState<HTMLElement | null>(null);
	useEffect(() => setDomReady(true), []);

	const [startState, setStartState] = useState<string>(null);
	const [inspectionTime, setInspectionTime] = useState(0);
	const [showAbortDialog, setShowAbortDialog] = useState(false);
	const [abortResetCount, setAbortResetCount] = useState(0);
	const [needsCubeReset, _setNeedsCubeReset] = useState(false);
	const [cubeResetFromAbort, setCubeResetFromAbort] = useState(false);
	const setNeedsCubeReset = (val: boolean) => {
		_setNeedsCubeReset(val);
		setTimerParams({ smartNeedsCubeReset: val });
		if (!val) setCubeResetFromAbort(false);
	};
	const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const INACTIVITY_TIMEOUT_MS = 5000; // 5 seconds

	const useSpaceWithSmartCube = useSettings('use_space_with_smart_cube');
	const smartCubeMoveOrderFix = useSettings('smart_cube_move_order_fix');
	const overturnPenalty = useSettings('smart_cube_overturn_penalty');
	const inspectionEnabled = useSettings('inspection');
	const mobileMode = useGeneral('mobile_mode');

	useEffect(() => {
		if (typeof document === 'undefined') return undefined;

		const find = () => setLiveSlot(document.getElementById(LIVE_ANALYSIS_SLOT_ID));
		find();
		// The module can mount in the same commit as this effect runs, so the first look
		// can miss it by one frame.
		const raf = requestAnimationFrame(find);
		return () => cancelAnimationFrame(raf);
	}, [domReady, mobileMode, timerTiles]);
	const me = useMe();
	const userIsPro = isPro(me);

	const smartCubeSize = useSettings('smart_cube_size');
	const smartCubeShow = useSettings('smart_cube_show');
	// Post-solve phase analysis only feeds LiveAnalysisOverlay; when the overlay is
	// off there is nothing to compute for. Same effective mode as the overlay draws.
	const analysisMode = effectiveAnalysisMode(useSettings('smart_cube_analysis_mode'), !!mobileMode);
	const solveMethod = useSettings('smart_cube_method');

	// Limit cube size on mobile based on viewport (prevent timer/dashboard from being squeezed on small phones)
	const [viewportH, setViewportH] = useState(typeof window !== 'undefined' ? window.innerHeight : 800);
	const [viewportW, setViewportW] = useState(typeof window !== 'undefined' ? window.innerWidth : 400);
	useEffect(() => {
		if (typeof window === 'undefined') return;
		const onResize = () => {
			setViewportH(window.innerHeight);
			setViewportW(window.innerWidth);
		};
		window.addEventListener('resize', onResize);
		return () => window.removeEventListener('resize', onResize);
	}, []);
	// Drawn at its real size: the desktop setting is 2.5 times the drawn size, the phone's is
	// capped by the screen (cube_size.ts).
	const effectiveCubeSize = drawnCubeSize(smartCubeSize, !!mobileMode, viewportW, viewportH);

	const {
		scramble,
		smartCubeScanning,
		smartCubeScanError,
		smartCubeConnecting,
		timeStartedAt,
		originalScramble,
		smartTurnOffset,
		smartAbortVisible,
		smartOutOfSync,
		dnfTime,
	} = context;

	// Per-move fields are not in TimerContext (see FAST_TIMER_FIELDS). The engine is fed
	// from here, so this component subscribes to them itself.
	const smartTurns = useTimerStore('smartTurns');

	// Connection-owned fields live in their own slice so RESET_TIMER_PARAMS on unmount
	// cannot wipe them (see reducers/smart_cube.ts).
	const smartCubeConnected = useSmartCubeStore('smartCubeConnected');
	const smartCubeBatteryLevel = useSmartCubeStore('smartCubeBatteryLevel');
	const smartGyroSupported = useSmartCubeStore('smartGyroSupported');
	const smartCurrentState = useSmartCubeStore('smartCurrentState');
	const smartStateSeq = useSmartCubeStore('smartStateSeq');
	// A 2x2 cube on a 3x3 session (or the other way round) stays connected but drives nothing.
	const puzzleMatch = useSmartPuzzleMatch(context.cubeType, context.scrambleSubset);
	const cubePuzzle = puzzleMatch.cube;
	const puzzleMismatch = puzzleMatch.mismatch;

	// Surface wrong-MAC handshake failures on web (native shows the BleScanningModal
	// error state instead). Without this the cube would silently fail after the watchdog.
	useEffect(() => {
		if (smartCubeScanError === 'wrong_mac' && !isNative()) {
			toastError(t('smart_cube.wrong_mac_desc'));
			setTimerParams({
				smartCubeScanError: null,
				smartCubeScanning: false,
				smartCubeConnecting: false,
			});
		}
	}, [smartCubeScanError]);

	// Polling safety refs (avoid stale closures in setInterval and effect handlers)
	const needsCubeResetRef = useRef(needsCubeReset);
	needsCubeResetRef.current = needsCubeReset;
	const smartTurnsRef = useRef(smartTurns);
	smartTurnsRef.current = smartTurns;
	const smartCurrentStateRef = useRef(smartCurrentState);
	smartCurrentStateRef.current = smartCurrentState;
	const resetMovesRef = useRef<(markSolved?: boolean, isScrambleFinish?: boolean, solveResult?: SolveResult) => void>(null);

	useEffect(() => {
		preloadScrambleCompleteSoundWeb();
	}, []);

	// Preservation ref to keep scrambled state when smartTurns is cleared
	const preservedScrambleRef = useRef<string | null>(null);

	const originalScrambleRef = useRef<string>(originalScramble || '');

	useEffect(() => {
		if (originalScramble) {
			originalScrambleRef.current = originalScramble;
		}
	}, [originalScramble]);

	useEffect(() => {
		if (scramble && !originalScrambleRef.current && (smartTurnOffset || 0) === 0) {
			originalScrambleRef.current = scramble;
			setTimerParams({ originalScramble: scramble });
		}
	}, [scramble]);

	const targetFaceletsRef = useRef<string | null>(null);

	// ── Shared solve engine ──
	// Scramble matching, correction hints, solve detection and the safety nets all live in
	// client/util/smart_cube now, so the timer, friendly rooms and any future surface make
	// the same decisions from the same code instead of drifting copies.
	const engineRef = useRef<SmartSolveEngine | null>(null);
	// The solve an OVERTURN would land on: set when the save is chosen, used once.
	const overturnSolveIdRef = useRef<string | null>(null);
	const engineEventRef = useRef<(event: SmartEngineEvent) => void>(() => { /* set below */ });

	// Scramble navigation locks while the cube has left the scramble's starting state. Read
	// from the engine's compressed progress, not the raw turn list: U2 R2 D2 turned back
	// leaves twelve raw turns on a cube that is where it started, and the user must be able
	// to pick another scramble again. Written only when it flips.
	const scrambleStartedRef = useRef(false);
	const syncScrambleStarted = (started: boolean) => {
		if (started === scrambleStartedRef.current) return;
		scrambleStartedRef.current = started;
		setTimerParams({ smartScrambleStarted: started });
	};
	const engineScrambleStarted = () => (engineRef.current?.scrambleProgress.length ?? 0) > 0;

	if (!engineRef.current) {
		// Batched so each engine event renders once. Events raised while React flushes the
		// effects below are batched already, but the engine also fires from its own timers
		// (grace window, poll, move-order fix), where every update in the handler, a solve
		// end included, would otherwise commit separately.
		engineRef.current = new SmartSolveEngine((event) => ReactDOM.unstable_batchedUpdates(() => engineEventRef.current(event)), {
			moveOrderFix: smartCubeMoveOrderFix,
			puzzle: cubePuzzle,
		});
	}

	// The cube under the engine changed puzzle (a 2x2 replaced a 3x3). Before the scramble
	// effect below, so the scramble is installed in the new puzzle's form.
	useEffect(() => {
		engineRef.current?.setPuzzle(cubePuzzle);
	}, [cubePuzzle]);




	// A new scramble (or a correction applied mid-scramble) invalidates the previous
	// completion, so the timer cannot start off a stale stamp. The engine resets its own
	// compressor and offsets inside setScramble.
	useEffect(() => {
		dbgCorr(`SCRAMBLE RESET | scramble: ${scramble?.slice(0, 40)}... | offset: ${smartTurnOffset}`);
		scrambleCompletedAtRef.current = null;
		// `smartCanStart` was only ever cleared by a timer start, an out-of-sync warning or a
		// disconnect, never by a new scramble. Left over from the previous attempt it makes
		// SmartScramble render "ready" across the whole scramble the user has not begun yet.
		setTimerParams({ smartCanStart: false });
	}, [scramble, smartTurnOffset]);

	// Inspection timeout → when dnfTime:true, clear scramble completion ref
	// and transition to cube solve mode (prevent timer start, user must solve cube)
	useEffect(() => {
		if (dnfTime && !timeStartedAt) {
			scrambleCompletedAtRef.current = null;
			// The engine was still 'ready' on this scramble: the next move started a second
			// solve on it. Parked until the cube is solved and a new scramble comes in.
			engineRef.current?.suspend();
			setNeedsCubeReset(true);
			setTimerParams({ smartCanStart: false, lastSmartSolveStats: null, smartUndoMoves: null });
		}
	}, [dnfTime]);

	// ── Keyboard-started solves (use_space_with_smart_cube) ──
	// The engine is not fed in this mode, so there is no SCRAMBLE_COMPLETE to take a start
	// state from and no SOLVE_COMPLETE to analyse at. The live ladder used to replay the
	// whole stream, scramble turns included, from a solved cube and never found a phase.
	// The start is the cube's state when the key started the timer (the connection
	// manager's tracker follows every move), and the analysis runs when the key stops it.
	const smartPhysicallySolved = useSmartCubeStore('smartPhysicallySolved');
	const keyboardStartRef = useRef<{ at: number; state: string } | null>(null);
	const keyboardSolveTurnsRef = useRef<typeof smartTurns>([]);
	if (useSpaceWithSmartCube && timeStartedAt) {
		keyboardSolveTurnsRef.current = keyboardStartedSolveTurns(smartTurns, timeStartedAt.getTime());
	}
	useEffect(() => {
		if (!useSpaceWithSmartCube) return;
		if (timeStartedAt) {
			const state = manager.trackerState;
			keyboardStartRef.current = { at: timeStartedAt.getTime(), state };
			setStartState(state);
			return;
		}

		const start = keyboardStartRef.current;
		keyboardStartRef.current = null;
		const solveTurns = keyboardSolveTurnsRef.current;
		keyboardSolveTurnsRef.current = [];
		if (!start || !solveTurns.length || analysisMode === 'none' || !(mobileMode || liveSlot)) return;
		// Moves stored (helpers/events.ts stores them for Pro): the overlay draws the stored
		// breakdown, as for a cube-stopped solve above.
		if (userIsPro) return;

		// endTimer has just written this solve's stats; the analysis only lands on them.
		const solveStats = getTimerStore('lastSmartSolveStats');
		if (!solveStats) return;
		// The keyboard stops the timer, so "ended solved" is what the cube says right now.
		const endedSolved = !!smartPhysicallySolved || faceletsSolved(manager.trackerState);
		const analysisTurns = solveTurns.map((t) => ({ ...t, time: t.completedAt }));
		setTimeout(() => {
			if (getTimerStore('lastSmartSolveStats') !== solveStats) return;
			try {
				const { state } = resolveAnalysisStartState({
					turns: analysisTurns,
					preferred: start.state,
					endedSolved,
				});
				const correctedAnalysis = analyzeCurrentState(analysisTurns, state, resolveAnalysisMethod(solveMethod, analysisMode));
				setTimerParams({ lastSmartSolveStats: { ...solveStats, correctedAnalysis } });
			} catch (e: any) {
				dbgCorr(`KEYBOARD_ANALYSIS FAIL | message=${e?.message}`);
			}
		}, 0);
	}, [timeStartedAt, useSpaceWithSmartCube]);

	// Solve video: the camera stops with the cube link and when the timer page goes.
	useEffect(() => {
		if (!smartCubeConnected) stopCamera();
	}, [smartCubeConnected]);
	useEffect(() => () => stopCamera(), []);

	// Solve video: the recording that holds the seconds before this start is kept.
	useEffect(() => {
		if (timeStartedAt && !useSpaceWithSmartCube) reelSolveStarted(timeStartedAt.getTime());
	}, [timeStartedAt, useSpaceWithSmartCube]);

	// After an abort or an inspection DNF the page asks the user to solve the cube; this is
	// what answers it. The engine is parked by then, so no SOLVE_COMPLETE ever arrives for
	// the old needsCubeReset branch below, and solving the cube used to change nothing: only
	// the "reset cube state" button got the user out.
	useEffect(() => {
		if (!needsCubeReset || timeStartedAt || !smartPhysicallySolved) return;
		resetMoves(true);
		setNeedsCubeReset(false);
		resetScramble(context);
	}, [needsCubeReset, smartPhysicallySolved, timeStartedAt]);

	// Precompute target FACELETS (target state of scramble)
	// Always use originalScramble — not correction scramble, original scramble
	useEffect(() => {
		const origScramble = originalScramble || scramble;
		// The engine's own form of the target, so the check below compares like with like.
		targetFaceletsRef.current = origScramble ? computeTargetFacelets(origScramble, cubePuzzle) : null;
	}, [scramble, originalScramble, cubePuzzle]);

	// Assigned every render so the engine, created once, always reaches the current closure.
	engineEventRef.current = (event: SmartEngineEvent) => {
		// Field study: batched client-side, dropped server-side unless the site flag is on.
		recordEngineEvent(event, 'timer');

		switch (event.type) {
			case 'SCRAMBLE_COMPLETE': {
				scrambleCompletedAtRef.current = new Date(event.at);
				setTimerParams({ smartCanStart: true, smartUndoMoves: null });

				if (!audioThrottleRef.current) {
					audioThrottleRef.current = true;
					setTimeout(() => { audioThrottleRef.current = false; }, 2000);
					playScrambleCompleteSound();
				}

				resetMoves(false, true);
				if (inspectionEnabled) {
					startInspection(context);
				}
				break;
			}

			case 'UNDO_MOVES':
				setTimerParams({ smartUndoMoves: event.moves });
				break;

			case 'SCRAMBLE_PROGRESS':
				// The scramble display used to run its own matcher over the raw turn stream,
				// which could disagree with the engine — a stray turn after a solve showed
				// the first move as half-done on a physically solved cube.
				setTimerParams({ smartMatchStatus: event.matchStatus });
				cubeViewRef.current?.scrambled(event.matchStatus.filter((s) => s === 'perfect').length);
				break;

			case 'TIMER_START': {
				startTimer(event.startedAt);
				scrambleCompletedAtRef.current = null;
				setInspectionTime(Math.floor((event.inspectionMs / 1000) * 100) / 100);
				setTimerParams({ smartCanStart: false });
				break;
			}

			case 'OVERTURN': {
				const solveId = overturnSolveIdRef.current;
				overturnSolveIdRef.current = null;
				if (solveId && overturnPenalty) {
					applyOverturnPenalty(solveId, () => toastInfo(t('smart_cube.overturn_penalty')));
				}
				break;
			}

			case 'SOLVE_COMPLETE': {
				const { result } = event;
				overturnSolveIdRef.current = null;
				if (needsCubeResetRef.current) {
					// Post-abort: the physical cube is solved again, so take a fresh scramble.
					resetMoves(true, false, result);
					setNeedsCubeReset(false);
					resetScramble(context);
				} else {
					resetMoves(false, false, result);
				}
				break;
			}

			case 'LATE_SCRAMBLE_MOVE':
				// Belongs to the scramble, not the solve. Clearing lets the engine rebuild
				// its tracker from the scramble instead of counting it as a solve move.
				setTimerParams({ smartTurns: [] });
				break;

			case 'OUT_OF_SYNC':
				if (event.out) {
					// Any "scramble done" stamp left from before belongs to a state we can
					// no longer vouch for.
					scrambleCompletedAtRef.current = null;
					setTimerParams({ smartCanStart: false, smartOutOfSync: true });
				} else {
					setTimerParams({ smartOutOfSync: false });
				}
				break;

			case 'TRACKER_RESYNCED':
				// The 3D view is driven by moves, so it is now showing a state that never
				// happened. Replay it to the state the cube actually reports.
				cubeViewRef.current?.syncToFacelets(event.facelets);
				// Between the scramble finishing and the first solve move, the solve starts from
				// wherever the cube now really is. startState was only written at
				// SCRAMBLE_COMPLETE, so the live ladder replayed from a state the cube had left.
				if (engineRef.current?.isReady) {
					setStartState(engineRef.current.trackerState);
				}
				break;
		}

		// The engine also fires from its own timers (move-order fix, grace window), which
		// can change the progress without a new input from the effects below.
		syncScrambleStarted(engineScrambleStarted());
	};

	// ── Engine inputs ──
	// Nothing reaches the engine while the cube is the wrong puzzle: it is parked, and once
	// the cube or the session changes it takes the cube as it is then and gets the scramble.
	const engineParkedRef = useRef(false);
	useEffect(() => {
		if (useSpaceWithSmartCube) return;
		const engine = engineRef.current;
		if (!engine) return;
		if (puzzleMismatch) {
			engineParkedRef.current = true;
			engine.suspend();
			return;
		}
		if (engineParkedRef.current) {
			engineParkedRef.current = false;
			engine.resume(smartTurnsRef.current, smartCurrentStateRef.current);
		}
		// Matching follows the displayed scramble (which may be a correction path); the
		// facelets target always follows the original.
		engine.setScramble(scramble || '', originalScramble || scramble || '');
		syncScrambleStarted(engineScrambleStarted());
	}, [scramble, originalScramble, useSpaceWithSmartCube, puzzleMismatch]);

	useEffect(() => {
		engineRef.current?.setConnected(smartCubeConnected);
	}, [smartCubeConnected]);

	useEffect(() => {
		engineRef.current?.setMoveOrderFix(smartCubeMoveOrderFix);
	}, [smartCubeMoveOrderFix]);

	useEffect(() => {
		if (useSpaceWithSmartCube) {
			// The engine does not follow the scramble in space mode, so any turn on the cube
			// keeps the lock, as it always has there.
			syncScrambleStarted(smartTurns.length > 0);
			return;
		}
		if (puzzleMismatch) return;
		engineRef.current?.pushTurns(smartTurns);
		syncScrambleStarted(engineScrambleStarted());
	}, [smartTurns, useSpaceWithSmartCube]);

	useEffect(() => {
		if (useSpaceWithSmartCube || !smartCurrentState || puzzleMismatch) return;
		engineRef.current?.pushFacelets(smartCurrentState);
		syncScrambleStarted(engineScrambleStarted());
	}, [smartStateSeq, useSpaceWithSmartCube]);

	useEffect(() => () => engineRef.current?.dispose(), []);

	// The next mount starts with a fresh ref, so a flag left true here would never be
	// written false again and the scramble buttons would stay locked.
	useEffect(() => () => setTimerParams({ smartScrambleStarted: false }), []);


	// 3D view, gyro and the move mirror live in <SmartCubeView>, shared with friendly rooms.
	const cubeViewRef = useRef<SmartCubeViewHandle>(null);

	// Initial sync, out-of-sync detection and the FACELETS re-anchor all live in the
	// engine (reconcileTracker). It runs on every facelets packet rather than once per
	// connection, so a cube that drifts mid-session recovers too.

	// Attach, never connect or disconnect. Detaching on unmount tells the manager nothing on
	// screen needs the cube right now (it slows the battery poll and stops gyro processing);
	// the Bluetooth link itself stays up, which is the whole point. The turn stream is
	// mirrored into Redux for the engine, the 3D view and the scramble display.
	//
	// Background battery pausing moved into the manager too: it has to keep working while
	// the user is on a page that never mounts this component.
	useEffect(() => {
		const detach = manager.attach({ turnStream: true });
		// Gyro history for smart_rotations (whole-cube rotations in the reconstruction).
		const detachGyro = attachGyroRecorder(manager);
		return () => {
			detachGyro();
			detach();
			if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
		};
	}, []);

	// Disconnecting when the timer type leaves "smart" moved into the connection manager,
	// which watches the setting write. It had to leave: this component unmounts in the same
	// commit as the setting change, so an effect here never sees the new value, and the type
	// can also be changed from pages that never mount this component.

	// Inactivity detection: show abort button after 10s of no moves during solve.
	// Uses setTimeout + smartTurns.length dependency. Each new move resets the timer.
	// abortResetCount triggers a re-schedule after user dismisses the abort dialog.
	useEffect(() => {
		// Clear existing timer
		if (inactivityTimerRef.current) {
			clearTimeout(inactivityTimerRef.current);
			inactivityTimerRef.current = null;
		}

		// Reset abort UI when solve ends or space mode is on
		if (!timeStartedAt || useSpaceWithSmartCube) {
			if (smartAbortVisible) {
				setTimerParams({ smartAbortVisible: false });
			}
			// Only when open: this runs on every scramble turn, and a state write after each one
			// made React count a backlog of turns as an endless loop (#185, see LiveAnalysisOverlay).
			if (showAbortDialog) setShowAbortDialog(false);
			return;
		}

		// Hide abort button when a new move is detected (user resumed activity)
		if (smartAbortVisible) {
			setTimerParams({ smartAbortVisible: false });
		}

		// Schedule abort button to appear after INACTIVITY_TIMEOUT_MS
		inactivityTimerRef.current = setTimeout(() => {
			setTimerParams({ smartAbortVisible: true });
		}, INACTIVITY_TIMEOUT_MS);

		return () => {
			if (inactivityTimerRef.current) {
				clearTimeout(inactivityTimerRef.current);
			}
		};
	}, [timeStartedAt, useSpaceWithSmartCube, smartTurns.length, abortResetCount]);

	// Audio ref
	const audioThrottleRef = useRef(false);

	// Batch validation wrapper with cache
	// checkForStartAfterTurn / checkForStartAfterTurnBatch moved into the shared engine
	// (SmartSolveEngine.evaluateScramble + tryStartTimer). Rooms run the exact same code.

	function resetMoves(markSolved: boolean = false, isScrambleFinish: boolean = false, solveResult?: SolveResult) {
		dbgReset(`resetMoves() | markSolved: ${markSolved} | isScrambleFinish: ${isScrambleFinish} | fromEngine: ${!!solveResult} | isSolveEnd: ${!!timeStartedAt}`);

		const isSolveEnd = !!timeStartedAt;

		if (isSolveEnd) {
			// Time and corrected moves come from the engine, which already ran the per-solve
			// linear fit and — on a recovery path — corrected the end stamp for a dropped
			// final packet. Recomputing the fit here would silently undo that correction, and
			// is how this page ended up disagreeing with the rooms page in the first place.
			//
			// Solve-end without an engine result should not happen; fall back to the fit so a
			// solve is never lost, but expect the engine to be the source.
			const fallback = solveResult
				? null
				: cubeTimestampLinearFit(smartTurns, timeStartedAt.getTime());
			const correctedMoves = solveResult?.correctedMoves ?? fallback!.correctedMoves;
			const finalTimeMilli: number | null = solveResult
				? solveResult.timeMs
				: Math.max(0, Math.round(fallback!.finalTimeMs));

			dbgTimer(`TIMER STOP | finalTimeMilli: ${finalTimeMilli} | moves: ${correctedMoves.length} | source: ${solveResult?.source || 'fallback-fit'} | correction: ${solveResult?.timeCorrectionMs ?? 0}ms`);

			// Pro user: save in compact format, server creates method_steps.
			// Free user: smart_turns not written, method_steps not created, DB unchanged.
			//
			// IMPORTANT: correctedMoves[i].completedAt comes from cubeTimestampLinearFit —
			// this is BLE adapter's localTimestamp (absolute epoch ms like Date.now()).
			// Subtracting with timeStartedAt.getTime() can produce huge offsets due to
			// BLE clock vs JS clock drift. Always use first move as 0 baseline → 4-byte/move
			// average offset, no extra work for parser.
			const smartTurnsToSave = smartTurnsForSave(correctedMoves, userIsPro);
			// Same time base as the turns: the first move is 0 (smart_turns_payload.ts).
			const noGyro = { smart_rotations: null, smart_gyro: null };
			const gyroFields = correctedMoves.length ? gyroFieldsForSave(correctedMoves, correctedMoves[0].completedAt) : noGyro;
			const gyroToSave = userIsPro ? gyroFields : noGyro;

			// cstimer-grade HTM move count: consecutive parallel plane same face repeated
			// moves count as 1 (R R = R2 = 1, R U R = 2). Comes from the engine so the rooms
			// page reports the same number for the same solve.
			const htmCount = solveResult
				? solveResult.htmCount
				: countHTM(correctedMoves.map((m: any) => m.turn));

			// Chosen here so the stats below can point at the solve endTimer saves.
			const solveId = uuid();
			overturnSolveIdRef.current = solveId;
			// In memory only, on either plan: the solve card's video is made from them.
			keepRecentMoves(solveId, smartTurnsForSave(correctedMoves, true), gyroFields.smart_gyro);

			const stepSource = {
				id: solveId,
				smart_turns: smartTurnsToSave,
				scramble: context.scramble,
				cube_type: context.cubeType,
				scramble_subset: context.scrambleSubset,
			};

			if (solveResult && finalTimeMilli && !useSpaceWithSmartCube) {
				const inspectionPlusTwo = !!context.addTwoToSolve;
				void reelSolveEnded({
					moves: correctedMoves.map((m: any) => ({ turn: m.turn, completedAt: m.completedAt })),
					timeMs: timerPageAppliesSmartOffset() ? applySmartCubeTimeOffset(finalTimeMilli, getSetting('smart_cube_time_offset')) : finalTimeMilli,
					measuredMs: finalTimeMilli,
					startState: startState || DEFAULT_SOLVED_STATE,
					scramble: context.scramble || '',
					size: cubePuzzle === '222' ? 2 : 3,
					isPro: userIsPro,
					username: me?.username || '',
					avatarUrl: me?.profile?.pfp_image?.storage_path ? getStorageURL(me.profile.pfp_image.storage_path) : null,
					timerBackground: me?.timer_background ?? null,
					stepRows: () => {
						const stats = getTimerStore('lastSmartSolveStats');
						if (stats?.solveId === solveId && stats.stepRows) return stats.stepRows;
						// Live analysis off: nothing on screen needed the breakdown, the video does.
						return smartTurnsToSave ? prepareLocalStepRows(stepSource, solveMethod || 'auto') : null;
					},
					// The saved solve knows of an overturn +2 as well; a warm-up solve is not saved.
					penalty: () => {
						const saved = fetchSolve(solveId);
						return saved ? { dnf: !!saved.dnf, plusTwo: !!saved.plus_two } : { dnf: false, plusTwo: inspectionPlusTwo };
					},
					// Read before endTimer saves the solve, which replaces the cached PB.
					prevPbSec: getSinglePB({ cube_type: context.cubeType, scramble_subset: context.scrambleSubset ?? null, from_timer: true })?.time ?? null,
					// The same decision the PB confetti and share card use (checkForPB).
					isNewPb: () => {
						const pb = getLastPb();
						return !!pb && pb.solveId === solveId && pb.single;
					},
				});
			} else {
				reelSolveAbandoned();
			}

			endTimer(context, finalTimeMilli, {
				id: solveId,
				inspection_time: inspectionTime,
				// Stamps the connected cube (helpers/cube_stamp.ts) instead of the main.
				is_smart_cube: true,
				smart_turn_count: htmCount,
				smart_turns: smartTurnsToSave,
				...gyroToSave,
				// Tell the server which ladder to break the solve down with, so the
				// stored steps match what the user saw live.
				// Raw setting, not the display method: 'auto' must reach the server so it
				// can infer the method from the solve rather than assuming CFOP.
				analysis_method: solveMethod || 'auto',
			});

			const tps = finalTimeMilli && finalTimeMilli > 0
				? Number((htmCount / (finalTimeMilli / 1000)).toFixed(2))
				: 0;

			// Move count and TPS are cheap, so they go out with the time. Kept as one object:
			// the deferred analysis below only lands while this exact object is still the
			// current stats, so it can never overwrite a newer solve's.
			const solveStats = { turns: htmCount, tps, solveId };
			setTimerParams({ lastSmartSolveStats: solveStats });

			// The finished solve's phase analysis, for LiveAnalysisOverlay.
			//
			// Deferred by a tick on purpose. Running it inline costs ~75ms of blocked
			// main thread (measured over 26 solves) BEFORE React can paint the final
			// time, so the timer visibly hangs on the frozen value. The overlay it
			// feeds sits below the timer and does not need the same frame.
			//
			// Skipped on desktop when there is no live phase module: the finished ladder is
			// only ever drawn there. With stored moves the save then works the breakdown out
			// itself, after the next scramble has painted.
			const overlayShown = analysisMode !== 'none' && (mobileMode || liveSlot);

			// Stored moves (Pro): the breakdown is worked out once, here, from the moves and
			// scramble the save stores. The save stores these same rows (createSolveDb) and the
			// overlay draws them until it has, so the ladder, the solve card and the phase
			// analysis module show one breakdown. The overlay used to run a second analysis of
			// its own, which could disagree with the stored one (the method on 'auto', above all).
			if (smartTurnsToSave && overlayShown) {
				setTimeout(() => {
					if (getTimerStore('lastSmartSolveStats') !== solveStats) return;
					const stepRows = prepareLocalStepRows(stepSource, solveMethod || 'auto');
					if (stepRows) {
						setTimerParams({ lastSmartSolveStats: { ...solveStats, stepRows, stepSource } });
					}
				}, 0);
			}

			// Moves not stored (free plan): corrected via linear fit, more accurate than the raw
			// timestamps the live ladder ran on.
			if (!smartTurnsToSave && overlayShown) {
				const correctedTurns = correctedMoves.map(m => ({ ...m, time: m.completedAt }));
				const scrambledState = startState;
				dbgCorr(`CORR_ANALYSIS scheduled | corrected.length=${correctedMoves.length} | htm=${htmCount} | startState=${scrambledState?.length === 54 ? scrambledState.slice(0, 27) + '...' : `INVALID(len=${scrambledState?.length})`}`);
				setTimeout(() => {
					if (getTimerStore('lastSmartSolveStats') !== solveStats) return;
					try {
						// A completed solve ended on a solved cube, so when the moves we hold cannot
						// get there from the scrambled state (a lost or reordered packet) the start
						// is derived from the moves instead, cstimer's way. See
						// shared/util/solve/start_state.ts.
						const { state: analysisStartState, derived } = resolveAnalysisStartState({
							turns: correctedTurns,
							preferred: scrambledState,
							endedSolved: !!solveResult,
						});
						if (derived) dbgCorr('CORR_ANALYSIS start derived from the moves (incomplete or reordered list)');
						const correctedAnalysis = analyzeCurrentState(correctedTurns, analysisStartState, resolveAnalysisMethod(solveMethod, analysisMode));
						dbgCorr(`CORR_ANALYSIS success | phase=${correctedAnalysis.currentPhase} | crossSolved=${correctedAnalysis.crossSolved} | isSolved=${correctedAnalysis.isSolved} | oll=${correctedAnalysis.ollIdentified || '-'} | pll=${correctedAnalysis.pllIdentified || '-'} | times=${JSON.stringify(correctedAnalysis.times)}`);
						setTimerParams({
							lastSmartSolveStats: { ...solveStats, correctedAnalysis }
						});
					} catch (e: any) {
						// If analysis fails, simple stats from endTimer are sufficient
						dbgCorr(`CORR_ANALYSIS FAIL | message=${e?.message} | startStateLen=${scrambledState?.length} | corrLen=${correctedTurns.length} | stack=${e?.stack?.slice(0, 200)}`);
					}
				}, 0);
			}
		}

		if (isSolveEnd) originalScrambleRef.current = '';

		// If this reset is because we finished scrambling, preserve the scramble alg
		if (isScrambleFinish) {
			// CRITICAL FIX: Use the ORIGINAL scramble (target state), not the current transient 'scramble'
			// (which might be just a short correction path).
			preservedScrambleRef.current = originalScrambleRef.current || scramble;
			lateScrambleDropsRef.current = 0;

			// The engine aligned its tracker to the scramble target before emitting
			// SCRAMBLE_COMPLETE, so phase tracking reads the state from there.
			const scrambledState = engineRef.current?.trackerState || DEFAULT_SOLVED_STATE;
			setStartState(scrambledState);

			if (targetFaceletsRef.current && scrambledState !== targetFaceletsRef.current) {
				console.warn('[SmartCube] tracker does not match the scramble target after rebuild — solve detection may be unreliable');
			}
		} else {
			preservedScrambleRef.current = null;
			// "Mark as solved" / "reset cube state": the tracker must follow, otherwise
			// it keeps the pre-reset state and the next solve never registers as done.
			if (markSolved) engineRef.current?.markSolved();
		}

		setTimerParams({
			// smartSolvedState is not written here any more: it belongs to the connection slice
			// and has only ever held the one solved-cube constant, so the old write was a no-op.
			smartTurnOffset: 0,
			smartUndoMoves: null,
			// If isSolveEnd, smartTurns/smartPickUpTime/lastSmartMoveTime already reset in endTimer
			// Setting again unnecessarily triggers useEffect([smartTurns]) a second time
			...(isSolveEnd
				? { originalScramble: '' }
				: { smartTurns: [], smartPickUpTime: 0, lastSmartMoveTime: 0 }),
		});

		// NOTE: Gyro basis NOT reset. In reference project too (gan-cube-sample), basis
		// is preserved throughout session. Only reset on new BLE connection or user
		// "Reset Gyro" button. This way virtual cube always reflects physical cube's
		// actual orientation.

		// Note: Visual cube and CubeJS reset is handled in the useEffect detecting smartTurns change
	}

	// Update resetMoves ref every render (for polling interval)
	resetMovesRef.current = resetMoves;

	// Abort solve handlers
	function handleAbortClick() {
		setShowAbortDialog(true);
	}

	function handleAbortDnf() {
		if (!timeStartedAt) return;
		reelSolveAbandoned();
		const now = new Date();

		// Same turns payload as the normal stop (feedback E-2): the moves on the corrected
		// timeline, compact format, Pro only, and the same HTM count. This path used to
		// send the raw JSON objects for every user.
		const abortedMoves = cubeTimestampLinearFit(smartTurns, timeStartedAt.getTime()).correctedMoves;

		// Pass time=0 so raw_time=0, which locks the DNF (cannot be toggled off)
		saveSolve(
			context,
			0,
			context.scramble,
			timeStartedAt.getTime(),
			now.getTime(),
			true, // dnf
			false,
			{
				is_smart_cube: true,
				smart_turn_count: countHTM(abortedMoves.map((m) => m.turn)),
				smart_turns: smartTurnsForSave(abortedMoves, userIsPro),
				...(userIsPro && abortedMoves.length
					? gyroFieldsForSave(abortedMoves, abortedMoves[0].completedAt)
					: { smart_rotations: null, smart_gyro: null }),
				// Raw setting, not the display method: 'auto' must reach the server so it
				// can infer the method from the solve rather than assuming CFOP.
				analysis_method: solveMethod || 'auto',
			}
		);

		// Reset timer WITHOUT generating a new scramble or clearing smartTurns.
		// smartTurns is kept so cubejs continues tracking the physical cube state.
		// The engine is parked right away (a SOLVE_COMPLETE must not land after the abort);
		// once the user physically solves the cube, the needsCubeReset watcher brings the
		// next scramble.
		engineRef.current?.suspend();
		stopTimer(START_TIMEOUT);
		clearInspectionTimers(true, true);
		setTimerParams({
			timeStartedAt: null,
			solving: false,
			canStart: false,
			spaceTimerStarted: 0,
			scramble: '',
			smartPickUpTime: 0,
			lastSmartMoveTime: 0,
			smartAbortVisible: false,
		});
		setShowAbortDialog(false);
		setCubeResetFromAbort(true);
		setNeedsCubeReset(true);
	}

	function handleAbortDiscard() {
		reelSolveAbandoned();
		// Reset timer WITHOUT generating a new scramble or clearing smartTurns.
		// smartTurns is kept so cubejs continues tracking the physical cube state.
		// Parked like handleAbortDnf; the needsCubeReset watcher takes it from there.
		engineRef.current?.suspend();
		stopTimer(START_TIMEOUT);
		clearInspectionTimers(true, true);
		setTimerParams({
			timeStartedAt: null,
			solving: false,
			canStart: false,
			spaceTimerStarted: 0,
			scramble: '',
			smartPickUpTime: 0,
			lastSmartMoveTime: 0,
			smartAbortVisible: false,
		});
		setShowAbortDialog(false);
		setCubeResetFromAbort(true);
		setNeedsCubeReset(true);
	}

	function handleAbortContinue() {
		setShowAbortDialog(false);
		setTimerParams({ smartAbortVisible: false });
		setAbortResetCount(c => c + 1); // Restart inactivity timer
	}

	function handleResetCubeState() {
		resetMoves(true);
		setShowAbortDialog(false);
		setTimerParams({ smartAbortVisible: false });
		setNeedsCubeReset(false);
		resetScramble(context);
	}

	async function connectBluetooth() {
		try {
			// Web-only pre-connection info screen (browser/Chrome-flag guidance + app links).
			if (!(await showBleConnectInfo())) return;
			let bluetoothAvailable = isNative() || (!!navigator.bluetooth && (await navigator.bluetooth.getAvailability()));
			if (bluetoothAvailable) {
				// Opened on web too. The scan itself runs in Chrome's own picker there, so this
				// sits behind it and is invisible until the picker closes — which is the moment
				// a user whose cube never appeared needs somewhere to go. The connection manager
				// closes it on success.
				dispatch(openModal(
					<BleScanningModal
						mode="smartcube"
						onCancel={cancelBleScan}
						onRetry={retryBleScan}
						onShowAllDevices={showAllBleDevices}
					/>,
					{
						position: 'bottom',
						hideCloseButton: true,
						disableBackdropClick: true,
					}
				));
				const result = await manager.connect(false, 'timer');
				if (!result.ok && result.reason === 'already_connected') {
					// A cube is already on the link, connected from another page. Say which one
					// rather than silently adopting it or failing with a generic scan error.
					// The scan never started, so nothing else will take the modal down.
					dispatch(closeModal());
					toastError(t('smart_cube.already_connected', { name: result.deviceName || '' }));
				}
			} else {
				dispatch(openModal(<BluetoothErrorMessage />));
			}
		} catch (e) {
			console.error('[BLE] connectBluetooth error:', e);
			toastError('Web Bluetooth API error' + (e ? `: ${e}` : ''));
		}
	}

	function cancelBleScan() {
		manager.cancelScan();
		dispatch(closeModal());
	}

	function retryBleScan() {
		setTimerParams({
			smartCubeScanning: true,
			smartCubeScanError: null,
			smartCubeConnectStep: null,
		});
		void manager.connect(false, 'timer');
	}

	/**
	 * Rescan with the name filters off, from the failure screen.
	 *
	 * The filtered scan can only ever show a cube whose advertised name is already in
	 * `supported_cubes.ts`, so a model we have no prefix for looks identical to a cube that
	 * is switched off. This is the way out for the user, and the only way the unknown name
	 * reaches our telemetry so the prefix can be added.
	 */
	function showAllBleDevices() {
		setTimerParams({
			smartCubeScanning: true,
			smartCubeScanError: null,
			smartCubeConnectStep: null,
		});
		void manager.connect(true, 'timer');
	}

	function disconnectBluetooth() {
		// Explicit user action. The manager marks it intentional so the drop it causes is not
		// mistaken for a cube going out of range and retried.
		void manager.disconnect();
	}

	async function markCubeAsSolved() {
		// The cube keeps its own state in firmware. Without telling it to reset, it
		// keeps reporting the stale (scrambled) facelets and overwrites everything we
		// set here on its very next FACELETS packet — which is why marking a solved
		// cube as solved appeared to do nothing after a reconnect. The manager owns both
		// the hardware command and the state it publishes.
		const done = await manager.resetCubeState();
		if (!done) {
			console.warn('[SmartCube] hardware state reset failed — cube may keep reporting the old state');
		}

		resetMoves(true);

		setTimerParams({
			smartOutOfSync: false,
		});

		// If in correction mode, restore original scramble
		if (originalScramble && scramble !== originalScramble) {
			setTimerParams({
				scramble: originalScramble,
				originalScramble: '',
				smartTurnOffset: 0,
				smartUndoMoves: null,
			});
			originalScrambleRef.current = originalScramble;
		} else {
			setTimerParams({ originalScramble: '' });
			originalScrambleRef.current = scramble;
		}

		// Also reset the driver's own tracker to solved
		const activeCube = manager.activeCube;
		if (activeCube && activeCube._trackerCube) {
			activeCube._trackerCube = new Cube();
		}
	}

	function resetGyro() {
		cubeViewRef.current?.resetGyro();
	}

	let actionButton = null;

	// The gear menu shows nothing that changes per move, yet this component re-renders on
	// every move to feed the engine. Building the element only when what it shows changes
	// lets React skip the menu on moves. The handlers go through a ref, so a click still
	// runs the latest render's closures.
	const menuActionsRef = useRef({ markCubeAsSolved, resetGyro, disconnectBluetooth });
	menuActionsRef.current = { markCubeAsSolved, resetGyro, disconnectBluetooth };
	const signedIn = !!me;
	const solveRunning = !!timeStartedAt;
	const dropdown = useMemo(() => (
		<Dropdown
			openUp={!mobileMode}
			dropdownButtonProps={{ transparent: true, className: 'zt-smart-cube__gear-btn', noMargin: true }}
			icon={<Gear size={18} />}
			options={[
				{
					text: t('smart_cube.mark_as_solved'),
					hidden: !smartCubeConnected,
					disabled: solveRunning,
					onClick: () => menuActionsRef.current.markCubeAsSolved(),
				},
				{
					text: t('smart_cube.reset_gyro'),
					hidden: !smartCubeConnected || !smartGyroSupported,
					disabled: solveRunning,
					onClick: () => menuActionsRef.current.resetGyro(),
				},
				{
					text: t('smart_cube.disconnect'),
					hidden: !smartCubeConnected,
					disabled: solveRunning,
					onClick: () => menuActionsRef.current.disconnectBluetooth(),
				},
				// My Cubes replaced the old "manage smart cubes" modal (EK-a). No link mid-solve:
				// leaving the page would abandon the solve.
				{
					text: t('smart_cube.my_cubes'),
					hidden: !signedIn,
					disabled: solveRunning,
					link: solveRunning ? undefined : '/settings/cubes',
				},
			]}
		/>
	), [t, mobileMode, smartCubeConnected, smartGyroSupported, solveRunning, signedIn]);

	let battery = <Battery level={smartCubeBatteryLevel} />;
	let emblem;
	if (smartCubeScanning) {
		// The action button below carries the same bluetooth glyph, so repeating it
		// in the status row only duplicates the icon and costs a row of height.
		emblem = null;
		actionButton = <ConnectTrigger state="busy" text={t('smart_cube.scanning_short')} />;
		battery = null;
	} else if (smartCubeConnecting) {
		emblem = null;
		actionButton = <ConnectTrigger state="busy" text={t('smart_cube.connecting').replace('...', '')} />;
		battery = null;
	} else if (smartCubeConnected) {
		// Connection is already conveyed by the battery percentage shown under the
		// cube, so the bluetooth glyph is redundant and only crowds the timer on
		// short screens. Keep the emblem as a fallback indicator only when the
		// battery readout is hidden (cube visual off or level unavailable).
		const batteryVisible = smartCubeShow && typeof smartCubeBatteryLevel === 'number';
		emblem = batteryVisible ? null : <Emblem small green icon={<Bluetooth />} />;
	} else {
		emblem = null;
		actionButton = <ConnectTrigger state="idle" text={t('smart_cube.connect')} onClick={connectBluetooth} />;
		battery = null;
	}

	// Mismatch banner: show after aborting a solve, when the physical cube
	// still needs to be solved before a new scramble can be generated
	const showCubeMismatch = needsCubeReset && !timeStartedAt && cubeResetFromAbort;
	// A keyboard-started solve's turns begin at the start; see keyboardStartRef.
	const keyboardTurnsFrom = useSpaceWithSmartCube && timeStartedAt ? timeStartedAt.getTime() : null;

	return (
		<div className={b({ mobile: mobileMode })}>
			<div className={b('wrapper')}>
				{/* Kept mounted even when hidden: tearing the player down would lose the
				    visual state, and the mirror would have to replay from scratch. */}
				<div className={b('cube', { hidden: !smartCubeShow })}>
					<SmartCubeView
						ref={cubeViewRef}
						connected={smartCubeConnected}
						size={effectiveCubeSize}
						followsScramble
						keepVisualOnClear={!!preservedScrambleRef.current}
						onStreamCleared={() => {
							// Only when the clear was not a finished scramble: resetMoves already
							// set startState in that case, and overwriting it here would race.
							if (!preservedScrambleRef.current) {
								setStartState(engineRef.current?.trackerState || DEFAULT_SOLVED_STATE);
							}
						}}
					/>
				</div>
				{/* Mobile keeps the status row directly under the cube. On desktop and
				    tablet it moves into the side cluster next to the cube (see below) so
				    the whole block is one row tall instead of three. */}
				{mobileMode && (
					<div className={b('status')}>
						{emblem}
						{smartCubeConnected && !!me?.username && reelAvailable() && <SolveReelToggle disabled={!!timeStartedAt} />}
						{smartCubeShow && battery && (
							<div className={b('battery')}>
								{battery}
							</div>
						)}
						{dropdown}
					</div>
				)}
				{/* Desktop. While a solve RUNS the ladder is a heads-up display in the corner
				    of the screen at full size: that is the moment it is read at a glance, and
				    the modules are faded out anyway. The moment the timer stops it belongs in
				    the live phase module, and if there is no module it goes away rather than
				    sitting over the page, which is what made it look broken after a solve.
				    The finished numbers are not lost: the phase analysis module and the solve
				    card both carry them. Rooms never come through here; they render the 3D
				    cube on its own. */}
				{!mobileMode && !timeStartedAt && liveSlot && domReady &&
					ReactDOM.createPortal(
						<>
							<LiveAnalysisOverlay
								startState={startState || engineRef.current?.trackerState || null}
								turnsFrom={keyboardTurnsFrom}
								compact
							/>
							<SmartStats />
						</>,
						liveSlot
					)}
				{!mobileMode && !!timeStartedAt && (
					<div className={b('stats-container')}>
						<LiveAnalysisOverlay
							startState={startState || engineRef.current?.trackerState || null}
							turnsFrom={keyboardTurnsFrom}
						/>
						<SmartStats />
					</div>
				)}
				{mobileMode && domReady && ReactDOM.createPortal(
					<>
						{actionButton && (
							<div className="zt-timer__mobile-action">
								{actionButton}
							</div>
						)}
						{/* Desktop says this under the digits (TimeDisplay SmartStartHint). */}
						{puzzleMismatch && (
							<StartInstructions>
								{t('smart_cube.puzzle_mismatch', {
									cube: smartPuzzleLabel(puzzleMatch.cube),
									session: smartPuzzleLabel(puzzleMatch.session),
								})}
							</StartInstructions>
						)}
						<LiveAnalysisOverlay
							startState={startState || engineRef.current?.trackerState || null}
							turnsFrom={keyboardTurnsFrom}
							mobile={true}
						/>
						<SmartStats mobile={true} />
					</>,
					document.getElementById('mobile-smart-phases-container') || document.body
				)}
			</div>
			{/* Side cluster: connect button on top, status row (charge % + gear menu)
			    underneath, both sitting to the right of the cube. */}
			{!mobileMode && (
				<div className={b('side')}>
					{actionButton}
					<div className={b('status')}>
						{emblem}
						{smartCubeShow && battery && (
							<div className={b('battery')}>
								{battery}
							</div>
						)}
						{dropdown}
					</div>
				</div>
			)}
			{domReady && mobileMode && <SolveReelOverlay />}
			{domReady && ReactDOM.createPortal(
				<AbortSolveOverlay
					showAbortButton={!!smartAbortVisible && !!timeStartedAt}
					showDialog={showAbortDialog}
					showMismatchBanner={showCubeMismatch}
					onAbortClick={handleAbortClick}
					onDnf={handleAbortDnf}
					onDiscard={handleAbortDiscard}
					onContinue={handleAbortContinue}
					onResetCubeState={handleResetCubeState}
				/>,
				document.body
			)}
		</div>
	);
}
