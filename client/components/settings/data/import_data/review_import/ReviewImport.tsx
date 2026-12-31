import React, { ReactNode, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import './ReviewImport.scss';
import block from '../../../../../styles/bem';
import { X } from 'phosphor-react';
import { ImportDataContext } from '../ImportData';
import Button from '../../../../common/button/Button';
import { toastError, toastSuccess, toastWarning } from '../../../../../util/toast';
import { CHUNK_SIZE, ChunkedImportResult, importSessionsInChunks, importSolvesInChunks } from './chunked_import';
import ImportProgressDisplay from './progress_display/ImportProgressDisplay';
import ImportErrorSummary from './error_summary/ImportErrorSummary';
import ImportSection from '../import_section/ImportSection';
import { clearOfflineData } from '../../../../layout/offline';
import CubePicker from '../../../../common/cube_picker/CubePicker';
import SubsetPicker from '../../../../timer/header_control/SubsetPicker';
import BucketPicker from '../../../../timer/header_control/BucketPicker';
import { useGeneral } from '../../../../../util/hooks/useGeneral';
import Input from '../../../../common/inputs/input/Input';
import InputLegend from '../../../../common/inputs/input/input_legend/InputLegend';
import { getCubeTypeBucketLabel } from '../../../../../util/cubes/util';
import { SessionInput, SolveInput } from '../../../../../@types/generated/graphql';
import { fetchServerSolveFingerprints } from './chunked_import';
import { solveFingerprint, toStoredSubset } from '../../../../../../shared/solve';
import { getCustomCubeTypes } from '../../../../../util/cubes/util';
import { getCubeState, useCubes } from '../../../../../lib/cubes/store';
import { createCubeOnline, refreshCubes, setCubeArchivedOnline } from '../../../../../lib/cubes/sync';
import { linkSolvesToCubes, planCubeImport } from '../parse_data/zkttimer_cubes';
import {
	WCA_IMPORT_EVENTS,
	bucketMapKey,
	deriveBucket,
	getImportSubsets,
	pickedImportBucket,
	storedImportBucket,
} from './session_bucket';
import Checkbox from '../../../../common/checkbox/Checkbox';
import { getSetting } from '../../../../../db/settings/query';
import { setSettings } from '../../../../../db/settings/update';
import { fetchSolveCount } from '../../../../../db/solves/query';
import { largestImportedSession, suggestMainByDefault } from './main_session';

const b = block('review-import');

export default function ReviewImport() {
	const { t } = useTranslation();
	const context = useContext(ImportDataContext);
	const mobileMode = useGeneral('mobile_mode');

	// The exact list the last run uploaded, which is `data.solves` minus whatever
	// the account already had. Retry slices by chunk index, so it must slice the
	// same list the indices were produced from — slicing the unfiltered original
	// would re-upload the wrong rows.
	const importedSolvesRef = React.useRef<SolveInput[] | null>(null);

	// The file's cubes are matched against this account's list (Zkt Timer exports only).
	const cubeState = useCubes();
	const hasFileCubes = !!context.importableData?.fileCubes?.length;
	React.useEffect(() => {
		if (hasFileCubes) void refreshCubes({ force: true });
	}, [hasFileCubes]);

	// Solves in the current main session, read once: the review screen does not change them.
	const currentMainSolveCount = React.useMemo(() => {
		const mainId = getSetting('session_id');
		return mainId ? fetchSolveCount({ session_id: mainId }) : 0;
	}, []);
	// null until the user touches the box, so the default follows the sessions still in the import.
	const [makeMainChoice, setMakeMainChoice] = React.useState<boolean | null>(null);

	const data = context.importableData;
	if (!data) {
		return null;
	}

	const mainSuggestion = largestImportedSession(data.sessions, data.solves);
	const makeMain = mainSuggestion
		? makeMainChoice ?? suggestMainByDefault(mainSuggestion, currentMainSolveCount)
		: false;

	/**
	 * Makes the biggest imported session the main one when the box is ticked. Awaited before
	 * clearOfflineData: that wipes the local copy, and the reload reads the setting back from
	 * the server. A failure only costs the main session, never the import.
	 */
	async function applyMainSession() {
		if (!makeMain || !mainSuggestion) return;
		try {
			const saved = await setSettings({ session_id: mainSuggestion.id });
			if (!saved) throw new Error('The server could not be reached');
		} catch (e) {
			console.error('[Import] Could not set the main session:', e);
			toastWarning(t('data_settings.import_main_session_failed'));
		}
	}

	function customTypeIds(): Set<string> {
		return new Set(getCustomCubeTypes().map((ct) => ct.id));
	}

	const cubesToCreate = data.fileCubes?.length
		? planCubeImport(data.fileCubes, data.solves, cubeState.cubes, customTypeIds()).toCreate.length
		: 0;

	/**
	 * Maps the file's cubes onto this account (design 4.6): existing cubes are reused, missing
	 * ones are created, and every solve gets this account's cube id or null. Runs at import
	 * time, not while parsing, because the review screen can still change a session's cube type.
	 * A cube that cannot be created only costs its solves their link, never the import.
	 */
	async function mapFileCubes(solves: SolveInput[]): Promise<SolveInput[]> {
		// A stale list would create a cube a previous attempt already made.
		const fresh = await refreshCubes({ force: true });
		const targetCubes = getCubeState().cubes;
		const plan = planCubeImport(data.fileCubes, data.solves, targetCubes, customTypeIds());

		const idMap: Record<string, { id: string; puzzle: string }> = {};
		const targetById = new Map(targetCubes.map((cube) => [cube.id, cube]));
		for (const [fileId, targetId] of Object.entries(plan.matched)) {
			const target = targetById.get(targetId);
			if (target) idMap[fileId] = { id: target.id, puzzle: target.puzzle };
		}

		let failed = 0;
		for (const entry of plan.toCreate) {
			if (!fresh) {
				failed++;
				continue;
			}
			try {
				const cube = await createCubeOnline({
					puzzle: entry.puzzle,
					name: entry.name,
					brand: entry.brand || undefined,
					is_smart: entry.is_smart,
				});
				if (!cube) {
					failed++;
					continue;
				}
				if (entry.archive) {
					try {
						await setCubeArchivedOnline(cube.id, true);
					} catch (e) {
						console.error('[Import] Could not archive imported cube:', e);
					}
				}
				for (const fileId of entry.fileIds) idMap[fileId] = { id: cube.id, puzzle: cube.puzzle };
			} catch (e) {
				console.error('[Import] Cube not created:', e);
				failed++;
			}
		}

		if (failed > 0) toastWarning(t('data_settings.import_cubes_failed', { count: failed }));
		return linkSolvesToCubes(solves, idMap);
	}

	async function importData() {
		context.setImporting(true);
		context.setImportProgress(null);
		context.setImportResults(null);

		try {
			// Phase 0: Drop solves the account already has.
			// Every parsed row gets a fresh id, so re-importing the same backup writes
			// the same solves again and the server's id-based duplicate check cannot
			// see it. One account reached 114k rows for 39k real solves this way.
			// The comparison is by content (see solveFingerprint), and it is skipped
			// entirely when the check could not run — refusing to import on a failed
			// lookup would be worse than the duplicate it prevents.
			let solvesToImport = data.solves;
			const serverFingerprints = await fetchServerSolveFingerprints();
			if (serverFingerprints && serverFingerprints.size > 0) {
				const fresh = data.solves.filter((s) => !serverFingerprints.has(solveFingerprint(s)));
				const skipped = data.solves.length - fresh.length;
				if (skipped > 0) {
					console.log(`[Import] ${skipped} solves already on the server, skipping them`);
					toastWarning(t('data_settings.import_duplicates_skipped', { count: skipped }));
					solvesToImport = fresh;
				}
			}

			if (solvesToImport.length === 0 && data.sessions.length === 0) {
				context.setImporting(false);
				toastWarning(t('data_settings.import_nothing_new'));
				return;
			}

			if (data.fileCubes?.length) {
				solvesToImport = await mapFileCubes(solvesToImport);
			}

			importedSolvesRef.current = solvesToImport;

			// Phase 1: Import sessions in chunks
			console.log(`[Import] Importing ${data.sessions.length} sessions in chunks...`);
			const sessionResult = await importSessionsInChunks(
				data.sessions,
				(progress) => context.setImportProgress(progress)
			);

			console.log('[Import] Session import result:', sessionResult);

			// CRITICAL: Stop if any session chunks failed
			if (sessionResult.failureCount > 0) {
				context.setImporting(false);
				context.setImportResults(sessionResult);
				toastError(t('data_settings.session_import_failed', { count: sessionResult.failureCount }));
				console.error('[Import] Session import errors:', sessionResult.errors);
				return;
			}

			// Phase 2: Import solves in chunks
			console.log(`[Import] Importing ${solvesToImport.length} solves in chunks...`);
			const solveResult = await importSolvesInChunks(
				solvesToImport,
				(progress) => context.setImportProgress(progress)
			);

			console.log('[Import] Solve import result:', solveResult);

			// Phase 3: Combine results
			const combinedResults = {
				successCount: sessionResult.successCount + solveResult.successCount,
				failureCount: sessionResult.failureCount + solveResult.failureCount,
				skippedCount: sessionResult.skippedCount + solveResult.skippedCount,
				errors: [...sessionResult.errors, ...solveResult.errors],
			};

			context.setImportResults(combinedResults);

			// Phase 4: Handle completion
			if (combinedResults.failureCount === 0) {
				// Complete success
				console.log('[Import] All chunks imported successfully!');
				await applyMainSession();
				await clearOfflineData();
				toastSuccess(t('data_settings.import_success', { sessions: data.sessions.length, solves: solvesToImport.length }));
				setTimeout(() => {
					window.location.href = '/sessions';
				}, 1500);
			} else {
				// Partial failure - show error summary
				console.error('[Import] Some chunks failed:', combinedResults.errors);
				context.setImporting(false);
				toastError(t('data_settings.import_failed', { count: combinedResults.failureCount }));
			}

		} catch (e) {
			console.error('[Import] Fatal error:', e);
			context.setImporting(false);
			toastError(e.message);
		}
	}

	async function retryFailedChunks() {
		const results = context.importResults;
		if (!results || results.errors.length === 0) return;

		context.setImporting(true);
		context.setImportProgress(null);
		toastWarning(t('data_settings.retry_in_progress'));

		try {
			const sessionErrors = results.errors.filter((e) => e.type === 'sessions');
			const solveErrors = results.errors.filter((e) => e.type === 'solves');
			// Chunk indices in `results.errors` refer to the list the failed run
			// uploaded, not to the raw parsed file.
			const retrySolves = importedSolvesRef.current || data.solves;

			let retryResult: ChunkedImportResult = {
				successCount: results.successCount,
				failureCount: 0,
				skippedCount: results.skippedCount ?? 0,
				errors: [],
			};

			if (sessionErrors.length > 0) {
				const failedSessions = [];
				for (const err of sessionErrors) {
					const start = err.chunkIndex * CHUNK_SIZE;
					const end = start + CHUNK_SIZE;
					failedSessions.push(...data.sessions.slice(start, end));
				}

				const sessionResult = await importSessionsInChunks(failedSessions, (progress) =>
					context.setImportProgress(progress)
				);

				retryResult.successCount += sessionResult.successCount;
				retryResult.failureCount += sessionResult.failureCount;
				retryResult.errors.push(...sessionResult.errors);

				if (sessionResult.failureCount > 0) {
					context.setImportResults(retryResult);
					context.setImporting(false);
					toastError(t('data_settings.retry_partial_fail', { count: sessionResult.failureCount }));
					return;
				}

				// Sessions succeeded, now import all solves
				const solveResult = await importSolvesInChunks(retrySolves, (progress) =>
					context.setImportProgress(progress)
				);

				retryResult.successCount += solveResult.successCount;
				retryResult.failureCount += solveResult.failureCount;
				retryResult.skippedCount += solveResult.skippedCount;
				retryResult.errors.push(...solveResult.errors);
			} else if (solveErrors.length > 0) {
				const failedSolves = [];
				for (const err of solveErrors) {
					// The rows the failed chunk carried, when the run recorded them. Slicing by
					// chunk index is the fallback for results produced before that existed, and
					// only holds while the retry list matches the one that was uploaded.
					if (err.items?.length) {
						failedSolves.push(...err.items);
						continue;
					}
					const start = err.chunkIndex * CHUNK_SIZE;
					const end = start + CHUNK_SIZE;
					failedSolves.push(...retrySolves.slice(start, end));
				}

				const solveResult = await importSolvesInChunks(failedSolves, (progress) =>
					context.setImportProgress(progress)
				);

				retryResult.successCount += solveResult.successCount;
				retryResult.failureCount += solveResult.failureCount;
				retryResult.skippedCount += solveResult.skippedCount;
				retryResult.errors.push(...solveResult.errors);
			}

			context.setImportResults(retryResult);

			if (retryResult.failureCount === 0) {
				await applyMainSession();
				await clearOfflineData();
				toastSuccess(t('data_settings.retry_success'));
				setTimeout(() => {
					window.location.href = '/sessions';
				}, 1500);
			} else {
				context.setImporting(false);
				toastError(t('data_settings.retry_partial_fail', { count: retryResult.failureCount }));
			}
		} catch (e) {
			console.error('[Import Retry] Fatal error:', e);
			context.setImporting(false);
			toastError(e.message);
		}
	}

	function updateSessionName(sessionId: string, sessionName: string) {
		const sessions = data.sessions;
		for (const session of sessions) {
			if (session.id === sessionId) {
				session.name = sessionName;
				break;
			}
		}

		context.setImportableData({
			...data,
			sessions,
		});
	}

	function removeSession(sessionId: string) {
		const sessions = [...data.sessions];
		for (let i = 0; i < sessions.length; i += 1) {
			const session = sessions[i];
			if (session.id === sessionId) {
				sessions.splice(i, 1);
				break;
			}
		}

		const newSolves = [];
		for (const solve of data.solves) {
			if (solve.session_id !== sessionId) {
				newSolves.push(solve);
			}
		}

		context.setImportableData({
			...data,
			sessions,
			solves: newSolves,
		});
	}

	// Returns (cube_type, subset) combinations and solve counts within a session.
	// Used for mixed session detection.
	function getSessionBuckets(sessionId: string): Map<string, number> {
		const buckets = new Map<string, number>();
		for (const sv of data.solves) {
			if (sv.session_id !== sessionId) continue;
			const key = `${sv.cube_type}/${sv.scramble_subset ?? ''}`;
			buckets.set(key, (buckets.get(key) || 0) + 1);
		}
		return buckets;
	}

	// Splits a mixed session into sub-sessions based on (cube_type, subset).
	// The old session name is added to each new session as a suffix (e.g. "Practice (2x2)").
	function splitSession(sessionId: string) {
		const buckets = getSessionBuckets(sessionId);
		if (buckets.size <= 1) return;

		const oldSession = data.sessions.find(s => s.id === sessionId);
		if (!oldSession) return;

		const newSessions: SessionInput[] = [];
		const newSessionMap = { ...data.sessionIdCubeTypeMap };
		const solves = [...data.solves];

		let order = oldSession.order;
		for (const [bucketKey] of buckets) {
			const [cube_type, subsetRaw] = bucketKey.split('/');
			const subset = subsetRaw === '' ? null : subsetRaw;
			const newId = `${oldSession.id}__${cube_type}_${subset ?? 'default'}`;
			const label = getCubeTypeBucketLabel(cube_type, subset);
			newSessions.push({
				id: newId,
				name: `${oldSession.name} (${label})`,
				order: order++,
			});
			newSessionMap[newId] = bucketMapKey(cube_type, subset);
			for (const sv of solves) {
				if (sv.session_id === sessionId &&
					sv.cube_type === cube_type &&
					(sv.scramble_subset ?? '') === (subset ?? '')) {
					sv.session_id = newId;
				}
			}
		}
		delete newSessionMap[sessionId];

		const sessions = data.sessions
			.filter(s => s.id !== sessionId)
			.concat(newSessions);

		context.setImportableData({ ...data, sessions, solves, sessionIdCubeTypeMap: newSessionMap });
	}

	function updateSessionBucket(sessionId: string, cubeType: string, subset: string | null) {
		const stored = storedImportBucket(cubeType, subset);
		const newSessionMap = {
			...data.sessionIdCubeTypeMap,
			[sessionId]: bucketMapKey(cubeType, toStoredSubset(subset)),
		};

		const solves = [...data.solves];
		for (const solve of solves) {
			if (solve.session_id !== sessionId) continue;
			solve.cube_type = stored.cube_type;
			solve.scramble_subset = stored.scramble_subset;
		}

		context.setImportableData({
			...data,
			sessionIdCubeTypeMap: newSessionMap,
			solves,
		});
	}

	let sessionMapper: ReactNode[] = [];
	if (data.sessionIdCubeTypeMap) {
		sessionMapper = data.sessions.map((session) => {
			const rawId = data.sessionIdCubeTypeMap[session.id];
			const bucket = deriveBucket(rawId);
			const { cubeType, bucketCube, subset } = bucket;
			const subsets = getImportSubsets(bucketCube);
			const sessionBuckets = getSessionBuckets(session.id);
			const isMixed = sessionBuckets.size > 1;
			// Show subset picker only if there are meaningful options (apart from default).
			// If 1 item (only random_state), hide it — keeps UI clean.
			const showSubsetPicker = subsets.length > 1;
			const pickBucket = (type: string, s?: string | null) => {
				const picked = pickedImportBucket(bucket, type, s);
				updateSessionBucket(session.id, picked.cubeType, picked.subset);
			};
			return (
				<div className={b('session')} key={session.id}>
					<div>
						<Input value={session.name} onChange={(e) => updateSessionName(session.id, e.target.value)} />
					</div>
					<div className={b('bucket')}>
						{mobileMode ? (
							<>
								<CubePicker
									cubeTypes={WCA_IMPORT_EVENTS}
									onChange={(ct) => pickBucket(ct.id)}
									value={cubeType}
								/>
								{showSubsetPicker && (
									<SubsetPicker
										subsets={subsets}
										selectedSubset={subset}
										onChange={(s) => pickBucket(cubeType, s)}
									/>
								)}
							</>
						) : (
							<BucketPicker
								cubeType={cubeType}
								subset={subset}
								cubeTypes={WCA_IMPORT_EVENTS}
								subsetsOf={(type) => getImportSubsets(type === cubeType ? bucketCube : type)}
								onChange={pickBucket}
							/>
						)}
						{isMixed && (
							<span className={b('mixed-badge')}>
								{t('data_settings.mixed_session', { count: sessionBuckets.size })}
							</span>
						)}
					</div>
					<div className={b('actions-col')}>
						{isMixed && (
							<Button
								small
								secondary
								text={t('data_settings.split_session')}
								onClick={() => splitSession(session.id)}
							/>
						)}
						<Button icon={<X />} onClick={() => removeSession(session.id)} transparent />
					</div>
				</div>
			);
		});

		sessionMapper.splice(
			0,
			0,
			<div className={b('session-header')} key="session-header-row">
				<InputLegend large text={t('data_settings.session_name')} />
				<InputLegend large text={t('data_settings.cube_type')} />
				<InputLegend large text={t('data_settings.remove')} />
			</div>
		);
	}

	return (
		<div className={b()}>
			<hr />
			<ImportSection
				title={t('data_settings.review_and_import')}
				description={t('data_settings.review_description')}
			>
				<div className={b('stats')}>
					<h4>
						{t('data_settings.solves_count', { count: data.solves.length })}
					</h4>
					<h4>
						{t('data_settings.sessions_count', { count: data.sessions.length })}
					</h4>
					{cubesToCreate > 0 && (
						<h4>
							{t('data_settings.cubes_to_create', { count: cubesToCreate })}
						</h4>
					)}
					{!!data.skippedSolveCount && (
						<div className={b('skipped')}>
							<strong>{t('data_settings.skipped_count', { count: data.skippedSolveCount })}</strong>
							{data.skippedCubeTypes && (
								<ul>
									{Object.entries(data.skippedCubeTypes).map(([ct, n]) => (
										<li key={ct}>
											{ct}: {n.toLocaleString()}
										</li>
									))}
								</ul>
							)}
						</div>
					)}
					{sessionMapper}
				</div>
				{context.importProgress && (
					<ImportProgressDisplay progress={context.importProgress} />
				)}
				{context.importResults && context.importResults.failureCount > 0 && (
					<ImportErrorSummary
						results={context.importResults}
						onRetry={retryFailedChunks}
					/>
				)}
				{mainSuggestion && (
					<Checkbox
						text={t('data_settings.import_make_main_session', { name: mainSuggestion.name })}
						checked={makeMain}
						disabled={context.importing}
						onChange={(e) => setMakeMainChoice(e.target.checked)}
					/>
				)}
				<div className={b('actions')}>
					<Button
						loading={context.importing}
						text={context.importProgress
							? t('data_settings.importing_progress', { percent: context.importProgress.percentComplete })
							: t('data_settings.import')
						}
						primary
						large
						disabled={context.importing}
						onClick={importData}
					/>
				</div>
			</ImportSection>
		</div>
	);
}
