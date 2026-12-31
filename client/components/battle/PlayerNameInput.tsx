import React from 'react';
import { useTranslation } from 'react-i18next';
import { useBattle } from './BattleContext';
import { PLAYER_NAME_MAX, displayPlayerName, isDefaultPlayerName, renamePlayer } from './player_names';

/** A player's name, typed in place. The default name is the placeholder, so typing replaces it. */
export default function PlayerNameInput({ player, className }: { player: 1 | 2; className: string }) {
	const { t } = useTranslation();
	const { state, dispatch } = useBattle();
	const { settings } = state;
	const name = player === 1 ? settings.player1Name : settings.player2Name;
	const shown = displayPlayerName(name, t);

	return (
		<input
			className={className}
			type="text"
			value={isDefaultPlayerName(name) ? '' : name}
			placeholder={shown}
			aria-label={t(`battle.player_${player}`)}
			maxLength={PLAYER_NAME_MAX}
			size={Math.max(shown.length, 6) + 2}
			autoComplete="off"
			spellCheck={false}
			enterKeyHint="done"
			onChange={(e) => dispatch({ type: 'UPDATE_SETTINGS', settings: renamePlayer(settings, player, e.target.value) })}
			onKeyDown={(e) => {
				// Out of the field, so the player's key starts the timer again
				if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
			}}
			// The half under it starts the timer on a press
			onTouchStart={(e) => e.stopPropagation()}
			onTouchEnd={(e) => e.stopPropagation()}
			onMouseDown={(e) => e.stopPropagation()}
			onMouseUp={(e) => e.stopPropagation()}
		/>
	);
}
