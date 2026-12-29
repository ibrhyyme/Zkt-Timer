/**
 * When was a turn made? Bluetooth brings turns late and in bunches, the cube's own clock does not. The
 * quickest delivery of the last seconds tells how that clock lies to ours; the two drift apart
 * slowly, so older ones do not count. A cube without a clock: when the turn arrived.
 */
const WINDOW_MS = 5000;
/** No delivery is this much later than the one before: the cube's clock was set anew. */
const RESET_MS = 3000;

export class TurnClock {
	private seen: {at: number; lag: number}[] = [];
	private last = 0;

	/** The time of a turn on our clock, never before the last one's. */
	read(at: number, cubeAt?: number | null): number {
		let time = at;
		if (cubeAt != null) {
			const lag = at - cubeAt;
			const before = this.seen[this.seen.length - 1];
			if (before && Math.abs(lag - before.lag) > RESET_MS) this.seen = [];
			this.seen = [...this.seen.filter((one) => at - one.at < WINDOW_MS), {at, lag}];
			time = cubeAt + Math.min(...this.seen.map((one) => one.lag));
		}
		this.last = Math.max(this.last, time);
		return this.last;
	}
}
