import {
	hardwareTimerHoldsTime,
	setHardwareTimerHoldsTime,
	spaceStartsHardwareInspection,
} from '../hardware_timer_space';

const ready = {inspection: true, connected: true, deviceHoldsTime: false, inInspection: false, solving: false};

describe('spaceStartsHardwareInspection', () => {
	it('opens inspection when the timer is connected, reset and idle', () => {
		expect(spaceStartsHardwareInspection(ready)).toBe(true);
	});

	it('does nothing with inspection off', () => {
		expect(spaceStartsHardwareInspection({...ready, inspection: false})).toBe(false);
	});

	it('does nothing without a connected timer', () => {
		expect(spaceStartsHardwareInspection({...ready, connected: false})).toBe(false);
	});

	it('waits for the reset while the timer still shows the last time', () => {
		expect(spaceStartsHardwareInspection({...ready, deviceHoldsTime: true})).toBe(false);
	});

	it('never restarts a running inspection or opens one during a solve', () => {
		expect(spaceStartsHardwareInspection({...ready, inInspection: true})).toBe(false);
		expect(spaceStartsHardwareInspection({...ready, solving: true})).toBe(false);
	});
});

describe('hardware timer time flag', () => {
	it('follows STOPPED and reset', () => {
		setHardwareTimerHoldsTime(true);
		expect(hardwareTimerHoldsTime()).toBe(true);
		setHardwareTimerHoldsTime(false);
		expect(hardwareTimerHoldsTime()).toBe(false);
	});
});
