// Offline Battle's player names: typed by hand, kept on this device for the next battle.
import type { BattleSettings } from './BattleContext';

/**
 * Default player names are stored as i18n keys rather than text, so they follow the UI
 * language and still travel with the player when SWITCH_SIDES swaps the two names.
 */
export const DEFAULT_PLAYER_NAME_KEYS = { 1: 'battle.player_1', 2: 'battle.player_2' } as const;

export const PLAYER_NAME_MAX = 20;

export type PlayerNames = Pick<BattleSettings, 'player1Name' | 'player2Name'>;

const STORAGE_KEY = 'zkt_battle_names';

export function isDefaultPlayerName(name: string): boolean {
	return name === DEFAULT_PLAYER_NAME_KEYS[1] || name === DEFAULT_PLAYER_NAME_KEYS[2];
}

export function displayPlayerName(name: string, t: (key: string) => string): string {
	return isDefaultPlayerName(name) ? t(name) : name;
}

/** The names after a player typed `text`. An emptied field gets the default the other side doesn't have. */
export function renamePlayer(names: PlayerNames, player: 1 | 2, text: string): PlayerNames {
	const other = player === 1 ? names.player2Name : names.player1Name;
	const own = DEFAULT_PLAYER_NAME_KEYS[player];
	const fallback = other === own ? DEFAULT_PLAYER_NAME_KEYS[player === 1 ? 2 : 1] : own;
	const name = text.trim() ? text.slice(0, PLAYER_NAME_MAX) : fallback;
	return player === 1
		? { player1Name: name, player2Name: other }
		: { player1Name: other, player2Name: name };
}

export function loadPlayerNames(): PlayerNames {
	const defaults = { player1Name: DEFAULT_PLAYER_NAME_KEYS[1], player2Name: DEFAULT_PLAYER_NAME_KEYS[2] };
	try {
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
		if (typeof saved?.player1Name !== 'string' || typeof saved?.player2Name !== 'string') return defaults;
		return { player1Name: saved.player1Name, player2Name: saved.player2Name };
	} catch (e) {
		return defaults;
	}
}

export function savePlayerNames({ player1Name, player2Name }: PlayerNames): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify({ player1Name, player2Name }));
	} catch (e) {
		// Storage blocked: the names last until the page closes
	}
}
