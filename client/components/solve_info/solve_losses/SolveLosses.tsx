import React from 'react';
import { useTranslation } from 'react-i18next';
import block from '../../../styles/bem';
import { SolveLoss } from '../../../../shared/util/solve/time_loss';
import { lossAmount, lossReason, lossStepName } from '../util/loss_text';
import './SolveLosses.scss';

const b = block('solve-losses');

interface Props {
	losses: SolveLoss[];
	/** The viewer's own solve. */
	own: boolean;
}

/** The steps this solve lost time in and why, the largest first. Nothing at all without one. */
export default function SolveLosses({ losses, own }: Props) {
	const { t } = useTranslation();
	if (!losses.length) return null;

	return (
		<section className={b()} aria-label={t('solve_info.loss.title')}>
			<div className={b('title')}>{t('solve_info.loss.title')}</div>
			{losses.map((loss) => (
				<div key={loss.step} className={b('row')}>
					<span className={b('step')}>{lossStepName(loss)}</span>
					<span className={b('amount')}>{lossAmount(loss, t)}</span>
					<span className={b('reason')}>{lossReason(loss, own, t)}</span>
				</div>
			))}
		</section>
	);
}
