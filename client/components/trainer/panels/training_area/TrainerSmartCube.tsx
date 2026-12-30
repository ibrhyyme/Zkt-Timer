import React, {useState, useEffect, useRef, useCallback} from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../../styles/bem';
import {useTrainerContext} from '../../TrainerContext';
import {
	getEffectiveOrientation,
	ensureCubingReady,
	isLLCategory,
} from '../../../../util/trainer/algorithm_engine';
import {
	ensureKPuzzleReady,
	getKPuzzle,
	faceletsToPattern,
	patternToGANFacelets,
	fixOrientation,
	isIdenticalIgnoringCenters,
	SOLVED_STATE,
} from '../../../../util/trainer/pattern_utils';
import type {DrilledCase} from '../../../../util/trainer/drilled_case';
import {caseDrawing, type CaseDrawing} from '../../../../util/trainer/case_drawing';
import {
	CORE_HOLDING,
	heldTurn,
	holdingFor,
	holdingsWithTop,
	reholdFacelets,
	sameHolding,
	startHoldings,
	tellsFront,
	type Holding,
} from '../../../../util/trainer/holding';
import {GyroView} from '../../../../util/trainer/gyro_view';
import {goesOwnWay, undoTurns} from '../../../../util/trainer/fix_line';
import {addTime, incrementFailCount, resetFailCount, checkAutoLearn} from '../../hooks/useAlgorithmData';
import {useWakeLock} from '../../../../util/hooks/useWakeLock';
import {algToId} from '../../../../util/trainer/algorithm_engine';
import {cubeTimestampLinearFit} from '../../../../util/smart_cube_timing';
import {onVisibilityChange} from '../../../../util/app-visibility';
import type {KPattern} from 'cubing/kpuzzle';
import type {CubeFace, HoldingAsk, SmartTurn} from '../../types';
import * as THREE from 'three';
import {useSettings} from '../../../../util/hooks/useSettings';
import {useGeneral} from '../../../../util/hooks/useGeneral';
import ScrambleMoveList, {isGreenBaseColor} from '../../../timer/time_display/timer_scramble/smart_scramble/ScrambleMoveList';
import {sequenceMatchStatus} from '../../../timer/time_display/timer_scramble/smart_scramble/scramble_move_state';
import {getSmartCubeManager} from '../../../../util/smart_cube/connection_manager';
import {caseStep} from '../../../../util/trainer/case_step';
import {caseTarget} from '../../../../util/trainer/case_scramble';
import {CaseSetup, HOLDINGS} from '../../../../util/trainer/case_setup';
import {ARRIVES_MS} from '../../../../util/trainer/drills/hand';
import type {CaseEvent} from '../../../../util/trainer/drills/cases_round';
import type {DrillMoves} from '../../../../util/trainer/drills/types';
import {FrontFinder, type FrontFinderOps} from '../../../../util/trainer/front_finder';
import {hasOpenBackSlot} from '../../../../util/trainer/case_cube';
import {shownCubeView} from '../../../../util/trainer/cube_view';
import CasePicture from './CasePicture';
import {CameraPad, HoldLine} from './HandCubeParts';
import {useHandCube} from './useHandCube';

const b = block('trainer');

// The move matching rules live in util/trainer/smart_alg_tracker.ts and front_finder.ts (tested in
// node). Here they run on cubing.js KPatterns: centers are ignored and orientation fixed, which is
// what makes wide moves, slices and rotations match the plain face turns the cube reports.
const KPATTERN_OPS: FrontFinderOps<KPattern> = {
	apply: (state, move) => state.applyMove(move),
	normalize: fixOrientation,
	same: isIdenticalIgnoringCenters,
	read: faceletsToPattern,
	write: patternToGANFacelets,
	carry: (state, start, end) =>
		state
			.applyTransformation(start.experimentalToTransformation()!.invert())
			.applyTransformation(end.experimentalToTransformation()!),
};

/** A U turn this soon after the last turn still belongs to the solution of the case before. */
const LAST_CASE_TURN_MS = 500;

/** The case as it is drawn, for one way of holding the cube. */
interface CaseView {
	category: string;
	/** As drilled, with its AUF. */
	algorithm: string;
	holding: Holding;
	turns: string[];
	looks: CaseDrawing['looks'];
}

interface TrainerSmartCubeProps {
	/** The case on the screen and the moves drilled for it; null until they are drawn. */
	drilled: DrilledCase | null;
	/**
	 * An endless practice hears here what becomes of each case (a stable function). No case is put on the
	 * cube in the hand first there: it is only on the screen, and the next one starts at once.
	 */
	tell?: (event: CaseEvent) => void;
	/**
	 * Attack: the cube alone, without a word that helps (no moves, no "Fix", no flash). The case is judged as
	 * ever, and the next one comes without a pause: the attempt's one clock runs on.
	 */
	bare?: boolean;
}

export default function TrainerSmartCube({drilled, tell, bare = false}: TrainerSmartCubeProps) {
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();
	const {currentAlgorithm, options} = state;
	const scramble = !tell;
	const cubeView = shownCubeView(state, scramble ? 'study' : bare ? 'attack' : 'endless');
	// The study screen draws this only with a cube, a practice goes on showing its case without one.
	const linked = state.smartConnected && state.smartPuzzle === '333';

	// Wake lock — screen should not turn off when smart cube is connected
	useWakeLock(options.wakeLockEnabled && state.smartConnected);

	// Bumped by "reset": the case is loaded again, held as chosen in the settings.
	const [resets, setResets] = useState(0);

	// Flashing error indicator — animation re-triggers after each key increment. Only the first turn
	// off the shown algorithm flashes: whoever solves the case another way is off it in every turn.
	const [flashKey, setFlashKey] = useState(0);
	const strayedRef = useRef(false);

	// Too far off the algorithm for a mistake: the case is being solved another way, nothing is to be fixed.
	const [ownWay, setOwnWay] = useState(false);

	// How the case on the screen is to be held, and whether that has to be said.
	const [hold, setHold] = useState<(HoldingAsk & {asked: boolean}) | null>(null);

	// The case the cube shows before any move (orientation rotation, then the algorithm undone), and
	// the same case for the other ways the cube may be held. Kept for "reset", which puts the cube
	// back on it.
	const caseViewRef = useRef<CaseView | null>(null);
	/** The same, for the flat picture. */
	const [shownView, setShownView] = useState<CaseView | null>(null);
	const caseViewsRef = useRef<CaseView[]>([]);
	/** The case the turns are followed on. After a pass, not yet the one that was dealt. */
	const followedRef = useRef<DrilledCase['card'] | null>(null);

	// The 3D cube: our engine (cube_view/render/), as the timer's live cube
	const {containerRef, cubeRef, stanceRef, stand: standAs, showBack: showBackAs, secondCube, pad} = useHandCube((cube) => {
		cube.setMoves(caseViewRef.current?.turns ?? []);
		cube.setCapLooks(caseViewRef.current?.looks ?? null);
	}, cubeView === '3d');

	// Gyro refs
	const gyroViewRef = useRef<GyroView | null>(null);
	if (gyroViewRef.current === null) gyroViewRef.current = new GyroView([CORE_HOLDING]);
	const unsubGyroRef = useRef<(() => void) | null>(null);
	const holdRef = useRef('');
	/** The case has a back slot to fill: the back is shown for it, whatever the setting says. */
	const backSlotRef = useRef(false);

	// How the cube is held (top and front colour), as the 3D cube shows it. Turns and gyro come in
	// the cube's own frame and are turned into this one for the view. Found from the turns where more
	// than one is possible, and carried on to the next case as the algorithm left it (FrontFinder).
	const holdingRef = useRef<Holding>(CORE_HOLDING);
	/** The ways the first turn of the case on the screen can be made: as shown, or a cube rotation later. */
	const startsRef = useRef<Holding[]>([]);
	/**
	 * The holding cases are loaded with: the one of the settings, or the one a scramble was made in with
	 * another colour on top, until the settings change.
	 */
	const chosenRef = useRef<{settings: Holding; holding: Holding} | null>(null);

	// The scramble. While it is made (the phase tells it a render later) turns and reports belong to
	// it, nothing of the case is judged or timed.
	const setupRef = useRef<CaseSetup | null>(null);
	if (setupRef.current === null) setupRef.current = new CaseSetup();
	const scramblingRef = useRef(false);
	/** Its last state stays: out of sight while the case is solved, it keeps its place as high as it was. */
	const [scrambleLine, setScrambleLine] = useState<DrillMoves | null>(null);
	/** The case is on the cube, held like this: it begins. Of the case that is loaded. */
	const beginRef = useRef<(holding: Holding) => void>(() => undefined);
	const drawInRef = useRef<(holding: Holding) => Promise<CaseView>>(() => Promise.reject());
	/** The holding that is to be shown, its view may still be drawn. */
	const dueHoldingRef = useRef<Holding>(CORE_HOLDING);
	/** The scramble or a case ended with a report that was ahead of its last turns: those, still to come, are not the next one's. */
	const lastTurnDueRef = useRef(false);
	const checkTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

	/** A window is over the screen: what is turned behind it belongs to no case. */
	const behindRef = useRef(false);
	/** Turned there. Until the case begins anew only the manager knows the cube. */
	const turnedBehindRef = useRef(false);

	// KPattern matching: tracked cube state, expected states, matched index, pending moves. Takes
	// turns and reports as the cube sends them.
	const trackerRef = useRef<FrontFinder<KPattern> | null>(null);
	if (trackerRef.current === null) trackerRef.current = new FrontFinder<KPattern>(KPATTERN_OPS);
	// The pending moves are a turn in progress (first quarter of a U2, one face of an M), or right with
	// another front than shown: of those nothing is said until the next turn tells.
	const [pending, setPending] = useState<'half' | 'front' | null>(null);
	// True from algorithm load / reset until the first physical move. While true, FACELETS may
	// sync the tracked cube state (idle baseline / manual setup positioning). Once a move is processed
	// it flips false and FACELETS stops touching it — otherwise a FACELETS reporting the
	// intermediate state of a multi-move turn (e.g. the single-M of an M2 = R' L) would re-anchor
	// patternStates mid-sequence and desync the match permanently.
	const awaitingBaselineRef = useRef<boolean>(true);

	// The tracked state is the cube's own report, no turn was applied to it since.
	const reportedBaselineRef = useRef<boolean>(false);

	// Turns made after an algorithm was completed and before the next one was loaded (see
	// FrontFinder.load, which knows the state they started from).
	const earlyTurnsRef = useRef<SmartTurn[]>([]);
	/** U turns taken for the end of the last solution. The tracker gives them back if they were this case's first. */
	const looseTurnsRef = useRef<SmartTurn[]>([]);

	// Timer refs
	const solutionMovesRef = useRef<SmartTurn[]>([]);
	const timerStartRef = useRef<number>(0);
	const lastTurnAtRef = useRef<number>(0);
	const caseShownAtRef = useRef<number>(0);
	/** Part of the time before the first turn, which the cube's own clock knows nothing of. */
	const waitedRef = useRef<number>(0);

	// State refs (stale closure prevention)
	const smartPhaseRef = useRef(state.smartPhase);
	smartPhaseRef.current = state.smartPhase;
	const currentAlgorithmRef = useRef(currentAlgorithm);
	currentAlgorithmRef.current = currentAlgorithm;
	const isMoveMaskedRef = useRef(state.isMoveMasked);
	isMoveMaskedRef.current = state.isMoveMasked && !bare;
	const optionsRef = useRef(options);
	optionsRef.current = options;

	// -- Timer helpers --
	// TrainerTimer draws the running digits from the start time in the state (LiveTime), so
	// nothing ticks here while the solve runs.
	const startTimer = useCallback((firstTurnAt: number) => {
		waitedRef.current = optionsRef.current.timeFromCase ? Math.max(0, firstTurnAt - caseShownAtRef.current) : 0;
		timerStartRef.current = firstTurnAt - waitedRef.current;
		dispatch({type: 'START_TIMER', payload: timerStartRef.current});
		tell?.({type: 'started', at: firstTurnAt});
	}, [dispatch, tell]);

	/** The case is on the screen, the first turn is awaited. */
	const showCase = useCallback(() => {
		caseShownAtRef.current = Date.now();
		dispatch({type: 'SMART_CASE_SHOWN', payload: caseShownAtRef.current});
		tell?.({type: 'shown', at: caseShownAtRef.current});
	}, [dispatch, tell]);

	/** The turns made off the algorithm, [] when it is followed. */
	const setBad = useCallback((bad: string[]) => {
		dispatch({type: 'SET_BAD_ALG', payload: bad});
		setOwnWay((was) => goesOwnWay(was, bad, caseViewRef.current?.algorithm.split(' ')));
	}, [dispatch]);

	// -- Solve complete --
	const handleSolveComplete = useCallback(() => {
		// Its last turn came just after it was passed.
		if (bare && followedRef.current !== currentAlgorithmRef.current) return;

		let finalTime = Date.now() - timerStartRef.current;
		if (solutionMovesRef.current.length > 0) {
			const hasCubeTimestamps = solutionMovesRef.current.some(m => m.cubeTimestamp != null);
			if (hasCubeTimestamps) {
				const result = cubeTimestampLinearFit(solutionMovesRef.current, timerStartRef.current);
				if (result.finalTimeMs > 0) finalTime = waitedRef.current + result.finalTimeMs;
			}
		}

		const tracker = trackerRef.current;
		// At least one wrong move (for auto-learn + fail counter)
		const hadMistakes = tracker?.hadMistakes() ?? false;
		dispatch({type: 'SET_TIMER_VALUE', payload: finalTime});
		dispatch({type: 'SET_TIMER_STATE', payload: 'STOPPED', clean: !hadMistakes});
		dispatch({type: 'SMART_SET_PHASE', payload: 'completed'});
		// Solved, by whichever way: no wrong turn stays on the screen.
		setBad([]);

		const moves = caseViewRef.current?.algorithm.split(' ');
		if (tracker && moves && !tracker.solvedOtherWay()) {
			gyroViewRef.current?.followed(startHoldings(tracker.getHolding(), moves), tellsFront(moves));
		}

		const alg = currentAlgorithmRef.current;
		if (alg) {
			const algId = algToId(alg.algorithm);
			addTime(algId, finalTime, hadMistakes ? 1 : 0);
			// Fail counter: increment if mistakes, reset if clean solve
			if (hadMistakes) {
				incrementFailCount(algId);
			} else {
				resetFailCount(algId);
			}
			// Auto-update Learning State: mark "learned" if last N solves are clean
			if (optionsRef.current.autoLearnEnabled) {
				checkAutoLearn(algId, optionsRef.current.autoLearnThreshold);
			}
			tell?.({type: 'solved', case: alg, ms: finalTime - waitedRef.current, clean: !hadMistakes});
		}

		// Move to next algorithm (minimal delay — for completion feedback)
		setTimeout(() => {
			dispatch({type: 'ADVANCE_ALGORITHM'});
		}, bare ? 0 : 150);
	}, [dispatch, setBad, tell, bare]);

	const show = useCallback((view: CaseView) => {
		caseViewRef.current = view;
		setShownView(view);
		holdingRef.current = view.holding;
		cubeRef.current?.setCapLooks(view.looks);
	}, []);

	/**
	 * Puts the drawn cube as the one in the hand stands. `was`: the case was drawn in that holding until
	 * now (GyroView.redrawn).
	 */
	const stand = useCallback((was?: Holding) => {
		const gyro = gyroViewRef.current!;
		const stance = gyro.orientation(holdingRef.current);
		if (!stance) return;
		const turn = was && gyro.redrawn(stanceRef.current, was, holdingRef.current);
		if (turn) cubeRef.current?.turnFrame(turn);
		standAs(stance);
	}, [cubeRef, stanceRef, standAs]);

	/** The back view of the setting, or a second cube beside the first for a case that is solved in the back. */
	const showBack = useCallback(() => {
		const {backView} = optionsRef.current;
		showBackAs(backView === 'none' && backSlotRef.current ? 'beside' : backView);
	}, [showBackAs]);

	/**
	 * The line that says how to hold the cube, until the first turn, and again for a member who is lost in a
	 * scramble. On a last layer case too: any front counts there, but a mistake is shown on the cube as it is drawn.
	 */
	const updateAsk = useCallback(() => {
		const view = caseViewRef.current;
		const gyro = gyroViewRef.current!;
		if (!view) return;
		const {topFace, frontFace} = view.holding;
		const asked =
			(awaitingBaselineRef.current && (!!gyro.getMissingTop(startsRef.current) || gyro.isAsking())) ||
			(scramblingRef.current && setupRef.current!.isLost());
		const key = `${topFace}${frontFace}${asked}`;
		if (key === holdRef.current) return;
		holdRef.current = key;
		// Not asked, the line keeps its place with the words it had: others can take a line more or less.
		setHold((was) => (was && !asked ? {...was, asked} : {top: topFace, front: frontFace, asked}));
	}, []);

	/** How the first turn of what is on the screen can be made by someone who holds the cube like this. */
	const startsIn = useCallback((holding: Holding) => {
		const moves = scramblingRef.current ? [] : caseViewRef.current?.algorithm.split(' ');
		return startHoldings(holding, moves ?? []);
	}, []);

	// The cube turned out to be held another way than shown: the case is drawn that way, the turns
	// made so far on it. `now`: how it is held after them.
	const showHolding = useCallback((holding: Holding, now: Holding) => {
		dueHoldingRef.current = holding;
		const viewOf = () => caseViewsRef.current.find((v) => sameHolding(v.holding, holding));
		const view = viewOf();
		if (!view) {
			// With another colour on top than the case was loaded with.
			const drawIn = drawInRef.current;
			void drawIn(holding).then((drawn) => {
				if (drawInRef.current !== drawIn || !sameHolding(dueHoldingRef.current, holding) || viewOf()) return;
				caseViewsRef.current = [...caseViewsRef.current, drawn];
				showHolding(holding, now);
			});
			return;
		}
		const was = holdingRef.current;
		cubeRef.current?.setMoves([
			...view.turns,
			...solutionMovesRef.current.map(({turn}) => heldTurn(turn, holding)),
		]);
		show(view);
		gyroViewRef.current?.showAs(startsIn(holding), was, now);
		stand(was);
	}, [show, stand, startsIn]);

	// -- Scramble --
	/** After a turn or a report of the scramble. */
	const followScramble = useCallback(() => {
		const {line, holding} = setupRef.current!;
		if (!sameHolding(holding, holdingRef.current)) showHolding(holding, holding);
		updateAsk();
		if (line) setScrambleLine(line);
		else {
			setScrambleLine((was) => was && {...was, done: was.moves.length, tone: null, fix: []});
			beginRef.current(holding);
		}
	}, [showHolding, updateAsk]);

	const processScrambleTurn = useCallback(({turn}: SmartTurn) => {
		const setup = setupRef.current!;
		const now = Date.now();
		awaitingBaselineRef.current = false;
		const gyro = gyroViewRef.current!;
		gyro.turned(now, setup.isAtStart(), turn[0] as CubeFace);
		setup.turn(turn, now, gyro.heldAs(HOLDINGS));
		followScramble();
	}, [followScramble]);

	const processScrambleReport = useCallback((facelets: string) => {
		const setup = setupRef.current!;
		clearTimeout(checkTimerRef.current);
		if (setup.report(facelets, Date.now())) {
			checkTimerRef.current = setTimeout(() => {
				if (!scramblingRef.current) return;
				setup.check(Date.now());
				followScramble();
			}, ARRIVES_MS + 20);
		}
		lastTurnDueRef.current = !setup.line;
		followScramble();
	}, [followScramble]);
	useEffect(() => () => clearTimeout(checkTimerRef.current), []);

	// -- Core move processing (KPattern matching, see SmartAlgTracker and FrontFinder) --
	const processMove = useCallback((smartTurn: SmartTurn) => {
		if (scramblingRef.current) {
			processScrambleTurn(smartTurn);
			return;
		}
		if (lastTurnDueRef.current && smartTurn.stale) return;
		lastTurnDueRef.current = false;
		const tracker = trackerRef.current;
		if (!tracker || !tracker.isReady()) return;
		const now = Date.now();
		const goesOn = now - lastTurnAtRef.current < LAST_CASE_TURN_MS;
		lastTurnAtRef.current = now;
		// The case before was solved another way, and that solution goes on with a U turn: it is not
		// the start of this case.
		if (goesOn && tracker.endsLastCase(smartTurn.turn)) {
			tracker.moveStart(smartTurn.turn);
			looseTurnsRef.current.push(smartTurn);
			reportedBaselineRef.current = false;
			return;
		}

		// User is physically turning → the tracked state is move-driven from here on.
		// FACELETS must not overwrite it mid-sequence (see alertCubeState).
		awaitingBaselineRef.current = false;
		reportedBaselineRef.current = false;
		const gyro = gyroViewRef.current!;
		const begins = tracker.isAtStart();
		const doubt = gyro.turned(now, begins, smartTurn.turn[0] as CubeFace);
		// A last layer case may be begun with any front: a turn that fits another one is wrong only
		// where the shown one is seen in the hand.
		const anyFront = begins && isLLCategory(caseViewRef.current?.category ?? '');
		const shown = tracker.getHolding();
		if (doubt || (anyFront && !gyro.heldAs([shown]))) tracker.doubtFront(gyro.heldAs(holdingsWithTop(shown.topFace), true));
		updateAsk();

		// Update 3D visualization
		cubeRef.current?.addMove(heldTurn(smartTurn.turn, holdingRef.current));

		// Null after the algorithm was completed: the move is applied, but not judged against the
		// old algorithm. It is kept for the next one.
		const result = tracker.push(smartTurn.turn, isMoveMaskedRef.current, gyro.topNow());
		if (!result) {
			earlyTurnsRef.current.push(smartTurn);
			return;
		}

		// The attempt starts on the first physical move, right or wrong. A wrong first move
		// used to be taken for a setup move and ignored, which left the expectations anchored
		// before it, so nothing after it matched either (2.8-c).
		if (result.started) {
			strayedRef.current = false;
			solutionMovesRef.current = [smartTurn];
			dispatch({type: 'SMART_SET_PHASE', payload: 'solving'});
			startTimer(now);
		} else {
			solutionMovesRef.current.push(smartTurn);
		}
		// It started with U turns that were taken for the end of the last solution: they are drawn and timed.
		if (result.givenBack > 0) {
			solutionMovesRef.current.unshift(...looseTurnsRef.current.slice(-result.givenBack));
			startTimer(solutionMovesRef.current[0].completedAt);
			cubeRef.current?.setMoves([
				...(caseViewRef.current?.turns ?? []),
				...solutionMovesRef.current.map(({turn}) => heldTurn(turn, holdingRef.current)),
			]);
		}
		if (result.frontChanged) showHolding(tracker.getHolding(), tracker.getHeldNow() ?? tracker.getHolding());

		// Flashing error indicator (if user enabled error indicator setting)
		if (result.mistake && !strayedRef.current) {
			strayedRef.current = true;
			if (optionsRef.current.flashingError) setFlashKey((k) => k + 1);
		}

		// Mask mode — no per-move matching, only solved detection
		if (result.verdict !== 'masked') {
			dispatch({type: 'SET_MATCHED_MOVE_COUNT', payload: result.matchedCount});
			setBad(result.bad);
			setPending(result.undecided ? 'front' : result.partial ? 'half' : null);
		}

		if (result.bad.length === 0) gyro.keep(tracker.heldInAttempt());
		if (result.completed) handleSolveComplete();
	}, [dispatch, setBad, startTimer, handleSolveComplete, showHolding, updateAsk, processScrambleTurn]);

	// -- Gyro subscription helper --
	// Through the manager rather than straight off the cube instance: the cube can be
	// replaced under us by an auto-reconnect, and the manager also stops processing gyro
	// packets entirely when no page is subscribed.
	const subscribeToGyro = useCallback(() => {
		if (unsubGyroRef.current) return;
		unsubGyroRef.current = getSmartCubeManager().subscribeGyro((event: any) => {
			if (event.quaternion) {
				const {x: qx, y: qy, z: qz, w: qw} = event.quaternion;
				const gyro = gyroViewRef.current!;
				gyro.read(new THREE.Quaternion(qx, qz, -qy, qw).normalize(), Date.now(), !!event.upright);
				updateAsk();
				stand();
			}
		});
	}, [updateAsk, stand]);

	// handleSolveComplete ref (FACELETS callback'de stale closure onlemi)
	const handleSolveCompleteRef = useRef(handleSolveComplete);
	handleSolveCompleteRef.current = handleSolveComplete;

	// -- BLE subscriptions (move/gyro/facelets) --
	// `turnStream: false` on the attachment: the trainer processes moves here and never reads
	// `timer.smartTurns`, so mirroring them into Redux would only grow an array nobody empties.
	useEffect(() => {
		if (!linked) return undefined;
		const manager = getSmartCubeManager();
		const detach = manager.attach({turnStream: false});

		// Move stream, processed directly with no Redux round trip.
		const unsubMoves = manager.subscribeMoves(({moves}) => {
			if (behindRef.current || turnedBehindRef.current) {
				turnedBehindRef.current = true;
				return;
			}
			const counted = (moves as SmartTurn[]).filter((move) => move.stale).map((move) => move.turn);
			if (counted.length > 0) {
				if (scramblingRef.current) setupRef.current?.takeBack(counted);
				else if (reportedBaselineRef.current && !lastTurnDueRef.current) trackerRef.current?.takeBack(counted);
			}
			moves.forEach((move) => processMove(move as SmartTurn));
		});

		// FACELETS callback: engine state synchronization
		// - During solving: does NOT overwrite (breaks per-move kpattern matching)
		// - Outside solving (ready/idle/completed): overwrites — reflects physical cube state
		// - Before the first move: also re-anchors the expected states, to keep the attempt's start
		//   current while the user is setting up. This way, mask mode + own method solving in
		//   mid-solve categories like F2L is also caught.
		// - During solving: if the physical cube reached the algorithm's end state, handleSolveComplete
		//   is triggered (safety net). Never "solved": see SmartAlgTracker.reportState.
		const unsubFacelets = manager.subscribeFacelets((faceletStr: string) => {
			if (behindRef.current || turnedBehindRef.current) return;
			if (scramblingRef.current) {
				processScrambleReport(faceletStr);
				return;
			}

			if (smartPhaseRef.current === 'solving') {
				// No overwrite during solving — only the end state safety net
				const tracker = trackerRef.current!;
				const report = tracker.reportState(faceletStr);
				if (report.frontChanged) showHolding(tracker.getHolding(), tracker.getHeldNow() ?? tracker.getHolding());
				if (report.completed) {
					gyroViewRef.current!.keep(tracker.heldInAttempt());
					lastTurnDueRef.current = true;
					handleSolveCompleteRef.current();
				}
				return;
			}

			// Once the user has started turning (a move processed since the last reset / algorithm
			// load), myKpattern is driven SOLELY by move events. A FACELETS here would otherwise
			// overwrite an in-progress multi-move state — e.g. the intermediate single-M (R' L) of
			// an M2 — and re-anchor patternStates to it, desyncing the per-move match permanently
			// (matchIdx stuck at -1). Only sync from FACELETS while still awaiting the first move
			// (idle baseline / manual setup positioning).
			if (!awaitingBaselineRef.current) return;

			// Idle / setup positioning: the attempt starts from the physical cube state (supports
			// manually setting the cube up before starting). Not asked of the phase: a report can
			// land between the load of a case and the render that says 'ready'.
			if (trackerRef.current?.setBaseline(faceletStr)) reportedBaselineRef.current = true;
		});

		// The cube may already be connected (paired in the selection view, or on another page
		// entirely). The manager's subscription survives a reconnect swapping the cube out, so
		// this is a single call rather than a per-cube hook.
		subscribeToGyro();

		return () => {
			unsubMoves();
			unsubFacelets();
			detach();
			unsubGyroRef.current?.();
			unsubGyroRef.current = null;
		};
	}, [linked, processMove, processScrambleReport, subscribeToGyro, showHolding]);

	// Time that counts from the case starts over after a pause: the app in the background, a modal.
	const modals = useGeneral('modals');
	const modalOpen = Array.isArray(modals) && modals.length > 0;
	useEffect(() => {
		const restart = () => {
			if (smartPhaseRef.current === 'ready' && optionsRef.current.timeFromCase) showCase();
		};
		if (!modalOpen) restart();
		return onVisibilityChange((visible: boolean) => {
			if (visible) restart();
		});
	}, [modalOpen, showCase]);

	// The back view is drawn in the same canvas: no rebuild.
	useEffect(showBack, [options.backView, showBack]);

	// -- Build patternStates when algorithm changes --
	useEffect(() => {
		if (!drilled) return undefined;
		const {category} = drilled.card;
		const algMoves = drilled.moves;
		let stale = false;

		const setupPatterns = async () => {
			await ensureCubingReady();
			await ensureKPuzzleReady();
			const kpuzzle = getKPuzzle();
			if (!kpuzzle) return;

			// If whiteOnBottom preset is active, top/front face is overridden
			const effective = getEffectiveOrientation({
				topFace: options.topFace,
				frontFace: options.frontFace,
				whiteOnBottom: options.whiteOnBottom,
			});
			const finder = trackerRef.current as FrontFinder<KPattern>;
			const settings = holdingFor(effective.topFace, effective.frontFace);
			if (!chosenRef.current || !sameHolding(chosenRef.current.settings, settings)) {
				chosenRef.current = {settings, holding: settings};
			}
			const chosen = chosenRef.current.holding;
			const gyro = gyroViewRef.current!;
			const ways = holdingsWithTop(chosen.topFace);
			// After many slices the sensor's heading can be a quarter off: what it saw as the case was begun
			// tells the front, if that algorithm leaves the cube as it was held.
			const sliced = gyro.isUpright() ? gyro.hadManySlices() : finder.hadManySlices();
			const heldNow = finder.getHeldNow();
			const stayed = !!heldNow && sameHolding(heldNow, finder.getHolding());
			const seen = !sliced || stayed ? gyro.heldAs(ways, sliced) : null;
			const holdings = finder.nextHoldings(category, chosen, seen);

			// The case on the 3D cube: the algorithm as drilled (with its AUF) undone after the
			// orientation rotation, and the category's stickering (case_drawing.ts, as the
			// trainer's other cube views).
			const step = caseStep(category, drilled.card.subset);
			const algorithm = algMoves.join(' ');
			const target = step || scramble ? await caseTarget(algorithm) : null;
			const drawIn = async (holding: Holding): Promise<CaseView> => {
				const {topFace, frontFace} = holding;
				const drawing = await caseDrawing({category, algorithm, topFace, frontFace, held: true});
				// An algorithm the engine cannot read: the cube just turned to the orientation.
				const {turns, looks} = drawing ?? {turns: holding.rotation.split(' ').filter(Boolean), looks: null};
				return {category, algorithm, holding, turns, looks};
			};
			const views = await Promise.all(holdings.map(drawIn));

			// Another case was picked meanwhile: its setup must not be overwritten by this one.
			if (stale) return;
			// No await from here on: a turn made meanwhile must not fall between the old case and this one.

			const away = turnedBehindRef.current && !behindRef.current;
			if (away) {
				turnedBehindRef.current = false;
				finder.reset(getSmartCubeManager().trackerState);
			}
			const early = scramble ? [] : earlyTurnsRef.current;
			earlyTurnsRef.current = [];
			// With a scramble the setup takes them (takeBack).
			if (scramble) lastTurnDueRef.current = false;

			// The cube stands as the last algorithm left it, or it has to be held as the case is shown.
			const left = finder.getLeft();
			startsRef.current = startHoldings(holdings[0], scramble ? [] : algMoves);
			const goesOn = !!left && sameHolding(left, holdings[0]);
			const followed = finder.solvedAsWritten();
			const wasSolved = followed || finder.solvedOtherWay();
			gyro.load(startsRef.current, goesOn, {solved: wasSolved, followed, sliced: sliced && !away});

			// Expected states from the current cube state (reflects the physical cube via FACELETS
			// when BLE is connected; solved if nothing is known yet), progress cleared.
			const solved = kpuzzle.defaultPattern();
			const load = (ways: Holding[]) =>
				finder.load(algMoves, ways, solved, step && target && {state: target, done: step});
			const cube = scramblingRef.current && !away ? setupRef.current!.getCube() : finder.coreState();
			const ownTurns = scramble ? 0 : load(holdings);

			looseTurnsRef.current = early.slice(0, early.length - ownTurns);
			solutionMovesRef.current = [];
			setPending(null);
			// Another top or front chosen in the middle of a solve: that attempt is over.
			if (smartPhaseRef.current === 'solving') dispatch({type: 'SET_TIMER_STATE', payload: 'IDLE'});
			// New algorithm → allow FACELETS baseline sync until the first physical move.
			awaitingBaselineRef.current = true;

			dispatch({type: 'SET_MATCHED_MOVE_COUNT', payload: 0});
			dispatch({type: 'SET_TOTAL_EXPECTED_MOVES', payload: algMoves.length});
			setBad([]);
			dispatch({type: 'SET_USER_ALG', payload: algMoves});
			dispatch({type: 'SET_ORIGINAL_USER_ALG', payload: algMoves});

			followedRef.current = drilled.card;
			caseViewsRef.current = views;
			drawInRef.current = drawIn;
			dueHoldingRef.current = holdings[0];
			const was = holdingRef.current;
			cubeRef.current?.setMoves(views[0].turns);
			show(views[0]);
			stand(was);
			backSlotRef.current = hasOpenBackSlot(views[0].turns);
			showBack();
			updateAsk();

			// No scramble: the case is on the screen and the turns are followed from whatever state
			// the cube in the hand is in, so the next case starts at once.
			if (!scramble) {
				showCase();
				early.slice(early.length - ownTurns).forEach(processMove);
				return;
			}

			const setup = setupRef.current!;
			beginRef.current = (holding) => {
				const wasMade = scramblingRef.current;
				scramblingRef.current = false;
				// Held with another colour on top than chosen: the next cases are shown so too.
				if (holding.topFace !== chosen.topFace) {
					chosenRef.current = {settings, holding};
					finder.nextHoldings(category, holding);
				}
				const cubeNow = setup.getCube();
				finder.arrive(cubeNow, wasMade ? holding : null);
				// The case is on the cube: it can be begun with another front only where the algorithm solves it from there too.
				const solvesFrom = (way: Holding) => {
					const seenCube = faceletsToPattern(reholdFacelets(cubeNow, CORE_HOLDING, way));
					if (!seenCube || sameHolding(way, holding)) return false;
					const end = fixOrientation(seenCube.applyAlg(algorithm));
					return step ? step(patternToGANFacelets(end)) : isIdenticalIgnoringCenters(end, solved);
				};
				load(target ? [holding, ...holdingsWithTop(holding.topFace).filter(solvesFrom)] : holdings);
				startsRef.current = startHoldings(holding, algMoves);
				if (wasMade) gyroViewRef.current?.followed([holding], true);
				gyroViewRef.current?.load(startsRef.current, wasMade || (!!left && sameHolding(left, holding)), {
					solved: wasMade || wasSolved,
					followed: wasMade || followed,
				});
				awaitingBaselineRef.current = true;
				updateAsk();
				showCase();
			};
			setup.begin(
				target && patternToGANFacelets(target),
				cube ?? getSmartCubeManager().trackerState,
				holdings,
				cube === null
			);
			scramblingRef.current = !!setup.line;
			setScrambleLine(setup.line);
			if (setup.line) dispatch({type: 'SMART_SET_PHASE', payload: 'scrambling'});
			else {
				if (!sameHolding(setup.holding, holdings[0])) showHolding(setup.holding, setup.holding);
				beginRef.current(setup.holding);
			}
		};

		setupPatterns();
		return () => {
			stale = true;
		};
	}, [
		drilled,
		scramble,
		resets,
		options.topFace,
		options.frontFace,
		options.whiteOnBottom,
		dispatch,
		setBad,
		processMove,
		show,
		showBack,
		showCase,
		showHolding,
		stand,
		updateAsk,
	]);

	// -- Partial/wide match detection (CubeDex approach) --
	// GAN cubes only report 6 face moves (URFDLB). Wide (r,l,f,b,u,d),
	// slice (M,E,S), and rotation (x,y,z) moves are physically performed but
	// come across BLE as different face turns. Therefore, at display level,
	// we show half/intermediate moves as partial, not as error.
	// Decided by the tracker on cube states, the same verdict that counts and flashes a mistake,
	// so it also holds after rotations and wide moves, where the reported face letter differs
	// from the written one. The letter based guesses that used to sit here showed real mistakes
	// as "half" with no fix text (R done for R', or any single wrong move in an algorithm with a
	// wide, slice or rotation move) while the same move flashed red and was counted.
	const offTone = state.badAlg.length === 0 || pending === 'front' ? undefined : pending ?? 'wrong';

	// -- Correction moves display --
	const caseFix = offTone === 'wrong' && !ownWay ? undoTurns(state.badAlg, drilled?.moves) : [];
	const correctionText = (state.smartPhase === 'scrambling' ? scrambleLine?.fix ?? [] : caseFix).join(' ');

	// -- Algorithm move list --
	// Drawn by the same component as the timer's smart scramble, so a move being
	// drilled confirms and recedes exactly the way a scramble move does. Only the
	// input differs: the trainer knows a done count and a verdict on the move in
	// progress, not an engine status array, so it is converted here.
	const algMatchStatus = sequenceMatchStatus(state.userAlg.length, state.matchedMoveCount, offTone);
	// Green-based themes: confirm in blue so it stands out from green move text.
	const useBlueMatch = isGreenBaseColor(useSettings('text_color'));

	const startOver = useCallback(() => {
		const tracker = trackerRef.current!;
		// Visual reset: back to the case
		cubeRef.current?.setMoves(caseViewRef.current?.turns ?? []);
		// The cube is where it is: the attempt, or the scramble that takes it to the case, begins there.
		if (scramble) tracker.forget();
		else tracker.reset(tracker.coreState() ?? SOLVED_STATE);
		setPending(null);
		solutionMovesRef.current = [];
		earlyTurnsRef.current = [];
		// Reset → allow FACELETS baseline sync until the first physical move.
		awaitingBaselineRef.current = true;
		reportedBaselineRef.current = false;
		dispatch({type: 'SET_MATCHED_MOVE_COUNT', payload: 0});
		setBad([]);
		dispatch({type: 'SET_TIMER_STATE', payload: 'IDLE'});
		dispatch({type: 'SET_TIMER_VALUE', payload: 0});
		if (!scramble) showCase();
		setResets((n) => n + 1);
	}, [dispatch, setBad, showCase, scramble]);

	// The case that was being solved, or whose cube was turned behind the window, begins anew.
	useEffect(() => {
		behindRef.current = modalOpen;
		if (modalOpen ? smartPhaseRef.current === 'solving' : turnedBehindRef.current) startOver();
	}, [modalOpen, startOver]);

	// -- Issue 4a: Menu handlers --
	const handleResetState = useCallback(() => {
		chosenRef.current = null;
		startOver();
	}, [startOver]);

	/** The member says that the cube in the hand is solved, whatever it reported. */
	const handleMarkSolved = useCallback(async () => {
		await getSmartCubeManager().resetCubeState();
		// As after turns behind a window: the case begins anew with the cube as the manager has it.
		turnedBehindRef.current = true;
		startOver();
	}, [startOver]);

	const handleResetGyro = useCallback(() => {
		// Held as the case is shown, or will be once it rests with the right colour on top.
		const view = caseViewRef.current;
		const gyro = gyroViewRef.current;
		if (smartPhaseRef.current === 'solving' && gyro?.isUpright()) gyro.straighten(trackerRef.current!.heldInAttempt());
		else if (view) gyro?.reset(startsIn(view.holding));
		updateAsk();
	}, [startsIn, updateAsk]);

	// -- Toolbar event listeners (reset/gyro from toolbar buttons) --
	useEffect(() => {
		const onReset = () => handleResetState();
		const onGyroReset = () => handleResetGyro();

		window.addEventListener('trainer:smart-reset', onReset);
		window.addEventListener('trainer:smart-gyro-reset', onGyroReset);
		window.addEventListener('trainer:smart-mark-solved', handleMarkSolved);

		return () => {
			window.removeEventListener('trainer:smart-reset', onReset);
			window.removeEventListener('trainer:smart-gyro-reset', onGyroReset);
			window.removeEventListener('trainer:smart-mark-solved', handleMarkSolved);
		};
	}, [handleResetState, handleResetGyro, handleMarkSolved]);

	const scrambling = state.smartPhase === 'scrambling';
	const asked = linked && !!hold?.asked && (state.smartPhase === 'ready' || scrambling);

	const flash = options.flashingError && flashKey > 0 && !bare && <div key={flashKey} className={b('error-flash')} />;

	return (
		<div className={b('smart-cube-area')}>
			{cubeView !== 'hidden' && (
				<div className={b('smart-cube-wrapper')}>
					{cubeView === '3d' && <div ref={containerRef} className={b('smart-cube-viewer')} />}
					{cubeView === '2d' && shownView && <CasePicture view={shownView} />}
					{flash}
					{cubeView === '3d' && state.showCameraPad && <CameraPad low={secondCube} {...pad} />}
				</div>
			)}

			<HoldLine hold={hold} asked={asked} />

			{!bare && (
				<div className={b('smart-rows')}>
					{/* Hidden moves keep their place. */}
					<div className={b('smart-row')}>
						{cubeView === 'hidden' && flash}
						<div className={b('smart-moves', {hidden: state.isMoveMasked, waiting: scrambling})}>
							<ScrambleMoveList moves={state.userAlg} matchStatus={algMatchStatus} useBlueMatch={useBlueMatch} />
						</div>
					</div>

					{/* What to do now, in one place: the scramble, what is to be taken back, the first move. */}
					<div className={b('smart-row', {todo: true})}>
						{scrambleLine && (
							<div className={b('smart-moves', {scramble: true, hidden: !scrambling || !!correctionText})}>
								<span className={b('smart-scramble-label')}>{t('trainer.scramble_label')}</span>
								<ScrambleMoveList
									moves={scrambleLine.moves}
									matchStatus={sequenceMatchStatus(
										scrambleLine.moves.length,
										scrambleLine.done,
										scrambleLine.tone ?? undefined
									)}
									useBlueMatch={useBlueMatch}
								/>
							</div>
						)}
						<div className={b('study-line')}>
							{state.smartPhase === 'ready' && !asked && (
								<span className={b('timer-hint')}>
									{t(linked ? 'trainer.ble_make_first_move' : 'trainer.drill.connect_title')}
								</span>
							)}
							{correctionText && (
								<span className={b('smart-correction')}>{t('trainer.smart_fix', {moves: correctionText})}</span>
							)}
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
