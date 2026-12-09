import {
	activeChoice,
	cameraTimerOwnsInput,
	choiceEngineType,
	effectiveTimerType,
	magnetTimerOwnsInput,
	timerChoices,
	TimerChoice,
	watchTimerOwnsInput,
} from '../timer_type_catalog';
import type { DeviceProfile } from '../../../../util/device-profile';

const DESKTOP_WEB: DeviceProfile = { native: false, touchFirst: false };
const PHONE_WEB: DeviceProfile = { native: false, touchFirst: true };
const APP: DeviceProfile = { native: true, touchFirst: true };

describe('timerChoices', () => {
	it('lists the desktop dropdown in the owner order, with both wired brands last', () => {
		expect(timerChoices({ device: DESKTOP_WEB, magnetAvailable: false, inRoom: false, layout: 'dropdown' })).toEqual([
			'keyboard',
			'smart',
			'manual',
			'virtual',
			'gantimer',
			'qiyitimer',
			'stackmat',
			'qiyiwired',
		]);
	});

	it('puts the Magnet Timer fourth in the app grid and never offers wired there', () => {
		const list = timerChoices({ device: APP, magnetAvailable: true, inRoom: false, layout: 'grid' });
		expect(list).toEqual(['keyboard', 'smart', 'manual', 'magnet', 'virtual', 'gantimer', 'qiyitimer']);
		// Seven inputs plus the Quick Settings cell: the 8-cell grid.
		expect(list.length).toBe(7);
	});

	it('hides the Magnet Timer when the probe failed, in rooms, and on the web', () => {
		expect(timerChoices({ device: APP, magnetAvailable: false, inRoom: false, layout: 'grid' })).not.toContain('magnet');
		expect(timerChoices({ device: APP, magnetAvailable: true, inRoom: true, layout: 'grid' })).not.toContain('magnet');
		// A phone browser never runs the native stream, whatever the flag says.
		expect(timerChoices({ device: PHONE_WEB, magnetAvailable: true, inRoom: false, layout: 'grid' })).not.toContain('magnet');
	});

	it('keeps the Magnet Timer cell on a phone without the sensor, never in rooms or on the web', () => {
		const list = timerChoices({ device: APP, magnetAvailable: false, magnetUnsupported: true, inRoom: false, layout: 'grid' });
		expect(list).toEqual(['keyboard', 'smart', 'manual', 'magnet', 'virtual', 'gantimer', 'qiyitimer']);
		expect(timerChoices({ device: APP, magnetAvailable: false, magnetUnsupported: true, inRoom: true, layout: 'grid' })).not.toContain('magnet');
		expect(timerChoices({ device: PHONE_WEB, magnetAvailable: false, magnetUnsupported: true, inRoom: false, layout: 'grid' })).not.toContain('magnet');
	});

	it('offers no wired timer on phones and tablets, even in the dropdown layout', () => {
		const tablet = timerChoices({ device: PHONE_WEB, magnetAvailable: false, inRoom: false, layout: 'dropdown' });
		expect(tablet).not.toContain('stackmat');
		expect(tablet).not.toContain('qiyiwired');
		const tabletApp = timerChoices({ device: APP, magnetAvailable: true, inRoom: false, layout: 'dropdown' });
		expect(tabletApp).toContain('magnet');
		expect(tabletApp).not.toContain('stackmat');
	});

	it('keeps one wired cell for a narrow desktop window that gets the grid', () => {
		const list = timerChoices({ device: DESKTOP_WEB, magnetAvailable: false, inRoom: false, layout: 'grid' });
		expect(list).toContain('stackmat');
		expect(list).not.toContain('qiyiwired');
		expect(list.length).toBeLessThanOrEqual(7);
	});
});

describe('effectiveTimerType', () => {
	it('reads an input the device cannot run as the touch/keyboard timer', () => {
		expect(effectiveTimerType('stackmat', PHONE_WEB)).toBe('keyboard');
		expect(effectiveTimerType('stackmat', APP)).toBe('keyboard');
		expect(effectiveTimerType('magnet', DESKTOP_WEB)).toBe('keyboard');
		expect(effectiveTimerType('magnet', PHONE_WEB)).toBe('keyboard');
	});

	it('keeps every input the device can run', () => {
		expect(effectiveTimerType('stackmat', DESKTOP_WEB)).toBe('stackmat');
		expect(effectiveTimerType('magnet', APP)).toBe('magnet');
		for (const t of ['keyboard', 'smart', 'virtual', 'gantimer', 'qiyitimer']) {
			expect(effectiveTimerType(t, APP)).toBe(t);
			expect(effectiveTimerType(t, DESKTOP_WEB)).toBe(t);
		}
	});
});

describe('choiceEngineType', () => {
	it('runs the QiYi wired option on the StackMat engine', () => {
		expect(choiceEngineType('qiyiwired')).toBe('stackmat');
		expect(choiceEngineType('stackmat')).toBe('stackmat');
		expect(choiceEngineType('magnet')).toBe('magnet');
		expect(choiceEngineType('manual')).toBe('manual');
	});
});

describe('activeChoice', () => {
	const desktop = timerChoices({ device: DESKTOP_WEB, magnetAvailable: false, inRoom: false, layout: 'dropdown' });
	const narrow = timerChoices({ device: DESKTOP_WEB, magnetAvailable: false, inRoom: false, layout: 'grid' });
	const app = timerChoices({ device: APP, magnetAvailable: true, inRoom: false, layout: 'grid' });
	const base = { manualEntry: false, wiredBrand: 'stackmat' as const, magnetUsable: true, inRoom: false };

	it('checks the row of the wired brand the user picked', () => {
		expect(activeChoice({ ...base, timerType: 'stackmat', wiredBrand: 'qiyi', offered: desktop })).toBe('qiyiwired');
		expect(activeChoice({ ...base, timerType: 'stackmat', wiredBrand: 'stackmat', offered: desktop })).toBe('stackmat');
		// Older data: no brand stored yet.
		expect(activeChoice({ ...base, timerType: 'stackmat', wiredBrand: undefined, offered: desktop })).toBe('stackmat');
	});

	it('lands a QiYi wired choice on the single wired cell of the grid', () => {
		expect(activeChoice({ ...base, timerType: 'stackmat', wiredBrand: 'qiyi', offered: narrow })).toBe('stackmat');
	});

	it('shows manual entry over the input underneath', () => {
		expect(activeChoice({ ...base, timerType: 'keyboard', manualEntry: true, offered: app })).toBe('manual');
	});

	it('shows the touch cell for a Magnet selection that cannot run', () => {
		expect(activeChoice({ ...base, timerType: 'magnet', offered: app })).toBe('magnet');
		expect(activeChoice({ ...base, timerType: 'magnet', magnetUsable: false, offered: app })).toBe('keyboard');
		expect(activeChoice({ ...base, timerType: 'magnet', inRoom: true, offered: app })).toBe('keyboard');
	});

	it('always returns something on screen', () => {
		const offered: TimerChoice[] = ['keyboard', 'smart'];
		expect(activeChoice({ ...base, timerType: 'gantimer', offered })).toBe('keyboard');
	});
});

describe('magnetTimerOwnsInput', () => {
	const base = { timerType: 'magnet', manualEntry: false, allowed: true, caps: { available: true } };

	it('owns the input for a Pro member with a working sensor', () => {
		expect(magnetTimerOwnsInput(base)).toBe(true);
	});

	it('counts a probe still in flight as available, so the first tap is not a touch start', () => {
		expect(magnetTimerOwnsInput({ ...base, caps: undefined })).toBe(true);
	});

	it('falls back to touch without Pro, after a failed probe, in manual entry and on other inputs', () => {
		expect(magnetTimerOwnsInput({ ...base, allowed: false })).toBe(false);
		expect(magnetTimerOwnsInput({ ...base, caps: null })).toBe(false);
		expect(magnetTimerOwnsInput({ ...base, manualEntry: true })).toBe(false);
		expect(magnetTimerOwnsInput({ ...base, timerType: 'keyboard' })).toBe(false);
	});
});

describe('Kamera Timer', () => {
	it('comes last in the desktop dropdown, only when available and never in rooms', () => {
		const list = timerChoices({ device: DESKTOP_WEB, magnetAvailable: false, cameraAvailable: true, inRoom: false, layout: 'dropdown' });
		expect(list[list.length - 1]).toBe('camera');
		expect(timerChoices({ device: DESKTOP_WEB, magnetAvailable: false, cameraAvailable: false, inRoom: false, layout: 'dropdown' })).not.toContain('camera');
		expect(timerChoices({ device: DESKTOP_WEB, magnetAvailable: false, cameraAvailable: true, inRoom: true, layout: 'dropdown' })).not.toContain('camera');
	});

	it('is never offered on phones, tablets or in the app, and keeps the narrow grid at seven', () => {
		for (const device of [PHONE_WEB, APP]) {
			expect(timerChoices({ device, magnetAvailable: true, cameraAvailable: true, inRoom: false, layout: 'dropdown' })).not.toContain('camera');
			expect(timerChoices({ device, magnetAvailable: true, cameraAvailable: true, inRoom: false, layout: 'grid' })).not.toContain('camera');
		}
		const narrow = timerChoices({ device: DESKTOP_WEB, magnetAvailable: false, cameraAvailable: true, inRoom: false, layout: 'grid' });
		expect(narrow.length).toBeLessThanOrEqual(7);
	});

	it('reads a synced camera selection as the keyboard timer where it cannot run', () => {
		expect(effectiveTimerType('camera', PHONE_WEB)).toBe('keyboard');
		expect(effectiveTimerType('camera', APP)).toBe('keyboard');
		expect(effectiveTimerType('camera', DESKTOP_WEB)).toBe('camera');
	});

	it('checks the keyboard row for a camera selection that may not run', () => {
		const offered = timerChoices({ device: DESKTOP_WEB, magnetAvailable: false, cameraAvailable: true, inRoom: false, layout: 'dropdown' });
		const base = { manualEntry: false, wiredBrand: 'stackmat' as const, magnetUsable: false, inRoom: false, offered };
		expect(activeChoice({ ...base, timerType: 'camera', cameraUsable: true })).toBe('camera');
		expect(activeChoice({ ...base, timerType: 'camera', cameraUsable: false })).toBe('keyboard');
		expect(activeChoice({ ...base, timerType: 'camera' })).toBe('keyboard');
	});

	it('owns the input for an allowed user while the manifest loads or once it loaded', () => {
		const base = { timerType: 'camera', manualEntry: false, allowed: true, manifest: { v: 1 } };
		expect(cameraTimerOwnsInput(base)).toBe(true);
		expect(cameraTimerOwnsInput({ ...base, manifest: undefined })).toBe(true);
		expect(cameraTimerOwnsInput({ ...base, manifest: null })).toBe(false);
		expect(cameraTimerOwnsInput({ ...base, allowed: false })).toBe(false);
		expect(cameraTimerOwnsInput({ ...base, manualEntry: true })).toBe(false);
		expect(cameraTimerOwnsInput({ ...base, timerType: 'keyboard' })).toBe(false);
	});
});

describe('Watch Timer', () => {
	it('sits right after the Magnet Timer in the app grid, only when the plugin answered', () => {
		const list = timerChoices({ device: APP, magnetAvailable: true, watchAvailable: true, inRoom: false, layout: 'grid' });
		expect(list).toEqual(['keyboard', 'smart', 'manual', 'magnet', 'watch', 'virtual', 'gantimer', 'qiyitimer']);
		expect(timerChoices({ device: APP, magnetAvailable: true, watchAvailable: false, inRoom: false, layout: 'grid' })).not.toContain('watch');
	});

	it('is never offered in rooms or outside the app', () => {
		expect(timerChoices({ device: APP, magnetAvailable: false, watchAvailable: true, inRoom: true, layout: 'grid' })).not.toContain('watch');
		expect(timerChoices({ device: PHONE_WEB, magnetAvailable: false, watchAvailable: true, inRoom: false, layout: 'grid' })).not.toContain('watch');
		expect(timerChoices({ device: DESKTOP_WEB, magnetAvailable: false, watchAvailable: true, inRoom: false, layout: 'dropdown' })).not.toContain('watch');
	});

	it('reads as the touch timer on the web, where a synced Watch selection cannot run', () => {
		expect(effectiveTimerType('watch', PHONE_WEB)).toBe('keyboard');
		expect(effectiveTimerType('watch', DESKTOP_WEB)).toBe('keyboard');
		expect(effectiveTimerType('watch', APP)).toBe('watch');
	});

	it('checks the touch cell when the selection cannot run', () => {
		const offered: TimerChoice[] = ['keyboard', 'smart', 'manual', 'watch', 'virtual'];
		const base = { timerType: 'watch', manualEntry: false, wiredBrand: null, magnetUsable: false, inRoom: false, offered };
		expect(activeChoice({ ...base, watchUsable: true })).toBe('watch');
		expect(activeChoice({ ...base, watchUsable: false })).toBe('keyboard');
		expect(activeChoice({ ...base, watchUsable: true, inRoom: true })).toBe('keyboard');
	});

	it('owns the input only for a Pro user with the plugin, a probe in flight counting as available', () => {
		const base = { timerType: 'watch', manualEntry: false, allowed: true, link: { supported: true } };
		expect(watchTimerOwnsInput(base)).toBe(true);
		expect(watchTimerOwnsInput({ ...base, link: undefined })).toBe(true);
		expect(watchTimerOwnsInput({ ...base, link: null })).toBe(false);
		expect(watchTimerOwnsInput({ ...base, allowed: false })).toBe(false);
		expect(watchTimerOwnsInput({ ...base, manualEntry: true })).toBe(false);
		expect(watchTimerOwnsInput({ ...base, timerType: 'magnet' })).toBe(false);
	});
});
