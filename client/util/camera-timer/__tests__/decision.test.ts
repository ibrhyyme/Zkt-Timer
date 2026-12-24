import {
	CAMERA_DNF_GRACE_MS,
	cameraGreen,
	cameraHoldsSolve,
	cameraMissedStop,
	cameraStopApplies,
	CameraTimerSide,
	NO_WARNING,
	watchWarnings,
	captureToEpoch,
	decideOnCameraStart,
	EARLY_LEAVE,
	frozenSeconds,
	MAX_ONSET_AGE_MS,
	meanLuma,
	padDisplacement,
	QUALITY,
	solveFrameToEpoch,
	stopHoldProgress,
} from '../decision';
import { parseCameraTimerManifest } from '../availability';
import { startBlockReason, StartGuardInput } from '../../magnet-start/start_guard';

const NOW = 1_000_000;

function side(over: Partial<CameraTimerSide> = {}): CameraTimerSide {
	return {
		guard: null,
		solving: false,
		inInspection: false,
		dnfTime: false,
		inspectionEnabled: false,
		exceptBld: false,
		inspectionStartedAt: null,
		inspectionDelayMs: 15000,
		now: NOW,
		...over,
	};
}

describe('cameraHoldsSolve', () => {
	it('is true only while the brain times the solve that is on the timer', () => {
		expect(cameraHoldsSolve({ state: 'solving', startT: 124.5 }, 124.5)).toBe(true);
		// Reset mid-solve, then a later lift timed instead.
		expect(cameraHoldsSolve({ state: 'idle', startT: null }, 124.5)).toBe(false);
		expect(cameraHoldsSolve({ state: 'solving', startT: 900 }, 124.5)).toBe(false);
		// A stop the timer did not take.
		expect(cameraHoldsSolve({ state: 'stopped', startT: 124.5 }, 124.5)).toBe(false);
		// The brain was replaced.
		expect(cameraHoldsSolve(null, 124.5)).toBe(false);
	});
});

describe('decideOnCameraStart', () => {
	it('starts the solve from the backdated onset', () => {
		expect(decideOnCameraStart(side(), NOW - 300)).toEqual({ kind: 'startTimer', onset: NOW - 300 });
	});

	it('never starts a second time, and obeys the start guards', () => {
		expect(decideOnCameraStart(side({ solving: true }), NOW - 100)).toEqual({ kind: 'none', reason: 'solving' });
		expect(decideOnCameraStart(side({ guard: 'modal' }), NOW - 100)).toEqual({ kind: 'none', reason: 'modal' });
	});

	it('starts nothing on a refused scramble, neither the solve nor the inspection, but an open inspection goes on', () => {
		const refused = { scrambleRefused: true };
		expect(decideOnCameraStart(side(refused), NOW - 100)).toEqual({ kind: 'none', reason: 'scramble' });
		expect(decideOnCameraStart(side({ ...refused, inspectionEnabled: true }), NOW - 100)).toEqual({ kind: 'none', reason: 'scramble' });
		expect(decideOnCameraStart(side({ ...refused, inspectionEnabled: true, inInspection: true, inspectionStartedAt: NOW - 5000 }), NOW - 100).kind).toBe('startTimer');
	});

	it('refuses an onset older than the touch path accepts', () => {
		expect(decideOnCameraStart(side(), NOW - MAX_ONSET_AGE_MS - 1)).toEqual({ kind: 'none', reason: 'stale' });
		// A clock skew that puts the onset in the future starts from now.
		expect(decideOnCameraStart(side(), NOW + 50)).toEqual({ kind: 'startTimer', onset: NOW });
	});

	it('opens inspection first when it is on (from the lift, not the confirmation), except on blind subsets with except-BLD', () => {
		expect(decideOnCameraStart(side({ inspectionEnabled: true }), NOW - 250)).toEqual({ kind: 'startInspection', onset: NOW - 250 });
		expect(decideOnCameraStart(side({ inspectionEnabled: true }), NOW + 50)).toEqual({ kind: 'startInspection', onset: NOW });
		expect(decideOnCameraStart(side({ inspectionEnabled: true, exceptBld: true }), NOW - 100)).toEqual({
			kind: 'startTimer',
			onset: NOW - 100,
		});
	});

	it('judges +2 by the onset during inspection, and never starts after DNF', () => {
		const insp = { inspectionEnabled: true, inInspection: true, inspectionStartedAt: NOW - 16000 };
		// Lifted at 14.9 s: no penalty even though the event lands after 15 s.
		expect(decideOnCameraStart(side(insp), NOW - 1100)).toEqual({ kind: 'startTimer', onset: NOW - 1100, addTwo: false });
		expect(decideOnCameraStart(side(insp), NOW - 900)).toEqual({ kind: 'startTimer', onset: NOW - 900, addTwo: true });
		expect(decideOnCameraStart(side({ ...insp, dnfTime: true }), NOW - 100)).toEqual({ kind: 'none', reason: 'dnf' });
	});

	it('judges the inspection DNF by the onset while the DNF waits for the camera', () => {
		const insp = { inspectionEnabled: true, inInspection: true, inspectionStartedAt: NOW - 17200 };
		// Lifted at 16.9 s, confirmed at 17.2 s: a +2 start, not a DNF.
		expect(decideOnCameraStart(side(insp), NOW - 300)).toEqual({ kind: 'startTimer', onset: NOW - 300, addTwo: true });
		// Lifted at 17.1 s: DNF.
		expect(decideOnCameraStart(side(insp), NOW - 100)).toEqual({ kind: 'none', reason: 'dnf' });
	});

	it('keeps the DNF waiting for the slowest confirmation, and still refuses a lift past the deadline', () => {
		// The answer comes just before the DNF is written.
		const now = CAMERA_DNF_GRACE_MS - 1;
		const insp = { inspectionEnabled: true, inInspection: true, inspectionStartedAt: NOW - 17000 - now };
		expect(now).toBeGreaterThan(800);
		expect(decideOnCameraStart(side(insp), NOW - now - 1)).toEqual({ kind: 'startTimer', onset: NOW - now - 1, addTwo: true });
		expect(decideOnCameraStart(side(insp), NOW - now)).toEqual({ kind: 'none', reason: 'dnf' });
	});
});

describe('green and the early leave', () => {
	const pads = [
		{ x: 0.3, y: 0.6, scale: 0.1 },
		{ x: 0.7, y: 0.6, scale: 0.1 },
	];
	const ready = (palms: { x: number; y: number; scale: number }[]) => ({ state: 'ready' as const, pads, palms });

	it('measures the hand furthest off its pad, in that pad’s hand sizes', () => {
		expect(padDisplacement(pads, [{ x: 0.3, y: 0.6, scale: 0.1 }, { x: 0.74, y: 0.6, scale: 0.1 }])).toBeCloseTo(0.4);
		// A lone palm belongs to the nearer pad; the other side is unknown, not off.
		expect(padDisplacement(pads, [{ x: 0.68, y: 0.6, scale: 0.1 }])).toBeCloseTo(0.2);
		expect(padDisplacement(null, [{ x: 0.3, y: 0.6, scale: 0.1 }])).toBeNull();
		expect(padDisplacement(pads, [])).toBeNull();
	});

	it('stays green while resting hands slide, and goes out once a hand is on its way', () => {
		const leaveFar = 0.5;
		expect(cameraGreen(ready([pads[0], { x: 0.73, y: 0.6, scale: 0.1 }]), false, leaveFar)).toBe(true);
		expect(cameraGreen(ready([pads[0], { x: 0.74, y: 0.6, scale: 0.1 }]), false, leaveFar)).toBe(false);
		expect(EARLY_LEAVE).toBeLessThan(1);
	});

	it('is never green outside ready or during a solve; hands out of view leave it to the brain', () => {
		expect(cameraGreen({ state: 'idle', pads, palms: pads }, false, 0.5)).toBe(false);
		expect(cameraGreen(ready(pads), true, 0.5)).toBe(false);
		expect(cameraGreen(ready([]), false, 0.5)).toBe(true);
	});
});

describe('stop and display', () => {
	it('applies the camera stop only to a running solve with a time', () => {
		expect(cameraStopApplies(true, { type: 'stop', t: 10000.5, frame: 1, timeMs: 9876 }, 124.5)).toBe(true);
		expect(cameraStopApplies(false, { type: 'stop', t: 10000.5, frame: 1, timeMs: 9876 }, 124.5)).toBe(false);
		expect(cameraStopApplies(true, { type: 'stop', t: 10000.5, frame: 1 }, 124.5)).toBe(false);
	});

	it('ignores a stop timed from another start (brain reset mid-solve)', () => {
		// Started at 124.5; after a reset the brain timed a later lift at 20000 instead.
		expect(cameraStopApplies(true, { type: 'stop', t: 33238, frame: 1, timeMs: 13238 }, 124.5)).toBe(false);
		expect(cameraStopApplies(true, { type: 'stop', t: 33238, frame: 1, timeMs: 13238 }, null)).toBe(false);
		expect(cameraStopApplies(true, { type: 'abort', t: 391.5, frame: 1, timeMs: 267 }, 124.5)).toBe(true);
	});

	it('maps capture times onto the wall clock', () => {
		expect(captureToEpoch(1234.4, 1_700_000_000_000.3)).toBe(1_700_000_001_235);
	});

	it('freezes and ends on the measured time however far the phone clock moved meanwhile', () => {
		// Early in a link the start can be placed late; the shift is known better by the time the
		// hands come back. t is exact against t all along.
		const startT = 5000.5;
		const stopT = 15000.25;
		for (const [shiftAtStart, shiftAtStop] of [[0, -400], [-400, -400], [-5, 5], [0, 0]]) {
			const wall = NOW - 6000;
			const timeStartedAt = captureToEpoch(startT + shiftAtStart, wall);
			// The running digits only read Date.now() against this: a later shift cannot move them.
			expect(timeStartedAt).toBe(Math.round(wall + startT + shiftAtStart));
			expect(captureToEpoch(startT + shiftAtStop, wall) === timeStartedAt).toBe(shiftAtStart === shiftAtStop);
			const frozen = frozenSeconds(solveFrameToEpoch(stopT, startT, timeStartedAt), timeStartedAt);
			expect(frozen).toBeCloseTo((stopT - startT) / 1000, 9);
		}
	});

	it('freezes the digits at the pending stop, and only after the start', () => {
		expect(frozenSeconds(NOW + 12340, NOW)).toBeCloseTo(12.34, 5);
		expect(frozenSeconds(null, NOW)).toBeNull();
		expect(frozenSeconds(NOW, null)).toBeNull();
		expect(frozenSeconds(NOW - 5, NOW)).toBeNull();
	});

	it('fills the hold ring over the stop confirmation, only in the stop pose of a solve', () => {
		const pose = { state: 'solving' as const, pendingStopT: 5000, stopRunMs: 100 };
		expect(stopHoldProgress(pose, 400)).toBeCloseTo(0.25, 5);
		expect(stopHoldProgress({ ...pose, stopRunMs: 900 }, 400)).toBe(1);
		expect(stopHoldProgress({ ...pose, pendingStopT: null }, 400)).toBeNull();
		expect(stopHoldProgress({ ...pose, state: 'ready' }, 400)).toBeNull();
		expect(stopHoldProgress(null, 400)).toBeNull();
		expect(stopHoldProgress(pose, 0)).toBe(1);
	});

	it('counts a stop as missed only when the solve ended while the brain still waited', () => {
		expect(cameraMissedStop('solving', false)).toBe(true);
		// The camera's own stop: the brain already reports stopped.
		expect(cameraMissedStop('stopped', false)).toBe(false);
		expect(cameraMissedStop('solving', true)).toBe(false);
		expect(cameraMissedStop(null, false)).toBe(false);
		expect(cameraMissedStop('idle', false)).toBe(false);
	});
});

describe('watchWarnings', () => {
	const good = { phone: false, cameraFps: 60, height: 720, brightness: 120, modelMs: 20, handsSeen: true, bothHands: true, runningMs: 60000 };
	const HOLD = QUALITY.holdMs / 1000;

	/** One reading a second; the warning on screen after each. */
	function run(readings: Partial<typeof good>[]) {
		let watch = NO_WARNING;
		return readings.map((r, i) => (watch = watchWarnings(watch, { ...good, ...r }, i * 1000)).shown);
	}
	const times = (n: number, r: Partial<typeof good>) => Array.from({ length: n }, () => r);

	it('stays quiet for a good camera, while readings settle, and for readings not known yet', () => {
		expect(run(times(20, {}))).toEqual(times(20, null));
		expect(run(times(20, { cameraFps: 10, runningMs: QUALITY.settleMs - 1 }))).toEqual(times(20, null));
		expect(run(times(20, { cameraFps: 0, height: 0, brightness: null, modelMs: 0 }))).toEqual(times(20, null));
	});

	it.each([true, false])('says nothing at 23 frames, and drops a warning there (phone: %s)', (phone) => {
		expect(run(times(20, { phone, cameraFps: 23 }))).toEqual(times(20, null));
		const back = run([...times(HOLD + 1, { phone, cameraFps: 15 }), { phone, cameraFps: 22.9 }, { phone, cameraFps: 23 }]);
		expect(back.slice(HOLD)).toEqual(['low_fps', 'low_fps', null]);
	});

	it('speaks only once a problem has lasted', () => {
		expect(run([...times(HOLD, { cameraFps: 12 }), {}, ...times(HOLD, { cameraFps: 12 })]).filter(Boolean)).toEqual([]);
		expect(run(times(HOLD + 1, { cameraFps: 12 })).pop()).toBe('low_fps');
	});

	it('does not blink at the limit: it goes only when the reading is clearly back', () => {
		const edge = Array.from({ length: 20 }, (_, i) => ({ cameraFps: i % 2 ? 19 : 21 }));
		expect(run(edge)).toEqual(times(20, null));
		const shown = run([...times(HOLD + 1, { cameraFps: 12 }), ...edge, { cameraFps: 30 }]);
		expect(shown.slice(HOLD)).toEqual([...times(21, 'low_fps' as any), null]);
	});

	it('keeps to one warning, the first that lasted, until that one is over', () => {
		const dark = times(HOLD + 1, { brightness: 30, bothHands: false });
		const both = times(HOLD + 5, { brightness: 30, bothHands: false, cameraFps: 12 });
		expect(run([...dark, ...both, { cameraFps: 12 }]).slice(HOLD)).toEqual([...times(HOLD + 6, 'dark' as any), 'low_fps']);
	});

	it('gives no advice on a phone picture size, and speaks of light only when it is dark', () => {
		expect(run(times(20, { phone: true, height: 360 }))).toEqual(times(20, null));
		expect(run(times(20, { phone: true, cameraFps: 12 })).pop()).toBe('low_fps');
		expect(run(times(20, { phone: true, cameraFps: 12, brightness: 30, bothHands: false })).pop()).toBe('dark');
	});

	it('calls it dark only while both hands are not seen together', () => {
		const unseen = { brightness: 30, bothHands: false };
		expect(run(times(20, { brightness: 5 }))).toEqual(times(20, null));
		expect(run(times(20, { brightness: QUALITY.minBrightness, bothHands: false }))).toEqual(times(20, null));
		expect(run([...times(HOLD, unseen), {}, ...times(HOLD, unseen)]).filter(Boolean)).toEqual([]);
		expect(run([...times(HOLD + 1, unseen), { brightness: 30 }]).slice(HOLD)).toEqual(['dark', null]);
	});

	it('asks for light before it asks for the hands, also when that was already on screen', () => {
		const away = { handsSeen: false, bothHands: false };
		expect(run(times(20, { ...away, brightness: 30 })).pop()).toBe('dark');
		const later = run([...times(HOLD + 1, away), ...times(HOLD + 1, { ...away, brightness: 30 }), away]);
		expect(later.slice(HOLD)).toEqual([...times(HOLD + 1, 'no_hands' as any), 'dark', 'no_hands']);
	});

	it('asks for the hands only while none was ever seen', () => {
		expect(run(times(20, { handsSeen: false })).pop()).toBe('no_hands');
		expect(run([...times(20, { handsSeen: false }), {}]).pop()).toBe(null);
		expect(run(times(20, { handsSeen: false, runningMs: QUALITY.noHandsMs }))).toEqual(times(20, null));
	});
});

describe('meanLuma', () => {
	it('averages RGBA pixels by luma', () => {
		expect(meanLuma([255, 255, 255, 255, 0, 0, 0, 255])).toBeCloseTo(127.5, 5);
		expect(meanLuma([])).toBeNull();
	});
});

describe('parseCameraTimerManifest', () => {
	it('accepts the manifest build-brain writes', () => {
		expect(parseCameraTimerManifest({ v: 1, brain: 'brain-541a7b2b7911.js', mediapipe: '0.10.35', builtAt: 'x' })).toEqual({
			v: 1,
			brain: 'brain-541a7b2b7911.js',
			mediapipe: '0.10.35',
			scramble: null,
		});
	});

	it('takes the cube check worker only under its own name', () => {
		const scramble = (name: unknown) => parseCameraTimerManifest({ v: 1, brain: 'brain-abc123.js', scramble: name })?.scramble;
		expect(scramble('scramble-541a7b2b7911.js')).toBe('scramble-541a7b2b7911.js');
		for (const bad of ['../scramble-abc123.js', 'https://evil.example/scramble-abc123.js', 'brain-abc123.js', 5]) expect(scramble(bad)).toBeNull();
	});

	it('rejects anything the worker URL could not safely be built from', () => {
		for (const bad of [
			null,
			'x',
			{ v: 2, brain: 'brain-abc123.js' },
			{ v: 1 },
			{ v: 1, brain: '../brain-abc123.js' },
			{ v: 1, brain: 'https://evil.example/brain-abc123.js' },
			{ v: 1, brain: 'brain-abc123.mjs' },
			{ v: 1, brain: 'brain-xyz.js' },
		]) {
			expect(parseCameraTimerManifest(bad)).toBeNull();
		}
	});
});

describe('start guard for the camera', () => {
	const base: StartGuardInput = {
		timerType: 'camera',
		owner: 'camera',
		manualEntry: false,
		modalCount: 0,
		inModal: false,
		matchMode: false,
		startEnabled: true,
		timerDisabled: false,
		disabled: false,
		editScramble: false,
		validCubeType: true,
		visible: true,
		testMode: false,
	};

	it('lets only the camera start the Kamera Timer', () => {
		expect(startBlockReason(base)).toBeNull();
		expect(startBlockReason({ ...base, timerType: 'keyboard' })).toBe('timer_type');
		// The magnet keeps its default owner.
		expect(startBlockReason({ ...base, owner: undefined })).toBe('timer_type');
		expect(startBlockReason({ ...base, timerType: 'magnet', owner: undefined })).toBeNull();
	});

	it('blocks a start behind a modal or while hidden', () => {
		expect(startBlockReason({ ...base, modalCount: 1 })).toBe('modal');
		expect(startBlockReason({ ...base, visible: false })).toBe('hidden');
	});
});
