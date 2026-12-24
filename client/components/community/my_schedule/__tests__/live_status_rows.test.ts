import {buildLiveStatusRows, countingChanceEntries, liveBest, averageRange, droppedAttempts, enteredCompetitors} from '../wca_live/live-status-rows';

const att = (...v: number[]) => v.map((result) => ({result}));
const opts = {numAttempts: 5, sortBy: 'average', eventId: '444'};

describe('buildLiveStatusRows', () => {
	it('ranks full averages first, then by best, nothing-yet last', () => {
		const rows = buildLiveStatusRows(
			[
				{personLiveId: 'a', personName: 'Partial', done: 2, expected: 5, attempts: att(3000, 2900)},
				{personLiveId: 'b', personName: 'Full', done: 5, expected: 5, attempts: att(4000, 4100, 4200, 4300, 4400)},
				{personLiveId: 'c', personName: 'Empty', done: 0, expected: 5, attempts: []},
				{personLiveId: 'd', personName: 'Gelmedi', done: 0, expected: 5, noShow: true, attempts: []},
			],
			[],
			opts
		);
		expect(rows.map((r) => [r.personName, r.ranking, r.average, r.best])).toEqual([
			['Full', 1, 4200, 4000],
			['Partial', 2, null, 2900],
			['Empty', null, null, null],
			['Gelmedi', null, null, null],
		]);
		expect(rows.find((r) => r.personName === 'Gelmedi')!.tag).toBe('noShow');
	});

	it('takes the desk numbers for an official row and adds desk rows without a card', () => {
		const official = [
			{personLiveId: 'o', personName: 'Desk card', best: 1525, average: 2012, attempts: att(1525, 1625, 1725, -1, 2685)},
			{personLiveId: 'p', personName: 'Desk only', best: 4512, average: 0, attempts: att(4512, 4703)},
			{personLiveId: 'q', personName: 'Not yet', best: 0, average: 0, attempts: []},
		];
		const rows = buildLiveStatusRows(
			[{personLiveId: 'o', personName: 'Desk card', official: true, done: 5, expected: 5, attempts: att(1525)}],
			official,
			opts
		);
		expect(rows.map((r) => [r.personName, r.ranking, r.tag, r.average, r.best, `${r.done}/${r.expected}`])).toEqual([
			['Desk card', 1, 'official', 2012, 1525, '5/5'],
			['Desk only', 2, 'official', null, 4512, '2/5'],
		]);
	});

	it('counts a desk row that missed the cutoff as done after the cutoff attempts', () => {
		const cutoff = {attempts: 2, result: 7000};
		const official = [
			{personLiveId: 'm', personName: 'Missed', best: 7500, average: 0, attempts: att(7500, -1)},
			{personLiveId: 'k', personName: 'Made', best: 6500, average: 0, attempts: att(7500, 6500)},
		];
		const rows = buildLiveStatusRows([], official, {...opts, cutoff});
		expect(rows.map((r) => [r.personName, `${r.done}/${r.expected}`])).toEqual([
			['Made', '2/5'],
			['Missed', '2/2'],
		]);
	});

	it('keeps an accepted Gelmedi as Gelmedi', () => {
		const rows = buildLiveStatusRows(
			[{personLiveId: 'n', personName: 'No show', official: true, noShow: true, attempts: []}],
			[{personLiveId: 'n', personName: 'No show', best: -1, average: -1, attempts: att(-2, -2, -2, -2, -2)}],
			opts
		);
		expect(rows[0].tag).toBe('noShow');
	});

	it('shares a rank on a tie and puts an all-DNF row after the successes', () => {
		const rows = buildLiveStatusRows(
			[
				{personLiveId: 'a', personName: 'A', attempts: att(3000)},
				{personLiveId: 'b', personName: 'B', attempts: att(3000)},
				{personLiveId: 'c', personName: 'C', attempts: att(-1)},
				{personLiveId: 'd', personName: 'D', attempts: att(3100)},
			],
			[],
			opts
		);
		expect(rows.map((r) => [r.personName, r.ranking])).toEqual([
			['A', 1],
			['B', 1],
			['D', 3],
			['C', 4],
		]);
	});

	it('ranks by best only on a best-of round and gives no average', () => {
		const rows = buildLiveStatusRows(
			[
				{personLiveId: 'a', personName: 'A', attempts: att(5000, 5100, 5200)},
				{personLiveId: 'b', personName: 'B', attempts: att(4000)},
			],
			[],
			{numAttempts: 3, sortBy: 'best', eventId: '333bf'}
		);
		expect(rows.map((r) => [r.personName, r.ranking, r.average])).toEqual([
			['B', 1, null],
			['A', 2, null],
		]);
	});

	it('averages a mean of 3 once all three are visible', () => {
		const rows = buildLiveStatusRows(
			[{personLiveId: 'a', personName: 'A', attempts: att(6000, 6300, 6600)}],
			[],
			{numAttempts: 3, sortBy: 'average', eventId: '666'}
		);
		expect(rows[0].average).toBe(6300);
	});
});

describe('buildLiveStatusRows identity', () => {
	it('keeps two people with one name apart by their competitor number', () => {
		const name = 'Ali Yılmaz';
		const rows = buildLiveStatusRows(
			[
				{personLiveId: '9f2c1ab04d7e6633', personRegistrantId: 4, personName: name, attempts: att(1000)},
				// The card came without the number (an open page's older push): the desk row knows it.
				{personLiveId: '11aa22bb33cc44dd', personName: 'Veli', attempts: att(1100)},
				{personLiveId: '55ee66ff77aa88bb', personRegistrantId: null, personName: 'Can', attempts: att(1200)},
			],
			[
				{personLiveId: 'c0ffee0011223344', personRegistrantId: 7, personName: name, attempts: att(900)},
				{personLiveId: '11aa22bb33cc44dd', personRegistrantId: 9, personName: 'Veli', attempts: att(1100)},
			],
			opts
		);
		expect(rows.map((r) => [r.personName, r.personRegistrantId])).toEqual([
			[name, 7],
			[name, 4],
			['Veli', 9],
			['Can', null],
		]);
	});
});

describe('buildLiveStatusRows after a format change', () => {
	it('ranks and shows only the attempts the format counts', () => {
		const rows = buildLiveStatusRows(
			[
				{personLiveId: 'a', personName: 'Long', attempts: att(1300, 1300, 1300, 500, 600)},
				{personLiveId: 'b', personName: 'B', attempts: att(1000, 1100, 1200)},
			],
			[],
			{numAttempts: 3, sortBy: 'best', eventId: '333bf'}
		);
		expect(rows.map((r) => [r.personName, r.best, r.attempts.length])).toEqual([
			['B', 1000, 3],
			['Long', 1300, 3],
		]);
	});
});

describe('buildLiveStatusRows advancement colours', () => {
	const colour = (r: {advancing: boolean; advancingQuestionable: boolean}) =>
		r.advancing ? (r.advancingQuestionable ? 'orange' : 'green') : '-';
	const five = (v: number) => att(v, v, v, v, v);

	it('paints the standings like the official table: clinched green, catchable orange', () => {
		// Field of 4, top 2. Three complete, one card with nothing visible yet
		// (a rival who has not gone, counted through the field size).
		const rows = buildLiveStatusRows(
			[
				{personLiveId: 'a', personName: 'A', done: 5, expected: 5, attempts: five(1000)},
				{personLiveId: 'b', personName: 'B', done: 5, expected: 5, attempts: five(1100)},
				{personLiveId: 'c', personName: 'C', done: 5, expected: 5, attempts: five(1200)},
				{personLiveId: 'd', personName: 'D', done: 0, expected: 5, attempts: []},
			],
			[],
			{...opts, advancement: {type: 'RANKING', level: 2}, fieldSize: 4}
		);
		// One rival left can pass one person at most: A is safe, B is not.
		expect(rows.map((r) => [r.personName, colour(r)])).toEqual([
			['A', 'green'],
			['B', 'orange'],
			['C', '-'],
			['D', '-'],
		]);
	});

	it('turns green once nobody can catch up, and a Gelmedi is no rival', () => {
		const rows = buildLiveStatusRows(
			[
				{personLiveId: 'a', personName: 'A', done: 5, expected: 5, attempts: five(1000)},
				{personLiveId: 'b', personName: 'B', done: 5, expected: 5, attempts: five(1100)},
				{personLiveId: 'c', personName: 'C', done: 5, expected: 5, attempts: five(1200)},
				{personLiveId: 'd', personName: 'D', noShow: true, attempts: []},
			],
			[],
			{...opts, advancement: {type: 'RANKING', level: 2}, fieldSize: 4}
		);
		expect(rows.map((r) => [r.personName, colour(r)])).toEqual([
			['A', 'green'],
			['B', 'green'],
			['C', '-'],
			['D', '-'],
		]);
	});

	it('never clinches on attempts the table hides', () => {
		// The group shows only the first 3 attempts (K3): nobody's average is
		// visible, so nobody is green even though all are in.
		const rows = buildLiveStatusRows(
			[
				{personLiveId: 'a', personName: 'A', done: 5, expected: 5, attempts: att(1000, 1000, 1000)},
				{personLiveId: 'b', personName: 'B', done: 5, expected: 5, attempts: att(1100, 1100, 1100)},
				{personLiveId: 'c', personName: 'C', done: 5, expected: 5, attempts: att(1200, 1200, 1200)},
				{personLiveId: 'd', personName: 'D', done: 5, expected: 5, attempts: att(1300, 1300, 1300)},
			],
			[],
			{...opts, advancement: {type: 'RANKING', level: 2}, fieldSize: 4}
		);
		expect(rows.map(colour)).toEqual(['orange', 'orange', '-', '-']);
	});

	it('counts the desk rows and uses their numbers', () => {
		const official = [{personLiveId: 'o', personName: 'Desk', best: 900, average: 900, attempts: five(900)}];
		const rows = buildLiveStatusRows(
			[
				{personLiveId: 'o', personName: 'Desk', official: true, done: 5, expected: 5, attempts: att(900)},
				{personLiveId: 'a', personName: 'A', done: 5, expected: 5, attempts: five(1000)},
				{personLiveId: 'b', personName: 'B', done: 5, expected: 5, attempts: five(1100)},
				{personLiveId: 'c', personName: 'C', done: 5, expected: 5, attempts: five(1200)},
			],
			official,
			{...opts, advancement: {type: 'RANKING', level: 2}, fieldSize: 4}
		);
		expect(rows.map((r) => [r.personName, colour(r)])).toEqual([
			['Desk', 'green'],
			['A', 'green'],
			['B', '-'],
			['C', '-'],
		]);
	});

	it('paints nothing without an advancement condition (a final)', () => {
		const rows = buildLiveStatusRows(
			[{personLiveId: 'a', personName: 'A', done: 5, expected: 5, attempts: five(1000)}],
			[],
			{...opts, advancement: null, fieldSize: 1}
		);
		expect(colour(rows[0])).toBe('-');
	});

	it('handles a best-of round and a percent condition', () => {
		const rows = buildLiveStatusRows(
			[
				{personLiveId: 'a', personName: 'A', attempts: att(3000, 3100, 3200)},
				{personLiveId: 'b', personName: 'B', attempts: att(4000, 4100, 4200)},
				{personLiveId: 'c', personName: 'C', attempts: att(5000, 5100, 5200)},
				{personLiveId: 'd', personName: 'D', attempts: att(6000, 6100, 6200)},
			],
			[],
			{numAttempts: 3, sortBy: 'best', eventId: '333bf', advancement: {type: 'PERCENT', level: 50}, fieldSize: 4}
		);
		expect(rows.map(colour)).toEqual(['green', 'green', '-', '-']);
	});

	it('judges an FMC average by moves times 100', () => {
		const rows = buildLiveStatusRows(
			[
				{personLiveId: 'a', personName: 'A', attempts: att(25, 25, 25)},
				{personLiveId: 'b', personName: 'B', attempts: att(30, 30, 30)},
				{personLiveId: 'c', personName: 'C', attempts: att(31, 31, 31)},
				{personLiveId: 'd', personName: 'D', attempts: att(32, 32, 32)},
			],
			[],
			{numAttempts: 3, sortBy: 'average', eventId: '333fm', advancement: {type: 'ATTEMPT_RESULT', level: 2900}, fieldSize: 4}
		);
		expect(rows.map(colour)).toEqual(['green', '-', '-', '-']);
	});
});

describe('liveBest', () => {
	it('is the fastest success, DNF when all failed, null with nothing', () => {
		expect(liveBest([3000, -1, 2900])).toBe(2900);
		expect(liveBest([-1, -2])).toBe(-1);
		expect(liveBest([])).toBeNull();
	});
});

describe('Çift Şans in the Anlık durum list: one row per competitor, the chance that counts (owner, 2026-11-14)', () => {
	const e = (id: string, chance: number, values: number[], extra = {}) => ({
		personLiveId: id,
		personName: `P ${id}`,
		chance,
		done: values.length,
		expected: 5,
		attempts: att(...values),
		...extra,
	});

	it('keeps the better chance: a complete average first, then the best single', () => {
		const picked = countingChanceEntries(
			[
				e('a', 1, [1300, 1250, 1140, 1390, 1396]),
				e('a', 2, [1210, 1190, 1302, 1244, 1175]),
				e('b', 1, [1352, 1254]),
				e('b', 2, [1500, 1100]),
				e('c', 1, [2000, 2100, 2200, 2300, 2400]),
				e('c', 2, [1000]),
			],
			opts
		);
		expect(picked.map((x) => [x.personLiveId, x.chance])).toEqual([
			['a', 2],
			['b', 2],
			['c', 1],
		]);
	});

	it('a chance with times beats an empty or Gelmedi one; a tie stays on chance 1; a desk row wins', () => {
		const picked = countingChanceEntries(
			[
				e('a', 1, [], {noShow: true}),
				e('a', 2, [3000]),
				e('b', 1, []),
				e('b', 2, []),
				e('c', 1, [900], {official: true}),
				e('c', 2, [800]),
			],
			opts
		);
		expect(picked.map((x) => [x.personLiveId, x.chance])).toEqual([
			['a', 2],
			['b', 1],
			['c', 1],
		]);
	});

	it('ranks the picked rows across groups and keeps the chance on the row', () => {
		const rows = buildLiveStatusRows(
			countingChanceEntries([e('x', 1, [2000]), e('x', 2, [1000]), e('y', 1, [1500])], opts),
			[],
			opts
		);
		expect(rows.map((r) => [r.personName, r.ranking, r.chance])).toEqual([
			['P x', 1, 2],
			['P y', 2, 1],
		]);
	});
});

describe('averageRange: 4/5 shows where the average can still land (owner, 2026-11-15)', () => {
	it('Ao5 after four: last attempt as good as the best, or a DNF', () => {
		// 9.01 9.02 9.24 7.62: a fifth 7.62 leaves 7.62 9.01 9.02 (8.55); a DNF leaves 9.01 9.02 9.24 (9.09).
		expect(averageRange([901, 902, 924, 762], 'AO5', '333')).toEqual({best: 855, worst: 909});
	});
	it('one DNF already: the worst case is DNF', () => {
		expect(averageRange([901, -1, 924, 762], 'AO5', '333')).toEqual({best: 862, worst: -1});
	});
	it('only one attempt short, only trimmed averages', () => {
		expect(averageRange([901, 902, 924], 'AO5', '333')).toBeNull();
		expect(averageRange([901, 902, 924, 762, 799], 'AO5', '333')).toBeNull();
		expect(averageRange([901, 902], 'MO3', '333')).toBeNull();
		expect(averageRange([901, 902, 924, 762], null, '333')).toBeNull();
	});
});

// The brackets on a full trimmed average (owner's pick C, 2026-11-15).
describe('droppedAttempts', () => {
	it('marks the best and the worst of a full Ao5 (Pyraminx final, Bashar)', () => {
		expect([...droppedAttempts([307, 800, 415, 465, 378], 5, true)].sort()).toEqual([0, 1]);
	});

	it('takes a DNF as the worst', () => {
		expect([...droppedAttempts([575, -1, 520, 584, 590], 5, true)].sort()).toEqual([1, 2]);
	});

	it('gives two different attempts when every time is the same', () => {
		expect(droppedAttempts([500, 500, 500, 500, 500], 5, true).size).toBe(2);
	});

	it('works on Ao12', () => {
		const v = [912, 1045, 878, 1133, 990, 1021, 865, 1210, 954, 1002, 1088, 931];
		expect([...droppedAttempts(v, 12, true)].sort((a, b) => a - b)).toEqual([6, 7]);
	});

	it('marks nothing on a card not yet full, a mean or a best-of', () => {
		expect(droppedAttempts([307, 800, 415, 465], 5, true).size).toBe(0);
		expect(droppedAttempts([307, 800, 415], 3, true).size).toBe(0);
		expect(droppedAttempts([307, 800, 415], 3, false).size).toBe(0);
		expect(droppedAttempts([307, 800, 415, 465, 378], 5, false).size).toBe(0);
	});
});

describe('enteredCompetitors', () => {
	it('does not count the ones who only qualified for the round', () => {
		expect(enteredCompetitors([{attempts: att(0, 0, 0, 0, 0)}, {attempts: []}, {}])).toBe(0);
	});

	it('counts a time, a DNF, a DNS and a no-show', () => {
		expect(
			enteredCompetitors([
				{attempts: att(1234, 0, 0, 0, 0)},
				{attempts: att(-1, 0, 0, 0, 0)},
				{attempts: att(-2, 0, 0, 0, 0)},
				{attempts: att(-2, -2, -2, -2, -2)},
				{attempts: att(0, 0, 0, 0, 0)},
			])
		).toBe(4);
	});

	it('counts only the round on screen of a WCA dual pair', () => {
		const rows = [
			{attempts: att(900), chances: [{chance: 1, attempts: att(900)}, {chance: 2, attempts: att(0)}]},
			{attempts: att(800), chances: [{chance: 1, attempts: att(950)}, {chance: 2, attempts: att(800)}]},
		];
		expect(enteredCompetitors(rows, 1)).toBe(2);
		expect(enteredCompetitors(rows, 2)).toBe(1);
		expect(enteredCompetitors(rows)).toBe(2);
	});
});
