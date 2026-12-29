import {stripRun} from '../strip_run';

// The strip of a computer and of an iPhone 15, as the stylesheet sizes them.
const WIDE = {width: 784, tile: 52, gap: 10};
const PHONE = {width: 327, tile: 35, gap: 6};
const run = {span: 1 as const, done: 0, left: 24, over: false, until: null};

function drawn({width, tile, gap}: typeof WIDE, span: number, {start, end, next}: ReturnType<typeof stripRun>, now = 1) {
	const parts = [...Array(end - start + now).fill(span * tile), ...Array(next).fill(tile)];
	return {fits: parts.reduce((a, b) => a + b, 0) + (parts.length - 1) * gap <= width, parts: parts.length};
}

describe('stripRun', () => {
	it('draws nothing before the row is measured', () => {
		expect(stripRun({...run, width: 0, tile: 0, gap: 0, done: 3})).toEqual({start: 3, end: 3, next: 0});
	});

	it('fills the row with numbers at the start', () => {
		expect(stripRun({...run, ...WIDE})).toEqual({start: 0, end: 0, next: 11});
	});

	it('keeps three numbers after the current pair once the row is full', () => {
		expect(stripRun({...run, ...WIDE, done: 15, left: 9})).toEqual({start: 7, end: 15, next: 3});
	});

	it('keeps two numbers after an OLL and its PLL', () => {
		const strip = stripRun({...run, ...PHONE, span: 2, done: 6, left: 18});
		expect(strip).toEqual({start: 4, end: 6, next: 2});
		expect(drawn(PHONE, 2, strip).fits).toBe(true);
	});

	it('gives the room of missing numbers to finished ones at the end', () => {
		expect(stripRun({...run, ...WIDE, done: 24, left: 0})).toEqual({start: 13, end: 24, next: 0});
	});

	it('has numbers without an end', () => {
		expect(stripRun({...run, ...WIDE, done: 300, left: null}).next).toBe(3);
	});

	it('shows finished ones only in the summary and when scrolled back', () => {
		expect(stripRun({...run, ...WIDE, done: 25, left: 0, over: true})).toEqual({start: 13, end: 25, next: 0});
		expect(stripRun({...run, ...WIDE, done: 25, until: 13})).toEqual({start: 1, end: 13, next: 0});
	});

	it('keeps the row full when scrolled back to the first ones', () => {
		expect(stripRun({...run, ...WIDE, done: 25, until: 2})).toEqual({start: 0, end: 12, next: 0});
		expect(stripRun({...run, ...WIDE, done: 9, until: 2})).toEqual({start: 0, end: 9, next: 0});
	});

	it('never draws more than the row holds', () => {
		for (const span of [1, 2] as const) {
			for (const room of [WIDE, PHONE, {width: 300, tile: 35, gap: 6}]) {
				for (let done = 0; done <= 25; done++) {
					expect(drawn(room, span, stripRun({...run, ...room, span, done, left: 25 - done}))).toMatchObject({fits: true});
				}
			}
		}
	});
});
