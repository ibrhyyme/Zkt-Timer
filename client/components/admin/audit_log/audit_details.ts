// Turns an audit row's details JSON into flat rows the table (and the user page) can show:
// a plain value, or a change from one value to another.

export type DetailValue = string | number | boolean | null;

export interface DetailRow {
	key: string;
	value?: DetailValue;
	from?: DetailValue;
	to?: DetailValue;
}

function isChange(v: unknown): v is {from: unknown; to: unknown} {
	return !!v && typeof v === 'object' && !Array.isArray(v) && 'from' in v && 'to' in v && Object.keys(v).length === 2;
}

/** A nested value as one short string: a feature access rule reads "ALLOWLIST (3)". */
export function flatValue(v: unknown): DetailValue {
	if (v === null || v === undefined) return null;
	if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
	if (Array.isArray(v)) return String(v.length);
	if (typeof v === 'object' && 'mode' in (v as any)) {
		const users = Array.isArray((v as any).users) ? (v as any).users.length : 0;
		return users ? `${(v as any).mode} (${users})` : String((v as any).mode);
	}
	return JSON.stringify(v);
}

export function parseAuditDetails(json: string | null | undefined): DetailRow[] {
	if (!json) return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch {
		return [];
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];

	// A whole-row change (feature access): {from, to}.
	if (isChange(parsed)) return [{key: 'change', from: flatValue(parsed.from), to: flatValue(parsed.to)}];

	return Object.entries(parsed as Record<string, unknown>).map(([key, v]) =>
		isChange(v) ? {key, from: flatValue(v.from), to: flatValue(v.to)} : {key, value: flatValue(v)}
	);
}
