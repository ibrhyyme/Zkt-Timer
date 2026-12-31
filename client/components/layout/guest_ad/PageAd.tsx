import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useLocation} from 'react-router-dom';
import GuestAdBlock from './GuestAdBlock';
import GuestAdGate from './GuestAdGate';
import {isAdPage} from './ad_units';
import {hasContent} from './page_content';
import {useAdRoom} from './useAdRoom';

/** How far below the screen the end of the page may still be when the ad is asked for. */
const LOAD_AHEAD = '400px';

/** The ad at the end of a page's content. Which pages have one: ad_units.ts. */
export default function PageAd() {
	const {pathname} = useLocation();
	if (!isAdPage(pathname)) return null;

	return (
		<GuestAdGate unit="page">
			<Ad key={pathname} />
		</GuestAdGate>
	);
}

/** Whether the content is longer than its screen: a short page has no ad. */
function scrolls(element: HTMLElement): boolean {
	for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
		if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY)) {
			return true;
		}
	}
	const page = document.documentElement;
	return page.scrollHeight > page.clientHeight;
}

function Ad() {
	const anchorRef = useRef<HTMLDivElement>(null);
	const nearRef = useRef(false);
	const {size, report} = useAdRoom('page');
	const [filled, setFilled] = useState(false);
	const [content, setContent] = useState(false);

	const check = useCallback(() => {
		const anchor = anchorRef.current;
		const has = hasContent(anchor.parentElement);
		setContent(has);
		if (has && nearRef.current && scrolls(anchor)) report(anchor.clientWidth, Infinity);
	}, [report]);

	useEffect(() => {
		const page = anchorRef.current.parentElement;
		let frame = 0;
		const checkSoon = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(check);
		};
		const near = new IntersectionObserver(
			([entry]) => {
				nearRef.current = entry.isIntersecting;
				check();
			},
			// The second is for a page that scrolls inside its own frame.
			{rootMargin: `0px 0px ${LOAD_AHEAD} 0px`, scrollMargin: LOAD_AHEAD} as IntersectionObserverInit
		);
		near.observe(anchorRef.current);
		// A list that has just been drawn can leave the end of the page as near as it was.
		const grown = new ResizeObserver(checkSoon);
		grown.observe(page);
		// A search without a result, or a list that is loaded again.
		const changed = new MutationObserver(checkSoon);
		changed.observe(page, {childList: true, subtree: true});
		return () => {
			cancelAnimationFrame(frame);
			near.disconnect();
			grown.disconnect();
			changed.disconnect();
		};
	}, [check]);

	return (
		<div ref={anchorRef} className="zt-guest-ad-anchor">
			<GuestAdBlock
				unit="page"
				size={size}
				ready={content}
				shown={filled && content}
				onFilled={() => setFilled(true)}
			/>
		</div>
	);
}
