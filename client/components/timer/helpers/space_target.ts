/**
 * Who a Space press belongs to on the timer page.
 *
 * KeyWatcher listens on window, so it sees Space after every focused control has had
 * it. Two ways that went wrong: with a header picker open, one press chose the focused
 * option AND primed the timer; and a button left focused by a mouse click (+2, DNF, a
 * picker's trigger) was activated by the same press that started the next solve.
 */

/** Anything inside an open picker or menu. */
const MENU_SELECTOR = '[role="listbox"], [role="menu"], [role="option"], [role="menuitem"], [data-radix-popper-content-wrapper]';

/** Controls the browser activates with Space. */
const BUTTON_SELECTOR = 'button, a[href], [role="button"], summary';

interface KeyEventLike {
	defaultPrevented: boolean;
	target: unknown;
}

/** Fields that take the character. */
const FIELD_SELECTOR = 'input, textarea, select, [contenteditable]';

type ClosestTarget = { closest?: (selector: string) => unknown } | null | undefined;

function closest(target: unknown, selector: string): unknown {
	const t = target as ClosestTarget;
	return t && typeof t.closest === 'function' ? t.closest(selector) : null;
}

/**
 * True when a focused control already used this Space (a Radix picker opens on it and
 * picks an option with it, calling preventDefault either way), or when focus is inside
 * an open picker or menu. The press is the control's then, not the timer's.
 */
export function spaceOwnedByControl(e: KeyEventLike): boolean {
	if (e.defaultPrevented) return true;
	return !!closest(e.target, MENU_SELECTOR);
}

/**
 * How far the phone page scrolls before the first line of the text under the timer (HomeInfo)
 * shows. Up to here nobody is reading yet, and a page nudged by a few pixels must not leave
 * the timer dead.
 */
const TEXT_SHOWS_PX = 32;

/** The desktop layout's digits, which scroll away with the page. The phone timer is fixed. */
const DESKTOP_DIGITS_SELECTOR = '.zt-timer--withInfo:not(.zt-timer--mobile) .zt-time-display h1';
const PAGE_HEADER_SELECTOR = '.zt-header-nav__bar';

/**
 * True while the page stands at the text under the timer. Space then pages down, as on any
 * page, and the timer takes it again on the way back.
 *
 * On the desktop the text is a whole screen below, so one notch of the wheel is not reading:
 * Space stays the timer's for as long as the digits show in full under the page header.
 */
export function readingBelowTimer(infoBelow: boolean | undefined): boolean {
	if (!infoBelow || window.scrollY < TEXT_SHOWS_PX) return false;
	const digits = document.querySelector(DESKTOP_DIGITS_SELECTOR);
	if (!digits) return true;
	const headerBottom = document.querySelector(PAGE_HEADER_SELECTOR)?.getBoundingClientRect().bottom ?? 0;
	return digits.getBoundingClientRect().top < headerBottom;
}

/**
 * How far a finger has scrolled the timer page. On a short phone the timer's own box has a little
 * to scroll and takes the swipe before the page does, so with text below its scroll counts too.
 */
export function timerPageOffset(): number {
	const box = document.querySelector('.zt-timer--withInfo .zt-timer__mobile-layout');
	return window.scrollY + (box?.scrollTop ?? 0);
}

/** True when the browser would answer a Space on this target by scrolling the page. */
export function spaceMovesPage(target: unknown): boolean {
	return !closest(target, `${BUTTON_SELECTOR}, ${FIELD_SELECTOR}`);
}

/**
 * Takes focus off a plain button the press landed on, so the browser does not activate
 * it when the key comes up. Called only once the timer has decided the press is its own.
 */
export function releaseFocusedButton(e: { target: unknown }): void {
	const button = closest(e.target, BUTTON_SELECTOR) as { blur?: () => void } | null;
	if (button && typeof button.blur === 'function') button.blur();
}

let spaceClaims = 0;

/**
 * Marks Space as the timer's key while the returned release has not been called.
 * KeyWatcher claims it for as long as it is mounted.
 */
export function claimSpaceForTimer(): () => void {
	spaceClaims++;
	let released = false;
	return () => {
		if (released) return;
		released = true;
		spaceClaims = Math.max(0, spaceClaims - 1);
	};
}

/**
 * Whether a picker closing should skip handing focus back to its trigger. Radix does
 * that by default, which is right for keyboard users anywhere else, but on the timer
 * page it left the trigger focused and the next Space opened the picker again instead
 * of starting the solve.
 */
export function timerOwnsSpaceKey(): boolean {
	return spaceClaims > 0;
}
