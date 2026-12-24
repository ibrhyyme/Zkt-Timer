/** The clip worker against a camera and an encoder made of plain objects: no frame may stay open. */
const replies: any[] = [];
const frame = (ts: number) => ({ timestamp: ts, displayWidth: 1280, displayHeight: 720, close: jest.fn() });
const camera = (frames: any[]) => new ReadableStream({ start(c) { frames.forEach((f) => c.enqueue(f)); c.close(); } });
const settled = () => new Promise((r) => setTimeout(r, 30));

class Encoder {
	static broken = '';
	static async isConfigSupported() {
		if (Encoder.broken === 'support') throw new Error('support');
		return { supported: true };
	}
	state = 'unconfigured';
	encodeQueueSize = 0;
	configure() {
		if (Encoder.broken === 'configure') throw new Error('configure');
		this.state = 'configured';
	}
	encode() {
		if (Encoder.broken === 'encode') throw new Error('encode');
	}
	async flush() {}
	close() {
		this.state = 'closed';
	}
}

let post: (m: any) => void;
beforeAll(() => {
	const scope: any = { VideoEncoder: Encoder, postMessage: (m: any) => replies.push(m) };
	const before = Object.getOwnPropertyDescriptor(globalThis, 'self');
	Object.defineProperty(globalThis, 'self', { value: scope, configurable: true });
	jest.isolateModules(() => require('../clip/worker-entry'));
	if (before) Object.defineProperty(globalThis, 'self', before);
	post = (data) => scope.onmessage({ data });
});
beforeEach(() => (replies.length = 0));

it.each(['', 'support', 'configure', 'encode'])('closes every camera frame it took (broken: "%s")', async (broken) => {
	Encoder.broken = broken;
	const frames = [frame(0), frame(33000)];
	post({ type: 'capture', readable: camera(frames), fps: 30 });
	await settled();
	const taken = broken ? frames.slice(0, 1) : frames;
	taken.forEach((f) => expect(f.close).toHaveBeenCalled());
	expect(replies).toEqual(broken ? [{ type: 'failed', id: null, error: 'encoder' }] : []);
});
