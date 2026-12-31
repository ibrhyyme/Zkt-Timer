import React, { useCallback, useEffect, useRef } from 'react';
import { timerPoint } from '../helpers/timer_scale';
import { useTimerScale } from '../helpers/useTimerScale';

interface Options {
	/** Size when the drag started. Read at pointerdown, never mid-drag. */
	getStart: () => { width: number; height: number };
	/** Called on every move. Writes to the DOM, not to settings. */
	onPreview: (size: { width: number; height: number }) => void;
	/** Called once, on release. This is the write that persists. */
	onCommit: (size: { width: number; height: number }) => void;
	/** The drag was abandoned (pointercancel, the window lost focus): undo the preview. */
	onCancel?: () => void;
	/** 1 when dragging right grows the box, -1 when it shrinks it, 0 when the axis is fixed. */
	signX?: number;
	signY?: number;
}

/** Class on <body> while an edge is held. */
const RESIZING_CLASS = 'zt-tiles-resizing';

interface Session {
	startX: number;
	startY: number;
	width: number;
	height: number;
	current: { width: number; height: number };
}

/**
 * Pointer drag for the edges that size the layout: a rail's inner edge, the bar's top
 * edge, a floating tile's corner.
 *
 * Every move previews through the DOM and only the release writes a setting. A settings
 * write goes through LokiJS, an event, a re-render and eventually a server mutation, and
 * doing that per pointermove made the edge lag several frames behind the cursor.
 */
export function useEdgeResize(options: Options) {
	const session = useRef<Session | null>(null);
	const scale = useTimerScale();
	const scaleRef = useRef(scale);
	scaleRef.current = scale;
	const latest = useRef(options);
	latest.current = options;

	const detachRef = useRef<() => void>(() => undefined);

	const handleMove = useCallback((event: PointerEvent) => {
		const current = session.current;
		if (!current) return;

		if (event.buttons === 0) {
			detachRef.current();
			latest.current.onCommit(current.current);
			session.current = null;
			return;
		}

		const { signX = 0, signY = 0 } = latest.current;
		const point = timerPoint(event, scaleRef.current);
		const size = {
			width: current.width + (point.x - current.startX) * signX,
			height: current.height + (point.y - current.startY) * signY,
		};

		current.current = size;
		latest.current.onPreview(size);
	}, []);

	const handleUp = useCallback(() => {
		const current = session.current;
		session.current = null;
		detachRef.current();
		if (current) {
			latest.current.onCommit(current.current);
		}
	}, []);

	const handleCancel = useCallback(() => {
		const current = session.current;
		session.current = null;
		detachRef.current();
		if (current) {
			latest.current.onCancel?.();
		}
	}, []);

	useEffect(
		() => () => {
			detachRef.current();
		},
		[]
	);

	return useCallback(
		(event: React.PointerEvent) => {
			if (!event.isPrimary || event.button !== 0) return;

			const start = latest.current.getStart();
			const point = timerPoint(event, scaleRef.current);
			session.current = {
				startX: point.x,
				startY: point.y,
				width: start.width,
				height: start.height,
				current: start,
			};

			event.preventDefault();
			event.stopPropagation();

			document.addEventListener('pointermove', handleMove);
			document.addEventListener('pointerup', handleUp);
			document.addEventListener('pointercancel', handleCancel);
			window.addEventListener('blur', handleCancel);
			document.body.classList.add(RESIZING_CLASS);

			detachRef.current = () => {
				document.removeEventListener('pointermove', handleMove);
				document.removeEventListener('pointerup', handleUp);
				document.removeEventListener('pointercancel', handleCancel);
				window.removeEventListener('blur', handleCancel);
				document.body.classList.remove(RESIZING_CLASS);
				detachRef.current = () => undefined;
			};
		},
		[handleMove, handleUp, handleCancel]
	);
}
