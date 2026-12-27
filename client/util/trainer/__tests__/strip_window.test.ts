import {stripWindow} from '../strip_window';

describe('stripWindow', () => {
	it('draws every place when they fit', () => {
		expect(stripWindow(8, 5, 12)).toEqual({start: 0, end: 8, more: 0});
		expect(stripWindow(1, 0, 3)).toEqual({start: 0, end: 1, more: 0});
	});

	it('keeps the current case in sight and counts every place once, at any width', () => {
		const wrong: string[] = [];
		for (const length of [2, 8, 21, 57]) {
			for (let fits = 2; fits <= 20; fits++) {
				for (let index = 0; index < length; index++) {
					const {start, end, more} = stripWindow(length, index, fits);
					const drawn = end - start + (more ? 1 : 0);
					if (index < start || index >= end || end + more !== length || drawn > fits) wrong.push(`${length}/${fits}/${index}`);
				}
			}
		}
		expect(wrong).toEqual([]);
	});

	it('shows five before the current case in the middle of a long round', () => {
		expect(stripWindow(57, 20, 14)).toEqual({start: 15, end: 21, more: 36});
	});
});
