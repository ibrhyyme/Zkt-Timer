const two = (n: number) => String(n).padStart(2, '0');

/** The day folder of a solve, in local time: 2026-12-23. */
export function clipDay(startedAt: number): string {
	const d = new Date(startedAt);
	return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Seconds as the timer writes them (cut, not rounded), with dots only: Windows takes no colon. */
function timeText(seconds: number): string {
	const cs = Math.floor(seconds * 100 + 1e-6);
	const h = Math.floor(cs / 360000);
	const m = Math.floor(cs / 6000) % 60;
	const s = Math.floor(cs / 100) % 60;
	const tail = two(cs % 100);
	if (h) return `${h}.${two(m)}.${two(s)}.${tail}`;
	if (m) return `${m}.${two(s)}.${tail}`;
	return `${s}.${tail}`;
}

/** A clip's file name without its extension: 12.34, 14.34+, DNF (12.34). */
export function clipName(solve: { time: number; raw_time?: number | null; dnf?: boolean | null; plus_two?: boolean | null }): string {
	if (solve.dnf || solve.time < 0) return `DNF (${timeText(solve.raw_time ?? 0)})`;
	return timeText(solve.time) + (solve.plus_two ? '+' : '');
}

/** The n-th file of the same name in a folder: 12.34.mp4, 12.34 (2).mp4. */
export function clipFileName(name: string, n: number): string {
	return `${name}${n > 1 ? ` (${n})` : ''}.mp4`;
}
