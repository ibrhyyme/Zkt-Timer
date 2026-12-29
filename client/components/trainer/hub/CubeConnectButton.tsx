/**
 * CubeConnectButton: connects or disconnects the smart cube from a trainer header (the menu, the
 * category pages and the study screen draw it next to the study mode switch).
 *
 * The link is app-wide, so a cube connected on the timer is already live here and leaving the
 * trainer leaves it alone.
 */
import React, {useCallback, useEffect, useRef} from 'react';
import {useDispatch} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {Bluetooth, BluetoothSlash} from 'phosphor-react';
import block from '../../../styles/bem';
import {closeModal, openModal} from '../../../actions/general';
import {getSmartCubeManager} from '../../../util/smart_cube/connection_manager';
import {toastError} from '../../../util/toast';
import {setTimerParams} from '../../timer/helpers/params';
import BleScanningModal from '../../timer/smart_cube/ble_scanning_modal/BleScanningModal';
import Button from '../../common/button/Button';
import {useTrainerContext} from '../TrainerContext';

const bh = block('trainer-header');

interface Props {
	/** The page's one action (a practice waiting for its cube), instead of a header button. */
	main?: boolean;
}

export default function CubeConnectButton({main}: Props) {
	const {t} = useTranslation();
	const reduxDispatch = useDispatch();
	const {state, dispatch} = useTrainerContext();
	const manager = getSmartCubeManager();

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
			// A page that goes on to something else with the cube drops this button as it connects.
			if (scanModalOpenRef.current && !manager.activeCube) {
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

	const busy = state.smartScanning || state.smartConnecting;
	const label = state.smartScanning
		? t('trainer.scanning')
		: state.smartConnecting
			? t('trainer.connecting')
			: state.smartConnected
				? t('trainer.disconnect_cube')
				: t('trainer.connect_cube');
	const icon = state.smartConnected ? <BluetoothSlash size={18} /> : <Bluetooth size={18} />;

	if (main) {
		return <Button primary large iconFirst icon={icon} text={label} disabled={busy} onClick={handleBleToggle} />;
	}

	return (
		<button
			className={bh('ble', {connected: state.smartConnected, busy})}
			onClick={handleBleToggle}
			disabled={busy}
		>
			{icon}
			<span className={bh('ble-label')}>{label}</span>
			{busy && <span className={bh('spinner')} />}
		</button>
	);
}
