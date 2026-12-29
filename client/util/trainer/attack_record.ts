/**
 * The best Attack times of an account on this device, by category. Only an attempt without a passed case
 * counts. Kept as the trainer's other times are: not synced, one record per account (or signed out).
 */
import type {AttackResult} from './drills/attack_round';

const KEY_PREFIX = 'trainer_attack:';

type RecordStore = Pick<Storage, 'getItem' | 'setItem'>;

/** Category to milliseconds. */
export type AttackRecords = Readonly<Record<string, number>>;

const keyOf = (userId: string | null | undefined) => KEY_PREFIX + (userId || '_anon');

export function readAttackRecords(store: RecordStore, userId: string | null | undefined): AttackRecords {
	try {
		const saved: unknown = JSON.parse(store.getItem(keyOf(userId)) || '{}');
		if (!saved || typeof saved !== 'object') return {};
		return Object.fromEntries(Object.entries(saved).filter(([, ms]) => typeof ms === 'number' && ms > 0));
	} catch {
		// Storage off or unreadable: no record yet.
		return {};
	}
}

export function isAttackRecord({ms, passed}: AttackResult, best: number | null): boolean {
	return ms !== null && passed.length === 0 && (best === null || ms < best);
}

/** Keeps the time of an attempt if it is a record. */
export function keepAttack(
	store: RecordStore,
	userId: string | null | undefined,
	category: string,
	result: AttackResult
): void {
	const records = readAttackRecords(store, userId);
	if (!isAttackRecord(result, records[category] ?? null)) return;
	try {
		store.setItem(keyOf(userId), JSON.stringify({...records, [category]: result.ms}));
	} catch {
		// Storage off or full: the record is not kept.
	}
}
