import { soundAllowed } from '../../lib/sounds';
import { audioAwake, playNativeSound, playTick } from '../native-audio';

/**
 * What the camera did, for somebody looking at the cube: a click when it started the time, a
 * beep when it stopped it. A solve ended by hand makes no sound.
 */
export function playCameraSound(what: 'start' | 'stop'): void {
	if (!soundAllowed('camera_timer_sound')) return;
	try {
		if (!audioAwake()) return;
		if (what === 'start') playTick();
		else playNativeSound('success');
	} catch (e) {
		// No audio on this device: the solve goes on in silence.
	}
}
