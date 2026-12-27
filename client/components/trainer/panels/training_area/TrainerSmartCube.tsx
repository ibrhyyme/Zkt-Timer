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
import {isAppVisible, onVisibilityChange} from '../../../../util/app-visibility';
import type {KPattern} from 'cubing/kpuzzle';
import type {CubeFace, HoldingAsk, SmartTurn} from '../../types';
import * as THREE from 'three';
import {useSettings} from '../../../../util/hooks/useSettings';
import {useGeneral} from '../../../../util/hooks/useGeneral';
import ScrambleMoveList, {isGreenBaseColor} from '../../../timer/time_display/timer_scramble/smart_scramble/ScrambleMoveList';
import {sequenceMatchStatus} from '../../../timer/time_display/timer_scramble/smart_scramble/scramble_move_state';
import {HOME_TILT_DEG, HOME_TURN_DEG} from '../../../timer/smart_cube/cube_view/view_defaults';
import {CubeRenderer} from '../../../timer/smart_cube/cube_view/render/cube_renderer';
import {useCubePalette} from '../../../../util/cube_colors/useCubePalette';
import {getSmartCubeManager} from '../../../../util/smart_cube/connection_manager';
import {caseStep} from '../../../../util/trainer/case_step';
import {caseTarget} from '../../../../util/trainer/case_scramble';
import {FrontFinder, type FrontFinderOps} from '../../../../util/trainer/front_finder';
import {hasOpenBackSlot} from '../../../../util/trainer/case_cube';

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

/** The case on the 3D cube, for one way of holding it. */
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
}

export default function TrainerSmartCube({drilled}: TrainerSmartCubeProps) {
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();
	const {currentAlgorithm, options} = state;

	// Wake lock — screen should not turn off when smart cube is connected
	useWakeLock(options.wakeLockEnabled && state.smartConnected);

	// Bumped by "reset": the case is loaded again, held as chosen in the settings.
	const [resets, setResets] = useState(0);

	// Camera pad state
	const [isDragging, setIsDragging] = useState(false);
	const padRef = useRef<HTMLDivElement>(null);

	// Flashing error indicator — animation re-triggers after each key increment. Only the first turn
	// off the shown algorithm flashes: whoever solves the case another way is off it in every turn.
	const [flashKey, setFlashKey] = useState(0);
	const strayedRef = useRef(false);

	// Too far off the algorithm for a mistake: the case is being solved another way, nothing is to be fixed.
	const [ownWay, setOwnWay] = useState(false);

	// How the case on the screen is to be held, and whether that has to be said.
	const [hold, setHold] = useState<(HoldingAsk & {asked: boolean}) | null>(null);

	// The 3D cube: our engine (cube_view/render/), as the timer's live cube
	const containerRef = useRef<HTMLDivElement>(null);
	const cubeRef = useRef<CubeRenderer | null>(null);
	// The case the cube shows before any move (orientation rotation, then the algorithm undone), and
	// the same case for the other ways the cube may be held. Kept for "reset", which puts the cube
	// back on it.
	const caseViewRef = useRef<CaseView | null>(null);
	const caseViewsRef = useRef<CaseView[]>([]);

	// The user's sticker colours, as on the timer's live cube.
	const cubeColors = useCubePalette();
	const faceColorsRef = useRef(cubeColors.nxn);
	faceColorsRef.current = cubeColors.nxn;
	const paletteKey = cubeColors.nxn.join(',');

	// Gyro refs
	const gyroViewRef = useRef<GyroView | null>(null);
	if (gyroViewRef.current === null) gyroViewRef.current = new GyroView([CORE_HOLDING]);
	/** How the drawn cube stands (identity before any reading): the camera pad turns the view around it. */
	const gyroRef = useRef(new THREE.Quaternion());
	// Shared with the timer's cube view so both show the cube from the same angle.
	const HOME_ORIENTATION = useRef(
		new THREE.Quaternion().setFromEuler(new THREE.Euler(HOME_TILT_DEG * Math.PI / 180, -HOME_TURN_DEG * Math.PI / 180, 0))
	);
	const cubeQuaternion = useRef(HOME_ORIENTATION.current.clone());
	const unsubGyroRef = useRef<(() => void) | null>(null);
	const holdRef = useRef('');
	/** The case has a back slot to fill: the back is shown for it, whatever the setting says. */
	const backSlotRef = useRef(false);
	const [secondCube, setSecondCube] = useState(false);

	// How the cube is held (top and front colour), as the 3D cube shows it. Turns and gyro come in
	// the cube's own frame and are turned into this one for the view. Found from the turns where more
	// than one is possible, and carried on to the next case as the algorithm left it (FrontFinder).
	const holdingRef = useRef<Holding>(CORE_HOLDING);
	/** The ways the first turn of the case on the screen can be made: as shown, or a cube rotation later. */
	const startsRef = useRef<Holding[]>([]);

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
	isMoveMaskedRef.current = state.isMoveMasked;
	const optionsRef = useRef(options);
	optionsRef.current = options;

	// -- Timer helpers --
	// TrainerTimer draws the running digits from the start time in the state (LiveTime), so
	// nothing ticks here while the solve runs.
	const startTimer = useCallback((firstTurnAt: number) => {
		waitedRef.current = optionsRef.current.timeFromCase ? Math.max(0, firstTurnAt - caseShownAtRef.current) : 0;
		timerStartRef.current = firstTurnAt - waitedRef.current;
		dispatch({type: 'START_TIMER', payload: timerStartRef.current});
	}, [dispatch]);

	/** The case is on the screen, the first turn is awaited. */
	const showCase = useCallback(() => {
		caseShownAtRef.current = Date.now();
		dispatch({type: 'SMART_CASE_SHOWN', payload: caseShownAtRef.current});
	}, [dispatch]);

	/** The turns made off the algorithm, [] when it is followed. */
	const setBad = useCallback((bad: string[]) => {
		dispatch({type: 'SET_BAD_ALG', payload: bad});
		setOwnWay((was) => goesOwnWay(was, bad));
	}, [dispatch]);

	// -- Solve complete --
	const handleSolveComplete = useCallback(() => {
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
		}

		// Move to next algorithm (minimal delay — for completion feedback)
		setTimeout(() => {
			dispatch({type: 'ADVANCE_ALGORITHM'});
		}, 150);
	}, [dispatch, setBad]);

	const show = useCallback((view: CaseView) => {
		caseViewRef.current = view;
		holdingRef.current = view.holding;
		cubeRef.current?.setCapLooks(view.looks);
	}, []);

	/**
	 * Puts the drawn cube as the one in the hand stands; the renderer eases towards it, a quarter of the
	 * way per frame. `was`: the case was drawn in that holding until now (GyroView.redrawn).
	 */
	const stand = useCallback((was?: Holding) => {
		const gyro = gyroViewRef.current!;
		const stance = gyro.orientation(holdingRef.current);
		if (!stance) return;
		const turn = was && gyro.redrawn(gyroRef.current, was, holdingRef.current);
		if (turn) cubeRef.current?.turnFrame(turn);
		gyroRef.current.copy(stance);
		cubeQuaternion.current.copy(stance).premultiply(HOME_ORIENTATION.current);
		cubeRef.current?.setOrientation(cubeQuaternion.current);
	}, []);

	/** Its place is sized by the stylesheet, from the cube size option and the room on the screen. */
	const fit = useCallback(() => {
		const canvas = cubeRef.current?.canvas;
		if (canvas) cubeRef.current?.resize(Math.max(1, Math.min(canvas.clientWidth, canvas.clientHeight)));
	}, []);

	/**
	 * The back view of the setting, or a second cube beside the first for a case that is solved in the
	 * back. For that one the canvas reaches over the edges of its place, up to the width of the study
	 * screen's middle (100cqw, Study.scss), so nothing around it moves and nothing is cut off. That
	 * size, a little lower, keeps the second cube off the buttons above and the first off the line below.
	 */
	const showBack = useCallback(() => {
		const cube = cubeRef.current;
		if (!cube) return;
		const {backView} = optionsRef.current;
		const beside = backView === 'none' && backSlotRef.current;
		cube.setBackView(beside ? 'beside' : backView);
		setSecondCube(beside || backView !== 'none');
		const {style} = cube.canvas;
		const side = beside ? 'min(143%, 100cqw)' : '100%';
		if (style.width === side) return;
		style.width = style.height = side;
		style.margin = beside ? `calc((100% - ${side}) / 2 + 2%) calc((100% - ${side}) / 2) 0` : '';
		fit();
	}, [fit]);

	/**
	 * The line that says how to hold the cube, until the first turn. On a last layer case too: any front
	 * counts there, but a mistake is shown on the cube as it is drawn.
	 */
	const updateAsk = useCallback(() => {
		const view = caseViewRef.current;
		const gyro = gyroViewRef.current!;
		if (!view) return;
		const {topFace, frontFace} = view.holding;
		const asked = awaitingBaselineRef.current && (!!gyro.getMissingTop(startsRef.current) || gyro.isAsking());
		const key = `${topFace}${frontFace}${asked}`;
		if (key === holdRef.current) return;
		holdRef.current = key;
		setHold({top: topFace, front: frontFace, asked});
	}, []);

	// The cube turned out to be held another way than shown: the case is drawn that way, the turns
	// made so far on it.
	const showHolding = useCallback((holding: Holding) => {
		const view = caseViewsRef.current.find((v) => v.holding === holding);
		if (!view) return;
		const was = holdingRef.current;
		cubeRef.current?.setMoves([
			...view.turns,
			...solutionMovesRef.current.map(({turn}) => heldTurn(turn, holding)),
		]);
		show(view);
		const starts = startHoldings(holding, view.algorithm.split(' '));
		gyroViewRef.current?.showAs(starts, was, trackerRef.current?.getHeldNow() ?? holding);
		stand(was);
	}, [show, stand]);

	// -- Core move processing (KPattern matching, see SmartAlgTracker and FrontFinder) --
	const processMove = useCallback((smartTurn: SmartTurn) => {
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
		const doubt = gyro.turned(now, begins);
		// A last layer case may be begun with any front: a turn that fits another one is wrong only
		// where the shown one is seen in the hand.
		const anyFront = begins && isLLCategory(caseViewRef.current?.category ?? '');
		if (doubt || (anyFront && !gyro.heldAs([tracker.getHolding()]))) tracker.doubtFront();
		updateAsk();

		// Update 3D visualization
		cubeRef.current?.addMove(heldTurn(smartTurn.turn, holdingRef.current));

		// Null after the algorithm was completed: the move is applied, but not judged against the
		// old algorithm. It is kept for the next one.
		const result = tracker.push(smartTurn.turn, isMoveMaskedRef.current);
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
		if (result.frontChanged) showHolding(tracker.getHolding());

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

		if (result.completed) {
			handleSolveComplete();
		}
	}, [dispatch, setBad, startTimer, handleSolveComplete, showHolding, updateAsk]);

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
		const manager = getSmartCubeManager();
		const detach = manager.attach({turnStream: false});

		// Move stream, processed directly with no Redux round trip.
		const unsubMoves = manager.subscribeMoves(({moves}) => {
			const counted = (moves as SmartTurn[]).filter((move) => move.stale);
			if (reportedBaselineRef.current && counted.length > 0) {
				trackerRef.current?.takeBack(counted.map((move) => move.turn));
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
			if (smartPhaseRef.current === 'solving') {
				// No overwrite during solving — only the end state safety net
				const report = trackerRef.current?.reportState(faceletStr);
				if (report?.frontChanged) showHolding(trackerRef.current!.getHolding());
				if (report?.completed) handleSolveCompleteRef.current();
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
	}, [processMove, subscribeToGyro, showHolding]);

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

	// -- 3D cube --
	// Built once, on the client. It draws only when something changes (a turn, the gyro, the
	// case), so a cube lying still costs nothing; the gyro eases in the renderer, a quarter of
	// the way per frame, as the old loop did.
	useEffect(() => {
		const container = containerRef.current;
		if (!container) return undefined;
		let cube: CubeRenderer;
		try {
			cube = new CubeRenderer({
				size: 3,
				faceColors: faceColorsRef.current,
				tableTilt: (HOME_TILT_DEG * Math.PI) / 180,
				orientation: cubeQuaternion.current,
			});
		} catch (error) {
			// No WebGL (blocked, lost, very old device): matching and the timer still work.
			console.error('[TrainerSmartCube] 3D view unavailable:', error);
			return undefined;
		}
		cube.setMoves(caseViewRef.current?.turns ?? []);
		cube.setCapLooks(caseViewRef.current?.looks ?? null);
		cubeRef.current = cube;
		container.appendChild(cube.canvas);
		showBack();
		fit();
		const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
		if (observer) observer.observe(container);
		else window.addEventListener('resize', fit);

		cube.setActive(isAppVisible());
		const unsubVisibility = onVisibilityChange((visible: boolean) => cube.setActive(visible));

		return () => {
			if (observer) observer.disconnect();
			else window.removeEventListener('resize', fit);
			unsubVisibility();
			cube.dispose();
			if (cubeRef.current === cube) cubeRef.current = null;
		};
	}, [showBack, fit]);

	// The back view is drawn in the same canvas: no rebuild.
	useEffect(showBack, [options.backView, showBack]);

	useEffect(() => {
		cubeRef.current?.setFaceColors(faceColorsRef.current);
	}, [paletteKey]);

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
			const seen = gyroViewRef.current!.heldAs(holdingsWithTop(effective.topFace));
			const holdings = finder.nextHoldings(category, holdingFor(effective.topFace, effective.frontFace), seen);

			// The case on the 3D cube: the algorithm as drilled (with its AUF) undone after the
			// orientation rotation, and the category's stickering (case_drawing.ts, as the
			// trainer's other cube views).
			const step = caseStep(category, drilled.card.subset);
			const target = step ? await caseTarget(algMoves.join(' ')) : null;
			const views: CaseView[] = await Promise.all(
				holdings.map(async (holding) => {
					const {topFace, frontFace} = holding;
					const algorithm = algMoves.join(' ');
					const drawing = await caseDrawing({category, algorithm, topFace, frontFace, held: true});
					// An algorithm the engine cannot read: the cube just turned to the orientation.
					const {turns, looks} = drawing ?? {turns: holding.rotation.split(' ').filter(Boolean), looks: null};
					return {category, algorithm, holding, turns, looks};
				})
			);

			// Another case was picked meanwhile: its setup must not be overwritten by this one.
			if (stale) return;
			// No await from here on: a turn made meanwhile must not fall between the old case and this one.

			const early = earlyTurnsRef.current;
			earlyTurnsRef.current = [];

			// The cube stands as the last algorithm left it, or it has to be held as the case is shown.
			const left = finder.getLeft();
			startsRef.current = startHoldings(holdings[0], algMoves);
			gyroViewRef.current?.load(startsRef.current, !!left && sameHolding(left, holdings[0]));

			// Expected states from the current cube state (reflects the physical cube via FACELETS
			// when BLE is connected; solved if nothing is known yet), progress cleared.
			const ownTurns = finder.load(
				algMoves,
				holdings,
				kpuzzle.defaultPattern(),
				step && target && {state: target, done: step}
			);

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

			caseViewsRef.current = views;
			const was = holdingRef.current;
			cubeRef.current?.setMoves(views[0].turns);
			show(views[0]);
			stand(was);
			backSlotRef.current = hasOpenBackSlot(views[0].turns);
			showBack();
			updateAsk();

			// No scramble: the case is on the screen and the turns are followed from whatever state
			// the cube in the hand is in, so the next case starts at once.
			showCase();

			early.slice(early.length - ownTurns).forEach(processMove);
		};

		setupPatterns();
		return () => {
			stale = true;
		};
	}, [
		drilled,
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
	const correctionText = offTone === 'wrong' && !ownWay ? undoTurns(state.badAlg).join(' ') : '';

	// -- Algorithm move list --
	// Drawn by the same component as the timer's smart scramble, so a move being
	// drilled confirms and recedes exactly the way a scramble move does. Only the
	// input differs: the trainer knows a done count and a verdict on the move in
	// progress, not an engine status array, so it is converted here.
	const algMatchStatus = sequenceMatchStatus(state.userAlg.length, state.matchedMoveCount, offTone);
	// Green-based themes: confirm in blue so it stands out from green move text.
	const useBlueMatch = isGreenBaseColor(useSettings('text_color'));

	// -- Issue 4a: Menu handlers --
	const handleResetState = useCallback(async () => {
		// Visual reset: back to the case
		cubeRef.current?.setMoves(caseViewRef.current?.turns ?? []);
		// Tracker cube reset (GAN)
		const cube = getSmartCubeManager().activeCube;
		if (cube?._trackerCube) {
			const CubeJS = (await import('cubejs')).default;
			cube._trackerCube = new CubeJS();
		}
		trackerRef.current?.reset(SOLVED_STATE);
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
		showCase();
		setResets((n) => n + 1);
	}, [dispatch, setBad, showCase]);

	const handleResetGyro = useCallback(() => {
		// Held as the case is shown, or will be once it rests with the right colour on top.
		const view = caseViewRef.current;
		if (view) gyroViewRef.current?.reset(startHoldings(view.holding, view.algorithm.split(' ')));
		updateAsk();
	}, [updateAsk]);

	// -- Toolbar event listeners (reset/gyro from toolbar buttons) --
	useEffect(() => {
		const onReset = () => handleResetState();
		const onGyroReset = () => handleResetGyro();

		window.addEventListener('trainer:smart-reset', onReset);
		window.addEventListener('trainer:smart-gyro-reset', onGyroReset);

		return () => {
			window.removeEventListener('trainer:smart-reset', onReset);
			window.removeEventListener('trainer:smart-gyro-reset', onGyroReset);
		};
	}, [handleResetState, handleResetGyro]);

	// -- Issue 4b: Camera angle XY pad --
	const handlePadPointerDown = useCallback((e: React.PointerEvent) => {
		setIsDragging(true);
		(e.target as HTMLElement).setPointerCapture(e.pointerId);
	}, []);

	const handlePadPointerMove = useCallback((e: React.PointerEvent) => {
		if (!isDragging || !padRef.current) return;
		const rect = padRef.current.getBoundingClientRect();
		const nx = (e.clientX - rect.left) / rect.width - 0.5;
		const ny = (e.clientY - rect.top) / rect.height - 0.5;
		// Centred on the home angle, so touching the middle of the pad leaves the view
		// where it is instead of snapping it to a different default.
		const yaw = (-HOME_TURN_DEG + nx * 120) * Math.PI / 180;
		const pitch = (HOME_TILT_DEG - ny * 90) * Math.PI / 180;
		HOME_ORIENTATION.current.setFromEuler(new THREE.Euler(pitch, yaw, 0));
		// Shown at once, also for a cube without a gyroscope (it used to wait for a reading).
		cubeQuaternion.current.copy(gyroRef.current).premultiply(HOME_ORIENTATION.current);
		cubeRef.current?.setOrientation(cubeQuaternion.current);
	}, [isDragging]);

	const handlePadPointerUp = useCallback(() => {
		setIsDragging(false);
	}, []);

	const holdText = ({top, front}: HoldingAsk) => {
		const color = (face: CubeFace) => t(`trainer.smart_hold.${face.toLowerCase()}`);
		return t('trainer.smart_hold.text', {top: color(top), front: color(front)});
	};

	const asked = !!hold?.asked && state.smartPhase === 'ready';

	return (
		<div className={b('smart-cube-area')}>
			{/* 3D Cube */}
			<div className={b('smart-cube-wrapper')}>
				<div ref={containerRef} className={b('smart-cube-viewer')} />
				{options.flashingError && flashKey > 0 && (
					<div key={flashKey} className={b('error-flash')} />
				)}
				{state.showCameraPad && (
					<div
						ref={padRef}
						className={b('smart-camera-pad', {low: secondCube})}
						onPointerDown={handlePadPointerDown}
						onPointerMove={handlePadPointerMove}
						onPointerUp={handlePadPointerUp}
						onPointerCancel={handlePadPointerUp}
					>
						<div className={b('smart-camera-dot')} />
					</div>
				)}
			</div>

			{/* Always there, seen only when asked: nothing below moves as it comes and goes. */}
			<div className={b('smart-hold', {asked})}>{hold ? holdText(hold) : '\u00a0'}</div>

			{/* Solution moves. Hidden ones keep their place too. */}
			<div className={b('smart-moves', {hidden: state.isMoveMasked})}>
				<ScrambleMoveList moves={state.userAlg} matchStatus={algMatchStatus} useBlueMatch={useBlueMatch} />
			</div>

			{/* One line for what to do now, always there. */}
			<div className={b('study-line')}>
				{state.smartPhase === 'ready' && !asked && (
					<span className={b('timer-hint')}>{t('trainer.ble_make_first_move')}</span>
				)}
				{correctionText && (
					<span className={b('smart-correction')}>{t('trainer.smart_fix', {moves: correctionText})}</span>
				)}
			</div>
		</div>
	);
}
