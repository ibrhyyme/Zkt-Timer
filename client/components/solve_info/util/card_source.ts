import { Solve } from '../../../../server/schemas/Solve.schema';
import { solveNeedsServerDetail } from '../../../db/solves/local-analysis';

/**
 * Where the solve card reads a solve from.
 * - `server`: the server's copy, the device's row only when it cannot be reached. A Pro
 *   member (the server is the authority for the synced history), or a solve not on this
 *   device (someone else's).
 * - `device-then-server`: the device's light row at once, then the server's copy for the
 *   moves it does not keep (a Basic member's older smart solve). A server that cannot be
 *   reached, or does not have it, leaves the device's row: nothing is deleted on its word.
 * - `device`: the device's row, which holds everything the card shows.
 */
export type CardSource = 'server' | 'device-then-server' | 'device';

export function cardSource(readSync: boolean, local: Solve | null): CardSource {
	if (readSync || !local) return 'server';
	return solveNeedsServerDetail(local) ? 'device-then-server' : 'device';
}

/**
 * What the card's moves tab can show while it shows the device's row: `loading` while the
 * server is being asked, `offline` when it could not be reached, null when the row has the
 * moves itself (or none exist to fetch).
 */
export type DetailState = null | 'loading' | 'offline';

export function detailStateForDeviceRow(row: Solve | null | undefined, asking: boolean): DetailState {
	if (!solveNeedsServerDetail(row)) return null;
	return asking ? 'loading' : 'offline';
}
