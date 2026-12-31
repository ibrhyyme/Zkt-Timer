import {
	claimSpaceForTimer,
	readingBelowTimer,
	releaseFocusedButton,
	spaceMovesPage,
	spaceOwnedByControl,
	timerOwnsSpaceKey,
} from '../space_target';

// Jest runs in node here, so targets are stand-ins that answer `closest` the way the DOM
// would for the element they describe.
function target(matches: string[]) {
	const el = {
		blurred: false,
		blur() {
			el.blurred = true;
		},
		closest(selector: string) {
			return selector.split(',').some((s) => matches.includes(s.trim())) ? el : null;
		},
	};
	return el;
}

describe('spaceOwnedByControl', () => {
	// The reported bug: timer type picker open, Space picks the focused option. Radix calls
	// preventDefault when it acts on Space, so the timer must leave that press alone.
	it('gives the press to a control that already handled it', () => {
		expect(spaceOwnedByControl({ defaultPrevented: true, target: target([]) })).toBe(true);
	});

	it('gives the press to an open picker or menu even if nothing prevented it', () => {
		expect(spaceOwnedByControl({ defaultPrevented: false, target: target(['[role="option"]']) })).toBe(true);
		expect(spaceOwnedByControl({ defaultPrevented: false, target: target(['[role="listbox"]']) })).toBe(true);
		expect(spaceOwnedByControl({ defaultPrevented: false, target: target(['[role="menuitem"]']) })).toBe(true);
	});

	it('leaves an ordinary press to the timer', () => {
		expect(spaceOwnedByControl({ defaultPrevented: false, target: target([]) })).toBe(false);
		// A plain button (+2, DNF) is not a menu: the timer takes the press and releases the button.
		expect(spaceOwnedByControl({ defaultPrevented: false, target: target(['button']) })).toBe(false);
	});

	it('copes with a target that is not an element', () => {
		expect(spaceOwnedByControl({ defaultPrevented: false, target: null })).toBe(false);
		expect(spaceOwnedByControl({ defaultPrevented: false, target: {} })).toBe(false);
	});
});

describe('readingBelowTimer', () => {
	/** `digitsTop`: where the desktop digits are on the screen. A phone's do not move, so it gives none. */
	const scrolledTo = (scrollY: number, digitsTop?: number) => {
		const box = (rect: object) => ({ getBoundingClientRect: () => rect });
		(global as any).window = { scrollY };
		(global as any).document = {
			querySelector: (selector: string) => {
				if (selector.includes('header-nav')) return box({ bottom: 75 });
				return digitsTop === undefined ? null : box({ top: digitsTop });
			},
		};
	};

	afterEach(() => {
		delete (global as any).window;
		delete (global as any).document;
	});

	it('gives Space to the page once the text under the timer shows', () => {
		scrolledTo(300);
		expect(readingBelowTimer(true)).toBe(true);
	});

	it('keeps Space with the timer at the top and on a page nudged by a few pixels', () => {
		scrolledTo(0);
		expect(readingBelowTimer(true)).toBe(false);
		scrolledTo(20);
		expect(readingBelowTimer(true)).toBe(false);
	});

	it('keeps Space with the desktop timer until the digits go under the page header', () => {
		scrolledTo(100, 375);
		expect(readingBelowTimer(true)).toBe(false);
		scrolledTo(400, 75);
		expect(readingBelowTimer(true)).toBe(false);
		scrolledTo(401, 74);
		expect(readingBelowTimer(true)).toBe(true);
	});

	it('never answers yes on a timer without the text', () => {
		scrolledTo(300);
		expect(readingBelowTimer(false)).toBe(false);
		expect(readingBelowTimer(undefined)).toBe(false);
	});
});

describe('spaceMovesPage', () => {
	it('is about presses no control or field takes', () => {
		expect(spaceMovesPage(target([]))).toBe(true);
		expect(spaceMovesPage(null)).toBe(true);
		expect(spaceMovesPage(target(['button']))).toBe(false);
		expect(spaceMovesPage(target(['a[href]']))).toBe(false);
		expect(spaceMovesPage(target(['textarea']))).toBe(false);
	});
});

describe('releaseFocusedButton', () => {
	// A button focused by a mouse click would be activated by the keyup of the Space that
	// starts the next solve, e.g. toggling +2 on the previous solve again.
	it('blurs a focused button the press landed on', () => {
		const button = target(['button']);
		releaseFocusedButton({ target: button });
		expect(button.blurred).toBe(true);
	});

	it('leaves anything that is not a button alone', () => {
		const div = target([]);
		releaseFocusedButton({ target: div });
		expect(div.blurred).toBe(false);
		expect(() => releaseFocusedButton({ target: null })).not.toThrow();
	});
});

describe('claimSpaceForTimer', () => {
	it('owns Space only while claimed, and a double release does not go negative', () => {
		expect(timerOwnsSpaceKey()).toBe(false);
		const release = claimSpaceForTimer();
		expect(timerOwnsSpaceKey()).toBe(true);
		release();
		release();
		expect(timerOwnsSpaceKey()).toBe(false);
	});

	it('stays claimed while any claim is still held', () => {
		const a = claimSpaceForTimer();
		const b = claimSpaceForTimer();
		a();
		expect(timerOwnsSpaceKey()).toBe(true);
		b();
		expect(timerOwnsSpaceKey()).toBe(false);
	});
});
