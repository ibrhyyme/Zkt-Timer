import {describe as describeError} from '../report';

describe('crash report text', () => {
	it('names the event and its target instead of {"isTrusted":true}', () => {
		class HTMLScriptElement extends EventTarget {
			src = 'https://example.com/a.js?token=secret';
		}
		let caught: Event;
		const script = new HTMLScriptElement();
		script.addEventListener('error', (e) => (caught = e));
		script.dispatchEvent(new Event('error'));
		expect(describeError(caught).message).toBe('Event "error" HTMLScriptElement https://example.com/a.js');
	});

	it('keeps errors, strings and plain objects as before', () => {
		expect(describeError(new TypeError('x')).message).toBe('TypeError: x');
		expect(describeError('plain').message).toBe('plain');
		expect(describeError({code: 1}).message).toBe('{"code":1}');
	});

	it('names an object whose fields JSON does not see instead of {}', () => {
		// An Error made in another frame: instanceof fails on it and it stringifies to {}.
		const foreign = require('vm').runInNewContext('new TypeError("from another frame")');
		expect(foreign instanceof Error).toBe(false);
		const told = describeError(foreign);
		expect(told.message).toBe('TypeError: from another frame');
		expect(told.stack).toContain('from another frame');
		class PositionError {}
		expect(describeError(new PositionError()).message).toBe('PositionError: {}');
		expect(describeError({}).message).toBe('Object: {}');
	});
});
