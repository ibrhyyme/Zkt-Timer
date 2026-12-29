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
	/** The timer runs. */
	disabled?: boolean;
	/** The mark alone, in a list of cases. */
	bare?: boolean;
}

/**
 * The learning mark of the case on screen, the same one its card has on the selection page.
 * A press goes to the next state: none, learning (orange), learned (green).
 */
export default function LearnedButton({algorithm, disabled, bare}: Props) {
	const {t} = useTranslation();
	useTrainerDb();
	const algId = algToId(algorithm);
	const learned = getLearnedStatus(algId);
	const status =
		learned === 2
			? t('trainer.sets.flag_learned')
			: learned === 1
				? t('trainer.sets.flag_learning')
				: t('trainer.sets.flag_none');

	return (
		<button
			type="button"
			className={b('study-btn', {small: true, bare, learned: learned === 2, learning: learned === 1})}
			title={bare ? status : t('trainer.card_learned_status')}
			aria-label={bare ? status : undefined}
			disabled={disabled}
			onClick={(e) => {
				e.stopPropagation();
				// Space starts the timer; on a focused button it would press it again.
				e.currentTarget.blur();
				setLearnedStatus(algId, ((learned + 1) % 3) as LearnedStatus);
			}}
		>
			<BookmarkSimple size={bare ? 18 : 15} weight={learned > 0 ? 'fill' : 'bold'} aria-hidden="true" />
			{bare ? null : status}
		</button>
	);
}
