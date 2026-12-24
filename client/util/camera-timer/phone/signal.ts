// Same Wi-Fi only: host candidates, no STUN or TURN; the phone also refuses any address outside
// the local network (localOnly, isLocalRoute), whoever made the QR it opened.
export const RTC_CONFIG: RTCConfiguration = { iceServers: [] };

/** From joining to the first connection, the same on both sides. */
export const CONNECT_TIMEOUT_MS = 15000;

/** How long a new connection may take to settle inside the local network; no picture before that. */
export const ROUTE_CHECKS = 3;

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

/**
 * An address that only exists inside a local network: private IPv4, unique local or link local
 * IPv6, or the .local name a browser gives instead of an address. Parsed, never matched by prefix.
 */
export function isLocalAddress(address: string): boolean {
	const a = address.toLowerCase();
	if (/^[0-9a-z-]+\.local$/.test(a)) return true;
	if (/^[0-9a-f:.]*:[0-9a-f:.]*$/.test(a)) {
		let first: number;
		try {
			first = parseInt(new URL(`http://[${a}]/`).hostname.slice(1), 16);
		} catch (e) {
			return false;
		}
		return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80;
	}
	const p = a.split('.');
	if (p.length !== 4 || !p.every((x) => /^(0|[1-9]\d{0,2})$/.test(x) && Number(x) <= 255)) return false;
	const [x, y] = p.map(Number);
	return x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254);
}

/** The description with only its local network candidates, and how many those are. */
export function localOnly(sdp: string): { sdp: string; candidates: number } {
	let candidates = 0;
	const lines = sdp.split(/\r?\n/).filter((line) => {
		if (!/^a=candidate/i.test(line)) return true;
		const keep = isLocalAddress(line.split(' ')[4] || '');
		if (keep) candidates++;
		return keep;
	});
	return { sdp: lines.map((line) => (line.startsWith('c=') ? 'c=IN IP4 0.0.0.0' : line)).join('\r\n'), candidates };
}

/**
 * Whether the connection runs inside the local network. The browser hides two kinds of remote
 * address: a .local name's (a 'host' candidate, so localOnly let it in) and one that was never in
 * the offer ('prflx'), where the phone's own end answers. True when the browser does not say.
 */
export async function isLocalRoute(pc: RTCPeerConnection): Promise<boolean> {
	const stats = new Map<string, any>();
	(await pc.getStats()).forEach((s: any) => stats.set(s.id, s));
	const all = [...stats.values()];
	const transport = all.find((s) => s.type === 'transport' && s.selectedCandidatePairId);
	const pair = transport ? stats.get(transport.selectedCandidatePairId) : all.find((s) => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded');
	if (!pair) return true;
	const remote = stats.get(pair.remoteCandidateId);
	if (!remote?.address && remote?.candidateType !== 'prflx') return true;
	const address = remote.address || stats.get(pair.localCandidateId)?.address;
	return !address || isLocalAddress(address);
}
