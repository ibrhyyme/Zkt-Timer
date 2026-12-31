import React, { useState, useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { useDispatch } from 'react-redux';
import { useTranslation } from 'react-i18next';
import './Sessions.scss';
import { Plus } from 'phosphor-react';
import CubePicker from '../common/cube_picker/CubePicker';
import SubsetPicker from '../timer/header_control/SubsetPicker';
import BucketPicker from '../timer/header_control/BucketPicker';
import TimeChart from '../modules/time_chart/TimeChart';
import History from '../modules/history/History';
import Input from '../common/inputs/input/Input';
import { openModal } from '../../actions/general';
import CreateNewSession from './new_session/CreateNewSession';
import SplitSession from './split_session/SplitSession';
import { formatInteger } from '../../util/locale_format';
import { DndContext, DragEndEvent, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import Session from './session/Session';
import { fetchSessionById, fetchSessions, getCubeBucketsFromSession } from '../../db/sessions/query';
import { fetchLastBucketForSession } from '../../db/solves/query';
import { getUniqueCubeTypes, getSubsetsForBuckets } from '../../util/cubes/util';
import { toStoredSubset } from '../../../shared/solve';
import { reorderSessions, updateSessionDb, deleteSessionDb, mergeSessionsDb, bulkDeleteSessionsDb } from '../../db/sessions/update';
import { useGeneral } from '../../util/hooks/useGeneral';
import block from '../../styles/bem';
import { useSessionDb } from '../../util/hooks/useSessionDb';
import { useSolveDb } from '../../util/hooks/useSolveDb';
import PageTitle from '../common/page_title/PageTitle';
import Button from '../common/button/Button';
import Module from '../common/module/Module';
import TimeDistro from '../modules/time_distro/TimeDistro';
import QuickStats from '../modules/quick_stats/QuickStats';
import ModuleHeaderMenu from '../timer/tiles/ModuleHeaderMenu';
import { TimerModuleType } from '../timer/@types/enums';
import SolvesPerDay from '../modules/solves_per_day/SolvesPerDay';
import { useSettings } from '../../util/hooks/useSettings';
import { setCurrentSession } from '../../db/settings/update';
import ConfirmModal from '../common/confirm_modal/ConfirmModal';
import { toastSuccess, toastError } from '../../util/toast';

const b = block('sessions');

interface SortableItemProps {
	session: any;
	selectedSessionId: string;
	selectSession: (e: any, id: any) => void;
	setSelectedSessionId: React.Dispatch<React.SetStateAction<string>>;
	multiSelectedIds: Set<string>;
	selecting: boolean;
}

function SortableItem({ session, selectedSessionId, selectSession, setSelectedSessionId, multiSelectedIds, selecting }: SortableItemProps) {
	// No dragging while picking rows to delete: a tap is a toggle then
	const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: session.id, disabled: selecting });
	return (
		<Session
			setSelectedSessionId={setSelectedSessionId}
			session={session}
			selectedSessionId={selectedSessionId}
			selectSession={selectSession}
			isMultiSelected={multiSelectedIds.has(session.id)}
			selecting={selecting}
			sortable={{
				setNodeRef,
				listeners,
				// Translate, not Transform: rows differ in height and a scale would squash them
				style: { transform: CSS.Translate.toString(transform), transition },
				dragging: isDragging,
			}}
		/>
	);
}

// Kept from react-sortable-hoc's default: never start a drag from a form control (the
// "N types" chip is a button).
const SORT_CANCEL_TAGS = ['input', 'textarea', 'select', 'option', 'button'];

function startsOnFormControl(event: any) {
	return SORT_CANCEL_TAGS.includes(String(event?.nativeEvent?.target?.tagName || '').toLowerCase());
}

class RowMouseSensor extends MouseSensor {
	static activators: typeof MouseSensor.activators = MouseSensor.activators.map(({ eventName, handler }) => ({
		eventName,
		handler: (event, options) => !startsOnFormControl(event) && handler(event, options),
	}));
}

class RowTouchSensor extends TouchSensor {
	static activators: typeof TouchSensor.activators = TouchSensor.activators.map(({ eventName, handler }) => ({
		eventName,
		handler: (event, options) => !startsOnFormControl(event) && handler(event, options),
	}));
}

export default function Sessions() {
	const dispatch = useDispatch();
	const { t, i18n } = useTranslation();

	useSessionDb();
	// The default stats bucket (fetchLastBucketForSession below) is read from the solve
	// DB during render, so deleting solves on this page has to re-render it.
	const solveUpdate = useSolveDb();

	const mobileMode = useGeneral('mobile_mode');
	const currentSessionId = useSettings('session_id');

	// The thresholds react-sortable-hoc had: a 200 ms press on phones, a 5 px move on desktop
	const activationConstraint = mobileMode ? { delay: 200, tolerance: 5 } : { distance: 5 };
	const sensors = useSensors(
		useSensor(RowMouseSensor, { activationConstraint }),
		useSensor(RowTouchSensor, { activationConstraint })
	);

	const [selectedSessionId, setSelectedSessionId] = useState<string>(currentSessionId);
	const [multiSelectedIds, setMultiSelectedIds] = useState<Set<string>>(new Set());
	// Bulk delete mode: opened by the "Select" button (Ctrl+click still opens it on desktop,
	// but nobody found that on their own) and a tap on a row toggles it.
	const [selecting, setSelecting] = useState(false);
	const [pendingBulkDelete, setPendingBulkDelete] = useState<string[] | null>(null);
	const [cubeType, setCubeType] = useState('');
	const [scrambleSubset, setScrambleSubset] = useState<string | null>(null);
	const [isEditingName, setIsEditingName] = useState(false);
	const [tempSessionName, setTempSessionName] = useState('');

	const allSessions = fetchSessions();
	let session = fetchSessionById(selectedSessionId);

	// Fallback mechanism: If selected session is missing, try to find a valid one
	if (!session && allSessions.length > 0) {
		session = fetchSessionById(currentSessionId);
		if (!session) {
			session = allSessions[0];
		}
	}

	// Shows a session in the panel together with the bucket it was last solved in. Every
	// place that moves the selection goes through here: a cube type filter left over from
	// the session shown before (2x2 after deleting a split-off 2x2 session) matched nothing
	// in the new one, and its stats, solves and charts all read empty.
	function showSession(id: string) {
		const lastBucket = fetchLastBucketForSession(id);
		const lastCubeType = lastBucket?.cube_type || 'wca';
		// One render, not three: these often run outside a React event handler
		ReactDOM.unstable_batchedUpdates(() => {
			setSelectedSessionId(id);
			setCubeType(lastCubeType);
			setScrambleSubset(lastBucket?.scramble_subset ?? (lastCubeType === 'wca' ? '333' : null));
		});
	}

	useEffect(() => {
		if (session && session.id !== selectedSessionId) {
			showSession(session.id);
		}
	}, [session, selectedSessionId]);

	function selectSession(e, id) {
		let target = e?.target;
		while (target) {
			if (target && target.classList && target.classList.contains(block('common-dropdown')())) {
				return;
			}

			target = target.parentNode;
		}

		// Bulk delete mode, or Ctrl+Click which opens it
		if (selecting || (e && (e.ctrlKey || e.metaKey))) {
			setSelecting(true);
			setMultiSelectedIds((prev) => {
				const next = new Set(prev);
				if (next.has(id)) {
					next.delete(id);
				} else {
					next.add(id);
				}
				return next;
			});
			return;
		}

		// Normal click: clear multi-select
		setMultiSelectedIds(new Set());
		setIsEditingName(false);
		showSession(id);
	}

	function handleCubeTypeChange(cubeTypeId: string, subset?: string | null) {
		setCubeType(cubeTypeId);
		if (subset !== undefined) {
			setScrambleSubset(subset);
			return;
		}
		// For new cube_type: auto-select first bucket subset in session
		const buckets = session ? getCubeBucketsFromSession(session) : [];
		const subs = getSubsetsForBuckets(cubeTypeId, buckets);
		setScrambleSubset(subs[0]?.id ?? null);
	}

	function startEditingName() {
		setTempSessionName(session.name);
		setIsEditingName(true);
	}

	function saveSessionName() {
		updateSessionDb(session, {
			name: tempSessionName,
		});
		setIsEditingName(false);
	}

	function handleNameChange(e) {
		setTempSessionName(e.target.value);
	}

	function openCreateNewSession() {
		dispatch(
			openModal(<CreateNewSession />, {
				compact: true,
				width: 420,
				title: t('sessions.create_new_session_title'),
				description: t('sessions.create_new_session_desc'),
				onComplete: (session) => {
					showSession(session.id);
				},
			})
		);
	}

	function onDragEnd({ active, over }: DragEndEvent) {
		if (!over || active.id === over.id) return;
		const oldIndex = allSessions.findIndex((s) => s.id === active.id);
		const newIndex = allSessions.findIndex((s) => s.id === over.id);
		if (oldIndex < 0 || newIndex < 0) return;

		const sessions = arrayMove(allSessions, oldIndex, newIndex);
		const sessionIds = sessions.map((s) => s.id).filter(Boolean);

		reorderSessions(sessionIds);
	}

	function makeCurrent() {
		setCurrentSession(selectedSessionId);
		showSession(selectedSessionId);
	}

	// "Split session" (2.7-b): the reverse of merge. The new session is selected afterwards,
	// so removing a type from a session (K-6) is one more click on "Delete Session".
	function openSplitSession() {
		dispatch(
			openModal(<SplitSession session={session} />, {
				compact: true,
				width: 480,
				title: t('sessions.split_session'),
				description: t('sessions.split_session_desc'),
				onComplete: (result) => {
					const created = result?.session;
					if (!created) return;

					setMultiSelectedIds(new Set());
					setIsEditingName(false);
					showSession(created.id);

					toastSuccess(
						t('sessions.split_done', {
							count: result.moved || 0,
							countText: formatInteger(result.moved || 0, i18n.language),
							name: created.name,
						})
					);
				},
			})
		);
	}

	async function mergeSessions() {
		const currentSession = fetchSessionById(currentSessionId);
		dispatch(
			openModal(
				<ConfirmModal
					triggerAction={async () => {
						// Needs the server: a merge done offline was undone by the next sync
						const merged = await mergeSessionsDb(selectedSessionId, currentSessionId);
						if (merged) {
							showSession(currentSessionId);
						}
					}}
					buttonText={t('sessions.merge_sessions')}
					buttonProps={{
						danger: true,
					}}
				/>,
				{
					title: t('sessions.merge_sessions_title'),
					description: t('sessions.merge_confirm_desc', { source: session.name, target: currentSession.name }),
					compact: true,
					width: 420,
				}
			)
		);
	}

	async function deleteSession() {
		if (allSessions.length <= 1) {
			toastError(t('sessions.cannot_delete_last'));
			return;
		}

		async function triggerAction() {
			const id = session.id;
			const name = session.name;

			// The selection moves only once the server has agreed: without a connection the
			// delete is refused and nothing on screen may change.
			const deleted = await deleteSessionDb(session, () => {
				let updatedSessionId = currentSessionId;

				if (currentSessionId === id) {
					const fallback = allSessions.find((s) => s.id !== id);
					setCurrentSession(fallback.id);
					updatedSessionId = fallback.id;
				}

				showSession(updatedSessionId);
			});

			if (deleted) {
				toastSuccess(t('sessions.session_deleted', { name }));
			}
		}

		dispatch(
			openModal(
				<ConfirmModal
					triggerAction={triggerAction}
					buttonText={t('sessions.delete_session')}
				/>,
				{
					title: t('sessions.delete_session'),
					description: t('sessions.delete_confirm_desc', { name: session.name }),
					compact: true,
					width: 420,
				}
			)
		);
	}

	async function deleteSelectedSessions() {
		const idsToDelete = Array.from(multiSelectedIds);
		const remainingCount = allSessions.length - idsToDelete.length;

		if (remainingCount < 1) {
			toastError(t('sessions.cannot_delete_all'));
			return;
		}

		const sessionNames = idsToDelete
			.map((id) => allSessions.find((s) => s.id === id)?.name)
			.filter(Boolean)
			.join(', ');

		dispatch(
			openModal(
				<ConfirmModal
					triggerAction={async () => {
						// The second "are you sure" speaks of several sessions; one is
						// confirmed enough by typing the word, like "Delete Session".
						if (idsToDelete.length === 1) {
							await runBulkDelete(idsToDelete);
						}
					}}
					buttonText={t('sessions.delete_sessions')}
					buttonProps={{
						danger: true,
					}}
				/>,
				{
					title: t('sessions.delete_selected_title'),
					description: t('sessions.delete_selected_desc', { count: idsToDelete.length, names: sessionNames }),
					compact: true,
					width: 420,
					// Runs after this modal is closed. Closing pops the newest modal, so a second
					// one opened from triggerAction could land on the stack first and be the one
					// closed (it did: a passive-effect flush inside the click ran the opener early).
					onComplete: () => {
						if (idsToDelete.length > 1) {
							setPendingBulkDelete(idsToDelete);
						}
					},
				}
			)
		);
	}

	function exitSelecting() {
		setSelecting(false);
		setMultiSelectedIds(new Set());
	}

	async function runBulkDelete(idsToDelete: string[]) {
		let deleted = false;
		try {
			// Server first: without a connection nothing is deleted and the
			// selection stays as it was.
			deleted = await bulkDeleteSessionsDb(idsToDelete, () => {
				let updatedSessionId = currentSessionId;
				const deletingCurrent = idsToDelete.includes(currentSessionId);

				if (deletingCurrent) {
					const fallback = allSessions.find((s) => !idsToDelete.includes(s.id));
					setCurrentSession(fallback.id);
					updatedSessionId = fallback.id;
				}

				exitSelecting();
				showSession(updatedSessionId);
			});
		} catch (e) {
			console.error('bulkDeleteSessionsDb failed', e);
		}

		if (deleted) {
			toastSuccess(t('sessions.sessions_deleted', { count: idsToDelete.length }));
		}
	}

	// Escape leaves bulk delete mode on desktop. Captured before the modal's own Escape
	// handler runs, so a press that closes the delete confirmation keeps the selection.
	useEffect(() => {
		if (!selecting) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || document.querySelector(`.${block('modal')()}`)) return;
			exitSelecting();
		};
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	}, [selecting]);

	// Second confirmation modal: opens when pendingBulkDelete is set
	useEffect(() => {
		if (!pendingBulkDelete) return;

		const idsToDelete = pendingBulkDelete;
		setPendingBulkDelete(null);

		dispatch(
			openModal(
				<ConfirmModal
					hideInput
					triggerAction={() => runBulkDelete(idsToDelete)}
					buttonText={t('sessions.yes_delete')}
					buttonProps={{
						danger: true,
					}}
				/>,
				{
					title: t('sessions.are_you_sure'),
					description: t('sessions.bulk_delete_confirm'),
					compact: true,
					width: 420,
				}
			)
		);
	}, [pendingBulkDelete]);

	// Above the early return: hooks have to run on every render, and a render that finds
	// no session (an empty session list) used to skip these. getCubeBucketsFromSession
	// returns [] for a missing session.
	// Keyed on the solve DB counter as well: the buckets are derived from the session's
	// solves, so deleting the last solve of a cube type on this page has to drop that
	// bucket from the picker. The session object itself never changes when a solve goes.
	const sessionBuckets = useMemo(() => getCubeBucketsFromSession(session), [session, solveUpdate]);
	const defaultBucket = cubeType ? null : (session ? fetchLastBucketForSession(session.id) : null);
	const currentCube = String(cubeType || defaultBucket?.cube_type || '333');
	const effectiveSubset = scrambleSubset ?? defaultBucket?.scramble_subset ?? null;
	const uniqueSessionCubeTypes = useMemo(() => getUniqueCubeTypes(sessionBuckets), [sessionBuckets]);
	const subsetsForCurrentCube = useMemo(
		() => getSubsetsForBuckets(currentCube, sessionBuckets),
		[currentCube, sessionBuckets]
	);

	if (!session || !allSessions || !allSessions.length) {
		return null;
	}

	const fetchFilter: Record<string, any> = {
		session_id: selectedSessionId,
		cube_type: currentCube,
		scramble_subset: toStoredSubset(effectiveSubset),
	};

	const isCurrentSession = selectedSessionId === currentSessionId;
	const selectedCount = multiSelectedIds.size;

	// TODO NOW fix session stats. Replace with QuickStats with proper options
	const body = (
		<div className={b('info')}>
			<div className={b('top-row')}>
			<Module>
				<div className={b('info-container')}>
					<h3 className={b('info-title')}>{t('sessions.settings_title')}</h3>

					{/* Session Name */}
					<div className={b('info-section')}>
						<label className={b('info-label')}>{t('sessions.session_name')}</label>
						{isEditingName ? (
							<Input
								type="text"
								noMargin
								maxWidth
								placeholder={t('sessions.session_name_placeholder')}
								maxLength={200}
								value={tempSessionName}
								onChange={handleNameChange}
							/>
						) : (
							<div className={b('session-name-display')}>{session.name}</div>
						)}
					</div>

					{/* Action Buttons */}
					<div className={b('info-actions')}>
						{isEditingName ? (
							<Button
								text={t('sessions.done')}
								onClick={saveSessionName}
								disabled={!tempSessionName.trim()}
								primary
								noMargin
							/>
						) : (
							// One primary in the row: Rename on the current season, Make current
							// (the main action there) on any other. Split is secondary, Delete danger.
							<Button
								text={t('sessions.rename')}
								onClick={startEditingName}
								primary={isCurrentSession}
								gray={!isCurrentSession}
								noMargin
							/>
						)}
						{!isEditingName && sessionBuckets.length > 1 && (
							<Button
								text={t('sessions.split_session')}
								onClick={openSplitSession}
								gray
								noMargin
							/>
						)}
						{!isCurrentSession && !isEditingName && (
							<Button
								text={t('sessions.make_current')}
								onClick={makeCurrent}
								primary
								noMargin
							/>
						)}
						{!isCurrentSession && !isEditingName && (
							<Button
								text={t('sessions.merge_session')}
								onClick={mergeSessions}
								warning
								noMargin
							/>
						)}
						{!isEditingName && (
							<Button
								text={t('sessions.delete_session')}
								onClick={deleteSession}
								danger
								noMargin
							/>
						)}
					</div>
				</div>
			</Module>

			{/* Columns of numbers, not charts: these two stay readable in a narrow
			    track, so they take the space next to the settings panel. */}
			<Module smallPadding>
				{/* Same gear as the timer's stats module (K-12): one table layout for both,
				    edited in the same modal; here it reads the session being inspected. */}
				<div className={b('quick-stats')}>
					<div className={b('quick-stats-head')}>
						<h3 className={b('quick-stats-title')}>{t('timer_modules.stats')}</h3>
						<ModuleHeaderMenu
							moduleType={TimerModuleType.STATS}
							className={b('quick-stats-gear')}
							align="right"
						/>
					</div>
					<div className={b('quick-stats-body')}>
						<QuickStats filterOptions={fetchFilter} />
					</div>
				</div>
			</Module>
			<Module smallPadding>
				<History filterOptions={fetchFilter} />
			</Module>
			</div>

			{/* The bucket picker gets a block of its own. Stacked under the settings
			    panel it dropped out of the fixed row height as soon as that panel grew
			    (a session that is not the current one adds two more buttons), and the
			    filter bar disappeared from the page. */}
			<Module>
				<div className={b('stats-header')}>
					<div className={b('stats-picker')}>
						<label className={b('stats-label')}>{t('sessions.statistics')}</label>
						{mobileMode ? (
							<>
								<CubePicker
									value={currentCube}
									cubeTypes={uniqueSessionCubeTypes}
									onChange={(ct) => handleCubeTypeChange(ct.id)}
									dropdownProps={{ openLeft: true }}
								/>
								<SubsetPicker
									subsets={subsetsForCurrentCube}
									selectedSubset={effectiveSubset}
									// With its cube: a null subset alone would fall back to the default bucket's
									onChange={(subset) => handleCubeTypeChange(currentCube, subset)}
								/>
							</>
						) : (
							<BucketPicker
								cubeType={currentCube}
								subset={effectiveSubset}
								cubeTypes={uniqueSessionCubeTypes}
								subsetsOf={(type) => getSubsetsForBuckets(type, sessionBuckets)}
								onChange={handleCubeTypeChange}
							/>
						)}
					</div>
				</div>
			</Module>

			{/* The charts need horizontal room, so they get a row to themselves. */}
			<div className={b('stats')}>
				<Module smallPadding>
					<TimeChart filterOptions={fetchFilter} />
				</Module>
				<Module smallPadding>
					<TimeDistro filterOptions={fetchFilter} />
				</Module>
				<Module smallPadding>
					<SolvesPerDay days={30} filterOptions={fetchFilter} />
				</Module>
			</div>
		</div>
	);


	return (
		<div className={b({ mobile: mobileMode })}>
			<PageTitle desktop pageName={t('sessions.page_title')} />
			<div className={b('body')}>
				<div className={b('sessions-container')}>
					{selecting ? (
						<div className={b('select-bar')}>
							<Button
								gray
								large={!mobileMode}
								text={t('sessions.select_cancel')}
								onClick={exitSelecting}
								type="button"
								noMargin
							/>
							<span className={b('select-count')}>
								{selectedCount
									? t('sessions.selected_count', { count: selectedCount })
									: t('sessions.select_prompt')}
							</span>
							<Button
								danger
								large={!mobileMode}
								text={t('sessions.delete_selected_short', { count: selectedCount })}
								onClick={deleteSelectedSessions}
								disabled={!selectedCount}
								type="button"
								noMargin
							/>
						</div>
					) : (
						<div className={b('list-head')}>
							<Button
								primary
								large={!mobileMode}
								text={t('sessions.new_session')}
								onClick={openCreateNewSession}
								type="button"
								icon={<Plus weight="bold" />}
								noMargin
							/>
							{allSessions.length > 1 && (
								<Button
									gray
									large={!mobileMode}
									text={t('sessions.select')}
									onClick={() => setSelecting(true)}
									type="button"
									noMargin
								/>
							)}
						</div>
					)}
					<DndContext
						sensors={sensors}
						collisionDetection={closestCenter}
						// Phones lay the list out in two columns, so a row may move both ways there
						modifiers={mobileMode ? undefined : [restrictToVerticalAxis]}
						onDragEnd={onDragEnd}
					>
						<SortableContext
							items={allSessions.map((s) => s.id)}
							strategy={mobileMode ? rectSortingStrategy : verticalListSortingStrategy}
						>
							<div className={b('list')}>
								{allSessions.map((s) => (
									<SortableItem
										key={s.id}
										setSelectedSessionId={setSelectedSessionId}
										session={s}
										selectedSessionId={selectedSessionId}
										selectSession={selectSession}
										multiSelectedIds={multiSelectedIds}
										selecting={selecting}
									/>
								))}
							</div>
						</SortableContext>
					</DndContext>
				</div>
				<div>{body}</div>
			</div>
		</div>
	);
}
