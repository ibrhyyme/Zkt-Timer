import { useEffect, useRef, useState } from 'react';
import type { ITimerContext } from '../../Timer';
import { getTimerStore } from '../../../../util/store/getTimer';
import { useEventListener } from '../../../../util/event_handler';
import { getWarmupState, subscribeWarmup } from '../../../../lib/warmup/store';
import { computeTargetFacelets } from '../../../../util/smart_cube/solve_engine';
import { CameraTimerManifest, cameraCubeUrl } from '../../../../util/camera-timer/availability';
import type { CameraTimerEngine } from '../../../../util/camera-timer/engine';
import { CubeCheck, cubeMoments, cubeSays, CubeSetting, readCubeSetting, storeCubeSetting } from '../../../../util/camera-timer/cube_check';
import { getCameraTimerStatus, setCameraTimerStatus } from '../../../../util/camera-timer/status_store';

// The stickers read last stay on the picture this long after the cube is learnt.
const LEARNT_MARKS_MS = 2000;

export interface CubeCheckControl {
	/** This puzzle can be checked and the server has the worker for it. */
	offered: boolean;
	setting: CubeSetting | null;
	/** Which side of the solved cube is wanted while learning, null when not learning. */
	learning: 'first' | 'second' | null;
	/** Glare or a shadow keeps the cube from being learnt. */
	badLight: boolean;
	/** Starts teaching, or starts it over. */
	learn: () => void;
	cancel: () => void;
	setOn: (on: boolean) => void;
	/** Lets this scramble start although it does not fit. */
	startAnyway: () => void;
}

/**
 * The cube check of the Kamera Timer: gives the engine a CubeCheck while it is on or learning a
 * cube, and turns its answers into what the line under the digits says (status_store cubeSays).
 */
export function useCubeCheck(
	engine: CameraTimerEngine | null,
	manifest: CameraTimerManifest | null | undefined,
	context: ITimerContext,
	running: boolean,
	redraw: () => void
): CubeCheckControl {
	const [setting, setSetting] = useState<CubeSetting | null>(readCubeSetting);
	const [learning, setLearning] = useState<'first' | 'second' | null>(null);
	const [badLight, setBadLight] = useState(false);
	const [distrusted, setDistrusted] = useState(false);
	const redrawRef = useRef(redraw);
	redrawRef.current = redraw;

	const { scramble, timeStartedAt, inInspection } = context;
	const file = (cubeMoments(context.cubeType, context.scrambleSubset).length > 0 && manifest?.scramble) || null;
	const active = !!engine && !!file && (!!setting?.on || !!learning);

	useEffect(() => {
		if (!active) return;
		const cube = new CubeCheck(cameraCubeUrl(file), readCubeSetting()?.colors || null);
		let marksTimer: ReturnType<typeof setTimeout>;
		cube.onAnswer = (moment, expected, answer) => {
			engine.note('cube', { moment, verdict: answer.verdict, reason: answer.reason, oneTurn: answer.oneTurn, faces: answer.faces, read: answer.read, wrong: answer.wrong });
			const says = cubeSays(moment, answer);
			if (says === 'colors') {
				cube.colors = null;
				storeCubeSetting(null);
				setCameraTimerStatus({ cubeSays: says });
				setDistrusted(true);
				return;
			}
			// Not while a solve runs: it is said once that solve is saved. Nor about a scramble that
			// is not on the page any more.
			if (moment === 'ready' && (getTimerStore('timeStartedAt') || computeTargetFacelets(getTimerStore('scramble')) !== expected)) return;
			if (says) setCameraTimerStatus({ cubeSays: says, startRefused: cube.refused });
		};
		cube.onLearning = (turned, bad) => {
			setLearning(turned ? 'second' : 'first');
			setBadLight(bad);
			redrawRef.current();
		};
		cube.onLearnt = (colors) => {
			setLearning(null);
			if (!colors) {
				setCameraTimerStatus({ cubeSays: 'failed' });
				return;
			}
			const learnt = { colors, on: true };
			storeCubeSetting(learnt);
			setSetting(learnt);
			redrawRef.current();
			marksTimer = setTimeout(() => {
				cube.marks = [];
				redrawRef.current();
			}, LEARNT_MARKS_MS);
		};
		engine.cube = cube;
		return () => {
			clearTimeout(marksTimer);
			engine.cube = null;
			cube.close();
			const said = getCameraTimerStatus().cubeSays;
			if (said !== 'failed' && said !== 'colors') setCameraTimerStatus({ cubeSays: null });
			redrawRef.current();
		};
	}, [engine, file, active]);

	// The panel changes its row only between solves.
	useEffect(() => {
		if (!distrusted || timeStartedAt) return;
		setDistrusted(false);
		setSetting(null);
	}, [distrusted, timeStartedAt]);

	const isLearning = !!learning;
	useEffect(() => {
		if (!isLearning || !engine?.cube) return;
		const cube = engine.cube;
		cube.learn();
		setBadLight(false);
		return () => {
			cube.stopLearning();
			redrawRef.current();
		};
	}, [engine, file, isLearning]);

	// Learning needs a puzzle that can be checked, the picture and an idle timer.
	const blocked = !file || !running || !!timeStartedAt || !!inInspection;
	useEffect(() => {
		if (blocked) setLearning(null);
	}, [blocked]);

	// What was said about the scramble before the start is over once a solve starts or ends, or
	// another scramble is on the page.
	useEffect(() => {
		engine?.cube?.release();
		const says = getCameraTimerStatus().cubeSays;
		if (says === 'mismatch' || says === 'orientation') setCameraTimerStatus({ cubeSays: null });
	}, [scramble, timeStartedAt]);

	const solveDone = (solve: { scramble?: string }) => {
		const cube = engine?.cube;
		if (!cube?.mismatched || computeTargetFacelets(solve.scramble || '') !== cube.mismatched) return;
		cube.mismatched = null;
		setCameraTimerStatus({ cubeSays: 'was_mismatch' });
	};
	useEventListener('solveSavedEvent', solveDone);
	// A warm-up solve is not saved, so it has no such event.
	useEffect(
		() =>
			subscribeWarmup(() => {
				const { last } = getWarmupState();
				if (last) solveDone(last);
			}),
		[engine]
	);

	return {
		offered: !!file,
		setting,
		learning,
		badLight,
		learn: () => {
			setCameraTimerStatus({ cubeSays: null });
			setLearning('first');
			if (!learning) return;
			engine?.cube?.learn();
			setBadLight(false);
		},
		cancel: () => setLearning(null),
		startAnyway: () => {
			engine?.cube?.startAnyway();
			setCameraTimerStatus({ cubeSays: null, startRefused: false });
		},
		setOn: (on) => {
			const next = { ...setting!, on };
			storeCubeSetting(next);
			setSetting(next);
		},
	};
}
