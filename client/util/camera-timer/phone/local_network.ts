import { isLocalAddress, RTC_CONFIG, waitIceComplete } from './signal';

/**
 * Android 17 and later: a browser reaches the home network only with the phone's own permission
 * ("nearby devices"). WebRTC does not ask for it, its connection just never forms; opening a
 * socket to a local address does.
 */

const DIALOG_MS = 3000;
const ANSWER_MS = 30000;
const SETTLE_MS = 1000;

async function permission(): Promise<PermissionStatus | null> {
	try {
		const hints = await (navigator as any).userAgentData.getHighEntropyValues(['platformVersion']);
		if (hints.platform !== 'Android' || !(parseInt(hints.platformVersion, 10) >= 17)) return null;
		return await navigator.permissions.query({ name: 'local-network' as PermissionName });
	} catch (e) {
		return null; // a browser without this permission
	}
}

/** Another address in the phone's own network. Its addresses are known once the camera is allowed. */
async function neighbour(): Promise<string | null> {
	const pc = new RTCPeerConnection(RTC_CONFIG);
	try {
		pc.createDataChannel('probe');
		await pc.setLocalDescription(await pc.createOffer());
		await waitIceComplete(pc, 1000);
		for (const line of pc.localDescription!.sdp.split(/\r?\n/)) {
			const own = /^a=candidate/i.test(line) ? line.split(' ')[4] : '';
			if (!/^[\d.]+$/.test(own) || !isLocalAddress(own)) continue;
			const net = own.slice(0, own.lastIndexOf('.'));
			return own === `${net}.1` ? `${net}.2` : `${net}.1`;
		}
		return null;
	} finally {
		pc.close();
	}
}

/**
 * Has the phone ask for the permission when it is still missing, and waits for the answer.
 * onAsk runs right before. False: still missing.
 */
export async function askLocalNetwork(onAsk: () => void): Promise<boolean> {
	const status = await permission();
	if (!status || status.state === 'granted') return true;
	const address = await neighbour().catch((): null => null);
	if (!address) return false;
	onAsk();
	const socket = new WebSocket(`wss://${address}/`);
	const start = Date.now();
	let hidden = false;
	let backAt = 0;
	try {
		for (;;) {
			await new Promise((r) => setTimeout(r, 200));
			if ((await permission())?.state === 'granted') return true;
			const now = Date.now();
			// the phone's question takes the focus from the page until it is answered
			if (!document.hasFocus()) {
				hidden = true;
				backAt = 0;
			} else if (hidden) {
				backAt ||= now;
				if (now - backAt > SETTLE_MS) return false;
			}
			if (now - start > (hidden ? ANSWER_MS : DIALOG_MS)) return false;
		}
	} finally {
		socket.close();
	}
}
