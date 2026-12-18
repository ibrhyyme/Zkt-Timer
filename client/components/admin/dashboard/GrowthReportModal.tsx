import React from 'react';
import GrowthReportPanel, {GrowthMetric} from './GrowthReportPanel';
import TopSolversPanel, {SolverScope} from './TopSolversPanel';

interface Props {
	metric: GrowthMetric;
	initialYear: number | null;
	initialMonth: number | null;
	/** The solves' "who solved" list starts here: today, this week or all time. */
	initialScope?: SolverScope;
}

/** The scope the year and month pickers stand for; one month across years has none. */
function scopeOf(year: number | null, month: number | null): SolverScope | null {
	if (year === null && month === null) return 'all';
	if (year === null) return null;
	if (month === null) return {period: 'year', date: `${year}-01-01`};
	return {period: 'month', date: `${year}-${String(month).padStart(2, '0')}-01`};
}

/**
 * The growth report as it always was, in a modal. For solves the list of who made them
 * follows the pickers; a day of the month's table narrows it to that day.
 */
export default function GrowthReportModal({metric, initialYear, initialMonth, initialScope}: Props) {
	const [scope, setScope] = React.useState<SolverScope | null>(initialScope ?? scopeOf(initialYear, initialMonth));
	const selectedDay = scope && scope !== 'all' && scope.period === 'day' ? scope.date : null;

	return (
		<div className="zt-admin-dashboard__modal">
			<div className="zt-admin-dashboard__modal-body">
				<GrowthReportPanel
					metric={metric}
					initialYear={initialYear}
					initialMonth={initialMonth}
					onSelectionChange={metric === 'solves' ? (y, m) => setScope(scopeOf(y, m)) : undefined}
					onDayClick={metric === 'solves' ? (day) => setScope({period: 'day', date: day}) : undefined}
					selectedDay={selectedDay}
				/>
				{metric === 'solves' && <TopSolversPanel scope={scope} />}
			</div>
		</div>
	);
}
