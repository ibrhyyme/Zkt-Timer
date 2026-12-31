import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useSettings } from '../../../util/hooks/useSettings';
import { getDeviceProfile } from '../../../util/device-profile';
import { DEFAULT_TIMER_SIZE, screenKey, timerScale, TimerWindow } from './timer_scale';

/** The scale the surrounding timer is drawn at; 1 everywhere outside it. */
export const TimerScaleContext = createContext(1);

export function useTimerScale(): number {
	return useContext(TimerScaleContext);
}

const RESIZE_SETTLE_MS = 250;

let standardZoom: boolean | null = null;

/**
 * Whether CSS zoom measures the way timer_scale.ts expects. Older Safari and Chrome reported
 * a zoomed element's box unscaled and older Firefox has no zoom at all: the timer stays at
 * its own size there.
 */
function hasStandardZoom(): boolean {
	if (standardZoom === null) {
		const probe = document.createElement('div');
		probe.style.cssText = 'position:absolute;visibility:hidden;width:100px;height:1px;zoom:2';
		document.body.appendChild(probe);
		standardZoom = Math.round(probe.getBoundingClientRect().width) === 200;
		probe.remove();
	}
	return standardZoom;
}

/** Phones and tablets keep their own layout and size, whatever the width. */
export function canScaleTimer(): boolean {
	return typeof window !== 'undefined' && !getDeviceProfile().touchFirst && hasStandardZoom();
}

type WindowReading = TimerWindow & { screen: string };

function readWindow(): WindowReading {
	const { outerWidth, outerHeight, innerWidth, devicePixelRatio, screen } = window;
	return { outerWidth, outerHeight, innerWidth, devicePixelRatio, screen: screenKey(screen) };
}

/**
 * The browser window and the screen it is on, read again once it has stopped resizing.
 *
 * A window moved to another screen of the same density keeps its size and sends no resize, so
 * it is also read when it gets the focus and when the pointer comes back into the page, which
 * is what follows a move by its title bar.
 */
export function useTimerWindow(active: boolean): WindowReading | null {
	const [win, setWin] = useState(() => (typeof window === 'undefined' ? null : readWindow()));

	useEffect(() => {
		if (!active) return undefined;
		let timeout: ReturnType<typeof setTimeout>;
		const read = () => {
			const next = readWindow();
			setWin((last) =>
				last && (Object.keys(next) as (keyof WindowReading)[]).every((key) => last[key] === next[key]) ? last : next
			);
		};
		const update = () => {
			clearTimeout(timeout);
			timeout = setTimeout(read, RESIZE_SETTLE_MS);
		};
		const page = document.documentElement;
		read();
		window.addEventListener('resize', update);
		window.addEventListener('focus', update);
		page.addEventListener('pointerenter', update);
		return () => {
			clearTimeout(timeout);
			window.removeEventListener('resize', update);
			window.removeEventListener('focus', update);
			page.removeEventListener('pointerenter', update);
		};
	}, [active]);

	return win;
}

/**
 * The scale of the timer page. Holds still while `frozen` (a solve): what changed meanwhile
 * applies when the solve ends.
 */
export function useTimerScaleControl(enabled: boolean, frozen: boolean): number {
	const sizes = useSettings('timer_size_by_screen');
	const active = enabled && canScaleTimer();
	const win = useTimerWindow(active);

	const next = active && win ? timerScale(sizes?.[win.screen] ?? DEFAULT_TIMER_SIZE, win) : 1;
	const heldRef = useRef(next);
	if (!frozen) heldRef.current = next;
	return active ? heldRef.current : 1;
}
