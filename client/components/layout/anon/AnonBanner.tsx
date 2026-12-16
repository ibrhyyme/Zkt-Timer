// Tells a signed-out visitor where their solves are, and gives them the reason to
// sign up: not "make an account", but "you have 23 solves here, do not lose them".
//
// Deliberately a quiet strip rather than a modal — someone mid-session is timing, and
// an interruption at that moment costs a solve.

import React, {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Link, useLocation} from 'react-router-dom';
import {X} from 'phosphor-react';
import './AnonBanner.scss';
import block from '../../../styles/bem';
import {useMe} from '../../../util/hooks/useMe';
import {getAnonSolveCount} from '../../../util/anon-mode';
import {getLocalStorage, setLocalStorage} from '../../../util/data/local_storage';
import {useEventListener} from '../../../util/event_handler';
import {usePublishBannerHeight} from './usePublishBannerHeight';

const b = block('anon-banner');

const DISMISSED_AT_KEY = 'zkt_anon_banner_dismissed_at';
// After this many further solves the strip comes back, now carrying a number. The
// first dismissal is respected; the reminder returns only once there is real work
// at stake.
const REMIND_AFTER_SOLVES = 10;

// Solves already here when the app was opened. The strip is for someone who came back to them:
// on a first visit there is nothing to lose yet, the welcome card does the asking after the
// first solve, and a strip arriving between solves would push the timer down (2026-12-17).
const SOLVES_AT_OPEN = typeof window === 'undefined' ? 0 : getAnonSolveCount();

// Pages that show someone else's solve or profile. "Your solves are on this device"
// means nothing to a visitor who arrived from a shared link.
const FOREIGN_CONTENT_PATHS = ['/solve/', '/user/'];

function readDismissedAt(): number {
	try {
		const raw = getLocalStorage(DISMISSED_AT_KEY);
		if (raw === null || raw === undefined || raw === '') return -1;
		const n = parseInt(raw, 10);
		return Number.isFinite(n) ? n : -1;
	} catch {
		return -1;
	}
}

export default function AnonBanner() {
	const {t} = useTranslation();
	const me = useMe();
	const {pathname} = useLocation();

	const [count, setCount] = useState(0);
	const [dismissedAt, setDismissedAt] = useState(-1);

	// Read on mount, not during render: localStorage is unavailable on the server and
	// differs from the server-rendered markup, which would break hydration.
	useEffect(() => {
		setCount(getAnonSolveCount());
		setDismissedAt(readDismissedAt());
	}, []);

	useEventListener('solveDbUpdatedEvent', () => {
		setCount(getAnonSolveCount());
	});

	const dismissed = dismissedAt >= 0 && count < dismissedAt + REMIND_AFTER_SOLVES;
	const onForeignContent = FOREIGN_CONTENT_PATHS.some((p) => pathname.startsWith(p));
	const visible = !me && SOLVES_AT_OPEN > 0 && count > 0 && !dismissed && !onForeignContent;

	const ref = useRef<HTMLDivElement>(null);

	// Above the early returns on purpose: a hook that only runs while the strip is on
	// screen is a hook that changes order between renders.
	usePublishBannerHeight(ref, visible);

	if (!visible) return null;

	function dismiss() {
		setDismissedAt(count);
		try {
			setLocalStorage(DISMISSED_AT_KEY, String(count));
		} catch {}
	}

	return (
		<div className={b()} ref={ref}>
			<span className={b('text')}>
				{t('anon.banner_text_with_count', {count})}
			</span>
			<Link to="/signup" className={b('cta')}>
				{t('anon.banner_cta')}
			</Link>
			<button type="button" className={b('dismiss')} onClick={dismiss} aria-label={t('anon.banner_dismiss')}>
				<X weight="bold" />
			</button>
		</div>
	);
}
