import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('../../../services/logger', () => ({logger: undefined}));

const RELEASE = 'abc1234';
const BUNDLE = `https://zktimer.app/dist/app.min.js?v=${RELEASE}`;
let dir: string;
let resolveStack: typeof import('../source_map').resolveStack;

beforeAll(() => {
	// A bundle whose first character is client/Cover.tsx:1:1.
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crash-map-'));
	fs.mkdirSync(path.join(dir, 'sourcemaps'));
	fs.writeFileSync(
		path.join(dir, 'sourcemaps', 'app.min.js.map'),
		JSON.stringify({version: 3, sources: ['../client/Cover.tsx'], names: [], mappings: 'AAAA'})
	);
	jest.spyOn(process, 'cwd').mockReturnValue(dir);
	process.env.RELEASE_NAME = RELEASE;
	resolveStack = require('../source_map').resolveStack;
});

afterAll(() => {
	jest.restoreAllMocks();
	delete process.env.RELEASE_NAME;
	fs.rmSync(dir, {recursive: true, force: true});
});

describe('resolveStack', () => {
	it('keeps the page elements of a component stack, which name what did not match', () => {
		const chrome = `\n    at span (<anonymous>)\n    at div (<anonymous>)\n    at Q (${BUNDLE}:1:1)`;
		const safari = `\nspan@\ndiv@\nQ@${BUNDLE}:1:1`;
		const expected = 'at <span>\nat <div>\nat client/Cover.tsx:1:1';
		expect(resolveStack(chrome, RELEASE).text).toBe(expected);
		expect(resolveStack(safari, RELEASE).text).toBe(expected);
	});

	it('leaves native calls of an error stack out, as before', () => {
		const stack = `Error: x\n    at Q (${BUNDLE}:1:1)\n    at new Promise (<anonymous>)\n    at Array.map (<anonymous>)`;
		expect(resolveStack(stack, RELEASE).text).toBe('at client/Cover.tsx:1:1');
	});
});
