import {useEffect, useRef} from 'react';
import {useDispatch, useSelector} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {useLocation} from 'react-router-dom';
import {Announcement} from '../../@types/generated/graphql';
import {closeModal} from '../../actions/general';
import {announcementModal} from './AnnouncementModal';
import {IDLE_BEFORE_OPEN_MS, mayOpenAnnouncement} from './open_when_idle';
import {getStore} from '../store';
import {markAnnouncementViewed} from '../../util/announcements';
import {noteAnnouncementShown} from '../../lib/feature_tips/store';
import {useGeneral} from '../../util/hooks/useGeneral';

interface AnnouncementCarouselProps {
	announcements: Announcement[];
	onClose: () => void;
}

/**
 * Opens the unseen announcements in the shared modal, once the timer is idle and no other window
 * is open, and marks each one seen when the reader leaves it: on Next, on every way of closing,
 * and on a move to a page outside the app shell (/help, /privacy), which takes this component
 * away. Closing is read from the list of open modals because the phone's back button takes the
 * modal off that list without calling anything.
 */
export default function AnnouncementCarousel(props: AnnouncementCarouselProps) {
	const {announcements, onClose} = props;
	const dispatch = useDispatch();
	const {t} = useTranslation();
	const {pathname} = useLocation();
	const modals = useGeneral('modals');
	const mayOpen = useSelector((state: any) => mayOpenAnnouncement(state, pathname));
	const bodyRef = useRef(null);
	const wasOpenRef = useRef(false);
	const currentRef = useRef(announcements[0]);
	const markedRef = useRef(new Map<string, Promise<void>>());

	/** One request for each announcement, however many ways of leaving report it. */
	function markCurrentSeen(): Promise<void> {
		const {id} = currentRef.current;
		if (!markedRef.current.has(id)) {
			markedRef.current.set(
				id,
				markAnnouncementViewed(id).catch((error) => {
					console.error('Failed to mark announcement as viewed:', error);
				})
			);
		}
		return markedRef.current.get(id);
	}

	function open() {
		const action = announcementModal(announcements, t, {
			onShow: (announcement) => {
				if (announcement.id !== currentRef.current.id) void markCurrentSeen();
				currentRef.current = announcement;
			},
			onOpenTarget: markCurrentSeen,
		});
		bodyRef.current = action.payload.body;
		dispatch(action);
	}

	useEffect(() => {
		if (!mayOpen || bodyRef.current) return;
		const timeout = setTimeout(() => {
			// The store can be a render ahead of this component.
			if (mayOpenAnnouncement(getStore().getState(), pathname)) open();
		}, IDLE_BEFORE_OPEN_MS);
		return () => clearTimeout(timeout);
	}, [mayOpen, pathname]);

	useEffect(() => {
		// This app open belongs to the announcement: a feature tip waits for the next one.
		noteAnnouncementShown();

		return () => {
			if (!bodyRef.current) return;
			void markCurrentSeen();
			const modalsNow = getStore().getState().general.modals;
			if (modalsNow[modalsNow.length - 1]?.body === bodyRef.current) dispatch(closeModal() as any);
		};
	}, []);

	useEffect(() => {
		if (modals.some((modal) => modal.body === bodyRef.current)) {
			wasOpenRef.current = true;
		} else if (wasOpenRef.current) {
			wasOpenRef.current = false;
			void markCurrentSeen().then(onClose);
		}
	}, [modals]);

	return null;
}
