import { getSetting } from '../../../db/settings/query';
import { setSettings } from '../../../db/settings/update';

/** One cube type and subset, as the timer store's `scrambleBucket` names it. */
export function scrambleBucketKey(cubeType: string, subset: string | null | undefined): string {
	return `${cubeType}::${subset ?? ''}`;
}

/** Stores the locked scramble with the bucket it was locked in, or clears both with null. */
export function storeLockedScramble(scramble: string | null, cubeType: string, subset: string | null | undefined): void {
	void setSettings({
		locked_scramble: scramble,
		locked_scramble_bucket: scramble ? scrambleBucketKey(cubeType, subset) : null,
	});
}

/**
 * The locked scramble the timer opens with in this bucket. Null for a lock made in another
 * one: the cube can change after the lock (the picker, another device, /scramble), and a 3x3
 * scramble must not come up under a 4x4.
 */
export function lockedScrambleFor(cubeType: string, subset: string | null | undefined): string | null {
	const locked = getSetting('locked_scramble');
	return locked && getSetting('locked_scramble_bucket') === scrambleBucketKey(cubeType, subset) ? locked : null;
}
