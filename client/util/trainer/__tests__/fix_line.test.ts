import {FIX_MOVES, goesOwnWay, undoTurns} from '../fix_line';

// cubing.js does not load here: neighbouring turns of one side are put together.
jest.mock('../algorithm_engine', () => ({
	...jest.requireActual('../algorithm_engine'),
	simplifyAlg: (alg: string) => {
		const turns: [string, number][] = [];
		for (const move of alg.split(' ')) {
			const quarters = move.endsWith("'") ? 3 : move.endsWith('2') ? 2 : 1;
			const last = turns[turns.length - 1];
			if (last?.[0] !== move[0]) turns.push([move[0], quarters]);
			else if ((last[1] = (last[1] + quarters) % 4) === 0) turns.pop();
		}
		return turns.map(([side, quarters]) => side + ['', '', '2', "'"][quarters]).join(' ');
	},
}));

const OTHER_WAY = "R U R' U' F' U F R".split(' ');

/** What is said after each turn, as the bad turns grow and shrink. */
const follow = (states: string[][]) => {
	let own = false;
	return states.map((bad) => {
		own = goesOwnWay(own, bad);
		return own ? null : undoTurns(bad).join(' ');
	});
};

describe('the fix line', () => {
	it('says what takes the turns back, the shortest way', () => {
		expect(undoTurns([])).toEqual([]);
		expect(undoTurns(['R', 'U'])).toEqual(["U'", "R'"]);
		expect(undoTurns(['U', 'U', 'R'])).toEqual(["R'", 'U2']);
	});

	it('a slice of the algorithm is taken back as one, two sides of another one side by side', () => {
		const h = "M2 U' M2 U2 M2 U' M2".split(' ');
		expect(undoTurns(['U', 'R', "L'"], h)).toEqual(["M'", "U'"]);
		expect(undoTurns(['U', "L'", 'R', 'R', "L'"], h)).toEqual(['M2', "U'"]);
		expect(undoTurns(['R', "L'"], "R U R' U'".split(' '))).toEqual(['L', "R'"]);
	});

	it('stays for a mistake, also one of six turns', () => {
		const six = OTHER_WAY.slice(0, FIX_MOVES);
		expect(follow([['R'], six, []])).toEqual(["R'", undoTurns(six).join(' '), '']);
	});

	it('is gone from the seventh turn on, also when some are taken back', () => {
		const states = [OTHER_WAY.slice(0, 6), OTHER_WAY.slice(0, 7), OTHER_WAY, OTHER_WAY.slice(0, 3)];
		expect(follow(states).slice(1)).toEqual([null, null, null]);
	});

	it('a wrong turn and a slice that was not taken back yet is still a mistake', () => {
		const h = "M2 U' M2 U2 M2 U' M2".split(' ');
		const slices = (count: number) => ['F', ...Array.from({length: count}, () => ['R', "L'"]).flat()];
		for (const count of [1, 2, 3, 4]) expect(goesOwnWay(false, slices(count), h)).toBe(false);
		// Another way to solve it, half of a U2 and one M further on.
		expect(goesOwnWay(false, ['U', 'R', "L'", 'R', "L'", 'U', 'R', "L'"], h)).toBe(true);
	});

	it('counts the turns to take back, not the turns made', () => {
		expect(follow([['U', 'U', 'U', 'U', 'U', 'U', 'R', 'R']])).toEqual(['R2 U2']);
	});

	it('comes back once the algorithm is followed again', () => {
		expect(follow([OTHER_WAY, [], ['F']])).toEqual([null, '', "F'"]);
	});
});
