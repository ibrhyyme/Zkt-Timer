import React, {useCallback, useEffect, useRef} from 'react';
import {useDispatch} from 'react-redux';
import block from '../../../styles/bem';
import {useTrainerContext} from '../TrainerContext';
import {getPuzzleType} from '../../../util/trainer/algorithm_engine';
import {shownStudyMode} from '../../../util/trainer/study_mode';
import {useTranslation} from 'react-i18next';
import {openModal, closeModal} from '../../../actions/general';
import {isNative} from '../../../util/platform';
import {setTimerParams} from '../../timer/helpers/params';
import {getSmartCubeManager} from '../../../util/smart_cube/connection_manager';
import {toastError} from '../../../util/toast';
import BleScanningModal from '../../timer/smart_cube/ble_scanning_modal/BleScanningModal';
import TrainerSettingsModal from '../options/TrainerSettingsModal';
import TrainerModeHeader, {kindCrumb, trainersCrumb} from '../common/TrainerModeHeader';
import type {TrainerCrumb} from '../common/TrainerModeHeader';
import HeaderStudySwitch from '../hub/HeaderStudySwitch';
import '../panels/training_area/SetStudy.scss';
import {useHistory, useLocation} from 'react-router-dom';
import {buildSetPath, parseSetPath} from '../../../util/trainer/url/trainer_url';
import {peekCachedAlgSet} from '../../../lib/alg_sets/loader';
import {useMySets} from '../../../lib/alg_sets/store';
import {useMe} from '../../../util/hooks/useMe';
import {readAlgSetCache} from '../../../lib/alg_sets/cache';
import type {MyAlgSetsData} from '../../../lib/alg_sets/types';
import type {TrainerOptions} from '../types';
import {
	Eye,
	EyeSlash,
	Bluetooth,
	BluetoothSlash,
	ArrowCounterClockwise,
	Compass,
	Crosshair,
	GearSix,
} from 'phosphor-react';

const bh = block('trainer-header');

/** Name of an own or saved set by its code, from a My Sets list. */
function listedSetName(list: MyAlgSetsData | null | undefined, code: string): string | null {
	if (!list) return null;
	const own = list.own.find((set) => set.code === code);
	if (own) return own.name;
	return list.saved.find((entry) => entry.set?.code === code)?.set?.name || null;
}

export default function TrainerToolbar() {
	const {t} = useTranslation();
	const reduxDispatch = useDispatch();
	const {state, dispatch} = useTrainerContext();
	const smartMode = shownStudyMode(state) === 'smart';
	const history = useHistory();
	const location = useLocation();
	// My Sets list (re-renders when it changes), for the set crumbs.
	const mySets = useMySets();
	const me = useMe();
	// The link is app-wide now, so a cube connected on the timer is already live here and
	// leaving the trainer leaves it alone.
	const manager = getSmartCubeManager();

	const toggleMask = useCallback(() => {
		dispatch({type: 'SET_MOVE_MASKED', payload: !state.isMoveMasked});
	}, [state.isMoveMasked, dispatch]);

	const activeCategory = state.currentAlgorithm?.category || state.selectedCategory || '';
	const is3x3Category = activeCategory !== '' && getPuzzleType(activeCategory) === '3x3x3';

	// Native BLE has no OS-level device chooser — the scan promise stays pending until the user
	// picks a cube from our own picker (BleScanningModal -> adapter.selectScannedDevice). Without
	// it a trainer scan on mobile just hangs until the 60s timeout, which is what "it connects on
	// the timer page but not in the trainer" looked like.
	const scanModalOpenRef = useRef(false);

	const clearBleParams = useCallback(() => {
		setTimerParams({
			smartCubeScanning: false,
			smartCubeConnecting: false,
			smartCubeScanError: null,
			smartCubeConnectStep: null,
			smartScanDevices: [],
		});
	}, []);

	const closeScanModal = useCallback(() => {
		if (!scanModalOpenRef.current) return;
		scanModalOpenRef.current = false;
		reduxDispatch(closeModal());
	}, [reduxDispatch]);

	const handleCancelScan = useCallback(() => {
		manager.cancelScan();
		closeScanModal();
		dispatch({type: 'SMART_CONNECTION', payload: {scanning: false, connecting: false, scanError: null}});
		clearBleParams();
	}, [manager, closeScanModal, dispatch, clearBleParams]);

	const handleRetryScan = useCallback(() => {
		// alertScanning resets both the trainer state and the picker's mirrored params.
		void manager.connect(state.options.showAllBleDevices, 'trainer');
	}, [manager, state.options.showAllBleDevices]);

	/**
	 * Rescan with the name filters off, from the failure screen. The trainer already has this
	 * as a setting, but a user who cannot see their cube is not going to look for a setting.
	 */
	const handleShowAllDevices = useCallback(() => {
		void manager.connect(true, 'trainer');
	}, [manager]);

	// Connection established. The manager already closed the picker when the handshake
	// finished (as it does for every surface), so only the handle is dropped here; a second
	// closeModal would pop whatever modal the user opened next.
	useEffect(() => {
		if (state.smartConnected) {
			scanModalOpenRef.current = false;
		}
	}, [state.smartConnected]);

	// Leaving the trainer mid-scan must not leave a pending scan (and a stale picker) behind.
	// A scan is not a connection: cancelling one is not a disconnect, and a cube that is
	// already connected is deliberately left alone here.
	useEffect(() => {
		return () => {
			if (scanModalOpenRef.current) {
				manager.cancelScan();
				scanModalOpenRef.current = false;
			}
		};
	}, [manager]);

	const handleBleToggle = useCallback(async () => {
		if (state.smartConnected) {
			// Explicit user action: the one path that is allowed to drop the link.
			void manager.disconnect();
			dispatch({type: 'SMART_DISCONNECT'});
			clearBleParams();
		} else {
			// Opened on every platform. On web the scan runs inside Chrome's own picker and this
			// sits behind it, unseen until the picker closes — which is when a user whose cube
			// was never listed needs somewhere to go.
			// Wipe any leftovers from an earlier session so the picker never opens on a stale error.
			clearBleParams();
			scanModalOpenRef.current = true;
			reduxDispatch(openModal(
				<BleScanningModal
					mode="smartcube"
					onCancel={handleCancelScan}
					onRetry={handleRetryScan}
					onShowAllDevices={handleShowAllDevices}
				/>,
				{
					position: 'bottom',
					hideCloseButton: true,
					disableBackdropClick: true,
				}
			));

			const result = await manager.connect(state.options.showAllBleDevices, 'trainer');
			if (!result.ok && result.reason === 'already_connected') {
				// Another cube already holds the link, connected from another page. The scan
				// never started, so nothing else will take the picker down.
				closeScanModal();
				toastError(t('smart_cube.already_connected', {name: result.deviceName || ''}));
			}
			// On BLE_SCAN_ABORTED, connect.js calls setTimerParams directly,
			// doesn't reset trainer state. Always reset scanning/connecting in any case.
			if (!state.smartConnected) {
				dispatch({type: 'SMART_CONNECTION', payload: {scanning: false, connecting: false}});
			}
		}
	}, [
		manager,
		t,
		state.smartConnected,
		state.options.showAllBleDevices,
		dispatch,
		reduxDispatch,
		clearBleParams,
		closeScanModal,
		handleCancelScan,
		handleRetryScan,
		handleShowAllDevices,
	]);

	const handleOpenSettings = useCallback(() => {
		// Modal is rendered at App root via Redux, so it stays outside TrainerProvider —
		// useTrainerContext() returns default no-op dispatch.
		// Prop drilling passes current options snapshot + onChange callback.
		const onOptionChange = <K extends keyof TrainerOptions>(key: K, value: TrainerOptions[K]) => {
			dispatch({type: 'SET_OPTIONS', payload: {[key]: value} as Partial<TrainerOptions>});
		};
		reduxDispatch(openModal(
			<TrainerSettingsModal
				initialOptions={state.options}
				onOptionChange={onOptionChange}
				smartMode={smartMode}
			/>,
			{
				title: t('trainer.settings'),
				width: 560,
				compact: true,
			}
		));
	}, [reduxDispatch, t, state.options, smartMode, dispatch]);

	// TrainerToolbar is drawn for the Algorithm Trainer and the Algorithm Sets pages only (TrainerContent).
	if (state.mode !== 'standard' && state.mode !== 'smart') return null;

	const view = state.view;
	// A set study (or a set link still loading) belongs to the set: back goes to its page
	// (trainer-sets 6.1). Leaving the training view clears activeSet in the reducer.
	const studySetCode = view === 'training' ? state.activeSet?.code || state.pendingSetCode : null;
	const setsSection = view === 'sets' || view === 'community' || view === 'set' || view === 'set-add' || !!studySetCode;
	const routeSet = view === 'set' || view === 'set-add' ? parseSetPath(location.pathname) : null;
	const setCode = studySetCode || routeSet?.code || null;
	// Own and saved sets live in My Sets; any other set was opened from Community Sets or a shared
	// link. Known from the My Sets list (in memory, else the device copy, no request) or the set's
	// own device copy.
	const myListName = setCode
		? listedSetName(mySets.data, setCode) ||
		  (mySets.data ? null : listedSetName(readAlgSetCache(me?.id).list, setCode))
		: null;
	const mine = !!myListName || (!!setCode && !!peekCachedAlgSet(setCode));
	const knownSetName =
		(studySetCode ? state.activeSet?.name : null) || myListName || (setCode ? peekCachedAlgSet(setCode)?.name : null) || null;
	const setName = knownSetName || t('trainer.hub.set_crumb');

	const toHub = () => dispatch({type: 'SET_VIEW', payload: 'landing'});
	const toModes = () => dispatch({type: 'SET_VIEW', payload: 'modes'});
	const toCatalog = () => dispatch({type: 'SET_VIEW', payload: 'catalog'});
	const toSelection = () => dispatch({type: 'SET_VIEW', payload: 'selection'});
	const toMySets = () => dispatch({type: 'SET_VIEW', payload: 'sets'});
	const toCommunity = () => dispatch({type: 'SET_VIEW', payload: 'community'});
	const toSetPage = () => {
		if (setCode) history.push(buildSetPath({code: setCode, name: knownSetName}));
	};

	let trail: TrainerCrumb[];
	let onBack: () => void;
	const setsCrumb = kindCrumb(t, 'sets', toMySets);
	switch (view) {
		case 'sets':
			trail = [{label: t('trainer.title'), onClick: toHub}, kindCrumb(t, 'sets')];
			onBack = toHub;
			break;
		case 'community':
			trail = [setsCrumb, {label: t('trainer.hub.community_title')}];
			onBack = toMySets;
			break;
		case 'set':
			trail = mine
				? [setsCrumb, {label: setName}]
				: [setsCrumb, {label: t('trainer.hub.community_title'), onClick: toCommunity}, {label: setName}];
			onBack = mine ? toMySets : toCommunity;
			break;
		case 'set-add':
			trail = [setsCrumb, {label: setName, onClick: toSetPage}, {label: t('trainer.sets.add_algorithms')}];
			onBack = routeSet ? toSetPage : toMySets;
			break;
		case 'training': {
			if (studySetCode) {
				trail = [setsCrumb, {label: setName}];
				onBack = toSetPage;
				break;
			}
			const category = state.currentAlgorithm?.category || state.selectedCategory;
			trail = [trainersCrumb(t, toModes), kindCrumb(t, state.mode, toCatalog)];
			if (category) trail.push({label: category, onClick: toSelection});
			onBack = toSelection;
			break;
		}
		case 'selection':
			trail = [trainersCrumb(t, toModes), kindCrumb(t, state.mode, toCatalog)];
			if (state.selectedCategory) trail.push({label: state.selectedCategory});
			onBack = toCatalog;
			break;
		default:
			// The category list.
			trail = [trainersCrumb(t, toModes), kindCrumb(t, state.mode)];
			onBack = toModes;
	}

	const actions = (
		<>
			{state.view === 'training' && state.currentAlgorithm?.category !== 'custom' && (
				<button
					className={bh('btn')}
					onClick={toggleMask}
					disabled={state.timerState === 'RUNNING'}
					title={state.isMoveMasked ? t('trainer.show_moves') : t('trainer.hide_moves')}
				>
					{state.isMoveMasked ? <EyeSlash size={20} /> : <Eye size={20} />}
				</button>
			)}

			{state.view === 'training' && smartMode && state.smartConnected && (
				<>
					<button
						className={bh('btn')}
						onClick={() => window.dispatchEvent(new CustomEvent('trainer:smart-reset'))}
						title={t('trainer.smart_retry')}
					>
						<ArrowCounterClockwise size={20} />
					</button>
					<button
						className={bh('btn')}
						onClick={() => window.dispatchEvent(new CustomEvent('trainer:smart-gyro-reset'))}
						title={t('trainer.smart_reset_gyro')}
					>
						<Compass size={20} />
					</button>
					<button
						className={bh('btn', {active: state.showCameraPad})}
						onClick={() => dispatch({type: 'SET_CAMERA_PAD', payload: !state.showCameraPad})}
						title={t('trainer.smart_camera_angle')}
					>
						<Crosshair size={20} />
					</button>
				</>
			)}

			{/* The category list in Smart Cube mode holds 3x3 categories only: the cube can be connected there too. */}
			{smartMode && (is3x3Category || view === 'catalog') && (
				<button
					className={bh('ble', {
						connected: state.smartConnected,
						busy: state.smartScanning || state.smartConnecting,
					})}
					onClick={handleBleToggle}
					disabled={state.smartScanning || state.smartConnecting}
				>
					{state.smartConnected ? <BluetoothSlash size={18} /> : <Bluetooth size={18} />}
					<span className={bh('ble-label')}>
						{state.smartScanning
							? t('trainer.scanning')
							: state.smartConnecting
								? t('trainer.connecting')
								: state.smartConnected
									? t('trainer.disconnect_cube')
									: t('trainer.connect_cube')}
					</span>
					{(state.smartScanning || state.smartConnecting) && <span className={bh('spinner')} />}
				</button>
			)}

			{/* Trainer settings belong to studying; the set lists have nothing to set. */}
			{view !== 'sets' && view !== 'community' ? (
				<button className={bh('btn')} onClick={handleOpenSettings} title={t('trainer.settings')}>
					<GearSix size={20} />
				</button>
			) : null}
		</>
	);

	return (
		<TrainerModeHeader
			kind={setsSection ? 'sets' : state.mode}
			trail={trail}
			onBack={onBack}
			center={<HeaderStudySwitch />}
			actions={actions}
		/>
	);
}
