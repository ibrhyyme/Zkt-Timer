import React from 'react';
import { gql } from '@apollo/client/core';
import { gqlMutate } from '../../components/api';
import { getSolveCacheDb, getSolveDb } from './init';
import { emitEvent } from '../../util/event_handler';
import { clearSolveStatCache, clearSolveStatCacheForSession } from './stats/solves/caching';
import { getStore } from '../../components/store';
import { openModal } from '../../actions/general';
import ConfirmModal from '../../components/common/confirm_modal/ConfirmModal';
import { checkForPB } from './stats/solves/pb';
import { requestPersist } from '../persist';
import { getSetting } from '../settings/query';
import { Solve } from '../../../server/schemas/Solve.schema';
import { checkForWorst } from './stats/solves/worst';
import { sanitizeSolve } from '../../../shared/solve';
import { checkForCurrentAverageUpdate } from './stats/solves/cache/average_cache';
import { fetchLastSolve, buildBucketFilter } from './query';
import { setTimerParams } from '../../components/timer/helpers/params';
import { addToQueue, releaseInFlight, removeFromQueue } from '../../util/offline-queue';
import { toastInfo } from '../../util/toast';
import i18n from '../../i18n/i18n';
import { pickFields, SOLVE_INPUT_FIELDS, toCreateSolveInput, toSolveInput } from './solve-input';
import { applyCreatedSolve, CREATED_SOLVE_SELECTION } from './apply-created';
import { classifyReplayError, raceTimeout, SaveTimeoutError } from '../../util/offline-replay';
import { requestQueueFlush } from '../../util/offline-sync';
import { canWriteSync } from '../../lib/sync-gate';
import { syncAnonSolveCount } from '../../util/anon-mode';
import { addSolveTombstones } from '../../util/solve-tombstones';
import { recordDeletedSolves } from '../../components/daily-goal/helpers/deleted-solves';
import { forgetSolves } from '../../lib/saved_solves/store';
import { stripLokiJsMetadata } from '../lokijs';
import { localStepRowsForNewSolve } from './local-analysis';

// A live save with no answer by then goes back to the queue (see raceTimeout). Same budget
// the queue gives each replayed record.
const LIVE_SAVE_TIMEOUT_MS = 20_000;

let offlineToastShown = false;
let queuedToastShown = false;
if (typeof window !== 'undefined') {
	window.addEventListener('online', () => {
		offlineToastShown = false;
		queuedToastShown = false;
	});
}

function showOfflineToastOnce() {
	if (!offlineToastShown) {
		toastInfo(i18n.t('offline.saved_offline'));
		offlineToastShown = true;
	}
}

/**
 * A failed save is not proof of a lost connection. A server error, a rejected payload or a
 * request that times out all land in the same catch, and reporting every one of them as
 * "offline" sent users looking at their wifi while the real fault sat on the server and was
 * never logged anywhere. The solve is queued either way; only the wording and the console
 * record differ.
 */
function reportSaveFailure(error: unknown) {
	const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
	if (offline) {
		showOfflineToastOnce();
		return;
	}
	console.error('[solve] save failed while online — queued for retry:', error);
	if (!queuedToastShown) {
		toastInfo(i18n.t('offline.save_queued'));
		queuedToastShown = true;
	}
}

export async function createSolveDb(solveInput: Solve) {
	const solveDb = getSolveDb();

	// Read before sanitizing: sanitizeSolve drops it (it is not a column), and that is how
	// the chosen method (Auto, Roux, ZZ) stopped reaching the server and every smart solve
	// came back analysed as CFOP. It travels beside the row, never inside it.
	const analysisMethod = (solveInput as any)?.analysis_method as string | undefined;
	// The raw gyro stream (~4 KB a solve) goes to the server only. LokiJS holds every solve in
	// memory, so on the device it would cost tens of MB for a heavy user; the replay fetches it
	// on demand (solveGyro) instead. It rides on the request and the queue record, like the
	// method above.
	const smartGyro = (solveInput as any)?.smart_gyro as string | null | undefined;

	const solve = sanitizeSolve(solveInput) as Solve;
	delete (solve as any).smart_gyro;
	// The device's breakdown goes in with the row, so nothing draws this solve without its
	// phases. The server's answer replaces it below (applyCreatedSolve).
	const localSteps = localStepRowsForNewSolve(solve, analysisMethod);
	if (localSteps) {
		solve.solve_method_steps = localSteps;
	}
	solveDb.insert({
		...solve,
	});

	postProcessDbUpdate(solve, true);

	if (canWriteSync()) {
		const query = gql`
			mutation Mutate($input: SolveInput) {
				createSolve(input: $input) {
					${CREATED_SOLVE_SELECTION}
				}
			}
		`;

		// Write-ahead: the solve is on file in the queue before its request leaves, and comes
		// off it only once the server has it. Before this, a solve whose request was still
		// out when the app closed (or the WebView reloaded, or the connection hung) was on
		// neither the server nor the queue, and the next launch's reconciliation took it for
		// a solve deleted on another device and removed it for good.
		const input = toSolveInput(solve);
		if (smartGyro) input.smart_gyro = smartGyro;
		const queued = addToQueue(
			'createSolve',
			analysisMethod ? { input, analysis_method: analysisMethod } : { input },
			{ inFlight: true }
		);

		const request = gqlMutate(query, { input: toCreateSolveInput(input, analysisMethod) });
		const onCreated = async (result: any) => {
			const queueId = await queued;
			releaseInFlight(queueId);
			if (queueId) {
				await removeFromQueue(queueId);
			}

			if (applyCreatedSolve(solve.id, result?.data?.createSolve)) {
				// The steps arrive after the solve was scheduled for saving; on a slow
				// connection after that save ran. Without this they lived only in memory.
				void requestPersist();
			}
		};

		try {
			await onCreated(await raceTimeout(request, LIVE_SAVE_TIMEOUT_MS));
		} catch (e) {
			if (e instanceof SaveTimeoutError) {
				// Given up waiting, not cancelled: if the answer still comes, take it. Sending
				// the queued copy as well is harmless (a repeated create is answered as a success).
				request.then(onCreated).catch(() => {});
			}
			// Already queued above: releasing it hands it to the next sync
			releaseInFlight(await queued);
			const kind = classifyReplayError('createSolve', e);
			if (kind === 'session_missing') {
				// The session has not reached the server yet (opened without a connection,
				// or a local default session). The queue sends the session first, then the
				// solve; no reason to make the user wait for the next reconnect for that.
				void requestQueueFlush('retry');
			} else {
				reportSaveFailure(e);
				if (kind === 'halt') {
					// Hand it to the queue now. With the network reported up but no data
					// getting through, no network event will ever fire for it; the queue
					// keeps re-trying on a timer until the server takes it.
					void requestQueueFlush('retry');
				}
			}
		}
	}
}

/**
 * Resolves to whether the solve was removed. With `confirm_delete_solve` on it waits for
 * the user's answer in the confirm modal, so a caller can act on the outcome (the solve
 * card moves on to the next solve only after a real delete).
 */
export async function deleteSolveDb(solve: Solve, confirmed: boolean = false): Promise<boolean> {
	const store = getStore();

	const confirmDelete = getSetting('confirm_delete_solve');
	if (confirmDelete && !confirmed) {
		return new Promise<boolean>((resolve) => {
			store.dispatch(
				openModal(
					<ConfirmModal
						buttonText={i18n.t('common.delete_solve')}
						hideInput
						triggerAction={async () => {
							resolve(await deleteSolveDb(solve, true));
						}}
					/>,
					{
						title: i18n.t('common.delete_solve'),
						description: i18n.t('common.delete_solve_confirm'),
						compact: true,
						width: 420,
						// Backdrop, Escape, swipe back and the close button all land here
						onClose: () => resolve(false),
					}
				)
			);
		});
	}

	const solveDb = getSolveDb();

	// The stored document, not the caller's object. Only a solve that is really in the
	// collection can be removed (a double tap on the same row finds nothing the second
	// time), and removing through a caller's detached copy could take a different row with
	// it: LokiJS locates the document by the `$loki` the copy happens to carry.
	const stored = solveDb.findOne({ id: solve.id });
	if (!stored) {
		return false;
	}

	// Taken before the removal, which strips LokiJS' own fields off the document. It is
	// what the deleted-solve tally is told about.
	const snapshot = stripLokiJsMetadata(stored) as Solve;

	solveDb.remove(stored);
	// Record the intent before the network call: another device still holding this solve
	// locally would otherwise re-upload it through its backfill pass, and the tombstone
	// also covers the case where the request never lands.
	addSolveTombstones([solve.id]);
	forgetSolves([solve.id]);
	// Before postProcessDbUpdate, whose solveDbUpdatedEvent makes the goal progress
	// recount: the tally has to be in place by then.
	recordDeletedSolves([snapshot]);
	postProcessDbUpdate(solve, false, false, true);

	refreshBucketLastSolve(solve);

	void sendSolveDeleteToServer(solve.id);
	return true;
}

let timeRollId = 0;

/**
 * Point the timer's "last time" at whatever is now the newest solve of the bucket the
 * change touched (session + cube_type + subset), never at the session-global last solve:
 * that would leak a solve from another cube type into this bucket's view.
 */
function refreshBucketLastSolve(solve: Solve) {
	const newLastSolve = fetchLastSolve(
		buildBucketFilter({
			session_id: solve.session_id,
			cube_type: solve.cube_type,
			scramble_subset: solve.scramble_subset,
		})
	);

	setTimerParams({
		finalTime: newLastSolve ? newLastSolve.time * 1000 : 0,
		timeRollId: ++timeRollId,
	});
}

/** The delete the undo window was waiting on, now going out for real. */
async function sendSolveDeleteToServer(id: string) {
	if (!canWriteSync()) {
		return;
	}

	const query = gql`
		mutation Mutate($id: String) {
			deleteSolve(id: $id) {
				id
			}
		}
	`;

	try {
		await gqlMutate(query, { id });
	} catch (e) {
		// Offline queue'ya ekle
		await addToQueue('deleteSolve', { id });
		reportSaveFailure(e);
	}
}

export async function updateSolveDb(solve: Solve, input: Partial<Solve> = {}, updateLocalDb = true) {
	// Read before the update: the solve card may hand over the stored document itself.
	const previousCubeId = solve.cube_id ?? null;
	updateSolveTime(solve);
	const solveDb = getSolveDb();

	if (updateLocalDb) {
		solveDb.update({
			...solve,
			...input,
		});

		if ('cube_id' in input && (input.cube_id ?? null) !== previousCubeId) {
			clearCubeFilteredStats([previousCubeId, input.cube_id]);
		}

		postProcessDbUpdate(solve, false);
	}

	if (canWriteSync()) {
		const query = gql`
			mutation Mutate($id: String, $input: SolveInput) {
				updateSolve(id: $id, input: $input) {
					id
				}
			}
		`;

		// Same write-ahead as createSolveDb: a +2/DNF toggle whose request is lost must not
		// leave the server on the old value while this device shows the new one.
		const variables = {
			id: solve.id,
			input: pickFields({ ...input, time: solve.time }, SOLVE_INPUT_FIELDS),
		};
		const queued = addToQueue('updateSolve', variables, { inFlight: true });

		try {
			await raceTimeout(gqlMutate(query, variables), LIVE_SAVE_TIMEOUT_MS);
			const queueId = await queued;
			releaseInFlight(queueId);
			if (queueId) {
				await removeFromQueue(queueId);
			}
		} catch (e) {
			releaseInFlight(await queued);
			reportSaveFailure(e);
			if (classifyReplayError('updateSolve', e) === 'halt') {
				// Same as a failed create: the queue re-tries it on its own timer.
				void requestQueueFlush('retry');
			}
		}
	}
}

/**
 * Drops every cached stat filtered by one of these cubes (design magnet-cubes 8.3 b).
 *
 * A solve moved from cube A to cube B leaves both cubes' filtered PBs and averages wrong,
 * and the bucket-based checks in postProcessDbUpdate cannot see it: a single PB cached for
 * A is skipped because the solve no longer matches A's filter, and B's current average
 * does not list the solve yet. Relabelling is rare, so clearing both cubes outright is cheap.
 */
export function clearCubeFilteredStats(cubeIds: ReadonlyArray<string | null | undefined>) {
	const ids = new Set(cubeIds.filter((id): id is string => !!id));
	if (!ids.size) return;
	const cacheDb = getSolveCacheDb();
	if (!cacheDb) return;
	cacheDb.removeWhere((stat) => ids.has((stat.filterOptions as { cube_id?: string } | undefined)?.cube_id));
}

/**
 * Write the solve collection back to disk after a change.
 *
 * Scheduled, not immediate (see db/persist-scheduler.ts): saving serialises the whole
 * database on the main thread, and doing it here put that cost on the instant the timer
 * stopped. Pro users also bump the server-side offline hash; a deletion sends it at once,
 * anything else with the next write-out. Anonymous visitors additionally refresh their
 * solve counter, which is what tells a later signed-in boot that there is data here worth
 * transferring.
 */
function persistSolveChange(destructive = false) {
	void requestPersist({ destructive });

	syncAnonSolveCount();
}

/**
 * `restored` marks an undone deletion. Such a solve re-enters the averages exactly as a
 * new one does (`isNew` is what tells the current-average cache to drop every entry), but
 * it is not a new result: `checkForPB`/`checkForWorst` only fire their events when isNew
 * is set, so this clears the same caches without announcing a record the user already had.
 */
function postProcessDbUpdate(solve: Solve, isNew: boolean, restored = false, destructive = false) {
	clearSolveStatCache({
		solve: {
			id: solve.id,
		} as any,
	});

	// ORDER MATTERS! avg_current cache must be cleared before PB/worst checks
	// so getCurrentAverage() returns fresh data during comparison.
	checkForCurrentAverageUpdate(solve, isNew);
	checkForPB(solve, isNew && !restored);
	checkForWorst(solve, isNew && !restored);

	persistSolveChange(destructive);

	emitEvent('solveDbUpdatedEvent', solve);
}

export function updateSolveTime(solve: Solve) {
	if (solve.dnf) {
		solve.time = -1;
	} else if (solve.plus_two) {
		solve.time = solve.raw_time + 2;
	} else {
		solve.time = solve.raw_time;
	}
}

/**
 * Always asks first, whatever `confirm_delete_season` says: one shortcut (Ctrl+Backspace) empties
 * the session for every cube in it, also the ones not on screen, and nothing brings it back.
 */
export async function deleteAllSolvesInSessionDb(sessionId: string, confirmed: boolean = false) {
	if (!confirmed) {
		if (!getSolveDb().findOne({ session_id: sessionId })) return;

		getStore().dispatch(
			openModal(
				<ConfirmModal
					buttonText={i18n.t('common.delete_all')}
					hideInput
					triggerAction={() => deleteAllSolvesInSessionDb(sessionId, true)}
				/>,
				{
					title: i18n.t('common.clear_season'),
					description: i18n.t('common.clear_season_confirm'),
					compact: true,
					width: 420,
				}
			)
		);
		return;
	}

	// A single delete still waiting out its undo window has to be settled first: the
	// session-wide delete about to go out does not know about it, and an undo afterwards
	// would put a solve back into a session the server has already emptied.

	const solveDb = getSolveDb();
	const solvesToRemove = solveDb.find({ session_id: sessionId });

	solveDb.removeWhere({ session_id: sessionId });
	addSolveTombstones(solvesToRemove.map((s) => s.id));
	forgetSolves(solvesToRemove.map((s) => s.id));
	recordDeletedSolves(solvesToRemove);

	clearSolveStatCacheForSession(sessionId);
	emitEvent('solveDbUpdatedEvent', null);

	if (canWriteSync()) {
		const query = gql`
			mutation Mutate($sessionId: String!) {
				deleteAllSolvesInSession(sessionId: $sessionId)
			}
		`;

		try {
			await gqlMutate(query, { sessionId });
		} catch (e) {
			// Queued as the solves it removed: a failed clear used to be forgotten, so the server
			// kept them and every other device went on showing them.
			if (solvesToRemove.length) {
				await addToQueue('deleteSolves', { ids: solvesToRemove.map((s) => s.id) });
			}
			reportSaveFailure(e);
		}
	}

	persistSolveChange(true);
}

export async function deleteMultipleSolvesDb(solves: Solve[], confirmed: boolean = false) {
	const store = getStore();

	const confirmDelete = getSetting('confirm_delete_solve');
	if (confirmDelete && !confirmed) {
		store.dispatch(
			openModal(
				<ConfirmModal
					buttonText={i18n.t('common.delete_selected')}
					hideInput
					triggerAction={() => deleteMultipleSolvesDb(solves, true)}
				/>,
				{
					title: i18n.t('common.delete_solves'),
					description: i18n.t('common.delete_solves_confirm', { count: solves.length }),
					compact: true,
					width: 420,
				}
			)
		);
		return;
	}

	// Settle any single delete still inside its undo window before a bulk one runs: the
	// two would otherwise race over the same server state.

	const solveDb = getSolveDb();
	const ids = solves.map(s => s.id);
	// The stored copies, not the caller's: only what is really removed gets tallied
	const removed = solveDb.find({ id: { $in: ids } });

	// Remove from local DB
	solveDb.removeWhere(s => ids.includes(s.id));
	addSolveTombstones(ids);
	forgetSolves(ids);
	recordDeletedSolves(removed);

	if (solves.length > 0) {
		// Group deleted solves by bucket (session + cube_type + subset) and refresh
		// EVERY affected bucket's PB/avg/worst/stat cache. Passing only solves[0] left
		// other buckets stale when deleting across multiple cube types/subsets at once.
		const buckets = new Map<string, Solve>();
		for (const s of solves) {
			const key = `${s.session_id}::${s.cube_type}::${s.scramble_subset ?? ''}`;
			if (!buckets.has(key)) buckets.set(key, s);
		}
		for (const representative of buckets.values()) {
			postProcessDbUpdate(representative, false, false, true);
		}

		refreshBucketLastSolve(solves[0]);
	}

	if (solves.length > 0 && canWriteSync()) {
		const query = gql`
			mutation Mutate($ids: [String!]!) {
				deleteSolves(ids: $ids)
			}
		`;

		try {
			await gqlMutate(query, {
				ids: solves.map(s => s.id),
			});
		} catch (e: any) {
			// Argument Validation Error = Yazılımsal hata (muhtemelen Return Type uyuşmazlığı)
			// Bunu queue'ya eklememeliyiz, yoksa sonsuza kadar dener.
			if (e.message && e.message.includes('Argument Validation Error')) {
				console.error('deleteSolves validation error:', e);
				// Kullanıcıya sessizce hata verme, ama queue'ya da ekleme
				return;
			}

			// Offline queue'ya ekle
			await addToQueue('deleteSolves', { ids: solves.map(s => s.id) });
			reportSaveFailure(e);
		}
	}
}
