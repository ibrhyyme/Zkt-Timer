// Change against the previous period, as the dashboard cards print it. Pure, so the
// edge cases (nothing last time, no change, rounding to zero) are pinned in a test.

export type DeltaDirection = 'up' | 'down' | 'flat';

export interface Delta {
	direction: DeltaDirection;
	/** "+12%", "-3%", "0%", or "+4" when there was nothing to take a percentage of. */
	label: string;
}

export function computeDelta(current: number, previous: number): Delta {
	const diff = current - previous;
	if (diff === 0) return {direction: 'flat', label: '0%'};
	const direction: DeltaDirection = diff > 0 ? 'up' : 'down';
	const sign = diff > 0 ? '+' : '-';
	// From zero a percentage is infinite; the plain difference says more.
	if (previous === 0) return {direction, label: `${sign}${Math.abs(diff)}`};
	const percent = Math.round((Math.abs(diff) / previous) * 100);
	// A change too small to round to 1% still moved; show it as under one.
	if (percent === 0) return {direction, label: `${sign}<1%`};
	return {direction, label: `${sign}${percent}%`};
}

export interface SeriesSummary {
	max: number;
	average: number;
}

/** Peak and mean of a daily series, the running day left out of the mean (it is not over yet). */
export function summarizeSeries(counts: number[]): SeriesSummary {
	if (counts.length === 0) return {max: 0, average: 0};
	const finished = counts.length > 1 ? counts.slice(0, -1) : counts;
	const sum = finished.reduce((a, b) => a + b, 0);
	return {max: Math.max(...counts), average: Math.round(sum / finished.length)};
}
