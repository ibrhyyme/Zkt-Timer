const protos: any[] = [Array.prototype, String.prototype, Object.getPrototypeOf(Int8Array.prototype)];

/** Loads the fallback with the browser's own `.at` taken away, and gives it back afterwards. */
function withoutNativeAt<T>(read: () => T): T {
	const native = protos.map((p) => Object.getOwnPropertyDescriptor(p, 'at'));
	protos.forEach((p) => delete p.at);
	try {
		jest.isolateModules(() => require('../at-fallback'));
		return read();
	} finally {
		protos.forEach((p, i) => Object.defineProperty(p, 'at', native[i]));
	}
}

it('gives arrays, typed arrays and strings the same answers as the browser', () => {
	const read = () =>
		[[10, 20, 30], new Uint8Array([10, 20, 30]), 'abc'].map((list: any) =>
			[0, 2, 3, -1, -3, -4, 1.7, -1.7, NaN, undefined].map((i) => list.at(i))
		);
	expect(withoutNativeAt(read)).toEqual(read());
});

it('does not show up when an array is walked with for...in', () => {
	const keys = withoutNativeAt(() => {
		const seen: string[] = [];
		for (const key in ['x']) seen.push(key);
		return seen;
	});
	expect(keys).toEqual(['0']);
});

it('leaves a browser that has it alone', () => {
	const native = protos.map((p) => p.at);
	jest.isolateModules(() => require('../at-fallback'));
	expect(protos.map((p) => p.at)).toEqual(native);
});
