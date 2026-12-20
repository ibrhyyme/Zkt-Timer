// Space starts inspection while a Bluetooth timer (GAN, QiYi) drives the solve, as csTimer's
// bttimer.js does. The timer's own buttons are the only other way, and keyboard input is off
// for these inputs, so without this a user who keeps the timer out of reach (or whose reset
// button does something else in a combo) had no way to open inspection.

// True from the timer's STOPPED until its reset (IDLE): the device still shows the last time
// and will not arm until it is reset. Inspection opened by Space in that state would be
// cancelled by the reset press the solver has to make anyway, so Space waits for the reset.
let deviceHoldsTime = false;

export function setHardwareTimerHoldsTime(holds: boolean): void {
	deviceHoldsTime = holds;
}

export function hardwareTimerHoldsTime(): boolean {
	return deviceHoldsTime;
}

interface SpaceInspectionState {
	inspection: boolean;
	connected: boolean;
	deviceHoldsTime: boolean;
	inInspection: boolean;
	solving: boolean;
}

export function spaceStartsHardwareInspection(state: SpaceInspectionState): boolean {
	return state.inspection && state.connected && !state.deviceHoldsTime && !state.inInspection && !state.solving;
}
