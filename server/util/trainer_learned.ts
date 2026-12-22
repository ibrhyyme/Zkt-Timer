import { TrainerLearnedInput } from '../schemas/TrainerLearned.schema';

/** One upload. The client sends its marks in chunks of this size (client/util/trainer/learned_sync.ts). */
export const TRAINER_LEARNED_MAX_ENTRIES = 500;
const MAX_ALG_ID_LENGTH = 500;

/**
 * The rows of one upload that can be stored: a known status, a usable key, one row per algorithm
 * (the upsert cannot touch a row twice; the later change stays). A device clock running ahead is
 * pulled back to `now`, or its mark would beat every later change from the other devices.
 */
export function cleanLearnedEntries(entries: TrainerLearnedInput[], now: number): TrainerLearnedInput[] {
	const byAlg = new Map<string, TrainerLearnedInput>();
	for (const { alg_id, status, changed_at } of entries) {
		if (!alg_id || alg_id.length > MAX_ALG_ID_LENGTH || ![0, 1, 2].includes(status)) continue;
		const at = Math.floor(Math.min(Math.max(changed_at, 0), now));
		const seen = byAlg.get(alg_id);
		if (!seen || at >= seen.changed_at) byAlg.set(alg_id, { alg_id, status, changed_at: at });
	}
	return [...byAlg.values()];
}
