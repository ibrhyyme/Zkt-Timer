import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router-dom';
import { ArrowRight } from 'phosphor-react';
// The feature tip's card, unchanged: same place, same look (growth plan 2026-12-14).
import '../feature_tip/FeatureTip.scss';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import { CloseButton } from '../../common/icon_button/IconButton';
import { useMe } from '../../../util/hooks/useMe';
import { useGeneral } from '../../../util/hooks/useGeneral';
import { useEventListener } from '../../../util/event_handler';
import { isNative } from '../../../util/platform';
import { getAnonSolveCount } from '../../../util/anon-mode';
import { getLocalStorage, setLocalStorage } from '../../../util/data/local_storage';
import { APP_BANNER_DISMISSED_KEY, parseDismissedAt, shouldOfferAndroidApp } from '../../../util/app-banner';
import { APP_STORE_URL, PLAY_STORE_URL } from '../../../util/store-links';
import {
	WELCOME_CARDS,
	WelcomeCard as WelcomeCardDef,
	isReturningVisitor,
	parseWelcomeCardsSeen,
	pickWelcomeCard,
} from '../../../lib/welcome_cards/welcome_cards';
import {
	announcementShownThisLoad,
	featureTipShownThisLoad,
	languageSwitchCardShownThisLoad,
	noteWelcomeCardShown,
} from '../../../lib/feature_tips/store';

const b = block('feature-tip');

const SEEN_KEY = 'zt_welcome_cards';
const FIRST_SOLVE_KEY = 'zt_visitor_first_solve_at';
// The finished time is read first; the card comes a moment later.
const SHOW_DELAY_MS = 1000;
// Unanswered, it leaves on its own like a feature tip, and does not come back.
const VISIBLE_MS = 15000;

interface Props {
	/** A solve or inspection is running, or the screen is not the plain timer. */
	blocked: boolean;
}

function readSeen(): string[] {
	try {
		return parseWelcomeCardsSeen(getLocalStorage(SEEN_KEY));
	} catch {
		return [];
	}
}

function markSeen(id: string) {
	const seen = readSeen();
	if (seen.includes(id)) return;
	seen.push(id);
	try {
		setLocalStorage(SEEN_KEY, JSON.stringify(seen));
	} catch {
		// Storage refused: the card may show once more.
	}
}

/** When this visitor's first solve was saved; noted now if it never was. */
function firstSolveAt(): number | null {
	try {
		const at = parseInt(getLocalStorage(FIRST_SOLVE_KEY) || '', 10);
		if (Number.isFinite(at)) return at;
		setLocalStorage(FIRST_SOLVE_KEY, String(Date.now()));
	} catch {
		// Storage refused: never counted as coming back.
	}
	return null;
}

function appStripShown(): boolean {
	let dismissedAt: number | null = null;
	try {
		dismissedAt = parseDismissedAt(getLocalStorage(APP_BANNER_DISMISSED_KEY));
	} catch {}
	const standalone =
		(window.navigator as any).standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches;
	return shouldOfferAndroidApp({
		userAgent: window.navigator.userAgent,
		native: isNative(),
		standalone,
		dismissedAt,
		now: Date.now(),
	});
}

/** Which store buttons the app card offers on this device. */
function storeLinks(): { label: string; url: string }[] {
	const ua = window.navigator.userAgent;
	const apple = { label: 'App Store', url: APP_STORE_URL };
	const play = { label: 'Google Play', url: PLAY_STORE_URL };
	// iPadOS reports itself as a Mac; the touch points give it away.
	if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && window.navigator.maxTouchPoints > 1)) return [apple];
	if (/Android/i.test(ua)) return [play];
	return [apple, play];
}

/**
 * Greets a signed-out visitor as they solve (lib/welcome_cards): after a solve that reaches a
 * card's count, the card shows once in the feature tip's place. Nothing runs while idle: it
 * wakes only on a saved solve.
 */
export default function WelcomeCard({ blocked }: Props) {
	const { t } = useTranslation();
	const history = useHistory();
	const me = useMe();
	const modals = useGeneral('modals');
	const [card, setCard] = useState<WelcomeCardDef | null>(null);

	const blockedRef = useRef(blocked);
	blockedRef.current = blocked;
	const modalOpenRef = useRef(false);
	modalOpenRef.current = Array.isArray(modals) && modals.length > 0;
	const lastCountRef = useRef<number | null>(null);
	const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		lastCountRef.current = getAnonSolveCount();
		return () => {
			if (showTimerRef.current) clearTimeout(showTimerRef.current);
		};
	}, []);

	useEventListener('solveDbUpdatedEvent', () => {
		if (me) return;
		const count = getAnonSolveCount();
		const before = lastCountRef.current ?? count;
		lastCountRef.current = count;
		// Only a new solve: an edit or a deletion leaves the count where it was or lowers it.
		if (count <= before) return;
		const returning = isReturningVisitor(firstSolveAt(), Date.now());
		if (showTimerRef.current) clearTimeout(showTimerRef.current);
		showTimerRef.current = setTimeout(() => {
			showTimerRef.current = null;
			if (blockedRef.current || modalOpenRef.current) return;
			// A feature tip, the language card or the announcement window had this app open: the
			// card waits for the next one (pickWelcomeCard catches up on a missed stage).
			if (featureTipShownThisLoad() || announcementShownThisLoad() || languageSwitchCardShownThisLoad()) return;
			const next = pickWelcomeCard(WELCOME_CARDS, getAnonSolveCount(), readSeen(), {
				native: isNative(),
				appStripShown: appStripShown(),
				returning,
			});
			if (!next) return;
			markSeen(next.id);
			noteWelcomeCardShown();
			setCard(next);
		}, SHOW_DELAY_MS);
	});

	useEffect(() => {
		if (!card) return undefined;
		const timer = setTimeout(() => setCard(null), VISIBLE_MS);
		return () => clearTimeout(timer);
	}, [card]);

	// A solve starting takes the screen back at once.
	useEffect(() => {
		if (blocked) setCard(null);
	}, [blocked]);

	if (!card || me) return null;

	const close = () => setCard(null);
	const go = (to: string) => {
		setCard(null);
		history.push(to);
	};
	const open = (url: string) => {
		setCard(null);
		window.open(url, '_blank', 'noopener');
	};

	let actions: React.ReactNode;
	if (card.action === 'signup') {
		actions = <Button small primary text={t('nav.signup')} onClick={() => go('/signup')} />;
	} else if (card.action === 'trainer') {
		actions = (
			<Button
				small
				primary
				text={t('feature_tips.look')}
				icon={<ArrowRight weight="bold" />}
				onClick={() => go('/trainer')}
			/>
		);
	} else {
		actions = storeLinks().map((link, i) => (
			<Button key={link.url} small primary={i === 0} gray={i > 0} text={link.label} onClick={() => open(link.url)} />
		));
	}

	return (
		<div className={b()} role="status">
			<div className={b('body')}>
				<strong className={b('title')}>{t(card.titleKey)}</strong>
				<span className={b('text')}>{t(card.textKey, { count: getAnonSolveCount() })}</span>
				<div className={b('actions')}>{actions}</div>
			</div>
			<CloseButton size="sm" className={b('close')} onClick={close} />
		</div>
	);
}
