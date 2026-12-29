import React, { useEffect, useRef, useState } from 'react';
import { getTimeString } from '../../util/time';
import './SolveInfo.scss';
import { gql } from '@apollo/client';
import { gqlQuery } from '../api';
import Loading from '../common/loading/Loading';
import { SOLVE_WITH_USER_FRAGMENT } from '../../util/graphql/fragments';
import { toggleDnfSolveDb, togglePlusTwoSolveDb } from '../../db/solves/operations';
import { fetchSolve, fetchAdjacentSolve } from '../../db/solves/query';
import { deleteSolveDb, updateSolveDb } from '../../db/solves/update';
import { useSolveDb } from '../../util/hooks/useSolveDb';
import { IModalProps } from '../common/modal/Modal';
import { getCubeTypeBucketLabel, getCubeTypeInfoById } from '../../util/cubes/util';
import block from '../../styles/bem';
import { Solve } from '../../../server/schemas/Solve.schema';
import { useGeneral } from '../../util/hooks/useGeneral';
import { useDispatch, useSelector } from 'react-redux';
import { closeModal } from '../../actions/general';
import NormalSolveLayout from './normal_solve_layout/NormalSolveLayout';
import SmartSolveLayout from './smart_solve_layout/SmartSolveLayout';
import { bucketHasMethodSteps } from '../../../shared/util/solve/solve_steps';
import SolveCubeTag from './solve_cube/SolveCubeTag';
import SolveStanding from './solve_standing/SolveStanding';
import { getSolveDb } from '../../db/solves/init';
import { forgetSolves } from '../../lib/saved_solves/store';
import { emitEvent } from '../../util/event_handler';
import { toastError } from '../../util/toast';
import { useTranslation } from 'react-i18next';
import { canReadSync } from '../../lib/sync-gate';
import { isNetworkError } from '../../util/network-error';
import { isSolvePendingSync } from '../../util/offline-queue';
import { ensureLocalStepRows, queuedAnalysisMethod, solveReadyToShow } from '../../db/solves/local-analysis';
import { cardSource, DetailState, detailStateForDeviceRow } from './util/card_source';

const b = block('solve-info');

/**
 * The local row, with its breakdown worked out on the device when the server's has not
 * arrived yet (a smart cube solve timed without a connection). Without it every tab of the
 * smart solve card was empty offline. See db/solves/local-analysis.ts.
 */
async function fetchLocalSolveWithSteps(id: string): Promise<Solve | null> {
	const local = fetchSolve(id);
	if (!local) return null;
	const method = await queuedAnalysisMethod(id);
	return ensureLocalStepRows(id, method) || local;
}

export interface SolveLayoutProps {
	solve: Solve;
	dbSolve: Solve;
	effSolve: Solve;
	user: any;
	disabled: boolean;
	editMode: boolean;
	mobileMode: boolean;
	toggleEditMode: () => void;
	togglePlusTwo: () => void;
	toggleDnf: () => void;
	deleteSolve: () => void;
	handleChange: (e: any) => void;
	handleDone: () => void;
	onComplete?: (data?: any) => void;
	time: string;
	cubeTypeInfo: any;
	endedAt: Date;
	isSystemDnf: boolean;
	plusTwo: boolean;
	dnf: boolean;
	/** The cube the solve was made with (SolveCubeTag), null when there is nothing to show. */
	cubeTag: React.ReactNode;
	/** The smart layout's first tab. */
	initialTab?: SmartSolveTab;
	/** The line under the time (SolveStanding), null for a solve not on this device. */
	standing: React.ReactNode;
	/** The moves of a light device row: being fetched, or out of reach offline (card_source.ts). */
	detailState: DetailState;
}

export type SmartSolveTab = 'overview' | 'stats' | 'solution';

interface Props extends IModalProps {
	solveId: string;
	solve?: Solve;
	disabled?: boolean;
	closeModal?: () => void;
	/** A shared link opens on the replay: that is what its viewer came to see. */
	initialTab?: SmartSolveTab;
}

export default function SolveInfo(props: Props) {
	const { solveId, disabled, onComplete, initialTab } = props;

	const { t } = useTranslation();
	const dispatch = useDispatch();
	const mobileMode = useGeneral('mobile_mode');
	const me = useSelector((state: any) => state.account.me);

	// A solve on this device draws at once and the server's answer refreshes it behind:
	// waiting for that answer put a spinner in the card on every open. Not for `disabled`,
	// which is someone else's solve or the shared page, and that page renders on the server.
	const [deviceSolve] = useState(() => (disabled ? null : solveReadyToShow(solveId)));
	const [loading, setLoading] = useState(!deviceSolve);
	const [solve, setSolve] = useState<Solve>(deviceSolve || props.solve);
	const [editMode, setEditMode] = useState(false);
	const [dbSolve, setDbSolve] = useState<Solve>(deviceSolve);
	// The device's row is drawn first; a light one waits for the server for its moves.
	const [detailState, setDetailState] = useState<DetailState>(() => detailStateForDeviceRow(deviceSolve, true));

	// The card can be used before an answer arrives, so an answer may be out of date by then.
	const shownIdRef = useRef(solveId);
	const editModeRef = useRef(editMode);
	editModeRef.current = editMode;

	useSolveDb();
	useEffect(() => {
		updateSolve();
	}, []);

	// Not every opener knows whose solve it is (the list of an average on someone's profile does not).
	const othersSolve = !!solve?.user_id && solve.user_id !== me?.id;
	// Someone else's solve can come without its owner: then no name, never the viewer's.
	const user = solve?.user || (othersSolve ? undefined : me);

	function updateSolve(targetSolveId?: string) {
		const id = targetSolveId || shownIdRef.current;
		shownIdRef.current = id;

		// Basic user: the device's row. The server is asked only for what that row does not
		// keep (an older smart solve's moves), or for a solve that is not on this device.
		if (!canReadSync()) {
			void fetchLocalSolveWithSteps(id).then((localSolve) => {
				if (shownIdRef.current !== id) return;
				if (localSolve) {
					setDbSolve(localSolve);
					setSolve(localSolve);
					if (cardSource(false, localSolve) === 'device-then-server') {
						setDetailState('loading');
						setLoading(false);
						fetchFromServer(id, true);
						return;
					}
					setDetailState(null);
				} else if (!solve) {
					// A card on a profile: the solve is someone else's, so it was never on this
					// device, and the card handed over only its id. Drawing without it took the
					// whole page down. Reading a public solve is open to everyone.
					fetchFromServer(id);
					return;
				}
				setLoading(false);
			});
			return;
		}

		fetchFromServer(id);
	}

	/**
	 * `keepDevice`: the device's row is already shown and only its moves are asked for. A
	 * failure of any kind leaves it shown: a Basic member's solve can be on this device alone.
	 */
	function fetchFromServer(id: string, keepDevice = false) {
		const query = gql`
			${SOLVE_WITH_USER_FRAGMENT}

			query Query($id: String) {
				solve(id: $id) {
					...SolveWithUserFragment
				}
			}
		`;

		const solveQuery = gqlQuery<{ solve: Solve }>(
			query,
			{
				id,
			},
			'no-cache'
		);

		solveQuery.then((res) => {
			if (shownIdRef.current !== id) return;
			setDbSolve(fetchSolve(id));
			// An edit begun before this answer keeps what was typed; Done fetches again.
			if (!editModeRef.current) setSolve(res.data.solve);
			setDetailState(null);
			setLoading(false);
		}).catch(async (err) => {
			if (shownIdRef.current !== id) return;

			// Delete ONLY on an authoritative server verdict: the request reached the
			// GraphQL layer and the server explicitly said NOT_FOUND. Every ambiguous
			// failure (offline, 5xx, auth hiccup, engine-specific fetch errors) must
			// fall back to local data — treating "unknown" as "deleted" wiped solves
			// on offline iOS, where WebKit's fetch failure message ("Load failed")
			// didn't match the old Chromium-only "Failed to fetch" check.
			const isNotFoundVerdict =
				!isNetworkError(err) &&
				(err?.graphQLErrors || []).some((e: any) => e?.extensions?.code === 'NOT_FOUND');

			// Only the moves were asked for: the row stays, and the tab says they could not be
			// fetched (a server that does not have the solve has no moves to give either).
			if (keepDevice) {
				setDetailState(isNotFoundVerdict ? null : 'offline');
				return;
			}

			if (!isNotFoundVerdict) {
				const localSolve = await fetchLocalSolveWithSteps(id);
				if (localSolve) {
					setDbSolve(localSolve);
					setSolve(localSolve);
					setDetailState(detailStateForDeviceRow(localSolve, false));
					setLoading(false);
					return;
				}
				// Nothing local to show either: close quietly, never delete on ambiguity
				setLoading(false);
				onComplete ? onComplete() : dispatch(closeModal());
				return;
			}

			// NOT_FOUND also fires for a solve that never reached the server yet — it's
			// still sitting in the offline queue waiting for its first sync. Without this
			// check, opening a queued smart-cube solve's detail view deleted the only copy
			// of it the instant the modal loaded, before the queue ever got a chance to
			// send it.
			if (await isSolvePendingSync(id)) {
				const localSolve = await fetchLocalSolveWithSteps(id);
				if (localSolve) {
					setDbSolve(localSolve);
					setSolve(localSolve);
					setDetailState(detailStateForDeviceRow(localSolve, false));
				}
				setLoading(false);
				return;
			}

			// Actual NOT_FOUND: deleted from another device
			const localSolve = fetchSolve(id);
			if (localSolve) {
				getSolveDb().remove(localSolve);
				emitEvent('solveDbUpdatedEvent', localSolve);
			}
			forgetSolves([id]);

			toastError(t('solve_info.deleted_from_other_device'));
			onComplete ? onComplete() : dispatch(closeModal());
		});
	}

	function togglePlusTwo() {
		togglePlusTwoSolveDb(dbSolve);
	}

	function toggleDnf() {
		toggleDnfSolveDb(dbSolve);
	}

	async function handleDeleteSolve() {
		const solveToDelete = dbSolve || solve;
		if (!solveToDelete) return;

		// Get next solve BEFORE deleting
		const adjacentSolve = fetchAdjacentSolve(solveToDelete);

		// Honours confirm_delete_solve: the confirm modal stacks over this card. Cancelled,
		// the card stays on the same solve.
		if (!(await deleteSolveDb(solveToDelete))) return;

		// An answer still on its way is about the solve that just went.
		shownIdRef.current = adjacentSolve?.id || null;

		// If there's a next solve, navigate to it
		if (adjacentSolve) {
			const ready = solveReadyToShow(adjacentSolve.id);
			if (ready) {
				setSolve(ready);
				setDbSolve(ready);
				setDetailState(detailStateForDeviceRow(ready, true));
			} else {
				setLoading(true);
			}
			updateSolve(adjacentSolve.id);
		} else {
			// Last solve deleted, close modal
			onComplete?.();
		}
	}

	function handleChange(e) {
		const { name, value } = e.target;
		setSolve((prev) => ({ ...prev, [name]: value }));
		updateSolveDb(dbSolve, {
			[name]: value,
		});
	}

	/** "Saved with the wrong cube": moves the solve to another cube of its puzzle (design 4.3). */
	function changeCube(cubeId: string | null) {
		if (!dbSolve) return;
		updateSolveDb(dbSolve, { cube_id: cubeId });
		// updateSolveDb replaced the stored document; keep editing the fresh one.
		const fresh = fetchSolve(dbSolve.id);
		if (fresh) setDbSolve(fresh);
		setSolve((prev) => (prev ? { ...prev, cube_id: cubeId } : prev));
	}

	function toggleEditMode() {
		if (editMode) {
			updateSolve();
		}

		setEditMode(!editMode);
	}

	function handleDone() {
		// SolveInfo is not always inside a modal: the shared /solve/:code page embeds it
		// directly, and there closeModal() has nothing to close, so Done did nothing at
		// all. Every other exit path in this file already prefers onComplete; this one
		// was the exception.
		if (onComplete) {
			onComplete();
			return;
		}

		dispatch(closeModal());
	}

	if (loading) {
		return (
			<div className={b({ loading: true })}>
				<Loading />
			</div>
		);
	}

	const effSolve = dbSolve || solve;

	const plusTwo = effSolve.plus_two;
	const dnf = effSolve.dnf;
	const cubeType = solve.cube_type;
	const endedAt = new Date(Number(solve.ended_at));
	const isSmartCube = solve.is_smart_cube;
	// Only the owner's local row can be relabelled; the server stores it through updateSolve.
	const cubeEditable = !!dbSolve && !disabled && !!me && (!effSolve.user_id || effSolve.user_id === me.id);
	const cubeTag = (
		<SolveCubeTag
			solve={effSolve}
			serverSolve={solve}
			smart={!!isSmartCube}
			editable={cubeEditable}
			onChange={changeCube}
		/>
	);
	const isSystemDnf = effSolve.dnf && effSolve.raw_time === 0;
	// Measured against this device's history, so only for a solve that is in it: someone
	// else's shared solve has none here to compare with.
	const standing = dbSolve ? <SolveStanding solve={dbSolve} /> : null;

	const time = getTimeString(effSolve.time);
	const baseCubeTypeInfo = getCubeTypeInfoById(cubeType);
	const bucketLabel = getCubeTypeBucketLabel(cubeType, solve.scramble_subset);
	const cubeTypeInfo = baseCubeTypeInfo ? { ...baseCubeTypeInfo, name: bucketLabel || baseCubeTypeInfo.name } : baseCubeTypeInfo;

	const layoutProps: SolveLayoutProps = {
		solve,
		dbSolve,
		effSolve,
		user,
		disabled: !!disabled || othersSolve,
		editMode,
		mobileMode,
		toggleEditMode,
		togglePlusTwo,
		toggleDnf,
		deleteSolve: handleDeleteSolve,
		handleChange,
		handleDone,
		onComplete,
		time,
		cubeTypeInfo,
		endedAt,
		isSystemDnf,
		plusTwo: !!plusTwo,
		dnf: !!dnf,
		cubeTag,
		initialTab,
		standing,
		detailState,
	};

	// Every tab of the smart layout is a method breakdown, and only 3x3 solves get one. A 2x2
	// smart cube solve (GAN 251 UI, MoYu WCU_MY22) would open on empty charts and a 3x3 replay.
	if (isSmartCube && bucketHasMethodSteps(cubeType, solve.scramble_subset)) {
		return <SmartSolveLayout {...layoutProps} />;
	}

	return <NormalSolveLayout {...layoutProps} />;
}
