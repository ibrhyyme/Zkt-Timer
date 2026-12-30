/**
 * AlgSetPage: one set's page, /trainer/sets/:code (trainer-sets 7.4, 7.7, 7.8, 6.6, 9.3). A
 * category's page with the set's cases, grouped by category.
 *
 * Who sees which button:
 *   owner: Start, Endless (3x3 cases, on a smart cube), Add algorithms, Share (a private set first offers to open sharing), Edit,
 *          Reset link, Reorder, Delete; in an open case another algorithm and "Remove from set".
 *   others: Start, Endless, Save / Remove from my sets, Report; Share only on a public set (a link set is
 *          the owner's to pass on, 7.4).
 *   signed out: read only; Start, Endless and Save lead to the login page and back.
 *
 * Loading: the device copy paints at once, the server copy follows (9.3). Rows whose algorithm
 * changed since the device copy carry "Algorithm changed" once. Offline without a copy, or a set
 * that cannot be opened, says so; the server answers the same NOT_FOUND for gone, private and
 * hidden sets, so the page cannot tell them apart either.
 *
 * Statistics stay the device's (6.6): each row shows the mark and the times of its algorithm
 * text, the same key the normal trainer uses (trainerAlgText).
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useDispatch} from 'react-redux';
import {Link, useHistory, useLocation} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {
	ArrowsDownUp,
	BookmarkSimple,
	CircleNotch,
	DotsThreeVertical,
	EyeSlash,
	Flag,
	Info,
	LinkSimple,
	PencilSimple,
	Plus,
	Trash,
	WifiSlash,
} from 'phosphor-react';
import type {Icon} from 'phosphor-react';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import ConfirmModal from '../../common/confirm_modal/ConfirmModal';
import PageTitle from '../../common/page_title/PageTitle';
import {anchorOf} from '../../common/action_menu/ActionMenu';
import {openModal} from '../../../actions/general';
import {useTrainerContext} from '../TrainerContext';
import StudyModeSwitch from '../hub/StudyModeSwitch';
import {studySwitchPlacement} from '../hub/hub_rules';
import CaseBrowser, {CaseProgress, useCaseList} from '../panels/algorithm_selector/CaseBrowser';
import StudyBar from '../panels/algorithm_selector/StudyBar';
import {useMe} from '../../../util/hooks/useMe';
import {useSsr} from '../../../util/hooks/useSsr';
import {useGeneral} from '../../../util/hooks/useGeneral';
import {useIsMobile} from '../../../util/hooks/useIsMobile';
import {useOnlineStatus} from '../../../util/hooks/useOnlineStatus';
import {useTrainerDb} from '../../../util/hooks/useTrainerDb';
import {hapticImpact} from '../../../util/native-plugins';
import {toastError} from '../../../util/toast';
import {getGqlErrorMessage} from '../../../util/gql-error';
import {algToId} from '../../../util/trainer/algorithm_engine';
import {caseRows, caseTitle} from '../../../util/trainer/case_rows';
import type {CaseRow} from '../../../util/trainer/case_rows';
import {cardOf} from '../../../util/trainer/study_summary';
import {canStudyWithSmartCube, checkedKey, startSetStudyPayload, trainerAlgText} from '../../../util/trainer/set_queue';
import {MY_SETS_PATH, COMMUNITY_PATH, buildSetPath, keepLanguageParam, parseSetPath, setPathSegment} from '../../../util/trainer/url/trainer_url';
import {getBestTime} from '../hooks/useAlgorithmData';
import {endlessSetPath} from '../drills/drill_modes';
import {
	removeAlgSetItems,
	reorderAlgSetItems,
	reportAlgSet,
	saveAlgSet,
	unsaveAlgSet,
	updateAlgSetItem,
} from '../../../lib/alg_sets/api';
import {loadAlgSet, peekCachedAlgSet, rememberAlgSet, forgetAlgSet, toStudySet} from '../../../lib/alg_sets/loader';
import {readSetSelection, writeSetSelection} from '../../../lib/alg_sets/selection';
import {algSetCaseKey} from '../../../../shared/trainer/alg_sets';
import {addSavedSet, removeSavedSet, upsertOwnSet} from '../../../lib/alg_sets/store';
import {algSetSsrKey, type AlgSetSsrPreview} from './ssr';
import {OwnerChip, SetFrame, VisibilityTag, type SheetAction} from './parts';
import {groupItemsByCategory, loginRedirectPath} from './set_ui';
import {useSetActions} from './set_actions';
import {useShareAlgSet} from './share';
import SetOrder from './SetOrder';
import ReportSheet from './ReportSheet';
import type {AlgSetData, AlgSetItemData} from '../../../lib/alg_sets/types';
import './AlgSets.scss';

const b = block('alg-sets');
const cases = block('trainer-cases');

type Status = 'loading' | 'ready' | 'not_found' | 'offline' | 'error';

interface ViewState {
	code: string;
	set: AlgSetData | null;
	status: Status;
	fromCache: boolean;
	changed: Set<string>;
}

/** A row's key: the case, not the algorithm (a changed algorithm keeps the pick). */
function itemKey(item: AlgSetItemData): string {
	return algSetCaseKey(item.category, item.case_name);
}

/** The set's rows in the table's shape, category by category. */
function setRows(items: AlgSetItemData[]): CaseRow[] {
	const inOrder = groupItemsByCategory(items).flatMap((group) => group.items);
	return caseRows(
		inOrder.map((item) => {
			const algorithm = trainerAlgText(item.algorithm);
			return {category: item.category, subset: item.subset || '', name: item.case_name, algorithm, algId: algToId(algorithm)};
		}),
		'category'
	);
}

/** A button of the page: in the filters' row on a computer, an icon in the header on a phone. */
interface PageAction {
	icon: Icon;
	label: string;
	filled?: boolean;
	/** The icon alone on a computer too. */
	bare?: boolean;
	disabled?: boolean;
	title?: string;
	onClick: (e: React.MouseEvent<HTMLElement>) => void;
}

export default function AlgSetPage() {
	const {t} = useTranslation();
	const history = useHistory();
	const location = useLocation();
	const reduxDispatch = useDispatch();
	const {dispatch} = useTrainerContext();
	const me = useMe();
	const online = useOnlineStatus();
	const dbVersion = useTrainerDb();
	const phone = useIsMobile();
	const switchRow = studySwitchPlacement('set', useGeneral('mobile_mode')) === 'row';
	const actions = useSetActions();
	const share = useShareAlgSet();

	const code = parseSetPath(location.pathname)?.code || '';
	const [preview] = useSsr<AlgSetSsrPreview | null>(algSetSsrKey(code));

	const [view, setView] = useState<ViewState>(() => {
		const cached = peekCachedAlgSet(code);
		return {code, set: cached, status: cached ? 'ready' : 'loading', fromCache: !!cached, changed: new Set()};
	});
	const [reported, setReported] = useState(false);
	const [busy, setBusy] = useState<string | null>(null);
	const [sorting, setSorting] = useState(false);
	const [groups, setGroups] = useState<string[]>([]);
	const scrollRef = useRef<HTMLDivElement>(null);
	const textsRef = useRef<HTMLDivElement>(null);
	/** The page itself moved to a new code (reset link, or the server knew the set under a new one). */
	const ownCodeChange = useRef<string | null>(null);

	const meId = me?.id || null;

	useEffect(() => {
		if (!code) return;
		if (ownCodeChange.current === code) {
			ownCodeChange.current = null;
			return;
		}
		let alive = true;
		const cached = peekCachedAlgSet(code);
		setView({code, set: cached, status: cached ? 'ready' : 'loading', fromCache: !!cached, changed: new Set()});
		setSorting(false);
		setGroups([]);
		setReported(false);

		loadAlgSet(code).then(({loaded, notFound}) => {
			if (!alive) return;
			if (loaded) {
				if (loaded.set.code && loaded.set.code !== code) {
					ownCodeChange.current = loaded.set.code;
					history.replace(buildSetPath(loaded.set));
				}
				setView({
					code: loaded.set.code || code,
					set: loaded.set,
					status: 'ready',
					fromCache: loaded.fromCache,
					changed: loaded.changed,
				});
				return;
			}
			if (cached && !notFound) return; // keep showing the device copy
			setView((prev) => ({
				...prev,
				set: null,
				status: notFound ? 'not_found' : typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
			}));
		});
		return () => {
			alive = false;
		};
		// A login or logout changes is_owner / is_saved: load again.
	}, [code, meId, history]);

	const set = view.set;

	// The address names the set by its current name: an old bare-code link, a rename or a
	// hand-typed slug is rewritten in place (same code, so nothing reloads). The history state
	// rides along (the picker's highlight ids).
	const shownCode = set?.code || null;
	const shownName = set?.name || null;
	useEffect(() => {
		if (!shownCode || shownCode !== code) return;
		const segment = parseSetPath(location.pathname)?.segment;
		if (segment && segment !== setPathSegment({code: shownCode, name: shownName})) {
			history.replace(buildSetPath({code: shownCode, name: shownName}) + location.search, location.state);
		}
	}, [shownCode, shownName, code, location.pathname, location.search, location.state, history]);

	const isOwner = !!set?.is_owner;
	const canWrite = online;
	const offlineNote = t('trainer.sets.offline_needed');
	const here = location.pathname + location.search;
	// Rows the picker just added get a short highlight (trainer-sets 5.5); the ids ride on the history entry.
	const justAdded = useMemo(() => {
		const ids = (location.state as {addedIds?: unknown} | undefined)?.addedIds;
		return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []);
	}, [location.state]);

	const items = useMemo(() => (set ? set.items.slice().sort((a, b2) => a.position - b2.position) : []), [set]);
	const itemOf = useMemo(() => new Map(items.map((item) => [itemKey(item), item])), [items]);
	const rows = useMemo(() => setRows(items), [items, dbVersion]);
	const categories = useMemo(() => new Set(rows.map((row) => row.category)), [rows]);
	// A picked category whose last case left the set goes with it.
	const shownGroups = useMemo(() => groups.filter((group) => categories.has(group)), [groups, categories]);
	const list = useCaseList(rows, shownGroups);
	const freshKeys = useMemo(
		() => new Set(items.filter((item) => justAdded.has(item.id)).map(itemKey)),
		[items, justAdded]
	);
	const notes = useMemo(
		() =>
			new Map(items.filter((item) => view.changed.has(item.id)).map((item) => [itemKey(item), t('trainer.sets.alg_changed')])),
		[items, view.changed, t]
	);

	// Picked rows for the next study, like the normal trainer's checks. Nothing picked = the
	// whole set. Kept per tab (lib/alg_sets/selection.ts) so the way back
	// from training and a reload of the study screen keep the same pick.
	const setId = set?.id || null;
	const [picked, setPicked] = useState<string[]>(() => readSetSelection(setId));
	useEffect(() => {
		setPicked(readSetSelection(setId));
	}, [setId]);
	// A row the owner removed drops out of the pick on its own.
	const pickedKeys = useMemo(() => {
		return new Set(picked.filter((key) => itemOf.has(key)));
	}, [picked, itemOf]);
	// The rows are drawn once: what they call reads the current pick from here.
	const pickedRef = useRef(pickedKeys);
	pickedRef.current = pickedKeys;

	const pick = useCallback(
		(changed: CaseRow[], on: boolean) => {
			const next = new Set(pickedRef.current);
			for (const row of changed) {
				if (on) next.add(checkedKey(row));
				else next.delete(checkedKey(row));
			}
			setPicked([...next]);
			writeSetSelection(setId, [...next]);
		},
		[setId]
	);

	function applySet(next: AlgSetData) {
		setView((prev) => ({...prev, set: next, status: 'ready', fromCache: false}));
		rememberAlgSet(next);
		if (next.is_owner) upsertOwnSet(next);
	}

	function fail(err: unknown) {
		toastError(getGqlErrorMessage(err, t, 'trainer.sets.load_error'));
	}

	// ── Actions ─────────────────────────────────────────────────────────

	function start() {
		if (!set) return;
		if (!me) {
			history.push(loginRedirectPath(here));
			return;
		}
		dispatch({type: 'START_SET_STUDY', payload: startSetStudyPayload(toStudySet(set), getBestTime, pickedKeys)});
	}

	function startEndless() {
		if (!set) return;
		history.push(me ? keepLanguageParam(endlessSetPath(set.code), location.search) : loginRedirectPath(here));
	}

	async function toggleSave() {
		if (!set) return;
		if (!me) {
			history.push(loginRedirectPath(here));
			return;
		}
		setBusy('save');
		try {
			if (set.is_saved) {
				await unsaveAlgSet(set.id);
				const next = {...set, is_saved: false, save_count: Math.max(0, set.save_count - 1)};
				setView((prev) => ({...prev, set: next}));
				removeSavedSet(set.id);
				forgetAlgSet(set.id);
			} else {
				await saveAlgSet(set.id);
				const next = {...set, is_saved: true, save_count: set.save_count + 1};
				setView((prev) => ({...prev, set: next}));
				addSavedSet(next);
				rememberAlgSet(next);
			}
			hapticImpact('light');
		} catch (err) {
			fail(err);
		} finally {
			setBusy(null);
		}
	}

	function report() {
		if (!set) return;
		reduxDispatch(
			openModal(
				<ReportSheet
					onSend={async (reason, note) => {
						await reportAlgSet(set.id, reason, note);
					}}
					onReported={() => setReported(true)}
				/>,
				{title: t('trainer.sets.report'), width: 460}
			)
		);
	}

	function edit() {
		if (!set) return;
		actions.openEdit(set, set.items, (next) => setView((prev) => ({...prev, set: {...next, items: set.items}})));
	}

	function shareOwn(e: React.MouseEvent<HTMLElement>) {
		if (!set) return;
		if (set.visibility === 'private') {
			actions.openMenu(
				t('trainer.sets.share'),
				[
					{
						id: 'open',
						label: t('trainer.sets.open_sharing'),
						icon: <LinkSimple size={18} weight="bold" />,
						disabled: !canWrite,
						note: offlineNote,
						onSelect: edit,
					},
				],
				anchorOf(e.currentTarget),
				t('trainer.sets.share_private_hint')
			);
			return;
		}
		share(set);
	}

	function ownerMenu(e: React.MouseEvent<HTMLElement>) {
		if (!set) return;
		const list: SheetAction[] = [
			{
				id: 'edit',
				label: t('trainer.sets.edit'),
				icon: <PencilSimple size={18} weight="bold" />,
				disabled: !canWrite,
				note: offlineNote,
				onSelect: edit,
			},
			{
				id: 'reorder',
				label: t('trainer.sets.reorder'),
				icon: <ArrowsDownUp size={18} weight="bold" />,
				disabled: !canWrite || items.length < 2,
				note: !canWrite ? offlineNote : undefined,
				onSelect: () => setSorting(true),
			},
		];
		if (set.visibility !== 'private') {
			list.push({
				id: 'reset',
				label: t('trainer.sets.reset_link'),
				icon: <LinkSimple size={18} weight="bold" />,
				disabled: !canWrite,
				note: offlineNote,
				onSelect: () =>
					actions.confirmResetLink(set, (next) => {
						ownCodeChange.current = next.code;
						setView((prev) => ({...prev, code: next.code, set: next}));
						history.replace(buildSetPath(next));
					}),
			});
		}
		list.push({
			id: 'delete',
			label: t('trainer.sets.delete'),
			icon: <Trash size={18} weight="bold" />,
			danger: true,
			disabled: !canWrite,
			note: offlineNote,
			onSelect: () => actions.confirmDelete(set, () => history.push(MY_SETS_PATH)),
		});
		actions.openMenu(set.name, list, anchorOf(e.currentTarget));
	}

	/** Gives the case another algorithm in the set. False when the server did not take it. */
	async function changeAlgorithm(item: AlgSetItemData, algorithm: string): Promise<boolean> {
		if (!set) return false;
		try {
			const updated = await updateAlgSetItem(item.id, algorithm);
			setView((prev) => {
				if (!prev.set || prev.set.id !== set.id) return prev;
				const next = {
					...prev.set,
					items: prev.set.items.map((row) =>
						row.id === item.id ? {...row, algorithm: updated.algorithm || algorithm} : row
					),
				};
				rememberAlgSet(next);
				return {...prev, set: next};
			});
			return true;
		} catch (err) {
			fail(err);
			return false;
		}
	}

	function removeItem(item: AlgSetItemData) {
		if (!set) return;
		const remove = async () => {
			try {
				applySet(await removeAlgSetItems(set.id, [item.id]));
			} catch (err) {
				throw new Error(getGqlErrorMessage(err, t, 'trainer.sets.load_error'));
			}
		};
		const title = t('trainer.sets.remove_from_set');
		reduxDispatch(
			openModal(<ConfirmModal hideInput buttonText={title} triggerAction={remove} />, {
				title,
				description: `${item.category}, ${caseTitle(item.case_name, t)}`,
				width: 420,
				compact: true,
			})
		);
	}

	async function saveOrder(ids: string[]) {
		if (!set) return;
		if (ids.join() === items.map((item) => item.id).join()) {
			setSorting(false);
			return;
		}
		setBusy('reorder');
		try {
			applySet(await reorderAlgSetItems(set.id, ids));
			setSorting(false);
		} catch (err) {
			fail(err);
		} finally {
			setBusy(null);
		}
	}

	function otherMenu(e: React.MouseEvent<HTMLElement>) {
		if (!set) return;
		const list: SheetAction[] = [
			{
				id: 'report',
				label: reported ? t('trainer.sets.reported') : t('trainer.sets.report'),
				icon: <Flag size={18} weight="bold" />,
				disabled: reported || !canWrite,
				note: reported ? undefined : offlineNote,
				onSelect: report,
			},
		];
		actions.openMenu(set.name, list, anchorOf(e.currentTarget));
	}

	// ── Render ──────────────────────────────────────────────────────────

	const title = <PageTitle pageName={shownName || preview?.name || t('trainer.hub.set_crumb')} heading={phone} />;

	if (!set) {
		return (
			<>
				{title}
				<SetFrame>
					{view.status === 'loading' ? (
						<>
							{preview ? (
								<header className={cases('head')}>
									<div className={cases('intro')}>
										{phone ? null : <h1 className={cases('title')}>{preview.name}</h1>}
										<div className={b('meta')}>
											<span>{preview.owner}</span>
											<span>{t('trainer.sets.count', {count: preview.count})}</span>
										</div>
									</div>
								</header>
							) : null}
							<p className={b('status')}>
								<CircleNotch className="spin" size={18} aria-hidden="true" /> {t('trainer.sets.loading')}
							</p>
						</>
					) : (
						<div className={b('empty')}>
							{view.status === 'offline' ? <WifiSlash size={28} aria-hidden="true" /> : null}
							<p>
								{view.status === 'not_found'
									? t('alg_set_errors.not_found')
									: view.status === 'offline'
										? offlineNote
										: t('trainer.sets.load_error')}
							</p>
							<Button gray text={t('trainer.sets.go_community')} to={COMMUNITY_PATH} />
						</div>
					)}
				</SetFrame>
			</>
		);
	}

	if (sorting) {
		return (
			<>
				{title}
				<SetOrder items={items} saving={busy === 'reorder'} onSave={saveOrder} onCancel={() => setSorting(false)} />
			</>
		);
	}

	const addAlgorithms = () => history.push(buildSetPath(set, true));
	const buttons: PageAction[] = [];
	if (phone && set.description) {
		buttons.push({
			icon: Info,
			label: t('trainer.sets.about'),
			onClick: () => textsRef.current?.scrollIntoView({behavior: 'smooth'}),
		});
	}
	if (isOwner) {
		buttons.push({
			icon: Plus,
			label: t('trainer.sets.add_algorithms'),
			disabled: !canWrite,
			title: canWrite ? undefined : offlineNote,
			onClick: addAlgorithms,
		});
	} else {
		buttons.push({
			icon: BookmarkSimple,
			label: set.is_saved ? t('trainer.sets.unsave') : t('trainer.sets.save'),
			filled: set.is_saved,
			disabled: busy === 'save' || (!!me && !canWrite),
			title: me && !canWrite ? offlineNote : undefined,
			onClick: toggleSave,
		});
	}
	if (isOwner || set.visibility === 'public') {
		buttons.push({icon: LinkSimple, label: t('trainer.sets.share'), onClick: isOwner ? shareOwn : () => share(set)});
	}
	if (me) {
		buttons.push({
			icon: DotsThreeVertical,
			label: t('trainer.sets.more_actions'),
			bare: true,
			onClick: isOwner ? ownerMenu : otherMenu,
		});
	}
	const pageActions = buttons.map(({icon: ActionIcon, label, filled, bare, ...button}) => (
		<button
			key={label}
			type="button"
			{...button}
			className={phone ? cases('info') : cases('action', {icon: bare})}
			aria-label={label}
			title={button.title ?? (phone || bare ? label : undefined)}
		>
			<ActionIcon size={phone || bare ? 20 : 16} weight={filled ? 'fill' : phone ? 'regular' : 'bold'} aria-hidden="true" />
			{phone || bare ? null : label}
		</button>
	));

	const meta = (
		<div className={b('meta', {page: true})}>
			<OwnerChip owner={set.owner} />
			<VisibilityTag visibility={set.visibility} />
			{set.visibility !== 'private' ? <span>{t('trainer.sets.saves_count', {count: set.save_count})}</span> : null}
		</div>
	);

	const pickedRows = rows.filter((row) => pickedKeys.has(checkedKey(row)));
	const onSmartCube = (some: CaseRow[]) => some.some((row) => canStudyWithSmartCube(row.category));

	return (
		<>
			{title}
			<SetFrame
				extra={phone ? pageActions : null}
				setName={set.name}
				scrollRef={scrollRef}
				footer={
					rows.length ? (
						<StudyBar
							cards={pickedRows.map(cardOf)}
							whole={rows.length}
							onClear={() => pick(rows, false)}
							onStart={start}
							onEndless={onSmartCube(rows) ? startEndless : undefined}
							endlessOff={pickedRows.length > 0 && !onSmartCube(pickedRows)}
						/>
					) : null
				}
			>
				{set.hidden && isOwner ? (
					<p className={b('banner', {warning: true})} role="status">
						<EyeSlash size={16} weight="bold" aria-hidden="true" />
						{t('trainer.sets.hidden_banner')}
					</p>
				) : null}
				{view.fromCache && !online ? (
					<p className={b('banner')} role="status">
						<WifiSlash size={16} weight="bold" aria-hidden="true" />
						{t('trainer.sets.offline_copy')}
					</p>
				) : null}

				{switchRow ? <StudyModeSwitch block /> : null}
				{phone ? meta : null}
				<header className={cases('head')}>
					{phone ? null : (
						<div className={cases('intro')}>
							<h1 className={cases('title')}>{set.name}</h1>
							{set.description ? <p className={cases('intro-text')}>{set.description}</p> : null}
							{meta}
						</div>
					)}
					{rows.length ? <CaseProgress rows={rows} /> : null}
				</header>

				{rows.length ? (
					<div className={cases('card')}>
						<CaseBrowser
							rows={rows}
							list={list}
							grouped={categories.size > 1}
							groupName={t('trainer.category')}
							groups={shownGroups}
							onGroups={setGroups}
							coloursOf={[...categories]}
							phone={phone}
							actions={pageActions}
							checkedKeys={pickedKeys}
							freshKeys={freshKeys}
							notes={notes}
							onCheck={pick}
							setCase={(row) => {
								const item = itemOf.get(checkedKey(row))!;
								return {
									onPick: isOwner ? (algorithm) => changeAlgorithm(item, algorithm) : null,
									onRemove: isOwner ? () => removeItem(item) : undefined,
									offNote: canWrite ? undefined : offlineNote,
								};
							}}
							scrollRef={scrollRef}
						/>
					</div>
				) : (
					<div className={b('empty')}>
						<p>{t('trainer.sets.empty_set')}</p>
						{phone ? null : <div className={b('empty-actions')}>{pageActions}</div>}
						{phone && isOwner ? (
							<Button
								primary
								icon={<Plus weight="bold" />}
								iconFirst
								text={t('trainer.sets.add_algorithms')}
								disabled={!canWrite}
								onClick={addAlgorithms}
							/>
						) : null}
					</div>
				)}

				<div ref={textsRef} className={cases('texts')}>
					{phone && set.description ? <p className={cases('text')}>{set.description}</p> : null}
					{me ? null : (
						<Link className={cases('link')} to={loginRedirectPath(here)}>
							{t('trainer.sets.signin_hint')}
						</Link>
					)}
				</div>
			</SetFrame>
			{actions.menuElement}
		</>
	);
}
