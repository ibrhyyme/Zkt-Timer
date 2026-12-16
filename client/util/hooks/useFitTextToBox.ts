import { DependencyList, RefObject, useCallback, useRef, useState } from 'react';
import useIsomorphicLayoutEffect from './useIsomorphicLayoutEffect';
import { findFitFontSize, FitTextSpacing, measureWrappedHeight } from '../text-fit';

interface UseFitTextToBoxOptions {
	text: string;
	maxFontSize: number;
	minFontSize?: number;
	lineHeightRatio?: number;
	enabled?: boolean;
	/** Smallest size that is still comfortable to read; `comfortHeight` is worked out for it. */
	comfortFontSize?: number;
	/** What the text belongs to (the puzzle). `comfortHeight` only grows while it stays the same. */
	comfortKey?: string;
	deps?: DependencyList;
}

interface UseFitTextToBoxResult {
	containerRef: RefObject<HTMLDivElement>;
	textRef: RefObject<HTMLDivElement>;
	fontSize: number;
	overflowing: boolean;
	/** Container height at which the text fits at `comfortFontSize`; 0 when not asked for. */
	comfortHeight: number;
}

// Fits `text` to the available space of `containerRef` by shrinking font size,
// without ever rendering an intermediate (too-large) size — the fit is computed
// off-DOM via canvas measurement (see util/text-fit.ts) and committed in a single
// state update inside a layout effect, so it's resolved before the browser paints.
export function useFitTextToBox(options: UseFitTextToBoxOptions): UseFitTextToBoxResult {
	const {
		text,
		maxFontSize,
		minFontSize = 8,
		lineHeightRatio = 1.4,
		enabled = true,
		comfortFontSize,
		comfortKey = '',
		deps = [],
	} = options;

	const containerRef = useRef<HTMLDivElement>(null);
	const textRef = useRef<HTMLDivElement>(null);

	const [fontSize, setFontSize] = useState(maxFontSize);
	const [overflowing, setOverflowing] = useState(false);
	const [comfortHeight, setComfortHeight] = useState(0);
	// The tallest need seen for this text's owner at this width: scrambles of one puzzle differ
	// by a line, and the layout under the box would jump with every new one.
	const tallestRef = useRef({ key: '', height: 0 });

	const runFit = useCallback(() => {
		const container = containerRef.current;
		const textEl = textRef.current;

		// Keep the last fitted size while the text is briefly empty (the next/prev
		// scramble buttons blank it before the new one is generated). Resetting to
		// maxFontSize here would render the next scramble oversized for a frame
		// whenever the refit below is skipped for a not-yet-laid-out container.
		if (!enabled || !container || !textEl || !text) {
			setOverflowing(false);
			return;
		}

		// clientHeight includes the container's padding, but the text only gets the
		// content box — subtract it, or the last line renders under the padding and
		// gets clipped by overflow: hidden.
		const containerStyle = getComputedStyle(container);
		const paddingY = (parseFloat(containerStyle.paddingTop) || 0) + (parseFloat(containerStyle.paddingBottom) || 0);
		const paddingX = (parseFloat(containerStyle.paddingLeft) || 0) + (parseFloat(containerStyle.paddingRight) || 0);

		const availableWidth = textEl.clientWidth || (container.clientWidth - paddingX);
		const availableHeight = container.clientHeight - paddingY;

		if (availableWidth <= 0 || availableHeight <= 0) return;

		const computed = getComputedStyle(textEl);

		// The text element is not always a plain text node. The smart-cube scramble
		// renders one element per move inside a wrapping flex container, which puts
		// a real gap between rows and between items. Measuring that as running text
		// under-counts the rows and the last one ends up clipped, so read the actual
		// spacing off the element instead of assuming there is none.
		const spacing: FitTextSpacing = {};
		if (computed.display === 'flex' || computed.display === 'inline-flex') {
			const firstItem = textEl.firstElementChild;
			const itemMargin = firstItem
				? parseFloat(getComputedStyle(firstItem).marginRight) || 0
				: 0;
			spacing.rowGap = parseFloat(computed.rowGap) || 0;
			spacing.itemGap = (parseFloat(computed.columnGap) || 0) + itemMargin;
		} else {
			spacing.wordSpacing = parseFloat(computed.wordSpacing) || 0;
		}

		const result = findFitFontSize(
			text,
			computed.fontFamily,
			computed.fontWeight,
			maxFontSize,
			minFontSize,
			lineHeightRatio,
			availableWidth,
			availableHeight,
			spacing,
		);

		setFontSize(result.fontSize);
		setOverflowing(!result.fits);

		if (comfortFontSize) {
			const textHeight = measureWrappedHeight(
				text,
				computed.fontFamily,
				computed.fontWeight,
				Math.min(comfortFontSize, maxFontSize),
				lineHeightRatio,
				availableWidth,
				spacing,
			);
			const key = `${comfortKey}|${availableWidth}|${maxFontSize}|${computed.fontFamily}`;
			const tallest = tallestRef.current.key === key ? tallestRef.current.height : 0;
			const height = Math.max(tallest, Math.ceil((textHeight || 0) + paddingY));
			tallestRef.current = { key, height };
			setComfortHeight(height);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [text, maxFontSize, minFontSize, lineHeightRatio, enabled, comfortFontSize, comfortKey]);

	// eslint-disable-next-line react-hooks/exhaustive-deps
	useIsomorphicLayoutEffect(() => { runFit(); }, [runFit, ...deps]);

	useIsomorphicLayoutEffect(() => {
		const container = containerRef.current;
		if (!container || typeof ResizeObserver === 'undefined') return;

		const ro = new ResizeObserver(() => { runFit(); });
		ro.observe(container);
		return () => ro.disconnect();
	}, [runFit]);

	// Webfonts load async (Roboto Mono comes from Google Fonts with display=swap).
	// Until one lands, canvas measureText silently reports the fallback font's
	// metrics, so any fit computed before that is measuring the wrong typeface —
	// refit once fonts settle.
	useIsomorphicLayoutEffect(() => {
		if (typeof document === 'undefined' || !document.fonts) return;

		let cancelled = false;
		document.fonts.ready.then(() => { if (!cancelled) runFit(); });

		const onLoadingDone = () => runFit();
		document.fonts.addEventListener('loadingdone', onLoadingDone);

		return () => {
			cancelled = true;
			document.fonts.removeEventListener('loadingdone', onLoadingDone);
		};
	}, [runFit]);

	return { containerRef, textRef, fontSize, overflowing, comfortHeight };
}
