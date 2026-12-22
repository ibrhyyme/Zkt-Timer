/**
 * Learning marks (none / learning / learned) shared by the devices of an account.
 *
 * The trainer keeps reading its marks from localStorage (`trainer_Learned-<algId>`), so it works
 * offline and signed out. Next to them each user has a list of changes the server has not
 * confirmed yet, with the time of each change. The rule is per algorithm: the newest change wins,
 * on the server too (server/resolvers/TrainerLearned.resolver.ts).
 *
 * Marks from before the sync have no time. They go up with time 0, so they fill gaps on the
 * server but never replace a real change.
 *
 * Pure and React free so the rules are testable in node; the hook is useLearnedSync.ts.
 */
import type {LearnedStatus} from '../../components/trainer/types';

const LEARNED_PREFIX = 'trainer_Learned-';
/** The account the marks on this device belong to. Unset until the first sync. */
const OWNER_KEY = 'trainer_learnedOwner';
const PENDING_PREFIX = 'trainer_learnedPending:';
const ANON = '_anon';

/** Same limit as TRAINER_LEARNED_MAX_ENTRIES on the server. */
export const LEARNED_UPLOAD_CHUNK = 500;

export interface LearnedMark {
	alg_id: string;
	status: number;
	changed_at: number;
}

type PendingMap = Record<string, {s: number; ts: number}>;
type LearnedStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

function readPending(store: LearnedStore, userId: string): PendingMap {
	try {
		return JSON.parse(store.getItem(PENDING_PREFIX + userId) || '{}');
	} catch {
		return {};
	}
}

function writePending(store: LearnedStore, userId: string, pending: PendingMap) {
	if (Object.keys(pending).length) store.setItem(PENDING_PREFIX + userId, JSON.stringify(pending));
	else store.removeItem(PENDING_PREFIX + userId);
}

/** Notes a change made on this device; signed out it waits for whoever signs in next. */
export function recordLearnedChange(
	store: LearnedStore,
	userId: string | null | undefined,
	algId: string,
	status: LearnedStatus,
	now: number
) {
	const pending = readPending(store, userId || ANON);
	pending[algId] = {s: status, ts: now};
	writePending(store, userId || ANON, pending);
}

export function pendingLearnedMarks(store: LearnedStore, userId: string): LearnedMark[] {
	return Object.entries(readPending(store, userId)).map(([alg_id, {s, ts}]) => ({alg_id, status: s, changed_at: ts}));
}

/** Drops the uploaded changes, except one that was changed again while the upload was on its way. */
export function confirmLearnedUpload(store: LearnedStore, userId: string, sent: LearnedMark[]) {
	const pending = readPending(store, userId);
	for (const {alg_id, changed_at} of sent) {
		if (pending[alg_id]?.ts === changed_at) delete pending[alg_id];
	}
	writePending(store, userId, pending);
}

/** Every mark of this device is on the server from now on. */
export function setLearnedOwner(store: LearnedStore, userId: string) {
	store.setItem(OWNER_KEY, userId);
}

function deviceMarks(store: LearnedStore): Map<string, number> {
	const marks = new Map<string, number>();
	for (let i = 0; i < store.length; i++) {
		const key = store.key(i);
		if (key?.startsWith(LEARNED_PREFIX)) marks.set(key.slice(LEARNED_PREFIX.length), Number(store.getItem(key)));
	}
	return marks;
}

/**
 * Brings the device's marks in line with the account's and returns what has to be uploaded.
 * Marks another account left on this device are cleared: they are on the server under that
 * account, and its unconfirmed changes stay in its own list.
 */
export function mergeLearnedMarks(
	store: LearnedStore,
	userId: string,
	remote: LearnedMark[]
): {changed: boolean; upload: LearnedMark[]} {
	const pending = readPending(store, userId);
	for (const [algId, change] of Object.entries(readPending(store, ANON))) {
		if (!pending[algId] || change.ts > pending[algId].ts) pending[algId] = change;
	}
	store.removeItem(PENDING_PREFIX + ANON);

	const owner = store.getItem(OWNER_KEY);
	const local = deviceMarks(store);
	const target = new Map<string, number>();
	const upload: LearnedMark[] = [];

	for (const {alg_id, status, changed_at} of remote) {
		target.set(alg_id, status);
		if (pending[alg_id] && pending[alg_id].ts <= changed_at) delete pending[alg_id];
	}
	if (!owner || owner === userId) {
		const remoteTimes = new Map(remote.map((mark) => [mark.alg_id, mark.changed_at]));
		for (const [algId, status] of local) {
			if (pending[algId] || remoteTimes.get(algId) > 0 || status <= (target.get(algId) ?? 0)) continue;
			target.set(algId, status);
			upload.push({alg_id: algId, status, changed_at: 0});
		}
	}
	for (const [algId, {s}] of Object.entries(pending)) target.set(algId, s);
	writePending(store, userId, pending);

	let changed = false;
	for (const [algId, status] of target) {
		if ((local.get(algId) ?? 0) === status) continue;
		store.setItem(LEARNED_PREFIX + algId, String(status));
		changed = true;
	}
	for (const [algId, status] of local) {
		if (target.has(algId) || !status) continue;
		store.removeItem(LEARNED_PREFIX + algId);
		changed = true;
	}

	return {changed, upload: [...upload, ...pendingLearnedMarks(store, userId)]};
}
