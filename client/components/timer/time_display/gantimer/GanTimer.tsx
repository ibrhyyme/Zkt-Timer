import React, {useContext, useEffect, useRef, useState} from 'react';
import {ITimerContext, TimerContext} from '../../Timer';
import {startTimer, endTimer, startInspection, cancelInspection} from '../../helpers/events';
import {setTimerParams} from '../../helpers/params';
import {hardwareTimerHoldsTime, setHardwareTimerHoldsTime} from '../../helpers/hardware_timer_space';
import {useSettings} from '../../../../util/hooks/useSettings';
import {useDispatch} from 'react-redux';
import {openModal, closeModal} from '../../../../actions/general';
import BluetoothErrorMessage from '../../common/BluetoothErrorMessage';
import ConnectTrigger from '../../common/ConnectTrigger';
import BleScanningModal from '../../smart_cube/ble_scanning_modal/BleScanningModal';
import {showBleConnectInfo} from '../../common/showBleConnectInfo';
import {isNative} from '../../../../util/platform';
import {toastError} from '../../../../util/toast';
import {useTranslation} from 'react-i18next';

import {SubscriptionLike} from 'rxjs';
import {
	GanTimerConnection,
	GanTimerEvent,
	GanTimerState,
	connectGanTimer,
	abortGanTimerScan,
} from './ganTimerConnection';

// Since this component is singleton and should never have multiple instances,
// also will never be used in different contexts, we won't pollute context
// with connection status and event subscription. Just use module-scoped variables.
let conn: GanTimerConnection | null = null;
let subs: SubscriptionLike | null = null;

export default function GanTimer() {
	const dispatch = useDispatch();
	const {t} = useTranslation();
	const inspectionEnabled = useSettings('inspection');
	const [connected, setConnected] = useState(false);
	const [scanning, setScanning] = useState(false);

	const context = useContext(TimerContext);
	const contextRef = useRef<ITimerContext>(context);
	useEffect(() => {
		contextRef.current = context;
	}, [context]);

	// Subscribe/unsubscribe to GAN Smart Timer events when component being mounted/unmounted
	useEffect(() => {
		if (conn) {
			subs?.unsubscribe();
			subs = conn.events$.subscribe(handleTimerEvent);
			setConnected(true);
		}
		return () => {
			subs?.unsubscribe();
			subs = null;
		};
	}, []);

	function handleTimerEvent(event: GanTimerEvent) {
		switch (event.state) {
			case GanTimerState.HANDS_ON:
				setTimerParams({canStart: false, spaceTimerStarted: 1});
				break;
			case GanTimerState.HANDS_OFF:
				setTimerParams({canStart: false, spaceTimerStarted: 0});
				break;
			case GanTimerState.GET_SET:
				setTimerParams({canStart: true, spaceTimerStarted: 0});
				break;
			case GanTimerState.RUNNING:
				setTimerParams({canStart: false, spaceTimerStarted: 0});
				startTimer();
				break;
			case GanTimerState.STOPPED:
				setHardwareTimerHoldsTime(true);
				endTimer(contextRef.current, event.recordedTime.asTimestamp);
				break;
			case GanTimerState.IDLE:
				// Two-step reset after a solve: the first IDLE clears the time the device
				// still shows, the second opens inspection. Keyed on the device's own state,
				// not finalTime: finalTime also holds the last saved solve after a page load,
				// and then the first press after connecting seemed to do nothing.
				if (!inspectionEnabled || contextRef.current.inInspection || hardwareTimerHoldsTime()) {
					cancelInspection();
					setTimerParams({spaceTimerStarted: 0, canStart: false, finalTime: -1});
				} else {
					startInspection(contextRef.current);
				}
				setHardwareTimerHoldsTime(false);
				break;
			case GanTimerState.DISCONNECT:
				setHardwareTimerHoldsTime(false);
				// Lost with the hands on the pads: "hands off" will never come.
				setTimerParams({canStart: false, spaceTimerStarted: 0});
				setConnected(false);
				subs?.unsubscribe();
				subs = null;
				conn = null;
				break;
		}
	}

	function cancelGanScan() {
		abortGanTimerScan();
		dispatch(closeModal());
		setScanning(false);
	}

	async function handleConnectButton() {
		if (conn) {
			conn.disconnect();
			conn = null;
			setConnected(false);
		} else {
			// Web-only pre-connection info screen (browser/Chrome-flag guidance + app links).
			if (!(await showBleConnectInfo())) return;
			console.log('[BLE] GanTimer handleConnectButton, isNative:', isNative());
			let bluetoothAvailable = isNative() || (!!navigator.bluetooth && (await navigator.bluetooth.getAvailability()));
			console.log('[BLE] GanTimer bluetoothAvailable:', bluetoothAvailable);
			if (bluetoothAvailable) {
				if (isNative()) {
					setScanning(true);
					dispatch(openModal(
						<BleScanningModal
							mode="gantimer"
							onCancel={cancelGanScan}
						/>,
						{
							position: 'bottom',
							hideCloseButton: true,
							disableBackdropClick: true,
						}
					));
				}
				try {
					conn = await connectGanTimer();
					setHardwareTimerHoldsTime(false);
					if (isNative()) {
						dispatch(closeModal());
					}
					// Outlives this page, as in QiyiTimer: a timer that drops while the page is closed
					// must not stay in `conn`. The web library closes its stream for good on
					// disconnect, and subscribing to it on the way back took the whole page down.
					const opened = conn;
					opened.events$.subscribe((evt) => evt.state === GanTimerState.DISCONNECT && conn === opened && (conn = null));
					subs?.unsubscribe();
					subs = conn.events$.subscribe(handleTimerEvent);
					setConnected(true);
				} catch (e: any) {
					console.error('[BLE] GanTimer connection error:', e);
					if (isNative()) {
						dispatch(closeModal());
					}
					// Android doesn't auto-prompt like iOS — surface BLE off / denied ourselves.
					if (e?.message === 'BLE_DISABLED') {
						toastError(t('smart_cube.bluetooth_disabled'));
					} else if (e?.message === 'BLE_PERMISSION_DENIED') {
						toastError(t('smart_cube.permission_denied'));
					}
				} finally {
					setScanning(false);
				}
			} else {
				dispatch(openModal(<BluetoothErrorMessage />));
			}
		}
	}

	// Connected iken metin yok — yesil renk + Bluetooth icon yeterli.
	let emblemText: string | undefined = t('smart_cube.connect');
	if (scanning) {
		emblemText = t('smart_cube.scanning_short');
	} else if (connected) {
		emblemText = undefined;
	}

	return (
		<ConnectTrigger
			state={scanning ? 'busy' : connected ? 'connected' : 'idle'}
			text={emblemText}
			onClick={handleConnectButton}
		/>
	);
}
