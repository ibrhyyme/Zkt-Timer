/**
 * The 3D cube of both practices. It shows the drill's own cube, turned as the one in the hand is, and
 * brings the drill what that one reports.
 *
 * It is drawn in the cube's own frame (white on U), so the turns go on it as they are reported, and the
 * holding says only how it stands. The study screen draws the case in its holding (TrainerSmartCube).
 */
import React, {useCallback, useEffect, useRef, useState, useSyncExternalStore} from 'react';
import * as THREE from 'three';
import block from '../../../styles/bem';
import {getSmartCubeManager} from '../../../util/smart_cube/connection_manager';
import {onVisibilityChange} from '../../../util/app-visibility';
import {useGeneral} from '../../../util/hooks/useGeneral';
import {ensureCubingReady, getEffectiveOrientation} from '../../../util/trainer/algorithm_engine';
import {invertTurns} from '../../../util/trainer/case_cube';
import {GyroView} from '../../../util/trainer/gyro_view';
import {holdingFor, holdingsWithTop, sameHolding, startHoldings, tellsFront, type Holding} from '../../../util/trainer/holding';
import {readCube, turned} from '../../../util/trainer/drills/cube_ops';
import {drillLooks} from '../../../util/trainer/drills/drill_looks';
import type {F2LDrill} from '../../../util/trainer/drills/f2l_drill';
import type {FlowDrill} from '../../../util/trainer/drills/flow_drill';
import {CameraPad, HoldLine} from '../panels/training_area/HandCubeParts';
import {useHandCube} from '../panels/training_area/useHandCube';
import {useTrainerContext} from '../TrainerContext';
import type {CubeFace, DrillMode, HoldingAsk, SmartTurn} from '../types';

const b = block('trainer');

/** How often a running drill is told the time. */
const TICK_MS = 200;

interface Props {
	drill: FlowDrill | F2LDrill;
	mode: DrillMode;
	/** The line under the cube says how to hold it: that is what to do first. A stable function. */
	onAsked: (asked: boolean) => void;
}

function DrillCube({drill, mode, onAsked}: Props) {
	const {state} = useTrainerContext();
	const {options, showCameraPad} = state;
	const connected = state.smartConnected && state.smartPuzzle === '333';
	const flow = mode === 'oll-to-pll';

	/** What is on the drawn cube. */
	const drawnRef = useRef('');
	const holdingRef = useRef(drill.view.holding);
	/** Where the drill was when it was looked at last. */
	const lastRef = useRef<{status: string; index: number; phase: string; chosen: Holding} | null>(null);
	const toldRef = useRef(drill.told);
	/** A turn is being worked out: the drill's news are looked at once, at its end. */
	const busyRef = useRef(false);
	/** A window is over the screen. */
	const behindRef = useRef(false);

	const gyroRef = useRef<GyroView | null>(null);
	if (gyroRef.current === null) gyroRef.current = new GyroView([drill.view.holding]);
	const gyro = gyroRef.current;
	/** How the cube may be held as the case on the screen is begun. */
	const startsRef = useRef<Holding[]>([drill.view.holding]);
	/** A turn was made since the gyroscope was started: it knows from there how the cube is held. */
	const heldRef = useRef(false);
	const [hold, setHold] = useState<HoldingAsk & {asked: boolean} | null>(null);

	const {containerRef, cubeRef, stanceRef, stand: standAs, showBack, secondCube, pad} = useHandCube(() => {
		drawnRef.current = '';
		draw();
	});

	/**
	 * Puts the drawn cube as the one in the hand stands. `was`: another cube is drawn now, the one before
	 * was held like this. It takes that one's place where the gyroscope does not know better, only the
	 * colours change (GyroView.redrawn).
	 */
	const stand = useCallback((was?: Holding) => {
		const {holding} = drill.view;
		if (was && !sameHolding(was, holding)) {
			const stance = stanceRef.current.clone().multiply(was.quat.clone().conjugate());
			if (!gyro.redrawn(stance, was, holding)) {
				cubeRef.current?.turnFrame(was.quat.clone().conjugate().multiply(holding.quat));
			}
		}
		standAs((gyro.orientation(holding) ?? new THREE.Quaternion()).multiply(holding.quat));
	}, [drill, gyro, cubeRef, stanceRef, standAs]);

	/**
	 * Shows the drill's cube. With the turn that led to it, that one is played, also when it brought a new
	 * case or pair: its pieces are there as the turn begins, so nothing waits for its end.
	 */
	const draw = useCallback((turn?: string) => {
		const {facelets, holding} = drill.view;
		const cube = cubeRef.current;
		const was = holdingRef.current;
		holdingRef.current = holding;
		let anew = false;
		if (cube && facelets !== drawnRef.current) {
			const from = turn ? turned(readCube(facelets), ...invertTurns([turn])).asString() : facelets;
			anew = from !== drawnRef.current;
			if (anew) {
				cube.setFacelets(from);
				cube.setCapLooks(drillLooks(mode, from, holding.topFace));
			}
			if (turn) cube.addMove(turn);
			drawnRef.current = facelets;
		}
		stand(anew ? was : undefined);
	}, [drill, mode, cubeRef, stand]);

	/** The line that says how to hold the cube: until the first turn, and on the OLL if another colour is on top. */
	const updateAsk = useCallback(() => {
		const {status, holding} = drill.view;
		const asked =
			(status === 'ready' || !heldRef.current) && (gyro.isAsking() || !!gyro.getMissingTop(startsRef.current));
		const {topFace: top, frontFace: front} = holding;
		setHold((now) => (now?.top === top && now.front === front && now.asked === asked ? now : {top, front, asked}));
	}, [drill, gyro]);

	/** After anything that happened to the drill. */
	const follow = useCallback((turn?: string) => {
		const {told, chosen} = drill;
		if (told && told !== toldRef.current) {
			const begun = startHoldings(told.holding, told.moves);
			if (told.changed) gyro.showAs(begun, holdingRef.current, told.now);
			if (told.followed) gyro.followed(begun, tellsFront(told.moves));
		}
		toldRef.current = told;

		const held = drill.heldNow();
		if (held) gyro.keep(held);

		// A case that waits for its first turn. The pairs of endless F2L come one after the other in the same holding.
		const last = lastRef.current;
		const {status, index} = drill.view;
		const phase = 'phase' in drill.view ? drill.view.phase : '';
		lastRef.current = {status, index, phase, chosen};
		const asChosen = last?.chosen !== chosen;
		if (status === 'ready' && (asChosen || (flow && (last?.status !== status || last.index !== index)))) {
			// After many slices only the turns tell.
			const seen = flow && !gyro.hadManySlices() && gyro.heldAs(holdingsWithTop(chosen.topFace));
			if (seen) {
				busyRef.current = true;
				drill.see(seen);
				busyRef.current = false;
			}
			const {holding} = drill.view;
			startsRef.current = 'line' in drill.view ? startHoldings(holding, drill.view.line.moves) : [holding];
			gyro.load(startsRef.current, !asChosen, held && {solved: true, followed: drill.asWritten});
		} else if (status === 'running' && last?.phase === 'oll' && phase !== 'oll') {
			gyro.left([drill.view.holding], {solved: true, followed: drill.asWritten});
		}
		draw(turn);
		updateAsk();
	}, [drill, flow, gyro, draw, updateAsk]);

	useEffect(() => {
		follow();
		return drill.subscribe(() => {
			if (!busyRef.current) follow();
		});
	}, [drill, follow]);

	// The holding of the settings.
	const {topFace, frontFace} = getEffectiveOrientation(options);
	useEffect(() => {
		const chosen = holdingFor(topFace, frontFace);
		if (!sameHolding(chosen, drill.chosen)) drill.hold(chosen);
	}, [drill, topFace, frontFace]);

	const startGyro = useCallback(() => {
		heldRef.current = false;
		gyro.reset(drill.view.status === 'ready' ? startsRef.current : [drill.view.holding]);
		stand();
		updateAsk();
	}, [drill, gyro, stand, updateAsk]);

	// `turnStream: false`: the turns are read here, nobody would empty `timer.smartTurns`.
	useEffect(() => {
		if (!connected) return undefined;
		const manager = getSmartCubeManager();
		const detach = manager.attach({turnStream: false});

		const take = ({turn, cubeTimestamp}: SmartTurn) => {
			const at = Date.now();
			gyro.turned(at, flow ? drill.view.status === 'ready' : !heldRef.current, turn[0] as CubeFace, !flow);
			heldRef.current = true;
			busyRef.current = true;
			drill.turn({turn, at, cubeAt: cubeTimestamp});
			busyRef.current = false;
			follow(turn);
		};
		const unsubMoves = manager.subscribeMoves(({moves}) => {
			if (behindRef.current) return;
			const counted = (moves as SmartTurn[]).filter(({stale}) => stale);
			if (counted.length > 0) drill.takeBack(counted.map(({turn}) => turn));
			(moves as SmartTurn[]).forEach(take);
		});
		const unsubFacelets = manager.subscribeFacelets((facelets: string) => {
			if (!behindRef.current) drill.report(facelets, Date.now());
		});
		const unsubGyro = manager.subscribeGyro(({quaternion, upright}: any) => {
			if (!quaternion) return;
			const {x, y, z, w} = quaternion;
			gyro.read(new THREE.Quaternion(x, z, -y, w).normalize(), Date.now(), !!upright);
			updateAsk();
			stand();
		});

		return () => {
			unsubMoves();
			unsubFacelets();
			unsubGyro();
			detach();
			// The cube is gone: this one is begun anew, and the next cube's sensor starts from its own.
			drill.interrupt();
			startGyro();
		};
	}, [connected, drill, flow, gyro, follow, stand, startGyro, updateAsk]);

	// No time runs behind a window, or while the app is out of sight. What is turned behind one is no part of
	// a case: the cube on the screen has nothing to do with how the one in the hand stands.
	const modals = useGeneral('modals');
	const modalOpen = Array.isArray(modals) && modals.length > 0;
	useEffect(() => {
		if (!modalOpen) return undefined;
		behindRef.current = true;
		drill.interrupt();
		return () => {
			behindRef.current = false;
			drill.interrupt();
		};
	}, [drill, modalOpen]);
	useEffect(() => onVisibilityChange(() => drill.interrupt()), [drill]);

	const isLive = () => drill.view.status === 'running' || drill.view.status === 'broken';
	const live = useSyncExternalStore(drill.subscribe, isLive, isLive);
	useEffect(() => {
		if (!live) return undefined;
		const timer = setInterval(() => drill.tick(Date.now()), TICK_MS);
		return () => clearInterval(timer);
	}, [drill, live]);

	useEffect(() => {
		// What takes a wrong turn back is written shorter with it (fix_line.ts).
		void ensureCubingReady();
	}, []);

	// Pairs are solved in the back too.
	useEffect(() => showBack(flow ? options.backView : 'beside'), [flow, options.backView, showBack]);

	useEffect(() => {
		window.addEventListener('trainer:smart-gyro-reset', startGyro);
		return () => window.removeEventListener('trainer:smart-gyro-reset', startGyro);
	}, [startGyro]);

	const asked = connected && !!hold?.asked;
	useEffect(() => onAsked(asked), [asked, onAsked]);

	return (
		<div className={b('smart-cube-area')}>
			<div className={b('smart-cube-wrapper')}>
				<div ref={containerRef} className={b('smart-cube-viewer')} />
				{showCameraPad && <CameraPad low={secondCube} {...pad} />}
			</div>
			<HoldLine hold={hold} asked={asked} />
		</div>
	);
}

export default React.memo(DrillCube);
