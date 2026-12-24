import { askLocalNetwork } from '../phone/local_network';

let state: string;
let focus: boolean;
let version: string;
let own: string;
const sockets: string[] = [];
const saved: Record<string, any> = {};
const put = (k: string, value: any) => {
	saved[k] = Object.getOwnPropertyDescriptor(global, k);
	Object.defineProperty(global, k, { value, configurable: true });
};

beforeEach(() => {
	state = 'prompt';
	focus = true;
	version = '17.0.0';
	own = '192.168.0.20';
	sockets.length = 0;
	(jest.useFakeTimers as any)({ doNotFake: ['performance'] });
	put('navigator', {
		userAgentData: { getHighEntropyValues: async () => ({ platform: 'Android', platformVersion: version }) },
		permissions: { query: async () => ({ state }) },
	});
	put('document', { hasFocus: () => focus });
	put('WebSocket', class { constructor(url: string) { sockets.push(url); } close() { sockets.push('closed'); } });
	put('RTCPeerConnection', class {
		iceGatheringState = 'complete';
		get localDescription() {
			return { sdp: ['v=0', 'a=candidate:1 1 udp 1 100.102.1.2 5000 typ host', `a=candidate:2 1 udp 1 ${own} 5000 typ host`].join('\r\n') };
		}
		createDataChannel() {}
		async createOffer() { return {}; }
		async setLocalDescription() {}
		close() {}
	});
});

afterEach(() => {
	jest.useRealTimers();
	for (const k of Object.keys(saved)) saved[k] ? Object.defineProperty(global, k, saved[k]) : delete (global as any)[k];
});

const ask = () => {
	const asked = jest.fn();
	let answer: boolean | null = null;
	void askLocalNetwork(asked).then((a) => (answer = a));
	const pass = async (ms: number) => {
		for (let t = 0; t < ms; t += 100) {
			jest.advanceTimersByTime(100);
			for (let i = 0; i < 10; i++) await Promise.resolve();
		}
	};
	return { asked, pass, get answer() { return answer; } };
};

describe('askLocalNetwork', () => {
	it('asks through a socket to a neighbour address and waits for yes', async () => {
		const a = ask();
		await a.pass(500);
		expect(sockets).toEqual(['wss://192.168.0.1/']);
		expect(a.asked).toHaveBeenCalledTimes(1);
		focus = false;
		await a.pass(12000);
		expect(a.answer).toBeNull();
		state = 'granted';
		await a.pass(300);
		expect(a.answer).toBe(true);
		expect(sockets).toContain('closed');
	});

	it('goes on soon after a no, and when no question came', async () => {
		const a = ask();
		await a.pass(500);
		focus = false;
		await a.pass(5000);
		focus = true;
		await a.pass(1500);
		expect(a.answer).toBe(false);
		const b = ask();
		await b.pass(3500);
		expect(b.answer).toBe(false);
	});

	it('does nothing where it is not needed', async () => {
		for (const set of [() => (state = 'granted'), () => (version = '16.0.0'), () => ((navigator as any).userAgentData = undefined), () => ((navigator as any).permissions = undefined)]) {
			state = 'prompt';
			set();
			const a = ask();
			await a.pass(300);
			expect(a.answer).toBe(true);
			expect(a.asked).not.toHaveBeenCalled();
		}
		expect(sockets).toEqual([]);
	});

	it('does not ask its own address', async () => {
		own = '10.0.0.1';
		const a = ask();
		await a.pass(300);
		expect(sockets).toEqual(['wss://10.0.0.2/']);
	});
});
