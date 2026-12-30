import React, {useEffect, useMemo, useRef, useState} from 'react';
import {TFunction} from 'i18next';
import {useTranslation} from 'react-i18next';
import {useHistory} from 'react-router-dom';
import {Announcement} from '../../@types/generated/graphql';
import {openModal} from '../../actions/general';
import {hasSectionNav, parseAnnouncement} from '../../util/announcement_text';
import {getLongDate} from '../../util/dates';
import {openInAppBrowser} from '../../util/external-link';
import {openRoute} from '../../util/open_route';
import block from '../../styles/bem';
import Button from '../common/button/Button';
import AnnouncementAuthor from './AnnouncementAuthor';
import AnnouncementCategory from './AnnouncementCategory';
import AnnouncementMedia from './AnnouncementMedia';
import AnnouncementText from './AnnouncementText';
import './AnnouncementModal.scss';

const b = block('announcement');

// A section counts as the one being read once its top is this close to the top of the text.
const READING_LINE = 48;
const WIDTH = 640;
const WIDTH_WITH_NAV = 880;

interface Options {
	/** Each announcement as it comes on screen, the first one included. */
	onShow?: (announcement: Announcement) => void;
	/** Before the details page opens; a full page load waits for the promise. */
	onOpenTarget?: () => Promise<void>;
	/** From the admin form: the details button only closes, the form behind must not be left. */
	preview?: boolean;
}

interface Props extends Options {
	announcements: Announcement[];
	/** Handed over by the shared Modal. */
	onClose?: () => void;
}

/** The announcement window, one or several announcements in a row. Dispatch what this returns. */
export function announcementModal(announcements: Announcement[], t: TFunction, options: Options = {}) {
	return openModal(<AnnouncementModal announcements={announcements} {...options} />, {
		label: t('account_nav.announcements'),
		width: announcements.some((a) => hasSectionNav(a.content)) ? WIDTH_WITH_NAV : WIDTH,
		overFlowHidden: true,
	});
}

export default function AnnouncementModal(props: Props) {
	const {announcements, onShow, onOpenTarget, preview, onClose} = props;
	const {t} = useTranslation();
	const history = useHistory();
	const [index, setIndex] = useState(0);
	const [active, setActive] = useState(-1);
	const scrollRef = useRef<HTMLDivElement>(null);
	const navRef = useRef<HTMLElement>(null);
	// A section picked from the list keeps its mark while the text scrolls to it, and after: the
	// last ones are too short to reach the top. The reader's own scroll takes over again.
	const pickedRef = useRef(false);

	const announcement = announcements[index];
	const {title, content, targetUrl} = announcement;
	const sections = useMemo(() => parseAnnouncement(content), [content]);
	const withNav = hasSectionNav(content);
	const isLast = index === announcements.length - 1;

	useEffect(() => {
		onShow?.(announcement);
		if (index === 0) return;
		// The Next button is where the focus was; a screen reader starts over at the new title.
		scrollRef.current?.scrollTo({top: 0});
		scrollRef.current?.focus({preventScroll: true});
	}, [index]);

	useEffect(() => {
		const nav = navRef.current;
		const item = nav?.querySelector<HTMLElement>('[aria-current]');
		if (!item) return;
		nav.scrollTo({
			left: item.offsetLeft - (nav.clientWidth - item.offsetWidth) / 2,
			top: item.offsetTop - (nav.clientHeight - item.offsetHeight) / 2,
			behavior: scrollBehavior(),
		});
	}, [active]);

	function sectionElement(i: number) {
		return scrollRef.current?.querySelector<HTMLElement>(`[data-section="${i}"]`);
	}

	function handleScroll() {
		const scroller = scrollRef.current;
		if (!withNav || pickedRef.current || !scroller) return;
		const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
		let reading = -1;
		sections.forEach((section, i) => {
			if (!section.heading) return;
			if (atEnd || sectionElement(i)?.offsetTop - scroller.scrollTop <= READING_LINE) reading = i;
		});
		setActive(reading);
	}

	function goToSection(i: number) {
		const section = sectionElement(i);
		if (!section) return;
		pickedRef.current = true;
		setActive(i);
		scrollRef.current.scrollTo({top: section.offsetTop, behavior: scrollBehavior()});
		section.querySelector<HTMLElement>('h3')?.focus({preventScroll: true});
	}

	function releasePick() {
		pickedRef.current = false;
	}

	function showNext() {
		pickedRef.current = false;
		setActive(-1);
		setIndex(index + 1);
	}

	function openTarget(url: string) {
		onClose?.();
		if (preview) return;
		const pending = onOpenTarget?.();
		if (url.startsWith('/')) {
			openRoute(url, history.push, pending);
		} else if (url.startsWith('http')) {
			openInAppBrowser(url);
		} else {
			window.location.href = url;
		}
	}

	return (
		<div className={b({nav: withNav, several: announcements.length > 1})}>
			<header className={b('head')}>
				<div className={b('meta')}>
					<AnnouncementCategory category={announcement.category} />
					<time dateTime={new Date(announcement.createdAt).toISOString()}>{getLongDate(announcement.createdAt)}</time>
					{announcements.length > 1 && (
						<span className={b('count')}>
							{index + 1} / {announcements.length}
						</span>
					)}
				</div>
				<h2 className={b('title')}>{title}</h2>
				<AnnouncementAuthor author={announcement.author} openPath={openTarget} />
			</header>

			{withNav && (
				<nav ref={navRef} className={b('sections')} aria-label={t('announcement_modal.sections')}>
					{sections.map(
						(section, i) =>
							section.heading && (
								<button
									key={i}
									type="button"
									className={b('section-link', {active: i === active})}
									aria-current={i === active ? 'true' : undefined}
									onClick={() => goToSection(i)}
								>
									{section.heading}
								</button>
							)
					)}
				</nav>
			)}

			{/* Takes the focus when the window opens, so the arrow keys and Space scroll the text. */}
			<div
				ref={scrollRef}
				className={b('body')}
				tabIndex={0}
				role="group"
				aria-label={title}
				data-modal-focus
				onScroll={handleScroll}
				onWheel={releasePick}
				onTouchStart={releasePick}
				onPointerDown={releasePick}
				onKeyDown={releasePick}
			>
				<AnnouncementMedia
					key={announcement.id}
					title={title}
					imageUrl={announcement.imageUrl}
					videoUrl={announcement.videoUrl}
				/>
				<AnnouncementText sections={sections} openPath={openTarget} />
			</div>

			<footer className={b('foot')}>
				{!isLast || targetUrl ? (
					<Button gray text={t('announcement_modal.close')} onClick={onClose} />
				) : (
					<Button primary text={t('announcement_modal.got_it')} onClick={onClose} />
				)}
				{targetUrl && (
					<Button
						primary={isLast}
						gray={!isLast}
						text={t('announcement_modal.view_details')}
						onClick={() => openTarget(targetUrl)}
					/>
				)}
				{!isLast && <Button primary text={t('announcement_modal.next')} onClick={showNext} />}
			</footer>
		</div>
	);
}

function scrollBehavior(): ScrollBehavior {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}
