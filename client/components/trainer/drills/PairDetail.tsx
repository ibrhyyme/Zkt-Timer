/** A finished pair, pressed: its name, times, the library's algorithm and how many moves it took. */
import React from 'react';
import type {ReactElement} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import {caseTitle, splitCaseName} from '../../../util/trainer/case_rows';
import type {F2LPair} from '../../../util/trainer/drills/types';
import {timeText} from './StageTimes';

const b = block('trainer-drill');

type Translate = ReturnType<typeof useTranslation>['t'];

/** "F2L 4", or the slot alone for a pair none of our cases has. */
export const pairLabel = ({case: card, slot}: F2LPair, t: Translate) =>
	card ? splitCaseName(card.name).label : t(`trainer.f2l_slot_${slot}`);

/** "9 moves, you made 10"; nothing when one of the two is not known. */
export function movesText(t: Translate, turns: number | null, caseTurns: number | null): string | null {
	return turns === null || caseTurns === null ? null : t('trainer.drill.moves', {moves: caseTurns, yours: turns});
}

interface Props {
	pair: F2LPair;
	/** The button that opens it. */
	children: ReactElement;
}

export default function PairDetail({pair, children}: Props) {
	const {t} = useTranslation();
	const {case: card, waitMs, solveMs, totalMs, turns, caseTurns} = pair;
	const moves = movesText(t, turns, caseTurns);

	return (
		<Popover.Root>
			<Popover.Trigger asChild>{children}</Popover.Trigger>
			<Popover.Portal>
				<Popover.Content className={b('detail')} align="start" sideOffset={6} collisionPadding={16}>
					<p className={b('detail-head')}>
						<span>{card ? caseTitle(card.name, t) : pairLabel(pair, t)}</span>
						<span className={b('detail-time')}>{timeText(totalMs)}</span>
					</p>
					{waitMs !== null && (
						<p>{t('trainer.drill.pair_split', {wait: timeText(waitMs), execution: timeText(solveMs)})}</p>
					)}
					{card && (
						<>
							<p>{t('trainer.drill.library_algorithm')}</p>
							<code>{card.algorithm}</code>
						</>
					)}
					{moves && <p>{moves}</p>}
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	);
}
