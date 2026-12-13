import React from 'react';
import './UserSummary.scss';
import block from '../../../../styles/bem';
import {UserAccountSolvesSummary, UserAccountSummary} from '../../../../../server/schemas/UserAccount.schema';
import {getCubeTypeBucketLabel, getCubeTypeInfoById} from '../../../../util/cubes/util';
import {getTimeString} from '../../../../util/time';
import {useTranslation} from 'react-i18next';

const b = block('manage-user-summary');

interface Props {
	summary: UserAccountSummary;
}

export default function UserSummary(props: Props) {
	const {summary} = props;
	const {t} = useTranslation('translation', {keyPrefix: 'admin_users.manage_user'});

	if (!summary) {
		return <div className={b()}>{t('no_data')}</div>;
	}

	function getPill(title: string, value: string) {
		return (
			<div className={b('pill')}>
				<span className={b('pill-title')}>{title}</span>
				<span className={b('pill-value')}>{value}</span>
			</div>
		);
	}

	// One row per puzzle, most solves first: read top to bottom like a stats table.
	function getSolvesTable(cubeTypes: UserAccountSolvesSummary[]) {
		if (!cubeTypes || !cubeTypes.length) {
			return <span className={b('empty')}>{t('no_data')}</span>;
		}

		const rows = [...cubeTypes].sort((a, c) => c.count - a.count);

		return (
			<div className={b('table-wrap')}>
				<table className={b('table')}>
					<thead>
						<tr>
							<th />
							<th>{t('solves_count')}</th>
							<th>{t('average')}</th>
							<th>{t('min_time')}</th>
							<th>{t('max_time')}</th>
							<th>{t('total_time')}</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((ct, idx) => {
							const cubeType = getCubeTypeInfoById(ct.cube_type);
							const label =
								getCubeTypeBucketLabel(ct.cube_type, ct.scramble_subset) ||
								cubeType?.name ||
								ct.cube_type ||
								t('no_data');
							return (
								<tr key={`${ct.cube_type || 'unknown'}::${ct.scramble_subset || ''}::${idx}`}>
									<th scope="row">{label}</th>
									<td>{ct.count.toLocaleString()}</td>
									<td>{getTimeString(ct.average, 2)}</td>
									<td>{getTimeString(ct.min_time, 2)}</td>
									<td>{getTimeString(ct.max_time, 2)}</td>
									<td>{getTimeString(ct.sum, 2)}</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>
		);
	}

	return (
		<div className={b()}>
			<div className={b('section')}>
				<h3>{t('overview')}</h3>
				<div className={b('pills')}>
					{getPill(t('solves_count'), summary.solves.toLocaleString())}
					{getPill(t('bans_count'), summary.bans.toLocaleString())}
					{getPill(t('reports_received'), summary.reports_for.toLocaleString())}
					{getPill(t('reports_created'), summary.reports_created.toLocaleString())}
				</div>
			</div>
			<div className={b('section')}>
				<h3>{t('timer_solves')}</h3>
				{getSolvesTable(summary.timer_solves)}
			</div>
		</div>
	);
}
