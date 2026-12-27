/**
 * Which rows of a very long table are drawn. The heights are fixed, so the place of every row is
 * known without drawing it: 1LLL's 3,397 cases keep their scrollbar with a screenful of rows.
 */

/** Tops of the rows, and the whole height at the end. */
export function rowTops(heights: number[]): number[] {
	const tops = [0];
	for (const height of heights) tops.push(tops[tops.length - 1] + height);
	return tops;
}

/** Index of the row at `y`. */
function rowAt(tops: number[], y: number): number {
	let low = 0;
	let high = tops.length - 2;
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (tops[middle] <= y) low = middle;
		else high = middle - 1;
	}
	return Math.max(0, low);
}

/** Rows [start, end) for a view of `height` px that starts `top` px into the table, `extra` more on each side. */
export function rowWindow(tops: number[], top: number, height: number, extra: number): [number, number] {
	const count = tops.length - 1;
	return [
		Math.max(0, rowAt(tops, top) - extra),
		Math.min(count, rowAt(tops, top + height) + 1 + extra),
	];
}
