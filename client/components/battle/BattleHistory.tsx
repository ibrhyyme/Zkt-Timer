import React from 'react';
import ScrambleLines from '../common/scramble_lines/ScrambleLines';
import { useTranslation } from 'react-i18next';
import { useBattle } from './BattleContext';
import { displayPlayerName } from './player_names';
import { getTimeString } from '../../util/time';
import { X, ShareNetwork } from 'phosphor-react';
import block from '../../styles/bem';
import { shareContent } from '../../util/native-plugins';
import { useBackdropClose } from '../../util/hooks/useBackdropClose';

const b = block('battle');

function formatSolveTime(solve?: { time: number; plusTwo: boolean; dnf: boolean }) {
	if (!solve) return '-';
	if (solve.dnf) return 'DNF';
	const time = solve.plusTwo ? solve.time + 2 : solve.time;
	return getTimeString(time) + (solve.plusTwo ? '+' : '');
}

export default function BattleHistory() {
	const { t } = useTranslation();
	const { state, dispatch } = useBattle();
	const { rounds, historyOpen, settings, selectedRound } = state;
	const roundDetailBackdrop = useBackdropClose(() => dispatch({ type: 'DESELECT_ROUND' }));

	if (!historyOpen) return null;

	const selectedRoundData = selectedRound !== null ? rounds[selectedRound] : null;

	const player1Name = displayPlayerName(settings.player1Name, t);
	const player2Name = displayPlayerName(settings.player2Name, t);

	const getWinnerName = (winner?: 1 | 2 | 'tie') => {
		if (winner === 1) return player1Name;
		if (winner === 2) return player2Name;
		return t('battle.tie');
	};

	function shareBattleResult() {
		const p1 = state.player1Score;
		const p2 = state.player2Score;
		const text = `🎮 ${t('battle.share_text', { player1: player1Name, player2: player2Name, score1: p1, score2: p2 })}`;
		shareContent({
			title: 'ZKT Timer Battle',
			text,
			url: 'https://zktimer.app/battle',
		});
	}

	return (
		<div className={b('overlay')}>
			<div className={b('overlay-header')}>
				<h2>{t('battle.history')}</h2>
				<div className={b('overlay-actions')}>
					<button className={b('overlay-action')} onClick={shareBattleResult} aria-label="Share result">
						<ShareNetwork size={22} />
					</button>
					<button className={b('overlay-close')} onClick={() => dispatch({ type: 'TOGGLE_HISTORY' })}>
						<X size={24} />
					</button>
				</div>
			</div>

			{/* Header row */}
			<div className={b('history-header-row')}>
				<div className={b('history-col', { num: true })}>#</div>
				<div className={b('history-col', { time: true })}>{player1Name}</div>
				<div className={b('history-col', { time: true })}>{player2Name}</div>
				<div className={b('history-col', { winner: true })}>{t('battle.winner')}</div>
			</div>

			{/* Rows */}
			{rounds.map((round, i) => {
				const winnerLabel = round.winner === 1 ? 'P1' : round.winner === 2 ? 'P2' : round.winner === 'tie' ? t('battle.tie') : '';

				return (
					<div
						key={i}
						className={b('history-row')}
						onClick={() => dispatch({ type: 'SELECT_ROUND', roundIndex: i })}
					>
						<div className={b('history-col', { num: true })}>{i + 1}</div>
						<div className={`${b('history-col', { time: true })} ${round.winner === 1 ? b('history-winner-text') : ''}`}>
							{formatSolveTime(round.player1Solve)}
						</div>
						<div className={`${b('history-col', { time: true })} ${round.winner === 2 ? b('history-winner-text') : ''}`}>
							{formatSolveTime(round.player2Solve)}
						</div>
						<div className={b('history-col', { winner: true })}>
							{winnerLabel}
						</div>
					</div>
				);
			})}

			{/* Round detail modal */}
			{selectedRoundData && (
				<div
					className={b('round-detail-backdrop')}
					{...roundDetailBackdrop}
				>
					<div className={b('round-detail-card')} onClick={(e) => e.stopPropagation()}>
						<div className={b('round-detail-header')}>
							<h3>{t('battle.round_detail', { number: selectedRound + 1 })}</h3>
							<button
								className={b('overlay-close')}
								onClick={() => dispatch({ type: 'DESELECT_ROUND' })}
							>
								<X size={20} />
							</button>
						</div>

						<div className={b('round-detail-scramble')}>
							<div className={b('round-detail-label')}>{t('battle.scramble_label')}</div>
							<div className={b('round-detail-scramble-text')}>
								<ScrambleLines scramble={selectedRoundData.scramble} />
							</div>
						</div>

						<div className={b('round-detail-players')}>
							<div
								className={b('round-detail-player', {
									winner: selectedRoundData.winner === 1,
									loser: selectedRoundData.winner === 2,
								})}
							>
								<div className={b('round-detail-player-name')}>{player1Name}</div>
								<div className={b('round-detail-player-time')}>
									{formatSolveTime(selectedRoundData.player1Solve)}
								</div>
							</div>
							<div
								className={b('round-detail-player', {
									winner: selectedRoundData.winner === 2,
									loser: selectedRoundData.winner === 1,
								})}
							>
								<div className={b('round-detail-player-name')}>{player2Name}</div>
								<div className={b('round-detail-player-time')}>
									{formatSolveTime(selectedRoundData.player2Solve)}
								</div>
							</div>
						</div>

						{selectedRoundData.winner && (
							<div className={b('round-detail-result')}>
								{selectedRoundData.winner === 'tie'
									? t('battle.tie')
									: t('battle.wins', { name: getWinnerName(selectedRoundData.winner) })}
							</div>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
