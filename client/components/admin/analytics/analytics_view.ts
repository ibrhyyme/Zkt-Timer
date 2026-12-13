// Pure helpers for the Analytics page, tested in __tests__/analytics_view.test.ts.

export type FeaturePeriod = 7 | 30;

export interface FeatureRow {
	category: string;
	minutes_7: number;
	members_7: number;
	minutes_30: number;
	members_30: number;
}

/** The selected period's rows with any use, most minutes first. */
export function featureRows(rows: FeatureRow[], period: FeaturePeriod): {category: string; minutes: number; members: number}[] {
	return rows
		.map((r) => ({
			category: r.category,
			minutes: period === 7 ? r.minutes_7 : r.minutes_30,
			members: period === 7 ? r.members_7 : r.members_30,
		}))
		.filter((r) => r.minutes > 0)
		.sort((a, b) => b.minutes - a.minutes || b.members - a.members);
}

export function shareOf(count: number, total: number): number {
	return total > 0 ? count / total : 0;
}

// One hue, light to dark: the theme accent at rising strength. Scaled to the table's
// best rate, since retention rarely passes half and an absolute 0..100% scale left
// 36% and 50% looking alike; every cell prints its number, so nothing is hidden.
// Capped so the cell's text (always the text colour) keeps its contrast.
const SHADE_MIN = 0.06;
const SHADE_MAX = 0.55;

export function retentionShade(rate: number, maxRate: number): string {
	const top = maxRate > 0 ? maxRate : 1;
	const r = Math.min(Math.max(rate / top, 0), 1);
	const alpha = SHADE_MIN + (SHADE_MAX - SHADE_MIN) * r;
	return `rgba(var(--primary-color), ${alpha.toFixed(3)})`;
}
