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
});
