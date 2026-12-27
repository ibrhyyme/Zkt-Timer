import * as THREE from 'three';
import {CubeRenderer} from '../../components/timer/smart_cube/cube_view/render/cube_renderer';
import {HOME_TILT_DEG, HOME_TURN_DEG} from '../../components/timer/smart_cube/cube_view/view_defaults';
import {anchorGyroTrack, sampleGyroTrack, GyroTrack} from '../../components/solve_info/solution_info/replay/gyro_track';
import {frameToQuat} from '../cube_rotation_quat';
import {detectCubeRotations, GyroSample} from '../../../shared/smart_cube/gyro_rotations';
import {bestHolding, framesAlongTokens, reconstructWithRotations} from '../../../shared/smart_cube/rotation_reconstruction';
import type {ParsedTurn} from '../../../shared/smart_cube/parse_turns';
import type {SolutionReading} from '../../components/solve_info/util/solution_reading';
import {TURN_LEAD_MS} from './moves_panel';

/**
 * The solve video's cube: the app's own 3D cube with the ZKT logo, the one the timer shows,
 * drawn a frame at a time into the video.
 *
 * It is held the way the solution replay works out the holding: the cross face down, the front
 * that makes the moves read most naturally, and every rotation the gyro saw (slices and wide
 * moves turn it as well). With gyro readings the cube then follows them, anchored to that
 * holding the way the replay anchors them, so it faces the camera the way the real one does.
 */
export interface ReelCube {
	/**
	 * Draws the cube at solve time `ms` (from the first turn), called with `ms` rising frame by
	 * frame: the turns made since the last frame play with the app's turn spring on that clock.
	 * `facelets` is the state at `ms`, used to start and when time goes back.
	 */
	draw(g: CanvasRenderingContext2D, x: number, y: number, side: number, facelets: string, ms: number): void;
	dispose(): void;
}

const DEG = Math.PI / 180;
/** Longest wait for the logo texture before the video is drawn without it. */
const LOGO_WAIT_MS = 3000;

interface Holding {
	/** How the solver held the cube with i tokens played. */
	frames: THREE.Quaternion[];
	tokenTimes: number[];
}

/** The rotations the gyro saw and the front that reads most naturally. */
function holdingFromTurns(opts: {turns: ParsedTurn[]; gyro: GyroSample[]; crossRotation: string}): Holding {
	const last = opts.turns.length ? opts.turns[opts.turns.length - 1].completedAt : 0;
	const rotations = detectCubeRotations(opts.gyro.filter((s) => s.t <= last), opts.turns).filter((r) => r.completedAt >= 0);
	const holding = bestHolding(opts.turns, rotations, opts.crossRotation);
	const tokens = reconstructWithRotations(opts.turns, rotations, holding);
	return {frames: framesAlongTokens(tokens, holding).map((f) => frameToQuat(f)), tokenTimes: tokens.map((k) => k.t)};
}

function holdingFromReading(reading: SolutionReading): Holding {
	return {frames: reading.frames.map((f) => frameToQuat(f)), tokenTimes: reading.byStep.flat().map((k) => k.t)};
}

export async function createReelCube(opts: {
	size: 2 | 3;
	faceColors: string[];
	/** The solve's turns, `completedAt` in ms from the first turn. */
	turns: ParsedTurn[];
	/** Whole-cube rotation that puts the cross face down, e.g. 'z2'. */
	crossRotation: string;
	/** Gyro readings, `t` in ms from the first turn. */
	gyro: GyroSample[];
	/** The solve's written reading, when its moves are shown: the cube is held as they are written. */
	reading?: SolutionReading | null;
}): Promise<ReelCube | null> {
	// The home view, the same one the share card's cube pictures use.
	const view = new THREE.Quaternion().setFromEuler(new THREE.Euler(HOME_TILT_DEG * DEG, -HOME_TURN_DEG * DEG, 0));
	const {frames, tokenTimes} = opts.reading ? holdingFromReading(opts.reading) : holdingFromTurns(opts);
	/** How the solver held the cube at `ms`: frames[i] once i tokens are played. */
	const heldAt = (ms: number) => {
		let i = 0;
		while (i < tokenTimes.length && tokenTimes[i] <= ms) i++;
		return frames[i];
	};

	let cube: CubeRenderer;
	try {
		cube = new CubeRenderer({
			size: opts.size,
			faceColors: opts.faceColors,
			tableTilt: HOME_TILT_DEG * DEG,
			orientation: view.clone().multiply(frames[0]),
			quality: 'medium',
			floor: false,
			logo: true,
		});
	} catch (error) {
		// No WebGL: the video goes without the cube.
		console.warn('[solve-reel] 3D cube unavailable', error);
		return null;
	}
	cube.setActive(false);
	if (cube.logoLoading) await Promise.race([cube.logoLoading, new Promise((r) => setTimeout(r, LOGO_WAIT_MS))]);

	const track: GyroTrack | null = anchorGyroTrack(opts.gyro, 0, heldAt);
	const q = new THREE.Quaternion();
	// Turns handed to the cube so far; -1 before the first frame.
	let played = -1;
	let lastMs = -Infinity;

	return {
		draw(g, x, y, side, facelets, ms) {
			let done = 0;
			while (done < opts.turns.length && opts.turns[done].completedAt - TURN_LEAD_MS <= ms) done++;
			if (played < 0 || ms < lastMs || done < played) {
				// `facelets` holds the turns reported by `ms`; the ones starting early play from there.
				cube.setFacelets(facelets);
				played = 0;
				while (played < opts.turns.length && opts.turns[played].completedAt <= ms) played++;
			}
			for (; played < done; played++) cube.queueMove(opts.turns[played].turn);
			lastMs = ms;
			q.copy(view).multiply(track ? sampleGyroTrack(track, ms) : heldAt(ms));
			cube.setOrientation(q, true);
			if (cube.drawStill(side, ms)) g.drawImage(cube.canvas, x, y, side, side);
		},
		dispose() {
			cube.dispose();
		},
	};
}
