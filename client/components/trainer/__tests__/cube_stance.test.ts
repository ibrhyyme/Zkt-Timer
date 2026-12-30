import * as THREE from 'three';
import {runHooks} from '../__fixtures__/run_hooks';
import {DEFAULT_TRAINER_OPTIONS} from '../../../util/trainer/trainer_options_sync';
import {createTrainerState, trainerReducer} from '../trainer_reducer';
import DrillCube from '../drills/DrillCube';
import TrainerSmartCube from '../panels/training_area/TrainerSmartCube';
import {FrontFinder} from '../../../util/trainer/front_finder';
import {GyroView} from '../../../util/trainer/gyro_view';
import {holdingAfter, holdingFor, holdingsWithTop, type Holding} from '../../../util/trainer/holding';
import {casesOf, seeded} from '../../../util/trainer/drills/__fixtures__/drill';
import {F2LDrill} from '../../../util/trainer/drills/f2l_drill';
import {FlowDrill} from '../../../util/trainer/drills/flow_drill';
import {faceTurns} from '../../../util/trainer/__fixtures__/face_turns';
import {algTurns} from '../../../util/trainer/case_cube';

/*
 * What the two cube screens tell the gyroscope's view (GyroView): after which turns the cube is held as they say,
 * and when only the sensor knows. A real screen, someone's hand and a sensor that is lost after a slice.
 */

const mockHeard: Record<string, (event: any) => void> = {};
let mockState: any;
const mockDispatch = (action: any) => {
	mockState = mockReduce(mockState, action);
};
let mockReduce: typeof trainerReducer;

jest.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));
jest.mock('../TrainerContext', () => ({useTrainerContext: () => ({state: mockState, dispatch: mockDispatch})}));
jest.mock('../panels/training_area/useHandCube', () => {
	const {Quaternion} = jest.requireActual('three');
	const cube = new Proxy({}, {get: () => () => undefined});
	const hand = {containerRef: {}, cubeRef: {current: cube}, stanceRef: {current: new Quaternion()}, stand: () => undefined, showBack: () => undefined};
	return {useHandCube: () => hand};
});
jest.mock('../../../util/smart_cube/connection_manager', () => {
	const hear = (name: string) => (listener: (event: any) => void) => {
		mockHeard[name] = listener;
		return () => undefined;
	};
	const manager = {
		attach: () => () => undefined,
		subscribeMoves: hear('moves'),
		subscribeFacelets: hear('facelets'),
		subscribeGyro: hear('gyro'),
		trackerState: null,
	};
	return {getSmartCubeManager: () => manager};
});
jest.mock('../hooks/useAlgorithmData', () => ({addTime: jest.fn(), resetFailCount: jest.fn(), incrementFailCount: jest.fn(), checkAutoLearn: jest.fn()}));
jest.mock('../../../util/hooks/useWakeLock', () => ({useWakeLock: jest.fn()}));
jest.mock('../../../util/hooks/useGeneral', () => ({useGeneral: () => null}));
jest.mock('../../../util/hooks/useSettings', () => ({useSettings: () => '255,255,255'}));
jest.mock('../../timer/time_display/timer_scramble/smart_scramble/ScrambleMoveList', () => ({isGreenBaseColor: () => false}));
jest.mock('../../../util/trainer/case_drawing', () => ({caseDrawing: async () => ({turns: [], looks: null})}));
jest.mock('../../../util/trainer/case_scramble', () => ({caseTarget: async () => null}));
jest.mock('../../../util/trainer/algorithm_engine', () => ({
	...jest.requireActual('../../../util/trainer/algorithm_engine'),
	ensureCubingReady: async () => undefined,
	// cubing.js does not load in jest.
	algToId: (alg: string) => alg,
}));
jest.mock('../../../util/trainer/pattern_utils', () => {
	const Cube = jest.requireActual('cubejs');
	class State {
		constructor(readonly cube: any) {}
		applyMove(move: string) {
			const next = this.cube.clone();
			next.move(move.replace("2'", '2'));
			return new State(next);
		}
	}
	const home = ({cube}: State) => {
		const next = cube.clone();
		const up = next.upright();
		if (up) next.move(up);
		return new State(next);
	};
	const pieces = ({cube}: State) => JSON.stringify([cube.cp, cube.co, cube.ep, cube.eo]);
	return {
		ensureKPuzzleReady: async () => undefined,
		getKPuzzle: () => ({defaultPattern: () => new State(new Cube())}),
		faceletsToPattern: (facelets: string) => new State(Cube.fromString(facelets)),
		patternToGANFacelets: ({cube}: State) => cube.asString(),
		fixOrientation: home,
		isIdenticalIgnoringCenters: (a: State, b: State) => pieces(a) === pieces(b),
		SOLVED_STATE: new Cube().asString(),
	};
});

const DEG = Math.PI / 180;
const yaw = (deg: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), deg * DEG);
const LEVEL = new THREE.Quaternion();
/** Where the sensor hangs after a fast slice. */
const LOST = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 1).normalize(), 48 * DEG);
const HELD = holdingFor('D', 'B');
const T_PERM = "R U R' U' R' F R2 U' R' U' R U R' F'";
const card = (algorithm: string) => ({category: 'PLL', subset: 'All', name: algorithm, algorithm} as any);

type Screen = ReturnType<typeof runHooks<any>>;

/** Holds the cube, turns it, and is watched by its sensor. */
class Hand {
	/** The sensor's heading against the hand's. */
	slip = 130;
	/** It feels gravity. */
	upright = true;

	constructor(private readonly screen: Screen, public held: Holding = HELD) {}

	/** Holds the cube so for a while. */
	keep(ms: number, pose = LEVEL): void {
		for (let i = 0; i < ms; i += 90) {
			jest.advanceTimersByTime(90);
			const {x, y, z, w} = yaw(this.slip).multiply(pose).multiply(this.held.quat);
			this.screen.act(() => mockHeard.gyro({quaternion: {x, y: -z, z: y, w}, upright: this.upright}));
		}
	}

	play(alg: string, pose = LEVEL): void {
		for (const move of algTurns(alg)!) {
			this.keep(90, pose);
			// eslint-disable-next-line @typescript-eslint/no-var-requires
			const frame = new (require('cubejs'))();
			if (this.held.rotation) frame.move(this.held.rotation);
			const turns = faceTurns(move, frame);
			this.held = holdingAfter(this.held, [move]);
			for (const turn of turns) {
				jest.advanceTimersByTime(8);
				this.screen.act(() => mockHeard.moves({moves: [{turn, completedAt: Date.now(), localTimestamp: Date.now(), cubeTimestamp: null}]}));
			}
		}
	}

	/** How far the cube on the screen is from the one in the hand. */
	off(pose = LEVEL): number {
		const drawn = this.screen.kept(GyroView).orientation(HELD)!.multiply(HELD.quat);
		return Math.round(drawn.angleTo(pose.clone().multiply(this.held.quat)) / DEG);
	}
}

beforeEach(() => {
	jest.useFakeTimers({doNotFake: ['performance']} as any);
	jest.setSystemTime(1_800_000_000_000);
	(global as any).window = new EventTarget();
	mockReduce = trainerReducer;
	const options = {...DEFAULT_TRAINER_OPTIONS, topFace: 'D' as const, frontFace: 'B' as const};
	mockState = {...createTrainerState(options, {mode: null, view: 'training'}), smartConnected: true, smartPuzzle: '333'};
});
afterEach(() => {
	jest.useRealTimers();
	delete (global as any).window;
});

describe('Attack and the endless cases', () => {
	const tell = jest.fn();
	const solved = () => tell.mock.calls.filter(([{type}]) => type === 'solved').length;
	beforeEach(() => tell.mockClear());

	/** The first case was made as written: the heading is known. `next` puts another one on the screen. */
	async function underWay(first = T_PERM) {
		const screen = runHooks<any>(TrainerSmartCube, {drilled: null, tell, bare: true});
		const next = async (algorithm: string) => {
			// The case before asks for the next one.
			jest.advanceTimersByTime(1);
			mockState = {...mockState, currentAlgorithm: card(algorithm)};
			screen.act(undefined, {drilled: {card: mockState.currentAlgorithm, moves: algTurns(algorithm)}, tell, bare: true});
			for (let i = 0; i < 20; i++) await Promise.resolve();
			screen.act();
		};
		await next(first);
		const hand = new Hand(screen);
		hand.keep(900);
		hand.play(first);
		expect(solved()).toBe(1);
		return {screen, hand, next};
	}

	it('goes on from case to case with the cube in the hand on the screen', async () => {
		const {hand, next} = await underWay();
		await next(T_PERM);
		hand.keep(900);
		expect(hand.off()).toBeLessThan(2);
	});

	it('passed after a slice: how the cube is turned in the hand then is not the sensor\'s', async () => {
		const {hand, next} = await underWay();
		await next("M2 U M2 U2 M2 U M2");
		hand.play('M');
		await next(T_PERM);
		hand.held = holdingFor('D', 'R');
		hand.keep(3600);
		expect(hand.off()).toBeLessThan(2);
	});

	it.each(['y', "y'"])('passed after wrong turns, and turned by %s: the slice left another colour on top', async (quarter) => {
		const {hand, next} = await underWay();
		await next("M2 U M2 U2 M2 U M2");
		hand.play("M R U' F");
		hand.held = holdingAfter(hand.held, [quarter]);
		hand.keep(300);
		await next(T_PERM);
		hand.keep(700);
		expect(hand.off()).toBeLessThan(5);
	});

	it('and right after a case with many slices, the sensor still lost as they were made', async () => {
		const {hand, next} = await underWay();
		await next("M2 U M2 U2 M2 U M2");
		hand.keep(900);
		hand.play("M2 U M2 U2 M2 U M2", LOST);
		await next("M2 U M2 U2 M2 U M2");
		hand.play("M R U' F", LOST);
		hand.held = holdingAfter(hand.held, ['y']);
		hand.keep(300);
		await next(T_PERM);
		hand.keep(700);
		expect(hand.off()).toBeLessThan(5);
	});

	it('the button after a wrong first turn takes the cube as it is shown, not as the last case left it', async () => {
		const {screen, hand, next} = await underWay(`${T_PERM} x y`);
		await next(T_PERM);
		hand.held = HELD;
		hand.keep(900);
		hand.play('L');
		expect(mockState.smartPhase).toBe('solving');
		hand.slip += 90;
		hand.keep(90);
		expect(hand.off()).toBe(90);
		screen.act(() => window.dispatchEvent(new Event('trainer:smart-gyro-reset')));
		expect(hand.off()).toBeLessThan(2);
	});

	it.each(['u', "y'"])('ended with %s while the sensor is lost: the next one is shown with that front', async (end) => {
		const {screen, hand, next} = await underWay();
		await next("R U M' U M");
		hand.keep(400);
		hand.play("R U M' U M");
		const alg = `R U R' ${end}`;
		await next(alg);
		hand.play(alg, LOST);
		expect(solved()).toBe(3);
		await next(T_PERM);
		expect(screen.kept(FrontFinder).getHolding().frontFace).toBe(hand.held.frontFace);
		expect(hand.off()).toBeLessThan(2);
	});
});

describe('OLL to PLL', () => {
	const SUNE = {category: 'OLL', subset: 'All', name: 'OLL 27', algorithm: "R U R' U R U2 R'"};
	const SLICED = {category: 'OLL', subset: 'All', name: 'OLL 28', algorithm: "M' U' M U2 M' U' M"};

	function underWay(olls = [SUNE]) {
		const drill = new FlowDrill({olls, plls: casesOf('PLL'), holding: HELD, settings: {target: null}, random: seeded(3)});
		const screen = runHooks<any>((DrillCube as any).type, {drill, mode: 'oll-to-pll', onAsked: () => undefined});
		const hand = new Hand(screen);
		hand.keep(900);
		return {drill, screen, hand};
	}

	it('begun again after a slice: how the cube is turned in the hand then is not the sensor\'s', () => {
		const {drill, screen, hand} = underWay([SLICED]);
		hand.play(SLICED.algorithm);
		hand.keep(900);
		hand.play(drill.view.line.moves.join(' '));
		expect(drill.view).toMatchObject({status: 'ready', index: 2});
		hand.keep(2000);
		expect(hand.off()).toBeLessThan(2);
		const {holding} = drill.view;
		hand.play("M'");
		screen.act(() => drill.retry());
		hand.held = holdingAfter(holding, ['y']);
		hand.keep(3600);
		expect(hand.off()).toBeLessThan(2);
	});
});

/*
 * How a cube without gravity loses its heading was never recorded, so what is done for the others must not reach it.
 * The numbers are what the code before that (de828f45) drew for the same hand: how far off, case by case, as it is
 * shown and after its last turn.
 */
describe('a sensor that does not feel gravity is drawn as it always was', () => {
	const FRONTS = holdingsWithTop('D');
	const algorithm = (one: {algorithm: string}) => one.algorithm.replace(/[()]/g, '');

	/** A hand that sways, and a sensor that loses more with every slice. */
	function session(screen: Screen, seed: number) {
		const random = seeded(seed);
		const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
		const hand = new Hand(screen);
		hand.upright = false;
		const sway = () => yaw(40 * random() - 20).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (40 * random() - 20) * DEG));
		const off: number[] = [];
		return {
			hand,
			random,
			pick,
			off,
			look: () => void off.push(hand.off()),
			rest: (ms: number) => hand.keep(ms, sway()),
			play: (moves: string[]) => {
				for (const move of moves) {
					hand.play(move, sway());
					hand.slip += /[MES]/.test(move) ? (move.includes('2') ? 2 : 1) * 24 * random() : 1.5 * random();
				}
			},
			/** Back to the top of the cases, sometimes with another front. */
			hold: () => {
				if (random() < 0.2) hand.held = pick(FRONTS);
				else if (hand.held.topFace !== 'D') hand.held = HELD;
			},
		};
	}

	it('in Attack', async () => {
		const screen = runHooks<any>(TrainerSmartCube, {drilled: null, tell: () => undefined, bare: true});
		const {random, pick, off, look, rest, play, hold} = session(screen, 11);
		const cases = casesOf('PLL').map(algorithm);
		const sliced = cases.filter((one) => one.includes('M'));
		for (let i = 0; i < 40; i++) {
			jest.advanceTimersByTime(1);
			const next = pick(i % 2 ? sliced : cases);
			const moves = algTurns(next)!;
			mockState = {...mockState, currentAlgorithm: card(next)};
			screen.act(undefined, {drilled: {card: mockState.currentAlgorithm, moves}, tell: () => undefined, bare: true});
			for (let j = 0; j < 20; j++) await Promise.resolve();
			screen.act();
			rest(90);
			look();
			rest(pick([0, 400, 1200]));
			hold();
			rest(300);
			// Passed half way, solved another way, and the button.
			const end = random() < 0.15 ? 3 : moves.length;
			play(random() < 0.1 ? ['R', "R'", ...moves] : moves.slice(0, end));
			if (random() < 0.15) {
				screen.act(() => window.dispatchEvent(new Event('trainer:smart-gyro-reset')));
				rest(90);
			}
			look();
		}
		expect(off).toEqual([
			0, 24, 16, 165, 29, 90, 90, 176, 76, 23, 25, 167, 79, 90, 90, 120, 120, 0, 0, 166,
			90, 22, 13, 170, 72, 177, 50, 0, 0, 17, 13, 174, 61, 23, 27, 90, 90, 90, 90, 159,
			95, 28, 14, 175, 121, 28, 15, 173, 81, 15, 17, 102, 119, 30, 33, 170, 97, 19, 14, 168,
			144, 12, 17, 180, 180, 0, 0, 179, 88, 168, 122, 90, 90, 5, 28, 180, 74, 67, 85, 165,
		]);
	});

	it('in OLL to PLL', () => {
		const olls = casesOf('OLL').map((one) => ({...one, algorithm: algorithm(one)}));
		const plls = casesOf('PLL').map((one) => ({...one, algorithm: algorithm(one)}));
		const drill = new FlowDrill({olls, plls, holding: HELD, settings: {target: null}, random: seeded(3)});
		const screen = runHooks<any>((DrillCube as any).type, {drill, mode: 'oll-to-pll', onAsked: () => undefined});
		const {random, pick, off, look, rest, play, hold} = session(screen, 5);
		rest(900);
		for (let i = 0; i < 60; i++) {
			look();
			rest(pick([90, 400, 1200]));
			if (drill.view.status === 'ready') hold();
			const {moves} = drill.view.line;
			if (random() < 0.15) {
				play(moves.slice(0, 2));
				screen.act(() => drill.retry());
			} else play(moves);
		}
		expect(drill.view.solves.length).toBeGreaterThan(5);
		expect(off).toEqual([
			0, 17, 8, 93, 23, 36, 81, 35, 89, 33, 8, 20, 24, 12, 21, 23, 36, 65, 23, 6,
			26, 94, 0, 139, 154, 169, 140, 9, 126, 149, 8, 15, 40, 5, 32, 11, 23, 16, 39, 176,
			119, 172, 163, 116, 32, 64, 63, 72, 6, 98, 7, 72, 32, 52, 28, 18, 22, 108, 41, 46,
		]);
	});

	it('in endless F2L', () => {
		const cases = casesOf('F2L').map((one) => ({...one, algorithm: algorithm(one)}));
		const settings = {target: null, openSlots: ['front_right' as const, 'back_left' as const]};
		const drill = new F2LDrill({cases, holding: HELD, settings, random: seeded(3)});
		const screen = runHooks<any>((DrillCube as any).type, {drill, mode: 'endless-f2l', onAsked: () => undefined});
		const {pick, off, look, rest, play, hold} = session(screen, 7);
		rest(900);
		for (let i = 0; i < 30; i++) {
			rest(pick([90, 400]));
			hold();
			play(algTurns(pick(cases).algorithm)!);
			look();
		}
		expect(off).toEqual([
			12, 17, 99, 30, 30, 19, 45, 29, 54, 64, 51, 72, 79, 94, 72, 122, 114, 114, 101, 120,
			123, 126, 141, 162, 158, 153, 160, 165, 171, 170,
		]);
	});
});
