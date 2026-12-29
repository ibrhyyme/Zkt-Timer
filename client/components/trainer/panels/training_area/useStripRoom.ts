/** The room a strip's row has between its arrows, in px. Measured: the sizes are the stylesheet's. */
import {useState} from 'react';
import type {RefObject} from 'react';
import useIsomorphicLayoutEffect from '../../../../util/hooks/useIsomorphicLayoutEffect';

export interface StripRoom {
	width: number;
	/** Of one square with its padding; 0 before the first measure. */
	tile: number;
	gap: number;
}

function outerWidth(el: Element): number {
	const {marginLeft, marginRight} = getComputedStyle(el);
	return el.getBoundingClientRect().width + parseFloat(marginLeft) + parseFloat(marginRight);
}

/** `deps`: what puts the row on the page or takes it off. */
export function useStripRoom(rowRef: RefObject<HTMLDivElement | null>, deps: unknown[]): StripRoom {
	const [room, setRoom] = useState<StripRoom>({width: 0, tile: 0, gap: 0});
	useIsomorphicLayoutEffect(() => {
		const row = rowRef.current;
		const box = row?.parentElement;
		if (!row || !box) return undefined;
		const measure = () => {
			const tile = row.querySelector('.zt-trainer__strip-tile')?.getBoundingClientRect().width || 0;
			const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
			const arrows = [...box.children].reduce((width, el) => (el === row ? width : width + outerWidth(el)), 0);
			const width = box.clientWidth - arrows;
			if (!tile) return;
			setRoom((old) => (old.width === width && old.tile === tile && old.gap === gap ? old : {width, tile, gap}));
		};
		measure();
		if (typeof ResizeObserver === 'undefined') return undefined;
		const observer = new ResizeObserver(measure);
		observer.observe(box);
		return () => observer.disconnect();
	}, deps);
	return room;
}
