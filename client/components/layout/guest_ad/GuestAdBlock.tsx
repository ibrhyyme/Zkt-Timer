import React, {CSSProperties, forwardRef, useEffect, useRef, useState} from 'react';
import {Trans} from 'react-i18next';
import {Link} from 'react-router-dom';
import './GuestAd.scss';
import block from '../../../styles/bem';
import {useWindowListener} from '../../../util/hooks/useListener';
import {requestAd} from './ad_loader';
import {useAdPreview} from './ad_preview';
import {AD_CLIENT, AD_UNITS, AdSize, AdUnit} from './ad_units';

const b = block('guest-ad');

/** The page settles first: a solve is being saved, a list is being drawn. */
const LOAD_DELAY_MS = 500;

/** A tap meant for what stood here a moment ago is not a click on the ad. */
const GUARD_MS = 600;

interface Props {
	unit: AdUnit;
	/** Null while there is no room for one. */
	size: AdSize | null;
	/** False puts off asking for the ad. */
	ready: boolean;
	/** In its place. Until then the block lies there unseen and takes no room. */
	shown: boolean;
	/** A solve or an inspection has the screen to itself: unseen, but it keeps its room. */
	hidden?: boolean;
	style?: CSSProperties;
	onFilled: () => void;
}

/** The ad and the line above it that offers an account instead. */
const GuestAdBlock = forwardRef<HTMLDivElement, Props>(function GuestAdBlock(
	{unit, size, ready, shown, hidden, style, onFilled},
	ref
) {
	const preview = useAdPreview();
	const [asked, setAsked] = useState<AdSize | null>(null);
	const adRef = useRef<HTMLModElement>(null);
	const boxRef = useRef<HTMLDivElement>(null);
	const visible = shown && !hidden;
	const [guarded, setGuarded] = useState(true);

	useEffect(() => {
		if (!visible) {
			setGuarded(true);
			return undefined;
		}
		const timeout = setTimeout(() => setGuarded(false), GUARD_MS);
		return () => clearTimeout(timeout);
	}, [visible]);

	useEffect(() => {
		if (asked || !ready || !size) return undefined;
		const timeout = setTimeout(() => setAsked(size), LOAD_DELAY_MS);
		return () => clearTimeout(timeout);
	}, [asked, ready, size]);

	useEffect(() => {
		if (!asked) return undefined;
		let current = true;
		(preview ? Promise.resolve(true) : requestAd(adRef.current)).then((filled) => {
			if (current && filled) onFilled();
		});
		return () => {
			current = false;
		};
	}, [asked]);

	// A click on the ad leaves the keyboard inside its frame, and Space no longer reached the
	// timer. Only for the mouse: someone who tabbed into the ad stays there, and the page hears
	// that Tab go down but not come up. Hover tells nothing over a frame of another site.
	const tabbingRef = useRef(false);
	useWindowListener('keydown', (event: KeyboardEvent) => {
		tabbingRef.current = event.key === 'Tab';
	});
	useWindowListener('keyup', () => {
		tabbingRef.current = false;
	});
	useWindowListener('blur', () => {
		setTimeout(() => {
			const active = document.activeElement as HTMLElement | null;
			if (active && boxRef.current?.contains(active) && !tabbingRef.current) {
				active.blur();
				window.focus();
			}
		});
	});

	if (!asked) return null;

	return (
		<div ref={ref} className={b({[unit]: true, shown, hidden, guarded})} style={style} inert={!visible}>
			<div className={b('inner')}>
				<Link to="/signup" className={b('signup')}>
					<span className={b('no-ads')} aria-hidden="true">
						AD
					</span>
					<span className={b('text')}>
						<Trans i18nKey="guest_ad.signup" components={{1: <span className={b('link')} />}} />
					</span>
				</Link>
				<div ref={boxRef} className={b('box')} style={{width: asked.width, height: asked.height}}>
					{preview ? (
						<div className={b('sample')}>
							{asked.width} x {asked.height}
						</div>
					) : (
						<ins
							ref={adRef}
							className="adsbygoogle"
							style={{display: 'inline-block', width: asked.width, height: asked.height}}
							data-ad-client={AD_CLIENT}
							data-ad-slot={AD_UNITS[unit]}
							// We do not know anyone's age, so every request is tagged as a child's.
							data-tag-for-age-treatment="1"
						/>
					)}
				</div>
			</div>
		</div>
	);
});

export default GuestAdBlock;
