import { gqlMutateTyped, gqlQueryTyped } from '../../components/api';
import { MySavedSolvesDocument, SaveSolvesDocument, SetProfileSolvesDocument } from '../../@types/generated/graphql';
import { fetchSolve } from '../../db/solves/query';
import { isConnectivityError } from '../../util/offline-replay';
import { getSolveTombstones } from '../../util/solve-tombstones';
import { MAX_SAVE_CHANGES } from '../../../shared/saved_solves';
import {
	applySaveAnswer,
	applyServerList,
	getSavedState,
	localVersion,
	markChanged,
	pendingChanges,
	setSavedLocal,
} from './store';

/**
 * Server sync of saved solves (store.ts).
 *
 * - A press applies on the device at once, is sent here, and stays pending until the server answers.
 *   Not a record of the offline queue: that queue carries the solves, and an older app version
 *   would stop at a record it does not know.
 * - Pending presses go out after the offline queue (offline-listener.ts, init.ts): the server can
 *   only save a solve it already has.
 * - The list is read at launch, on coming back to the app (at most every 5 minutes), when the
 *   network returns and when the member opens their own profile.
 */

const REFRESH_INTERVAL_MS = 5 * 60_000;
/** A solve saved right after it was made can overtake its own upload; one more try settles it. */
const RETRY_WAITING_MS = 10_000;

let lastRead = 0;
let reading: Promise<void> | null = null;
let pushing: Promise<void> | null = null;
let pushAgain = false;

function report(what: string, error: unknown): void {
	if (!isConnectivityError(error)) console.error(`[SavedSolves] ${what} failed:`, error);
}

/** A solve deleted here can still be in the server's list while its delete is on the way (or queued). */
function applyList(userId: string, rows: ReadonlyArray<any>): void {
	const deleted = getSolveTombstones();
	applyServerList(userId, rows.filter((row) => !deleted.has(row.solve_id) || !!fetchSolve(row.solve_id)));
}

async function sendPending(): Promise<void> {
	const { userId } = getSavedState();
	const pending = pendingChanges();
	for (let i = 0; i < pending.length; i += MAX_SAVE_CHANGES) {
		const sent = pending.slice(i, i + MAX_SAVE_CHANGES);
		const result = await gqlMutateTyped(SaveSolvesDocument, {
			changes: sent.map((change) => ({ ...change, set_at: new Date(change.set_at).toISOString() })),
		});
		const answer = result?.data?.saveSolves;
		if (!answer) return;
		applySaveAnswer(userId, sent, answer, (id) => !!fetchSolve(id));
	}
}

/** Sends the presses the server has not seen. One run at a time; a call during a run adds one more. */
export function pushSavedSolves(): Promise<void> {
	if (pushing) {
		pushAgain = true;
		return pushing;
	}
	if (!pendingChanges().length) return Promise.resolve();
	pushing = (async () => {
		try {
			do {
				pushAgain = false;
				await sendPending();
			} while (pushAgain);
		} catch (error) {
			report('push', error);
		} finally {
			pushing = null;
		}
	})();
	return pushing;
}

/** Sends pending presses, then reads the member's list. Never throws. */
export async function refreshSavedSolves(options: { force?: boolean } = {}): Promise<void> {
	const { userId } = getSavedState();
	if (!userId) return;
	await pushSavedSolves();
	if (reading) return reading;
	if (!options.force && Date.now() - lastRead < REFRESH_INTERVAL_MS) return;
	lastRead = Date.now();
	reading = (async () => {
		try {
			let before: number;
			let rows: any[] | null | undefined;
			do {
				before = localVersion();
				rows = (await gqlQueryTyped(MySavedSolvesDocument, {}, { fetchPolicy: 'no-cache' }))?.data?.mySavedSolves;
				// Something changed here while the answer was on its way: that list may be from before it.
			} while (before !== localVersion());
			if (rows) applyList(userId, rows);
		} catch (error) {
			report('read', error);
		} finally {
			reading = null;
		}
	})();
	return reading;
}

/** The member pressed the button on a solve. */
export function setSolveSaved(solveId: string, saved: boolean): void {
	setSavedLocal(solveId, saved);
	void pushSavedSolves().then(() => {
		if (pendingChanges().length) setTimeout(() => void pushSavedSolves(), RETRY_WAITING_MS);
	});
}

/**
 * Shows exactly these solves on the profile. Needs the network, so that two devices never hold two
 * different choices; throws when the server cannot be reached or refuses.
 */
export async function chooseProfileSolves(ids: string[]): Promise<void> {
	const { userId } = getSavedState();
	await pushSavedSolves();
	const before = localVersion();
	const result = await gqlMutateTyped(SetProfileSolvesDocument, { ids });
	const pressedMeanwhile = before !== localVersion();
	markChanged();
	// This answer may be from before that press.
	if (pressedMeanwhile) return refreshSavedSolves({ force: true });
	applyList(userId, result?.data?.setProfileSolves || []);
}

/**
 * Whether the card offers to save this solve: the member's own only, the server refuses others. A
 * solve on this device may lack user_id.
 */
export function canSaveSolve(solve: { id: string; user_id?: string }, meId: string | undefined): boolean {
	if (!meId) return false;
	return solve.user_id ? solve.user_id === meId : !!fetchSolve(solve.id);
}
