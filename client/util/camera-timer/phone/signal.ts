// Same Wi-Fi only: host candidates, no STUN or TURN, nothing leaves the local network.
export const RTC_CONFIG: RTCConfiguration = { iceServers: [] };

/** Non-trickle ICE: the offer and the answer go once, with every candidate in them. */
export function waitIceComplete(pc: RTCPeerConnection, timeoutMs = 4000): Promise<void> {
	if (pc.iceGatheringState === 'complete') return Promise.resolve();
	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer);
			pc.removeEventListener('icegatheringstatechange', check);
			resolve();
		};
		const check = () => {
			if (pc.iceGatheringState === 'complete') done();
		};
		const timer = setTimeout(done, timeoutMs);
		pc.addEventListener('icegatheringstatechange', check);
	});
}
