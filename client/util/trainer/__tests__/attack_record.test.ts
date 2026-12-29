import {isAttackRecord, keepAttack, readAttackRecords} from '../attack_record';
import type {AttackResult} from '../drills/attack_round';

const storage = (full = false) => {
	const map = new Map<string, string>();
	return {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => {
			if (full) throw new Error('QuotaExceededError');
			map.set(key, value);
		},
	};
};
const passed = [{category: 'PLL', subset: 'All', name: 'Na perm', algorithm: 'R'}];
const attempt = (ms: number | null, rest: Partial<AttackResult> = {}): AttackResult => ({ms, solved: 21, passed: [], slowest: [], ...rest});

describe('the best Attack times', () => {
	it('a record is the first complete attempt, and each faster one', () => {
		expect(isAttackRecord(attempt(45_210), null)).toBe(true);
		expect(isAttackRecord(attempt(45_200), 45_210)).toBe(true);
		expect(isAttackRecord(attempt(45_210), 45_210)).toBe(false);
		expect(isAttackRecord(attempt(9000, {passed}), null)).toBe(false);
		expect(isAttackRecord(attempt(null, {passed, solved: 0}), null)).toBe(false);
	});

	it('keeps the best one, each category by itself', () => {
		const store = storage();
		for (const ms of [45_210, 50_000, 43_870, 44_000]) keepAttack(store, 'me', 'PLL', attempt(ms));
		keepAttack(store, 'me', 'OLL', attempt(150_000));
		keepAttack(store, 'me', 'OLL', attempt(9000, {passed}));
		expect(readAttackRecords(store, 'me')).toEqual({PLL: 43_870, OLL: 150_000});
	});

	it('is not seen by another account on the same device', () => {
		const store = storage();
		keepAttack(store, 'me', 'PLL', attempt(45_210));
		expect(readAttackRecords(store, 'other')).toEqual({});
		expect(readAttackRecords(store, null)).toEqual({});
	});

	it('goes on without a storage, and with one that cannot be read', () => {
		expect(() => keepAttack(storage(true), 'me', 'PLL', attempt(45_210))).not.toThrow();
		for (const broken of ['{', '3', 'null', '{"PLL":"x","OLL":-1}']) {
			const store = {...storage(), getItem: () => broken};
			expect(readAttackRecords(store, 'me')).toEqual({});
		}
	});
});
