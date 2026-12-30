import { keepsScreen, soloSolver, streamerView, streamerWidthEm } from '../battle_streamer';

describe('streamerView', () => {
	it('shows the score while the player scrambles and once the cube is ready', () => {
		expect(streamerView({ status: 'RESTING', solved: false, holdOver: false })).toBe('score');
		expect(streamerView({ status: 'PRIMING', solved: false, holdOver: false })).toBe('score');
	});

	it('shows the time from the first turn', () => {
		expect(streamerView({ status: 'TIMING', solved: false, holdOver: false })).toBe('time');
		// The next round's first turn, before the new round replaces the finished one
		expect(streamerView({ status: 'TIMING', solved: true, holdOver: true })).toBe('time');
	});

	it('keeps a finished time until the hold is over, then goes back to the score', () => {
		expect(streamerView({ status: 'DONE', solved: true, holdOver: false })).toBe('time');
		expect(streamerView({ status: 'RESTING', solved: true, holdOver: false })).toBe('time');
		expect(streamerView({ status: 'RESTING', solved: true, holdOver: true })).toBe('score');
	});

	it('goes back to the score early when the next scramble is done', () => {
		expect(streamerView({ status: 'PRIMING', solved: true, holdOver: false })).toBe('score');
	});
});

describe('soloSolver', () => {
	it('gives the screen to the one player solving', () => {
		expect(soloSolver({ 1: true, 2: false }, false)).toBe(1);
		expect(soloSolver({ 1: false, 2: true }, false)).toBe(2);
	});

	it('stays split while nobody or both are solving', () => {
		expect(soloSolver({ 1: false, 2: false }, false)).toBeNull();
		expect(soloSolver({ 1: true, 2: true }, false)).toBeNull();
	});

	it('stays split for the one left over after solving together', () => {
		expect(soloSolver({ 1: false, 2: true }, true)).toBeNull();
	});
});

describe('keepsScreen', () => {
	const base = { cover: 1 as const, solver: null, solved: true };

	it('keeps the screen while its player solves alone and after they finish', () => {
		expect(keepsScreen({ cover: 1, solver: 1, solved: false, status: { 1: 'TIMING', 2: 'RESTING' } })).toBe(true);
		expect(keepsScreen({ ...base, status: { 1: 'DONE', 2: 'RESTING' } })).toBe(true);
		// The other one had scrambled already and sits ready
		expect(keepsScreen({ ...base, status: { 1: 'DONE', 2: 'PRIMING' } })).toBe(true);
	});

	it('lets go when the other player starts', () => {
		expect(keepsScreen({ ...base, solver: 2, status: { 1: 'DONE', 2: 'TIMING' } })).toBe(false);
		expect(keepsScreen({ ...base, solved: false, status: { 1: 'TIMING', 2: 'TIMING' } })).toBe(false);
	});

	it('lets go when the cube dropped or the player is ready again', () => {
		expect(keepsScreen({ ...base, solved: false, status: { 1: 'RESTING', 2: 'RESTING' } })).toBe(false);
		expect(keepsScreen({ ...base, status: { 1: 'PRIMING', 2: 'RESTING' } })).toBe(false);
	});

	it('is nobody\'s before anyone took it', () => {
		expect(keepsScreen({ ...base, cover: null, status: { 1: 'DONE', 2: 'DONE' } })).toBe(false);
	});
});

describe('streamerWidthEm', () => {
	it('keeps one size for scores up to 99', () => {
		expect(streamerWidthEm('3')).toBe(streamerWidthEm('12'));
	});

	it('asks for more room past a minute', () => {
		expect(streamerWidthEm('1:02.34')).toBeGreaterThan(streamerWidthEm('12.34'));
	});
});
