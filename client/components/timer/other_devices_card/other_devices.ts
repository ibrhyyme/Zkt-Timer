import { gql } from '@apollo/client';
import { gqlMutate, gqlQuery } from '../../api';
import { getDeviceId } from '../../../util/device-id';

// A Basic restore brings a device only its own solves plus the untagged ones
// (server/util/device_scope.ts). When a device starts from nothing (new phone, reinstall,
// Safari's 7-day storage wipe, sign-in after sign-out), the timer says once what stayed on the
// other devices and offers Pro or a move (OtherDevicesCard).

const CHECK_KEY = 'zkt_other_devices_check';

/** Set by the boot when a Basic restore runs on an empty device. */
export function markOtherDevicesCheck(): void {
	try {
		localStorage.setItem(CHECK_KEY, '1');
	} catch {
		// Storage refused: no card this time.
	}
}

export function otherDevicesCheckPending(): boolean {
	try {
		return localStorage.getItem(CHECK_KEY) === '1';
	} catch {
		return false;
	}
}

/** The card was answered (closed, moved, or there was nothing to tell). */
export function clearOtherDevicesCheck(): void {
	try {
		localStorage.removeItem(CHECK_KEY);
	} catch {
		// Nothing to clear.
	}
}

export interface OtherDeviceSolves {
	count: number;
	/** ISO date while a move is not allowed yet, else null. */
	next_move_at: string | null;
}

export interface DeviceMoveResult {
	ok: boolean;
	moved: number;
	next_move_at: string | null;
}

const OTHER_DEVICE_SOLVES = gql`
	query OtherDeviceSolves($deviceId: String) {
		otherDeviceSolves(deviceId: $deviceId) {
			count
			next_move_at
		}
	}
`;

const MOVE_SOLVES_HERE = gql`
	mutation MoveSolvesToThisDevice($deviceId: String) {
		moveSolvesToThisDevice(deviceId: $deviceId) {
			ok
			moved
			next_move_at
		}
	}
`;

export async function fetchOtherDeviceSolves(): Promise<OtherDeviceSolves | null> {
	const res = await gqlQuery<{ otherDeviceSolves: OtherDeviceSolves }>(OTHER_DEVICE_SOLVES, {
		deviceId: getDeviceId(),
	});
	return res.data?.otherDeviceSolves || null;
}

export async function moveSolvesHere(): Promise<DeviceMoveResult> {
	const res = await gqlMutate<{ moveSolvesToThisDevice: DeviceMoveResult }>(MOVE_SOLVES_HERE, {
		deviceId: getDeviceId(),
	});
	const result = res.data?.moveSolvesToThisDevice;
	if (!result) throw new Error('moveSolvesToThisDevice: no answer');
	return result;
}
