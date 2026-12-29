/** The clock of one place over a period: seconds ahead of UTC, from `from` until `to` (ms). */
export interface OffsetSpan {
	from: number;
	to: number;
	offset: number;
}

const FALLBACK_ZONE = 'Europe/Istanbul';
/** Kosovo is a country to the sign-up lookup, but Node lists no zone for it. */
const MISSING_ZONES: Record<string, string[]> = {XK: ['Europe/Belgrade']};
const SAMPLE_MS = 7 * 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

function offsetReader(timeZone: string): (at: number) => number {
	const format = new Intl.DateTimeFormat('en-US', {timeZone, timeZoneName: 'longOffset'});
	return (at) => {
		const name = format.formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? '';
		const m = /^GMT([+-])(\d{2}):(\d{2})/.exec(name);
		return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60) : 0;
	};
}

function spansOf(timeZone: string, from: number, to: number): OffsetSpan[] {
	const offsetAt = offsetReader(timeZone);
	const spans: OffsetSpan[] = [{from, to, offset: offsetAt(from)}];
	for (let before = from; before < to; before += SAMPLE_MS) {
		const after = Math.min(before + SAMPLE_MS, to);
		const offset = offsetAt(after);
		const last = spans[spans.length - 1];
		if (offset === last.offset) continue;
		let low = before;
		let high = after;
		while (high - low > MINUTE_MS) {
			const middle = Math.floor((low + high) / 2 / MINUTE_MS) * MINUTE_MS;
			if (middle <= low) break;
			if (offsetAt(middle) === offset) high = middle;
			else low = middle;
		}
		last.to = high;
		spans.push({from: high, to, offset});
	}
	return spans;
}

/**
 * Every clock kept in a country between two moments, each once: zones that agreed the whole
 * time are one clock. A missing or unknown country gets Istanbul's.
 *
 * Offsets instead of zone names, so a day can be worked out from numbers alone. The names
 * must not be handed to PostgreSQL either: Node says Asia/Calcutta and Europe/Kiev, and the
 * production image (Debian 13) has only the new spellings.
 */
export function countryClocks(country: string | null | undefined, from: number, to: number): OffsetSpan[][] {
	const code = (country ?? '').toUpperCase();
	const zones: string[] = /^[A-Z]{2}$/.test(code)
		? MISSING_ZONES[code] ?? (new Intl.Locale(`und-${code}`) as any).getTimeZones?.() ?? []
		: [];
	const clocks = new Map<string, OffsetSpan[]>();
	for (const zone of zones.length > 0 ? zones : [FALLBACK_ZONE]) {
		const spans = spansOf(zone, from, to);
		clocks.set(JSON.stringify(spans), spans);
	}
	return [...clocks.values()];
}
