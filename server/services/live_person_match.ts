import type {WcaLiveData, WcaLiveRoundResult} from './WcaLiveService';

/** Who a notification row stands for. */
export interface WatchedPerson {
	wcaId?: string | null;
	/** The competition's own number for the person (WCIF registrantId, ZKT registration number). */
	registrantId?: number | null;
	name: string;
}

/**
 * Finds the rows (registered users, followers) a live result belongs to.
 *
 * A name alone decides only when nothing better exists and nobody else at the
 * competition carries it: two people called Ali Yılmaz must never get each
 * other's results. A WCA ID settles a WCA row, the registration number a ZKT
 * one (the federation publishes no WCA ID, and its result rows carry an opaque
 * key that the competitor list maps back to the registration number).
 */
export function matchWatchers<T>(
	rows: T[],
	personOf: (row: T) => WatchedPerson,
	competitors: WcaLiveData['competitors'],
	zkt: boolean
): (result: Pick<WcaLiveRoundResult, 'personWcaId' | 'personLiveId' | 'personName'>) => T[] {
	const byKey = new Map<string, T[]>();

	const keyOf = ({wcaId, registrantId, name}: WatchedPerson): string | null => {
		if (zkt && registrantId != null) {
			const entry = competitors.find((c) => c.liveId === String(registrantId));
			return entry ? `live:${entry.personKey}` : null;
		}
		if (!zkt && wcaId?.trim()) return `wca:${wcaId}`;
		if (!name?.trim()) return null;
		const namesakes = competitors.filter((c) => c.name === name && (zkt || !c.wcaId));
		return namesakes.length > 1 ? null : `name:${name}`;
	};

	for (const row of rows) {
		const key = keyOf(personOf(row));
		if (key) byKey.set(key, [...(byKey.get(key) ?? []), row]);
	}

	return (result) => {
		if (byKey.size === 0) return [];
		const found = [...(byKey.get(`live:${result.personLiveId}`) ?? [])];
		if (result.personWcaId) found.push(...(byKey.get(`wca:${result.personWcaId}`) ?? []));
		// Someone with a WCA ID is not the newcomer a name-only row stands for.
		if (zkt || !result.personWcaId) found.push(...(byKey.get(`name:${result.personName}`) ?? []));
		return found;
	};
}
