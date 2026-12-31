import { displayPlayerName, renamePlayer } from '../player_names';

const defaults = { player1Name: 'battle.player_1', player2Name: 'battle.player_2' };

describe('player names', () => {
	it('takes what a player typed and leaves the other name alone', () => {
		expect(renamePlayer(defaults, 1, 'Mert')).toEqual({ player1Name: 'Mert', player2Name: 'battle.player_2' });
		expect(renamePlayer({ ...defaults, player1Name: 'Mert' }, 2, 'ABT')).toEqual({ player1Name: 'Mert', player2Name: 'ABT' });
	});

	it('goes back to the default when emptied', () => {
		expect(renamePlayer({ player1Name: 'Mert', player2Name: 'ABT' }, 1, '  ').player1Name).toBe('battle.player_1');
	});

	it('never gives both sides the same default after the sides were switched', () => {
		const switched = { player1Name: 'ABT', player2Name: 'battle.player_1' };
		expect(renamePlayer(switched, 1, '')).toEqual({ player1Name: 'battle.player_2', player2Name: 'battle.player_1' });
	});

	it('shows a default in the interface language and a typed name as it is', () => {
		const t = (key: string) => (key === 'battle.player_1' ? 'Oyuncu 1' : key);
		expect(displayPlayerName('battle.player_1', t)).toBe('Oyuncu 1');
		expect(displayPlayerName('İbrahim', t)).toBe('İbrahim');
	});
});
