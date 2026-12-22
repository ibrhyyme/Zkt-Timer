import 'reflect-metadata';
import {cleanLearnedEntries} from '../trainer_learned';

const NOW = 10_000;
const mark = (alg_id: string, status: number, changed_at: number) => ({alg_id, status, changed_at});

describe('cleanLearnedEntries', () => {
	it('drops unknown statuses and unusable keys', () => {
		expect(cleanLearnedEntries([mark('A', 3, 1), mark('', 1, 1), mark('x'.repeat(501), 1, 1)], NOW)).toEqual([]);
	});

	it('keeps one row per algorithm, the later change', () => {
		expect(cleanLearnedEntries([mark('A', 2, 5), mark('A', 1, 3)], NOW)).toEqual([mark('A', 2, 5)]);
	});

	it('pulls a clock running ahead back to now', () => {
		expect(cleanLearnedEntries([mark('A', 1, NOW + 5000)], NOW)).toEqual([mark('A', 1, NOW)]);
	});
});
