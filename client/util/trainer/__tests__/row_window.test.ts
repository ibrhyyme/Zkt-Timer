import {rowTops, rowWindow} from '../row_window';

const tops = rowTops([34, 48, 48, 34, 48]);

it('adds the heights up', () => {
	expect(tops).toEqual([0, 34, 82, 130, 164, 212]);
});

it('finds the rows of the view', () => {
	expect(rowWindow(tops, 0, 34, 0)).toEqual([0, 2]);
	expect(rowWindow(tops, 81, 40, 0)).toEqual([1, 3]);
	expect(rowWindow(tops, 100, 40, 1)).toEqual([1, 5]);
});

it('stays inside the table when the view is above or below it', () => {
	expect(rowWindow(tops, -500, 100, 0)).toEqual([0, 1]);
	expect(rowWindow(tops, 900, 100, 0)).toEqual([4, 5]);
	expect(rowWindow(rowTops([]), 0, 100, 3)).toEqual([0, 0]);
});

it('draws a screenful of 3,397 rows', () => {
	const long = rowTops(Array(3397).fill(48));
	const [start, end] = rowWindow(long, 80000, 800, 12);
	expect(end - start).toBeLessThanOrEqual(43);
	expect(long[start]).toBeLessThan(80000);
	expect(long[end]).toBeGreaterThan(80800);
});
