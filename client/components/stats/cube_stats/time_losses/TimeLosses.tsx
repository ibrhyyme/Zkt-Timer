import React, { useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import block from '../../../../styles/bem';
import { StatsContext } from '../../Stats';
import { useSolveDb } from '../../../../util/hooks/useSolveDb';
import { useMe } from '../../../../util/hooks/useMe';
import { isPro, isProEnabled } from '../../../../lib/pro';
import ProBlurOverlay from '../../../common/pro_blur_overlay/ProBlurOverlay';
import { startLossSummary } from '../../../../db/solves/stats/time_loss';
import { LossSummary } from '../../../../../shared/util/solve/time_loss';
import { getTimeString } from '../../../../util/time';
import { formatInteger } from '../../../../util/locale_format';
import './TimeLosses.scss';

const b = block('time-losses');

/** It reads the whole history of the puzzle: this much of each frame, so the page never waits for it. */
const FRAME_BUDGET_MS = 8;

const seconds = (ms: number) => getTimeString(ms / 1000);

/** Where the chosen solves lost time against the solver's own normal, step by step. */
export default function TimeLosses() {
	const { t, i18n } = useTranslation();
	const me = useMe();
	const { filterOptions, smartLastN } = useContext(StatsContext);
	const solveUpdate = useSolveDb();
	const locked = isProEnabled() && !isPro(me);

	const wanted = JSON.stringify([filterOptions, smartLastN, solveUpdate]);
	const [done, setDone] = useState<{ wanted: string; summary: LossSummary } | null>(null);
	useEffect(() => {
		if (locked) return;
		let work: ReturnType<typeof startLossSummary>;
		let frame = requestAnimationFrame(function step() {
			work ??= startLossSummary(filterOptions, smartLastN);
			const summary = work(FRAME_BUDGET_MS);
			if (summary) setDone({ wanted, summary });
			else frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	}, [wanted, locked]);

	if (locked) {
		return <ProBlurOverlay title={t('stats.losses.title')} description={t('stats.losses.locked')} />;
	}
	if (!done) return <div className={b({ pending: true })} />;
	const { summary } = done;
	if (!summary.measured) return <div className={b('empty')}>{t('stats.losses.too_few')}</div>;

	const solveCount = (count: number) =>
		t('solves_page.solve_count', { count, countText: formatInteger(count, i18n.language) });
	const stepName = (step: string) => t(`stats.splits.phase.${step}`);
	const { steps, undone } = summary;

	const row = (key: string, name: string, detail: string, amount: string) => (
		<div key={key} className={b('row')}>
			<span className={b('name')}>{name}</span>
			<span className={b('amount')}>{amount}</span>
			<span className={b('detail')}>{detail}</span>
		</div>
	);

	return (
		<div className={b({ stale: done.wanted !== wanted })}>
			<div>
				<div className={b('lead')}>
					{steps.length ? t('stats.losses.average', { time: seconds(summary.averageMs) }) : t('stats.losses.none')}
				</div>
				<div className={b('note')}>{`${solveCount(summary.measured)} · ${t('stats.losses.compared')}`}</div>
			</div>

			{steps.length > 0 && (
				<div className={b('group')}>
					<div className={b('head')}>
						<span>{t('solve_info.step')}</span>
						<span>{t('stats.losses.total')}</span>
					</div>
					{steps.map((s) =>
						row(
							s.step,
							stepName(s.step),
							s.cause ? `${solveCount(s.solves)} · ${t(`stats.losses.cause_${s.cause}`)}` : solveCount(s.solves),
							seconds(s.lossMs)
						)
					)}
				</div>
			)}

			{undone.solves > 0 && (
				<div className={b('group', { apart: true })}>
					{row(
						'undone',
						t('stats.losses.undone'),
						`${solveCount(undone.solves)} · ${t('stats.losses.undone_checked', { value: formatInteger(undone.checked, i18n.language) })}`,
						seconds(undone.lossMs)
					)}
					{steps.length > 0 && <div className={b('note')}>{t('stats.losses.undone_note')}</div>}
				</div>
			)}
		</div>
	);
}
