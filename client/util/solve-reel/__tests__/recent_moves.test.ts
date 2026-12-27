import {keepRecentMoves, recentMoves} from '../recent_moves';

describe('recent_moves', () => {
	it('keeps the last 50 solves and drops the oldest', () => {
		for (let i = 0; i < 51; i++) keepRecentMoves(`s${i}`, `R ${i}`, null);
		expect(recentMoves('s0')).toBeNull();
		expect(recentMoves('s1')).toEqual({turns: 'R 1', gyro: null});
		expect(recentMoves('s50')).toEqual({turns: 'R 50', gyro: null});
	});

	it('keeps nothing of a solve without moves', () => {
		keepRecentMoves('empty', null, 'gyro');
		expect(recentMoves('empty')).toBeNull();
	});
});
