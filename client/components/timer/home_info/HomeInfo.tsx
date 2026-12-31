import React, {useEffect, useLayoutEffect, useRef} from 'react';
import {useTranslation} from 'react-i18next';
import {CaretDown} from 'phosphor-react';
import './HomeInfo.scss';
import '../../common/info_sections/InfoSections.scss';
import block from '../../../styles/bem';
import {useWindowListener} from '../../../util/hooks/useListener';
import {heldSinceSolve} from '../helpers/hotkeys';
import {readingBelowTimer, spaceMovesPage} from '../helpers/space_target';
import HomeInfoText from './HomeInfoText';

const b = block('home-info');

interface Props {
	/** The phone layout fills the screen, so a strip at its foot says there is text below. */
	strip: boolean;
	/** A solve or an inspection has the screen to itself. */
	hidden: boolean;
}

/** The text one screen below the timer. DefaultTimer decides who gets it. */
export default function HomeInfo({strip, hidden}: Props) {
	const {t} = useTranslation();
	const textRef = useRef<HTMLDivElement>(null);
	const pageTopRef = useRef<HTMLSpanElement>(null);

	// Over a timer background the desktop header is see-through. Once the page leaves the top, the
	// timer's modules pass under it, so it turns solid (HeaderNav.scss). The observer reports the
	// two moments that change this and does nothing during the scroll.
	useEffect(() => {
		if (!pageTopRef.current) return undefined;
		const observer = new IntersectionObserver(([entry]) => {
			document.body.classList.toggle('timer-scrolled', !entry.isIntersecting);
		});
		observer.observe(pageTopRef.current);
		return () => {
			observer.disconnect();
			document.body.classList.remove('timer-scrolled');
		};
	}, [strip]);

	// Without the text (a language that has none, a sign-in) the page is locked again: not
	// halfway down, where nothing could bring the timer back.
	useEffect(() => () => window.scrollTo({top: 0}), []);

	// A solve can start on a page nudged down (readingBelowTimer), and the page is locked while it
	// runs: at the top, with the whole timer on screen.
	useLayoutEffect(() => {
		if (hidden) window.scrollTo({top: 0});
	}, [hidden]);

	// The key that stopped the solve may still be down when the page unlocks. Its repeats are not
	// a wish to scroll; a key pressed while reading is left alone.
	useWindowListener('keydown', (e: KeyboardEvent) => {
		if (e.repeat && heldSinceSolve(e.code)) e.preventDefault();
	});

	// The browser scrolls on `keypress`, for a held key again and again. KeyWatcher takes the
	// press that starts a solve, but not the repeats of a held Space or a press it has no use
	// for, and those must leave the page at the top, as they did when it could not scroll.
	useWindowListener('keypress', (e: KeyboardEvent) => {
		if (e.key === ' ' && !readingBelowTimer(true) && spaceMovesPage(e.target)) e.preventDefault();
	});

	function showText() {
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		textRef.current?.scrollIntoView({behavior: reduced ? 'auto' : 'smooth', block: 'start'});
	}

	return (
		<>
			{!strip && <span ref={pageTopRef} className={b('page-top')} aria-hidden="true" />}
			<section className={b({strip})} hidden={hidden}>
				{strip && (
					<button type="button" className={b('strip')} onClick={showText}>
						{t('home_info.strip')}
						<CaretDown weight="bold" />
					</button>
				)}
				<div ref={textRef} className={b('text')}>
					<HomeInfoText />
				</div>
			</section>
		</>
	);
}
