import {layoutMoves, movesByPhase, panelAt, ReelMove} from '../moves_panel';

const at = (text: string, atMs: number): ReelMove => ({text, atMs});
const long = (n: number) => Array.from({length: n}, (_, i) => at("R'", i * 100));
// A monospaced face: every character 0.6 em wide.
const width = (text: string, size: number) => text.length * size * 0.6;
const layout = (phases: ReelMove[][]) => layoutMoves(phases, width, 808, 3, [54, 48, 42, 36], 0.62);

describe('panelAt', () => {
	const phases = [[at('R', 0), at('U', 500)], [], [at('F', 2000), at('D', 2300)]];

	it('shows the first step before the solve starts, none of its moves begun', () => {
		expect(panelAt(phases, -800)).toEqual({phase: 0, begun: 0});
	});

	it('begins a move when its turn starts to move, before the cube reports it', () => {
		expect(panelAt(phases, 409)).toEqual({phase: 0, begun: 1});
		expect(panelAt(phases, 410)).toEqual({phase: 0, begun: 2});
	});

	it('passes over a skipped step and shows the next step while its case is looked at', () => {
		expect(panelAt(phases, 849)).toEqual({phase: 0, begun: 2});
		expect(panelAt(phases, 850)).toEqual({phase: 2, begun: 0});
	});

	it('gives the panel up at once when the next step starts right after', () => {
		const quick = [[at('R', 0)], [at('U', 150)]];
		expect(panelAt(quick, 59)).toEqual({phase: 0, begun: 1});
		expect(panelAt(quick, 60)).toEqual({phase: 1, begun: 1});
	});

	it('keeps the last step up after the stop', () => {
		expect(panelAt(phases, 9000)).toEqual({phase: 2, begun: 2});
	});

	it('has nothing to show without moves', () => {
		expect(panelAt([[], []], 0)).toBeNull();
	});
});

describe('layoutMoves', () => {
	it('keeps the largest size while every step fits in three lines', () => {
		expect(layout([long(5), long(20)]).size).toBe(54);
	});

	it('takes one smaller size for the whole video when a step is longer', () => {
		const l = layout([long(5), long(30)]);
		expect(l.size).toBeLessThan(54);
		expect(Math.max(...l.places[1].map((p) => p.row))).toBeLessThan(3);
	});

	it('never writes past the box, and a very long step runs on to further lines', () => {
		const l = layout([long(120)]);
		expect(l.size).toBe(36);
		for (const p of l.places[0]) expect(p.x + width("R'", l.size)).toBeLessThanOrEqual(808);
		expect(Math.max(...l.places[0].map((p) => p.row))).toBeGreaterThanOrEqual(3);
	});
});

it('gives each phase its own moves, none for a skipped one', () => {
	const token = (move: string, t: number) => ({move, t, raws: [], kind: 'turn'});
	const reading = {stepNames: ['cross', 'f2l_1', 'oll'], byStep: [[token('R', 0)], [], [token('U2', 900)]]} as any;
	expect(movesByPhase(reading, ['cross', 'f2l_1', 'oll', 'pll'])).toEqual([[at('R', 0)], [], [at('U2', 900)], []]);
});
