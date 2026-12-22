import React from 'react';
import {BookmarkSimple} from 'phosphor-react';
import {useTranslation} from 'react-i18next';
import block from '../../../../styles/bem';
import {algToId} from '../../../../util/trainer/algorithm_engine';
import {useTrainerDb} from '../../../../util/hooks/useTrainerDb';
import {getLearnedStatus, setLearnedStatus} from '../../hooks/useAlgorithmData';
import type {LearnedStatus} from '../../types';

const b = block('trainer');

interface Props {
	algorithm: string;
	/** The timer runs: the button keeps its place but is not there to press. */
	hidden: boolean;
}

/**
 * The learning mark of the case on screen, the same one its card has on the selection page.
 * A press goes to the next state: none, learning (orange), learned (green).
 */
export default function LearnedButton({algorithm, hidden}: Props) {
	const {t} = useTranslation();
	useTrainerDb();
	const algId = algToId(algorithm);
	const learned = getLearnedStatus(algId);

	return (
		<button
			type="button"
			className={b('training-add-set', {hidden, learned: learned === 2, learning: learned === 1})}
			title={t('trainer.card_learned_status')}
			tabIndex={hidden ? -1 : undefined}
			onClick={(e) => {
				e.stopPropagation();
				// Space starts the timer; on a focused button it would press it again.
				e.currentTarget.blur();
				setLearnedStatus(algId, ((learned + 1) % 3) as LearnedStatus);
			}}
		>
			<BookmarkSimple size={14} weight={learned > 0 ? 'fill' : 'bold'} aria-hidden="true" />
			{learned === 2
				? t('trainer.sets.flag_learned')
				: learned === 1
					? t('trainer.sets.flag_learning')
					: t('trainer.sets.flag_none')}
		</button>
	);
}
