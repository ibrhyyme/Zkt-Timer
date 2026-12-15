import {readFileSync} from 'fs';
import {join} from 'path';
import {generateSq1Pattern} from '../sq1_pattern';

// The device simulator must give the same picture as the one the pattern file was built with
// (scripts/generate-puzzle-patterns.mjs), or a case would change look once it leaves the file.
describe('generateSq1Pattern', () => {
	const file = JSON.parse(readFileSync(join(__dirname, '../../../../public/trainer/puzzle-patterns.json'), 'utf8'));
	const entries = Object.entries(file.sq1).filter(([key]) => key !== '_mirror') as [string, {t: number[]; b: number[]}][];

	it('matches every Square-1 pattern in puzzle-patterns.json', () => {
		expect(entries.length).toBeGreaterThan(500);
		const mismatches = entries.filter(([key, pattern]) => {
			const algorithm = key.slice(key.indexOf('::') + 2);
			return JSON.stringify(generateSq1Pattern(algorithm)) !== JSON.stringify(pattern);
		});
		expect(mismatches.map(([key]) => key)).toEqual([]);
	});

	it('reads parenthesised and unspaced notation like the spaced form', () => {
		const spaced = generateSq1Pattern('/ -3,0 / 0,3 / 0,-3 / 0,3 / 2,0 / 0,2 / -2,0 / 4,0 / 0,-2 / 0,2 / -1,4 / 0,-3 / 0,3');
		expect(generateSq1Pattern('(0,-1)/(3,-3)/')).toEqual(generateSq1Pattern('0,-1 / 3,-3 /'));
		expect(spaced.t).toHaveLength(8);
		expect(spaced.t.concat(spaced.b).sort((a, b) => a - b)).toEqual([...Array(16).keys()]);
	});
});
