// A write issued just as the cube's link drops is refused by the browser ("GATT Server is
// disconnected"). The drivers fire some writes without waiting on them (acknowledgements,
// battery and state requests), and each of those refusals reached the window as an unhandled
// rejection (crash group 2026-12-17, Chrome on Windows, from the adapter's write queue).
// The drop itself is handled by the disconnect path; the lost write needs no more than that.

jest.mock('../../../helpers/params', () => ({ setTimerParams: () => {} }));
jest.mock('../../mac_input/requestMacFromUser', () => ({ requestMacFromUser: async () => null }));
jest.mock('../mac_cache', () => ({
	readCachedMac: () => null,
	readAnyMac: () => null,
	writeCachedMac: () => {},
	clearCachedMac: () => {},
	cubeStorageId: () => 'test',
}));

import QiYi from '../qiyi';
import GiikerUtil from '../giiker_util';
import Giiker from '../giiker';
import Particula from '../particula';
import fixtures from './fixtures/qiyi_captures.json';

const gattDropped = () => new Error("Failed to execute 'getPrimaryService' on 'BluetoothRemoteGATTServer': GATT Server is disconnected.");

const droppedAdapter = () => ({
	writeCharacteristic: jest.fn(async () => {
		throw gattDropped();
	}),
	startNotifications: jest.fn(async () => {}),
	stopNotifications: jest.fn(async () => {}),
});

function dataView(hex: string): DataView {
	const bytes = new Uint8Array(hex.length / 2);
	for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	return new DataView(bytes.buffer);
}

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);

beforeEach(() => {
	unhandled.length = 0;
	process.on('unhandledRejection', onUnhandled);
});

afterEach(() => {
	process.off('unhandledRejection', onUnhandled);
});

/** Node reports an unhandled rejection after the microtasks of the current turn. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

const sink = {
	handleConnected: async () => {},
	handleMoveBatch: () => {},
	handleFacelets: () => {},
	handleBattery: () => {},
	handleGyroSupported: () => {},
};

describe('a write refused by a dropped link stays handled', () => {
	it('QiYi acknowledgements', async () => {
		const capture = (fixtures as any).captures[0];
		const adapter = droppedAdapter();
		const cube: any = new QiYi({ name: capture.name, deviceId: 'test' }, adapter);
		cube._sink = sink;
		for (const hex of capture.notifies) cube.onCubeEvent(dataView(hex));
		await settle();
		expect(adapter.writeCharacteristic).toHaveBeenCalled();
		expect(unhandled).toEqual([]);
	});

	it('Giiker battery read rejects instead of hanging, and the driver poll swallows it', async () => {
		const adapter = droppedAdapter();
		const util = new (GiikerUtil as any)({ deviceId: 'test' }, adapter);
		await expect(util.getBatteryLevel()).rejects.toThrow('GATT Server is disconnected');

		const cube: any = new Giiker({ deviceId: 'test' }, adapter);
		cube.giiker = util;
		await cube.updateBattery();
		await settle();
		expect(unhandled).toEqual([]);
	});

	it('Particula state and battery requests', async () => {
		const adapter = droppedAdapter();
		const cube: any = new Particula({ name: 'Rubiks_1', deviceId: 'test' }, adapter);
		cube.updateState();
		await expect(cube.getBatteryLevel()).rejects.toThrow('GATT Server is disconnected');
		await settle();
		expect(adapter.writeCharacteristic).toHaveBeenCalledTimes(2);
		expect(cube.batteryResolveList).toHaveLength(0);
		expect(unhandled).toEqual([]);
	});
});
