import { CameraTimerEngine } from '../engine';
import { CubeCheck, CubeAnswer, cubeMoments, cubeSays, readCubeSetting } from '../cube_check';
import { computeTargetFacelets } from '../../smart_cube/solve_engine';
import { DEFAULT_SOLVED_STATE } from '../../smart_cube/facelets';

/** The cube check beside the engine: which frames it takes and which answers it passes on. */

class FakeWorker {
	static made: FakeWorker[] = [];
	posted: any[] = [];
	terminated = false;
	onmessage: any = null;
	onerror: any = null;

	constructor(public url: string) {
		FakeWorker.made.push(this);
	}

	postMessage(m: any) {
		this.posted.push(m);
	}

	terminate() {
		this.terminated = true;
	}

	say(data: any) {
		this.onmessage?.({ data });
	}
}

const COLORS = Object.fromEntries([...'URFDLB'].map((f, i) => [f, [i, i, i]]));
const PADS = [{ x: 0.3, y: 0.7, scale: 0.1 }, { x: 0.7, y: 0.7, scale: 0.1 }];
const SCRAMBLED = computeTargetFacelets("R U R' U'")!;
const worker = () => FakeWorker.made[FakeWorker.made.length - 1];
const frame = () => ({ displayWidth: 1280, displayHeight: 720 });

/** What the engine does with every camera frame. */
function feed(cube: CubeCheck, from: number, to: number, step = 16): number {
	let taken = 0;
	for (let t = from; t <= to; t += step) {
		if (!cube.wants(t)) continue;
		cube.take(frame(), t);
		taken++;
	}
	return taken;
}

const answer = (id: number, verdict: string, reason: string | null = null) => ({ type: 'result', kind: 'check', id, verdict, reason });

let saved: PropertyDescriptor | undefined;
beforeEach(() => {
	FakeWorker.made = [];
	saved = Object.getOwnPropertyDescriptor(global, 'Worker');
	Object.defineProperty(global, 'Worker', { value: FakeWorker, configurable: true, writable: true });
});
afterEach(() => {
	if (saved) Object.defineProperty(global, 'Worker', saved);
	else delete (global as any).Worker;
});

describe('warming the worker up', () => {
	const idle = (cube: CubeCheck, t: number) => cube.resting(0, t, () => SCRAMBLED, PADS);

	it('gives it one frame while no hands rest, and hears nothing of the answer', () => {
		for (const said of [answer(0, 'mismatch'), answer(0, 'unreadable', 'colors'), { type: 'error', kind: 'check', id: 0, message: 'x' }]) {
			const cube = new CubeCheck('w.js', COLORS);
			cube.onAnswer = jest.fn();
			idle(cube, 1000);
			expect(feed(cube, 1016, 3000)).toBe(1);
			idle(cube, 3000);
			expect(feed(cube, 3016, 4000)).toBe(0);
			expect(worker().posted).toEqual([expect.objectContaining({ type: 'check', id: 0, colors: COLORS, last: true })]);
			worker().say(said);
			expect(cube.onAnswer).not.toHaveBeenCalled();
			expect(cube).toMatchObject({ colors: COLORS, refused: false, mismatched: null });
			expect(cube.holdsStart(4000)).toBe(false);
		}
	});

	it('leaves the question that follows as it is, answered or not', () => {
		const cube = new CubeCheck('w.js', COLORS);
		cube.onAnswer = jest.fn();
		idle(cube, 1000);
		feed(cube, 1016, 1016);
		cube.ready(SCRAMBLED, PADS, 1100, true);
		expect(feed(cube, 1116, 2000)).toBe(2);
		worker().say(answer(0, 'match'));
		expect(cube.holdsStart(1300)).toBe(true);
		worker().say(answer(worker().posted[1].id, 'mismatch'));
		expect(cube.refused).toBe(true);
		expect(cube.onAnswer).toHaveBeenCalledTimes(1);
	});

	it('waits for hands that do not rest, for colours, and for the end of teaching', () => {
		const resting = new CubeCheck('w.js', COLORS);
		resting.resting(30, 1000, () => null, PADS);
		expect(feed(resting, 1016, 2000)).toBe(0);
		const unknown = new CubeCheck('w.js', null);
		idle(unknown, 1000);
		expect(feed(unknown, 1016, 2000)).toBe(0);
		const taught = new CubeCheck('w.js', null);
		taught.learn();
		idle(taught, 1000);
		feed(taught, 1016, 1016);
		const { id } = worker().posted[0];
		worker().say({ type: 'result', kind: 'learn', id, ok: true, missing: [], colors: COLORS, state: {}, stickers: [] });
		idle(taught, 2000);
		expect(feed(taught, 2016, 3000)).toBe(1);
		expect(worker().posted[1]).toMatchObject({ type: 'check', id: 0 });
	});

	it('is not needed once a question was asked', () => {
		const cube = new CubeCheck('w.js', COLORS);
		cube.ask('ready', SCRAMBLED, PADS, 1000);
		feed(cube, 1016, 2000);
		worker().say(answer(worker().posted[0].id, 'match'));
		idle(cube, 2000);
		expect(feed(cube, 2016, 3000)).toBe(0);
	});

	it('is done again for the worker after one that died, but not after one that never answered', () => {
		const cube = new CubeCheck('w.js', COLORS);
		idle(cube, 1000);
		feed(cube, 1016, 1016);
		worker().say(answer(0, 'match'));
		worker().onerror();
		idle(cube, 2000);
		expect(feed(cube, 2016, 3000)).toBe(1);
		expect(FakeWorker.made).toHaveLength(2);
		worker().onerror();
		idle(cube, 4000);
		expect(feed(cube, 4016, 5000)).toBe(0);
		expect(FakeWorker.made).toHaveLength(2);
	});
});

describe('questions', () => {
	it('takes no frame and loads no worker until something is asked', () => {
		const cube = new CubeCheck('w.js', COLORS);
		expect(feed(cube, 0, 2000)).toBe(0);
		expect(FakeWorker.made).toHaveLength(0);
	});

	it('takes the first frame after the event and one at least 100 ms later, and no more', () => {
		const cube = new CubeCheck('w.js', COLORS);
		cube.ask('ready', SCRAMBLED, PADS, 1000);
		expect(cube.wants(1000)).toBe(false);
		expect(feed(cube, 1016, 3000)).toBe(2);
		const [a, b] = worker().posted;
		expect(a).toMatchObject({ type: 'check', expected: SCRAMBLED, colors: COLORS, pads: PADS, last: false });
		expect(b).toMatchObject({ id: a.id, last: true });
	});

	it('leaves the second frame when the first was enough', () => {
		const cube = new CubeCheck('w.js', COLORS);
		const said = jest.fn();
		cube.onAnswer = said;
		cube.ask('ready', SCRAMBLED, PADS, 1000);
		feed(cube, 1016, 1016);
		worker().say(answer(worker().posted[0].id, 'match'));
		expect(feed(cube, 1032, 3000)).toBe(0);
		expect(said).toHaveBeenCalledTimes(1);
	});

	it('drops a late answer to an older question', () => {
		const cube = new CubeCheck('w.js', COLORS);
		const said = jest.fn();
		cube.onAnswer = said;
		cube.ask('ready', SCRAMBLED, PADS, 1000);
		feed(cube, 1016, 1200);
		const old = worker().posted[0].id;
		cube.ask('stop', DEFAULT_SOLVED_STATE, PADS, 5000);
		worker().say(answer(old, 'mismatch'));
		expect(said).not.toHaveBeenCalled();
		expect(cube.mismatched).toBeNull();
		feed(cube, 5016, 5200);
		worker().say(answer(old + 1, 'mismatch'));
		expect(said).toHaveBeenCalledWith('stop', DEFAULT_SOLVED_STATE, expect.objectContaining({ verdict: 'mismatch' }));
	});

	it('gives up on a question when the frames after it come too late', () => {
		const cube = new CubeCheck('w.js', COLORS);
		cube.ask('ready', SCRAMBLED, PADS, 1000);
		expect(feed(cube, 4000, 5000)).toBe(0);
	});

	it('remembers which scramble did not fit until the hands are on the pads again', () => {
		const cube = new CubeCheck('w.js', COLORS);
		cube.ask('ready', SCRAMBLED, PADS, 1000);
		feed(cube, 1016, 1200);
		worker().say(answer(worker().posted[0].id, 'mismatch'));
		cube.ask('stop', DEFAULT_SOLVED_STATE, PADS, 9000);
		expect(cube.mismatched).toBe(SCRAMBLED);
		cube.forget();
		expect(cube.mismatched).toBeNull();
	});

	it('hears no answer to a question from before the hands came back', () => {
		const cube = new CubeCheck('w.js', COLORS);
		const said = jest.fn();
		cube.onAnswer = said;
		cube.ask('ready', SCRAMBLED, PADS, 1000);
		feed(cube, 1016, 1016);
		cube.forget();
		expect(feed(cube, 1032, 1900)).toBe(0);
		worker().say(answer(worker().posted[0].id, 'mismatch'));
		expect(said).not.toHaveBeenCalled();
		expect(cube.mismatched).toBeNull();
	});

	it('says nothing after a worker error and asks a new worker next time', () => {
		const cube = new CubeCheck('w.js', COLORS);
		const said = jest.fn();
		cube.onAnswer = said;
		cube.ask('ready', SCRAMBLED, PADS, 1000);
		feed(cube, 1016, 1200);
		worker().say({ type: 'error', kind: 'check', id: worker().posted[0].id, message: 'x' });
		worker().onerror();
		cube.ask('ready', SCRAMBLED, PADS, 2000);
		feed(cube, 2016, 2200);
		expect(said).not.toHaveBeenCalled();
		expect(FakeWorker.made).toHaveLength(2);
	});
});

describe('holding the start', () => {
	const asked = (hold = true, cube = new CubeCheck('w.js', COLORS)) => {
		cube.ready(SCRAMBLED, PADS, 1000, hold);
		feed(cube, 1016, 1200);
		return cube;
	};
	const say = (verdict: string, reason: string | null = null) => worker().say(answer(worker().posted[worker().posted.length - 1].id, verdict, reason));

	it('changes nothing for a question that does not hold it', () => {
		const cube = asked(false);
		expect(cube.holdsStart(1016)).toBe(false);
		say('mismatch');
		expect(cube.refused).toBe(false);
		expect(cube.mismatched).toBe(SCRAMBLED);
	});

	it('waits for the answer, and only a mismatch refuses', () => {
		for (const [verdict, reason, refused] of [['match', null, false], ['unreadable', 'pose', false], ['unreadable', 'colors', false], ['mismatch', null, true], ['mismatch', 'orientation', true]] as const) {
			const cube = asked();
			expect(cube.holdsStart(1300)).toBe(true);
			expect(cube.refused).toBe(false);
			say(verdict, reason);
			expect(cube.refused).toBe(refused);
			expect(cube.holdsStart(1301)).toBe(refused);
		}
	});

	it('lets go after 0.7 s without an answer, and a late mismatch does not take it back', () => {
		const cube = asked();
		expect(cube.holdsStart(1699)).toBe(true);
		expect(cube.holdsStart(1700)).toBe(false);
		say('mismatch');
		expect(cube.holdsStart(1800)).toBe(false);
		expect(cube.mismatched).toBe(SCRAMBLED);
	});

	it('lets go when the worker fails', () => {
		const a = asked();
		worker().onerror();
		expect(a.holdsStart(1100)).toBe(false);
		const b = asked();
		worker().say({ type: 'error', kind: 'check', id: worker().posted[worker().posted.length - 1].id, message: 'x' });
		expect(b.holdsStart(1100)).toBe(false);
	});

	it('looks again when the hands come back, unless the user starts anyway', () => {
		const cube = asked();
		say('mismatch');
		cube.forget();
		expect(cube.refused).toBe(false);
		asked(true, cube);
		say('mismatch');
		expect(cube.refused).toBe(true);
		cube.startAnyway();
		expect(cube.holdsStart(1300)).toBe(false);
		cube.forget();
		asked(true, cube);
		expect(cube.holdsStart(1300)).toBe(false);
		say('mismatch');
		expect(cube.refused).toBe(false);
		cube.forget();
		cube.ready(DEFAULT_SOLVED_STATE, PADS, 5000, true);
		expect(cube.holdsStart(5016)).toBe(true);
	});
});

describe('asking ahead of the ready event', () => {
	const last = () => worker().posted[worker().posted.length - 1];
	const say = (verdict: string, reason: string | null = null) => worker().say(answer(last().id, verdict, reason));
	/** Hands down at 1000; frames every 16 ms up to `to`, all asked while idle. */
	const rest = (cube: CubeCheck, from: number, to: number, began = from) => {
		for (let t = from; t <= to; t += 16) {
			cube.resting(t - began, t, () => SCRAMBLED, PADS);
			if (cube.wants(t)) cube.take({ displayWidth: 1, displayHeight: 1 } as any, t);
		}
	};
	const make = () => {
		const cube = new CubeCheck('w.js', COLORS);
		cube.onAnswer = jest.fn();
		return cube;
	};

	it('has the answer at ready: green at once, or refused at once', () => {
		for (const [verdict, refused] of [['match', false], ['mismatch', true]] as const) {
			const cube = make();
			rest(cube, 1000, 1290);
			expect(new Set(worker().posted.map((p: any) => p.id).filter(Boolean)).size).toBe(1);
			say(verdict);
			expect(cube.onAnswer).not.toHaveBeenCalled();
			expect(cube.mismatched).toBeNull();
			const sent = worker().posted.length;
			cube.ready(SCRAMBLED, PADS, 1300, true);
			expect(cube.holdsStart(1300)).toBe(refused);
			expect(cube.refused).toBe(refused);
			expect(cube.onAnswer).toHaveBeenCalledTimes(1);
			expect(cube.wants(1316)).toBe(false);
			expect(worker().posted).toHaveLength(sent);
		}
	});

	it('waits from the ready event when the answer is still on its way', () => {
		const cube = make();
		rest(cube, 1000, 1290);
		cube.ready(SCRAMBLED, PADS, 1300, true);
		expect(cube.holdsStart(1999)).toBe(true);
		expect(cube.holdsStart(2000)).toBe(false);
		const other = make();
		rest(other, 1000, 1290);
		other.ready(SCRAMBLED, PADS, 1300, true);
		say('mismatch');
		expect(other.refused).toBe(true);
	});

	it('asks once more when the early frames could not be read, before or after ready', () => {
		for (const late of [false, true]) {
			const cube = make();
			rest(cube, 1000, 1290);
			if (!late) say('unreadable', 'pose');
			const first = last().id;
			cube.ready(SCRAMBLED, PADS, 1300, true);
			if (late) say('unreadable', 'pose');
			expect(cube.onAnswer).not.toHaveBeenCalled();
			expect(cube.holdsStart(1310)).toBe(true);
			expect(cube.wants(1316)).toBe(true);
			cube.take({ displayWidth: 1, displayHeight: 1 } as any, 1316);
			expect(last().id).not.toBe(first);
			say('unreadable', 'pose');
			expect(cube.onAnswer).toHaveBeenCalledTimes(1);
			expect(cube.holdsStart(1320)).toBe(false);
			expect(cube.wants(1420)).toBe(false);
		}
	});

	it('drops what was asked when the hands move, and does not ask again at every twitch', () => {
		const cube = make();
		rest(cube, 1000, 1200);
		say('mismatch');
		const sent = worker().posted.length;
		cube.resting(0, 1216, () => SCRAMBLED, PADS);
		rest(cube, 1232, 1500);
		expect(worker().posted).toHaveLength(sent);
		cube.ready(SCRAMBLED, PADS, 1532, true);
		expect(cube.refused).toBe(false);
		expect(cube.holdsStart(1532)).toBe(true);
		expect(cube.wants(1548)).toBe(true);
	});

	it('does not carry over to another scramble, and a changed page holds nothing', () => {
		const cube = make();
		rest(cube, 1000, 1290);
		say('mismatch');
		cube.ready(DEFAULT_SOLVED_STATE, PADS, 1300, true);
		expect(cube.refused).toBe(false);
		cube.wants(1316) && cube.take({ displayWidth: 1, displayHeight: 1 } as any, 1316);
		cube.release();
		say('mismatch');
		expect(cube.refused).toBe(false);
		expect(cube.holdsStart(1320)).toBe(false);
	});

	it('leaves the question about the solved cube alone', () => {
		const cube = make();
		cube.ask('stop', DEFAULT_SOLVED_STATE, PADS, 1000);
		cube.resting(100, 1050, () => SCRAMBLED, PADS);
		expect(cube.wants(1066)).toBe(true);
		cube.take({ displayWidth: 1, displayHeight: 1 } as any, 1066);
		expect(last().expected).toBe(DEFAULT_SOLVED_STATE);
	});
});

describe('learning', () => {
	const learnt = (id: number, more: any) => ({ type: 'result', kind: 'learn', id, ok: true, reason: null, missing: [], colors: COLORS, state: { id }, stickers: [{ x: 640, y: 180, read: 'U' }], ...more });

	it('reads one frame at a time until both sides are known', () => {
		const cube = new CubeCheck('w.js', null);
		cube.onLearning = jest.fn();
		cube.onLearnt = jest.fn();
		cube.learn();
		expect(feed(cube, 0, 1000)).toBe(1);
		expect(worker().posted[0]).toMatchObject({ type: 'learn', state: null });

		worker().say(learnt(worker().posted[0].id, { ok: false, missing: [...'URFDLB'] }));
		expect(cube.onLearning).toHaveBeenLastCalledWith(false, false);
		expect(feed(cube, 1016, 2000)).toBe(1);
		worker().say(learnt(worker().posted[1].id, { missing: [...'DLB'] }));
		expect(cube.onLearning).toHaveBeenLastCalledWith(true, false);
		expect(cube.marks).toEqual([{ x: 0.5, y: 0.25, read: 'U' }]);

		feed(cube, 2016, 3000);
		expect(worker().posted[2].state).toEqual({ id: worker().posted[1].id });
		worker().say(learnt(worker().posted[2].id, {}));
		expect(cube.onLearnt).toHaveBeenCalledWith(COLORS);
		expect(feed(cube, 3016, 5000)).toBe(0);
	});

	it('says the light is bad once it has lasted, until a frame is read or teaching starts over', () => {
		const cube = new CubeCheck('w.js', null);
		const bad: boolean[] = [];
		cube.onLearning = (_turned, light) => bad.push(light);
		cube.learn();
		const read = (t: number, ok: boolean, reason: string | null) => {
			cube.take(frame(), t);
			worker().say(learnt(worker().posted[worker().posted.length - 1].id, { ok, reason, missing: [...'DLB'] }));
		};
		read(0, false, 'light');
		read(1500, false, 'pose');
		read(2900, false, 'light');
		read(3000, false, 'light');
		read(3100, false, 'pose');
		expect(bad).toEqual([false, false, false, true, true]);
		read(3200, true, null);
		read(3300, false, 'light');
		read(6300, false, 'light');
		expect(bad.slice(5)).toEqual([false, false, true]);
		cube.learn();
		read(6400, false, 'light');
		expect(bad.pop()).toBe(false);
		expect(worker().posted[worker().posted.length - 1].state).toBeNull();
	});

	it('asks nothing about a solve meanwhile, and stops when cancelled', () => {
		const cube = new CubeCheck('w.js', COLORS);
		cube.onLearnt = jest.fn();
		cube.learn();
		cube.ask('ready', SCRAMBLED, PADS, 1000);
		feed(cube, 1016, 1016);
		expect(worker().posted[0].type).toBe('learn');
		cube.stopLearning();
		worker().say(learnt(worker().posted[0].id, {}));
		expect(cube.onLearnt).not.toHaveBeenCalled();
		expect(feed(cube, 1032, 3000)).toBe(0);
	});
});

describe('what can be asked', () => {
	it('asks for a solved cube only where a solve ends with one', () => {
		for (const [type, subset] of [['wca', '333'], ['333', '333o'], ['333', '333oh']]) expect(cubeMoments(type, subset)).toEqual(['ready', 'stop']);
		for (const [type, subset] of [['333cfop', 'oll'], ['333cfop', 'eoline'], ['333roux', 'cmll'], ['333mehta', 'mteole']]) expect(cubeMoments(type, subset)).toEqual(['ready']);
	});

	it('asks nothing of another puzzle, a mirror cube or several cubes', () => {
		for (const [type, subset] of [['222', ''], ['wca', '222'], ['333', '333mirror'], ['333', '333mbld']]) expect(cubeMoments(type, subset)).toEqual([]);
	});

	it('takes stored colours only when all six are there', () => {
		const win = Object.getOwnPropertyDescriptor(global, 'window');
		const read = (colors: any) => {
			Object.defineProperty(global, 'window', { value: { localStorage: { getItem: () => JSON.stringify({ colors, on: true }) } }, configurable: true });
			return readCubeSetting();
		};
		const { B, ...five } = COLORS;
		const all = read(COLORS);
		const some = read(five);
		if (win) Object.defineProperty(global, 'window', win);
		else delete (global as any).window;
		expect(all).toEqual({ colors: COLORS, on: true });
		expect(some).toBeNull();
	});
});

describe('what is said', () => {
	const says = (moment: any, verdict: CubeAnswer['verdict'], reason: string | null = null) => cubeSays(moment, { verdict, reason });

	it('speaks only of a mismatch', () => {
		expect(says('ready', 'match')).toBeNull();
		expect(says('ready', 'unreadable', 'pose')).toBeNull();
		expect(says('stop', 'unreadable', 'twice')).toBeNull();
		expect(says('ready', 'mismatch')).toBe('mismatch');
		expect(says('ready', 'mismatch', 'orientation')).toBe('orientation');
		expect(says('stop', 'mismatch')).toBe('unsolved');
		expect(says('ready', 'unreadable', 'colors')).toBe('colors');
	});
});

describe('the engine', () => {
	/** Every frame of a second offered to the brain, which answers at once. */
	function run(cube: CubeCheck | null) {
		const e: any = new CameraTimerEngine({ v: 1, brain: 'brain-abcdef.js', mediapipe: 'x', scramble: null });
		const brain = new FakeWorker('brain');
		Object.assign(e, { worker: brain, ready: true, cube });
		let copies = 0;
		for (let t = 1000; t <= 2000; t += 16) {
			e.offer(t, t, t, () => {
				copies++;
				return frame();
			});
			e.busy = false;
		}
		return { brain: brain.posted.map((m) => m.t), copies };
	}

	it('copies frames for the brain only while the check is off, two more per question while it is on', () => {
		const off = run(null);
		expect(off.copies).toBe(off.brain.length);

		const cube = new CubeCheck('w.js', COLORS);
		expect(run(cube)).toEqual(off);

		cube.ask('ready', SCRAMBLED, PADS, 1000);
		const on = run(cube);
		expect(on.brain).toEqual(off.brain);
		expect(on.copies).toBe(off.copies + 2);
	});
});
