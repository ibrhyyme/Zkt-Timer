/**
 * Can this page open a WebGL context right now?
 *
 * cubing.js opens its context inside the player element and nothing catches a refusal: the error
 * goes to the window and the player keeps its loading ring forever. So every place that makes a
 * 3D cubing.js player asks here first. Not remembered: a browser that drew 3D a minute ago can
 * refuse the next context (driver crash, blocked GPU). The test context is given back at once,
 * so it does not count towards the browser's limit of about sixteen.
 */
export function canUseWebGL(): boolean {
	try {
		// webgl2, as three.js asks for.
		const gl = document.createElement('canvas').getContext('webgl2');
		if (!gl) return false;
		gl.getExtension('WEBGL_lose_context')?.loseContext();
		return true;
	} catch {
		return false;
	}
}
