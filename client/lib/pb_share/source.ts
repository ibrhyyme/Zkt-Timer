import { Solve } from '../../../server/schemas/Solve.schema';

/**
 * What a share card shows: one solve, or the solves of an Ao5 or Ao12 (owner, 2026-12-06: a
 * single, an Ao5 and an Ao12, PB or not). Built where the share starts: the PB chip after a
 * record, the solve card, the average's solve list.
 */
export interface ShareCardSource {
	kind: 'single' | 'average';
	/** A single's one solve, or the average's window in any order. */
	solves: Solve[];
	/** The average's value; a single reads its solve. */
	time: number;
	/** A record just set: the card says so on top. */
	pb: boolean;
}

/** The window sizes the card shares. */
export const SHARE_CARD_AVERAGES = [5, 12];

/** "Ao5", "Ao12": cubing's own notation, the same in every language. */
export function averageLabel(count: number): string {
	return `Ao${count}`;
}
