import { useEffect, useState } from 'react';

/**
 * The newest timer PB, held so the timer can offer to share it until the next solve.
 *
 * A module store like lib/warmup/store.ts: nothing here is persisted, and a Redux slice would
 * need SSR state the server never has. Set by checkForPB (db/solves/stats/solves/pb.ts), which
 * already decides what counts as a PB for the confetti; the share button shows only while the
 * newest solve of the session is this one, so the next solve retires it without a reset call.
 */

export interface PbShareRecord {
	solveId: string;
	/** The solve is a new single PB. */
	single: boolean;
	/** The averages this solve set a new PB in, of the ones the card shares (5, 12). */
	averages: number[];
	cubeType: string;
	scrambleSubset: string | null;
}

let record: PbShareRecord | null = null;
const listeners = new Set<() => void>();

export function setLastPb(next: PbShareRecord | null) {
	record = next;
	listeners.forEach((listener) => listener());
}

export function getLastPb(): PbShareRecord | null {
	return record;
}

export function useLastPb(): PbShareRecord | null {
	const [value, setValue] = useState<PbShareRecord | null>(record);

	useEffect(() => {
		setValue(record);
		const listener = () => setValue(record);
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	}, []);

	return value;
}
