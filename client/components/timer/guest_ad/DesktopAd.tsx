import React, {CSSProperties, RefObject, useCallback, useEffect, useRef, useState} from 'react';
import GuestAdBlock from '../../layout/guest_ad/GuestAdBlock';
import GuestAdGate from '../../layout/guest_ad/GuestAdGate';
import {useAdPreview} from '../../layout/guest_ad/ad_preview';
import {AdSize, ROW_HEIGHT} from '../../layout/guest_ad/ad_units';
import {useAdRoom} from '../../layout/guest_ad/useAdRoom';
import {useEventListener} from '../../../util/event_handler';
import useIsomorphicLayoutEffect from '../../../util/hooks/useIsomorphicLayoutEffect';
import {usePageSettled} from './usePageSettled';

interface Props {
	/** The timer's wrapper: the digits' column is found in it. */
	stageRef: RefObject<HTMLDivElement>;
	/** A solve or an inspection runs. */
	busy: boolean;
}

/**
 * The desktop timer's ad: at the foot of the empty space under the digits. Outside the timer's own
 * element, which is drawn scaled (helpers/timer_scale.ts) while an ad keeps its exact size, and
 * laid over the space, so nothing moves for it.
 */
export default function DesktopAd(props: Props) {
	const settled = usePageSettled();
	const preview = useAdPreview();
	if (!settled && !preview) return null;

	return (
		<GuestAdGate unit="desktop">
			<Ad {...props} />
		</GuestAdGate>
	);
}

interface Place {
	left: number;
	bottom: number;
	width: number;
}

/** A module the visitor floated over the ad's place. */
function covered(stage: HTMLElement, column: DOMRect, size: AdSize): boolean {
	const left = column.left + (column.width - size.width) / 2;
	const top = column.bottom - size.height - ROW_HEIGHT;
	return Array.from(stage.querySelectorAll('.zt-timer-tiles__float-layer [data-tile-id]')).some((tile) => {
		const rect = tile.getBoundingClientRect();
		return rect.left < left + size.width && rect.right > left && rect.top < column.bottom && rect.bottom > top;
	});
}

function Ad({stageRef, busy}: Props) {
	const anchorRef = useRef<HTMLDivElement>(null);
	const {size, fits, report} = useAdRoom('desktop');
	const [filled, setFilled] = useState(false);
	const [place, setPlace] = useState<Place | null>(null);
	const [underModule, setUnderModule] = useState(false);

	const measure = useCallback(() => {
		const column = stageRef.current?.querySelector('.zt-timer__main')?.getBoundingClientRect();
		const content = stageRef.current?.querySelector('.zt-timer__main-center')?.getBoundingClientRect();
		const anchor = anchorRef.current?.getBoundingClientRect();
		if (!column || !content || !anchor) return;

		report(column.width, column.bottom - content.bottom);
		setUnderModule(!!size && covered(stageRef.current, column, size));
		setPlace({
			left: Math.round(column.left - anchor.left),
			bottom: Math.round(anchor.top - column.bottom),
			width: Math.round(column.width),
		});
	}, [stageRef, report, size]);

	useIsomorphicLayoutEffect(() => {
		// The digits grow during a solve; what that does to the room is over when it ends.
		if (busy) return undefined;
		measure();
		const observer = new ResizeObserver(measure);
		stageRef.current
			?.querySelectorAll('.zt-timer__main, .zt-timer__main-center')
			.forEach((element) => observer.observe(element));
		window.addEventListener('resize', measure);
		return () => {
			observer.disconnect();
			window.removeEventListener('resize', measure);
		};
	}, [busy, measure]);

	// A module was moved, added or taken away: read the page once it is drawn.
	const frameRef = useRef(0);
	useEventListener('settingsDbUpdatedEvent', () => {
		cancelAnimationFrame(frameRef.current);
		frameRef.current = requestAnimationFrame(measure);
	});
	useEffect(() => () => cancelAnimationFrame(frameRef.current), []);

	const style: CSSProperties | undefined = place
		? {left: place.left, bottom: place.bottom, width: place.width}
		: undefined;

	return (
		<div ref={anchorRef} className="zt-guest-ad-anchor">
			<GuestAdBlock
				unit="desktop"
				size={size}
				ready={!busy && !underModule}
				shown={filled && fits && !underModule}
				hidden={busy}
				style={style}
				onFilled={() => setFilled(true)}
			/>
		</div>
	);
}
