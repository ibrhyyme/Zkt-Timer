import React, {useEffect, useLayoutEffect, useRef} from 'react';

// A touch has to start this close to the left edge. Wider and it starts on the other
// person's avatar and bubbles, whose own drag means "reply".
const EDGE_PX = 28;
// Movement before the gesture decides between this and a vertical scroll.
const LOCK_PX = 10;
// Let go past this share of the width and the thread leaves; short of it, it returns.
const COMPLETE_RATIO = 0.4;
// A quick flick leaves even when short of the line, the way a phone's own back does.
const FLICK_PX_PER_MS = 0.5;
const MIN_FLICK_PX = 30;
// $motion-page and $ease-out-snap in styles/tokens.scss.
const SETTLE_MS = 300;
const SETTLE_EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
// How far left the list sits under an open thread, as in Messages.scss.
const LIST_PARALLAX_PCT = 25;

interface Options {
	enabled: boolean;
	/** Whether the thread pane is the one on screen. */
	open: boolean;
	listRef: React.RefObject<HTMLDivElement>;
	threadRef: React.RefObject<HTMLDivElement>;
	onBack: () => void;
}

/**
 * Drag from the left edge of an open thread to go back, with the thread following the
 * finger and the list coming into view underneath, the way phone messengers do it.
 *
 * The panes are moved with inline styles, one write per touchmove and no React render.
 * A finished swipe animates the thread out first and changes the route after; the
 * route change swaps the pane classes, and the inline styles come off in that same
 * commit before paint, so the hand-over from finger to stylesheet never jumps.
 */
export function useThreadSwipeBack({enabled, open, listRef, threadRef, onBack}: Options) {
	const onBackRef = useRef(onBack);
	onBackRef.current = onBack;

	function clearInline() {
		for (const el of [listRef.current, threadRef.current]) {
			if (!el) continue;
			el.style.transform = '';
			el.style.transition = '';
			el.style.visibility = '';
		}
	}

	useLayoutEffect(() => {
		clearInline();
	}, [open]);

	useEffect(() => {
		const thread = threadRef.current;
		if (!enabled || !open || !thread) return;

		let state: 'idle' | 'pending' | 'dragging' = 'idle';
		let startX = 0;
		let startY = 0;
		let lastX = 0;
		let lastT = 0;
		let velocity = 0;
		let width = 1;
		let settleTimer: ReturnType<typeof setTimeout> | null = null;

		function paint(dx: number) {
			thread.style.transform = `translateX(${dx}px)`;
			const list = listRef.current;
			if (list) list.style.transform = `translateX(${-LIST_PARALLAX_PCT * (1 - dx / width)}%)`;
		}

		function onStart(e: TouchEvent) {
			if (e.touches.length !== 1 || settleTimer) return;
			const t = e.touches[0];
			if (t.clientX > EDGE_PX) return;
			state = 'pending';
			startX = lastX = t.clientX;
			startY = t.clientY;
			lastT = e.timeStamp;
			velocity = 0;
			width = thread.clientWidth || window.innerWidth;
		}

		function onMove(e: TouchEvent) {
			if (state === 'idle') return;
			const t = e.touches[0];
			const dx = t.clientX - startX;
			const dy = t.clientY - startY;

			if (state === 'pending') {
				if (Math.abs(dy) > LOCK_PX && Math.abs(dy) > Math.abs(dx)) {
					state = 'idle';
					return;
				}
				if (dx <= LOCK_PX) return;
				state = 'dragging';
				thread.style.transition = 'none';
				const list = listRef.current;
				if (list) {
					list.style.transition = 'none';
					// Hidden under an open thread (Messages.scss); the swipe uncovers it.
					list.style.visibility = 'visible';
				}
			}

			e.preventDefault();
			const dt = e.timeStamp - lastT;
			if (dt > 0) velocity = (t.clientX - lastX) / dt;
			lastX = t.clientX;
			lastT = e.timeStamp;
			paint(Math.max(0, Math.min(width, dx)));
		}

		function onEnd() {
			if (state !== 'dragging') {
				state = 'idle';
				return;
			}
			state = 'idle';
			const dx = Math.max(0, lastX - startX);
			const leave =
				(velocity > FLICK_PX_PER_MS && dx > MIN_FLICK_PX) ||
				(velocity > -FLICK_PX_PER_MS && dx > width * COMPLETE_RATIO);

			const transition = `transform ${SETTLE_MS}ms ${SETTLE_EASE}`;
			thread.style.transition = transition;
			const list = listRef.current;
			if (list) list.style.transition = transition;
			paint(leave ? width : 0);

			settleTimer = setTimeout(() => {
				settleTimer = null;
				if (leave) onBackRef.current();
				else clearInline();
			}, SETTLE_MS);
		}

		thread.addEventListener('touchstart', onStart, {passive: true});
		thread.addEventListener('touchmove', onMove, {passive: false});
		thread.addEventListener('touchend', onEnd);
		thread.addEventListener('touchcancel', onEnd);
		return () => {
			thread.removeEventListener('touchstart', onStart);
			thread.removeEventListener('touchmove', onMove);
			thread.removeEventListener('touchend', onEnd);
			thread.removeEventListener('touchcancel', onEnd);
			// Torn down mid-settle: put the panes back under the stylesheet rather than
			// leave them parked wherever the animation was heading.
			if (settleTimer) {
				clearTimeout(settleTimer);
				clearInline();
			}
		};
	}, [enabled, open]);
}
