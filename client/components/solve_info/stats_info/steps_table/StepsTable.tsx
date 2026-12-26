import React from 'react';
import { useTranslation } from 'react-i18next';
import { getRecognitionExecution, getSolveStepsWithoutParents } from '../../util/solution';
import { STEP_NAME_MAP } from '../../util/consts';
import { lossMark } from '../../util/loss_text';
import { SolveLoss } from '../../../../../shared/util/solve/time_loss';
import block from '../../../../styles/bem';
import { Solve } from '../../../../../server/schemas/Solve.schema';
import { getTimeString } from '../../../../util/time';
import './StepsTable.scss';

const b = block('solve-info-steps-table');

interface Props {
	solve: Solve;
	/** The steps the card names as lost time: the same ones are marked here. */
	losses: SolveLoss[];
}

export default function StepsTable(props: Props) {
	const { solve, losses } = props;
	const { t } = useTranslation();

	const steps = getSolveStepsWithoutParents(solve);
	const inspectionTime = solve.inspection_time || 0;
	const pickupTime = solve.smart_pick_up_time || 0;
	const putdownTime = solve.smart_put_down_time || 0;

	const split = getRecognitionExecution(solve);
	const totalRec = split?.recognition ?? 0;
	const totalExec = split?.execution ?? 0;

	// Turns and time come from the same rows. For a complete breakdown the engine's
	// boundary-aware HTM makes SUM(step.turn_count) === smart_turn_count, so this is the
	// same number as before. For one whose last phases are missing (a DNF), the whole
	// solve's turns over only the stored steps' time inflated the TPS.
	const totalStepTime = totalRec + totalExec;
	const stepTurns = steps.reduce((sum, step) => sum + (step.turn_count || 0), 0);
	const totalTurns = stepTurns || solve.smart_turn_count || 0;
	const totalTps = totalStepTime > 0 && totalTurns > 0
		? (totalTurns / totalStepTime).toFixed(2)
		: '-';

	// Kümülatif süre
	let cumulative = 0;
	const cumulativeTimes: number[] = [];
	for (const step of steps) {
		cumulative += step.total_time || 0;
		cumulativeTimes.push(cumulative);
	}

	function fmt(val: number | null | undefined, suffix = 's'): string {
		if (val == null || val === 0) return '-';
		return getTimeString(val, 2) + suffix;
	}

	// A table cell's time. The unit is its own span so a phone can drop it: every time column
	// is named as one, and the seven columns need the room (StepsTable.scss).
	function timeCell(val: number | null | undefined): React.ReactNode {
		if (val == null || val === 0) return '-';
		return (
			<>
				{getTimeString(val, 2)}
				<span className={b('unit')}>s</span>
			</>
		);
	}

	return (
		<div className={b()}>
			{pickupTime > 0 && (
				<div className={b('meta-row')}>
					{t('solve_info.pickup_time')}: {fmt(pickupTime)}
				</div>
			)}

			{/* If a language's headers still do not fit a phone, only the table scrolls sideways,
			    never the card around it. */}
			<div className={b('scroll')}>
				<table className={b('table')}>
					<thead>
						<tr>
							<th>{t('solve_info.step')}</th>
							<th>{t('solve_info.recognition')}</th>
							<th>{t('solve_info.execution')}</th>
							<th>{t('solve_info.step_time')}</th>
							<th>{t('solve_info.total_time')}</th>
							<th>{t('solve_info.turns')}</th>
							<th>TPS</th>
						</tr>
					</thead>
					<tbody>
						{steps.map((step, i) => {
							const stepTime = step.total_time || 0;
							const rec = step.recognition_time || 0;
							const exec = Math.max(0, stepTime - rec);
							const loss = losses.find((l) => l.step === step.step_name);
							return (
								<tr key={step.step_name}>
									<td>
										{STEP_NAME_MAP[step.step_name] || step.step_name}
										{loss && <span className={b('lost')}>{lossMark(loss)}</span>}
									</td>
									<td>{timeCell(rec)}</td>
									<td>{timeCell(exec)}</td>
									<td>{timeCell(stepTime)}</td>
									<td className={b('cumulative')}>{timeCell(cumulativeTimes[i])}</td>
									<td>{step.turn_count || '-'}</td>
									<td>{step.tps ? step.tps.toFixed(2) : '-'}</td>
								</tr>
							);
						})}
					</tbody>
					<tfoot>
						<tr className={b('total-row')}>
							<td>{t('solve_info.total')}</td>
							<td>{timeCell(totalRec)}</td>
							<td>{timeCell(totalExec)}</td>
							<td>{timeCell(totalStepTime)}</td>
							<td></td>
							<td>{totalTurns}</td>
							<td>{totalTps}</td>
						</tr>
					</tfoot>
				</table>
			</div>

			{putdownTime > 0 && (
				<div className={b('meta-row')}>
					{t('solve_info.putdown_time')}: {fmt(putdownTime)}
				</div>
			)}
		</div>
	);
}
