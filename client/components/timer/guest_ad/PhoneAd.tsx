import React, {useEffect, useRef, useState} from 'react';
import GuestAdBlock from '../../layout/guest_ad/GuestAdBlock';
import GuestAdGate from '../../layout/guest_ad/GuestAdGate';
import {useAdPreview} from '../../layout/guest_ad/ad_preview';
import {useAdRoom} from '../../layout/guest_ad/useAdRoom';
import {useGeneral} from '../../../util/hooks/useGeneral';
import useIsomorphicLayoutEffect from '../../../util/hooks/useIsomorphicLayoutEffect';
import {useSolvedThisVisit} from './useSolvedThisVisit';

/** The phone's two column layout (Timer.scss) has no place for the ad. */
const SIDEWAYS = '(orientation: landscape) and (min-width: 480px) and (max-height: 500px)';

/** What moves when the ad and the module boxes change places. */
const MOVING_PARTS = '.zt-timer-dashboard, .zt-stats-bar, .zt-guest-ad';

interface Props {
	/** The ad is in the place of the module boxes; Timer leaves them out then. */
	shown: boolean;
	/** A solve or an inspection runs. */
	busy: boolean;
	/** A solve runs: the boxes and the averages are out of sight. */
	running: boolean;
	onShown: (shown: boolean) => void;
}

interface AdState {
	filled: boolean;
	fits: boolean;
}

/**
 * The phone timer's ad, last in its layout. It is loaded unseen over the module boxes and takes
 * their place once it is there. No ad, no change.
 */
export default function PhoneAd({shown, busy, running, onShown}: Props) {
	const solved = useSolvedThisVisit();
	const preview = useAdPreview();
	const modalOpen = !!useGeneral('modals')?.length;
	// Null while there is no ad for this visitor, or not any more.
	const [ad, setAd] = useState<AdState | null>(null);

	// Since the last solve, so an open box or a list being read does not go away under a finger.
	const touchedRef = useRef(false);
	useEffect(() => {
		if (running) {
			touchedRef.current = false;
			return undefined;
		}
		const touch = (event: Event) => {
			if ((event.target as Element).closest?.(MOVING_PARTS)) touchedRef.current = true;
		};
		document.addEventListener('pointerdown', touch, true);
		return () => document.removeEventListener('pointerdown', touch, true);
	}, [running]);

	const wanted = !!ad && ad.filled && ad.fits;
	// The phone was turned, or a strip came in: the layout has changed already.
	const noRoom = !!ad && ad.filled && !ad.fits;
	useIsomorphicLayoutEffect(() => {
		if (wanted === shown) return;
		if (running || noRoom || (!busy && !modalOpen && !touchedRef.current)) onShown(wanted);
	}, [wanted, noRoom, shown, running, busy, modalOpen]);
	useEffect(() => () => onShown(false), []);

	return (
		<>
			{(solved || preview) && (
				<GuestAdGate unit="phone">
					<Ad shown={shown} busy={busy} onChange={setAd} />
				</GuestAdGate>
			)}
			{/* The ad is gone and the boxes are not back yet. */}
			{shown && !ad?.filled && <div className="zt-guest-ad zt-guest-ad--phone zt-guest-ad--shown" />}
		</>
	);
}

interface AdProps {
	shown: boolean;
	busy: boolean;
	onChange: (state: AdState | null) => void;
}

function Ad({shown, busy, onChange}: AdProps) {
	const anchorRef = useRef<HTMLSpanElement>(null);
	const {size, fits, report} = useAdRoom('phone');
	const [filled, setFilled] = useState(false);

	useIsomorphicLayoutEffect(() => {
		// What a solve does to the layout is over when it ends.
		if (busy) return undefined;
		const layout = anchorRef.current.parentElement;
		// With the ad in place the layout has no box of its own (Timer.scss).
		const container = layout.parentElement;

		function measure() {
			const place = layout.querySelector<HTMLElement>('.zt-timer-dashboard, .zt-guest-ad--shown');
			if (!place || window.matchMedia(SIDEWAYS).matches) {
				report(0, 0);
				return;
			}
			// On a short screen the boxes keep a least height and the layout runs over.
			const over = Math.max(...[layout, container].map((box) => box.scrollHeight - box.clientHeight));
			const block = place.querySelector('.zt-guest-ad__inner');
			const foot = block ? parseFloat(getComputedStyle(block).paddingBottom) : 0;
			report(container.clientWidth, place.offsetHeight - over - foot);
		}

		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(container);
		Array.from(layout.children).forEach((child) => observer.observe(child));
		return () => observer.disconnect();
	}, [busy, shown, report]);

	useIsomorphicLayoutEffect(() => onChange({filled, fits}), [filled, fits]);
	useIsomorphicLayoutEffect(() => () => onChange(null), []);

	return (
		<>
			<span ref={anchorRef} hidden />
			<GuestAdBlock
				unit="phone"
				size={size}
				ready={!busy}
				shown={shown && filled}
				hidden={busy}
				onFilled={() => setFilled(true)}
			/>
		</>
	);
}
