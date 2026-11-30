import React, { useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ITimerContext, TimerContext } from '../../Timer';
import { endTimer, resetTimerParams, startTimer } from '../../helpers/events';
import { saveSolve } from '../../helpers/save';
import { setTimerParams } from '../../helpers/params';
import { getTimerStore } from '../../../../util/store/getTimer';
import { getSetting } from '../../../../db/settings/query';
import { useMe } from '../../../../util/hooks/useMe';
import { toastInfo } from '../../../../util/toast';
import { canUseWatchTimer } from '../../../../lib/watch-timer-access';
import {
	ackWatchSolves,
	setWatchBle,
	setWatchTimerHandlers,
	takeWatchSolves,
	watchTrace,
	watchCommand,
	watchResetScramble,
} from '../../../../util/watch-timer/plugin';
import { getWatchTimerStatus, setWatchTimerStatus, useWatchTimerStatus } from '../../../../util/watch-timer/status_store';
import {
	ABORT_GRACE_MS,
	phoneStartFor,
	routeWatchSolve,
	validWatchSolve,
	watchGuide,
	watchLanguage,
} from '../../../../util/watch-timer/decision';
import type { WatchSessionEvent, WatchSolve } from '../../../../util/watch-timer/types';
import block from '../../../../styles/bem';
import './WatchTimer.scss';

const b = block('watch-timer');

// Bilek Hareketi (watchOS 26, on by default) closes the app when the wrist turns inward; there
// is no API to stop it, so the first Watch Timer session tells the user where to turn it off.
const FLICK_TIP_KEY = 'zkt_watch_flick_tip_seen';
// Taps come in bursts; one reset per burst step is enough (each moves the watch's segment start).
const RESET_THROTTLE_MS = 250;

function flickTipSeen(): boolean {
	try {
		return localStorage.getItem(FLICK_TIP_KEY) === '1';
	} catch (e) {
		return true;
	}
}

function applySession(reply: Partial<WatchSessionEvent> | null) {
	if (!reply || typeof reply.on !== 'boolean') return;
	setWatchTimerStatus({ sessionOn: reply.on, sessionBy: reply.by ?? null, ...(reply.s ? { detector: reply.s } : {}) });
}

/**
 * The Watch Timer on the phone (timer_type 'watch'): the phone is the display, the watch is the
 * timer. Mounted under the digits while the Watch Timer owns the input. It starts the watch's
 * session whenever the watch app is in front, mirrors the start, ends the solve with the watch's
 * own time, and files solves the phone did not see live (the watch keeps timing on its own).
 */
export default function WatchTimer() {
	const { t, i18n } = useTranslation();
	const me = useMe();
	const status = useWatchTimerStatus();
	const context = useContext(TimerContext);
	const contextRef = useRef<ITimerContext>(context);
	useEffect(() => {
		contextRef.current = context;
	}, [context]);

	const allowed = canUseWatchTimer(me);
	const lang = watchLanguage(i18n?.language);
	const reachable = !!status.link?.reachable;
	const [tipSeen, setTipSeen] = useState(flickTipSeen);

	const linkRef = useRef({ allowed, lang });
	linkRef.current = { allowed, lang };

	// The watch app in front and idle: start its session. A session the watch already runs is
	// left as it is (the reply says who started it).
	useEffect(() => {
		if (!reachable || !allowed) return;
		let alive = true;
		watchCommand('start', allowed, lang).then((reply) => {
			if (alive) applySession(reply);
		});
		return () => {
			alive = false;
		};
	}, [reachable, allowed]);

	// The Bluetooth path the watch uses while its screen is dimmed, open while this input is on screen.
	useEffect(() => {
		setWatchBle(true);
		return () => {
			setWatchBle(false);
		};
	}, []);

	// Hands busy with the phone for over 3 s read as a scramble on the watch, and the lift after it
	// started a false solve (test 2026-11-30). A touch while no solve runs tells the watch the
	// movement was the phone. Capture phase: a control that stops the event still counts.
	useEffect(() => {
		let last = 0;
		function onTouch() {
			const s = getWatchTimerStatus();
			if (!s.sessionOn || s.detector === 'running') return;
			const now = Date.now();
			if (now - last < RESET_THROTTLE_MS) return;
			last = now;
			watchTrace(`reset touch detector=${s.detector}`);
			watchResetScramble();
		}
		document.addEventListener('pointerdown', onTouch, true);
		return () => {
			document.removeEventListener('pointerdown', onTouch, true);
		};
	}, []);

	// Leaving the timer or the input ends the session the phone started; the watch's own stays.
	useEffect(
		() => () => {
			if (getWatchTimerStatus().sessionBy === 'phone') {
				watchCommand('stop', linkRef.current.allowed, linkRef.current.lang).then(applySession);
			}
		},
		[]
	);

	const abortRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const drainingRef = useRef(false);
	const againRef = useRef(false);
	// Solves filed while the app was in the background (the watch woke it): their toast waits until
	// the app is in front, or the user opens it and sees nothing (test 2026-11-30).
	const unseenFiledRef = useRef(0);
	// Start (epoch ms) of the solve the digits show. A filed watch solve newer than it takes the
	// digits, or the user reads the older time as "the watch solve was not saved" (test 2026-11-30).
	const shownAtRef = useRef<number | null>(null);

	// A tap on the phone may end a solve the watch has not ended (touch and Space stop a running
	// solve, KeyWatcher). That solve is saved with the phone's time, and the watch's own copy of it,
	// sent once the watch ends it, is dropped instead of filed a second time.
	const watchEndedRef = useRef(false);
	const lastStartRef = useRef<number | null>(null);
	const phoneStoppedStartRef = useRef<number | null>(null);
	const startedMs = context.timeStartedAt ? new Date(context.timeStartedAt).getTime() : null;
	useEffect(() => {
		if (startedMs !== null) {
			lastStartRef.current = startedMs;
			shownAtRef.current = startedMs;
			watchEndedRef.current = false;
			return;
		}
		if (lastStartRef.current !== null && !watchEndedRef.current) phoneStoppedStartRef.current = lastStartRef.current;
		lastStartRef.current = null;
	}, [startedMs]);

	useEffect(() => {
		function clearAbort() {
			if (abortRef.current) clearTimeout(abortRef.current);
			abortRef.current = null;
		}

		function runningSince(): number | null {
			const started = getTimerStore('timeStartedAt') as Date | null;
			return started ? new Date(started).getTime() : null;
		}

		async function drain() {
			if (drainingRef.current) {
				againRef.current = true;
				return;
			}
			drainingRef.current = true;
			try {
				do {
					againRef.current = false;
					const solves = await takeWatchSolves();
					if (!solves.length) break;
					const done: string[] = [];
					let filed = 0;
					let newest: WatchSolve | null = null;
					for (const solve of solves) {
						if (validWatchSolve(solve)) {
							const route = routeWatchSolve(solve, runningSince(), phoneStoppedStartRef.current);
							watchTrace(`route ${solve.id} ${route}`);
							if (route === 'stop') {
								clearAbort();
								watchEndedRef.current = true;
								endTimer(contextRef.current, solve.ms);
							} else if (route === 'save') {
								// A solve the phone did not see: no scramble is known for it.
								const ctx = { ...contextRef.current, addTwoToSolve: false, dnfTime: false };
								watchTrace(
									`save ${solve.id} ms=${solve.ms} cube=${ctx.cubeType} subset=${ctx.scrambleSubset} setting=${getSetting('cube_type')}/${getSetting('scramble_subset')} session=${getSetting('session_id')} vis=${document.visibilityState}`
								);
								saveSolve(ctx, solve.ms, '', solve.at, solve.at + solve.ms);
								filed += 1;
								if (!newest || solve.at > newest.at) newest = solve;
							}
						}
						done.push(String(solve?.id ?? ''));
					}
					watchTrace(`digits newest=${newest?.ms ?? '-'} running=${runningSince() !== null} shownAt=${shownAtRef.current}`);
					if (newest && runningSince() === null && (shownAtRef.current === null || newest.at > shownAtRef.current)) {
						shownAtRef.current = newest.at;
						setTimerParams({ finalTime: newest.ms });
						setTimeout(() => watchTrace(`digits later finalTime=${getTimerStore('finalTime')}`), 3000);
					}
					await ackWatchSolves(done.filter(Boolean));
					if (filed && document.visibilityState === 'visible') {
						toastInfo(t('watch_timer.imported', { count: filed }));
					} else {
						unseenFiledRef.current += filed;
					}
				} while (againRef.current);
			} finally {
				drainingRef.current = false;
			}
		}

		setWatchTimerHandlers({
			start: (e) => {
				clearAbort();
				if (runningSince() !== null) return;
				startTimer(phoneStartFor(e?.ageMs, Date.now()));
			},
			state: (e) => {
				// Back to "scramble" with no solve behind it: the watch dropped the solve (a gap
				// in its motion stream). The solve itself is sent first, so wait a moment for it.
				const since = runningSince();
				if (e?.s !== 'waitingScramble' || since === null) return;
				clearAbort();
				abortRef.current = setTimeout(() => {
					abortRef.current = null;
					if (runningSince() !== since) return;
					watchEndedRef.current = true;
					resetTimerParams(contextRef.current, true);
				}, ABORT_GRACE_MS);
			},
			session: (e) => {
				// Bitir on the watch during a solve: the watch drops that solve, so the phone's clock
				// stops too, with nothing saved.
				if (!e || e.on !== false || runningSince() === null) return;
				clearAbort();
				watchEndedRef.current = true;
				resetTimerParams(contextRef.current, true);
			},
			solve: () => {
				drain();
			},
		});
		// Solves that came while the timer was not on screen, and those that came while the app was
		// in the background (its listeners may not have run there).
		drain();
		function onVisible() {
			if (document.visibilityState !== 'visible') return;
			watchTrace(`visible finalTime=${getTimerStore('finalTime')} unseen=${unseenFiledRef.current}`);
			const unseen = unseenFiledRef.current;
			unseenFiledRef.current = 0;
			if (unseen) toastInfo(t('watch_timer.imported', { count: unseen }));
			drain();
		}
		document.addEventListener('visibilitychange', onVisible);

		return () => {
			setWatchTimerHandlers({});
			clearAbort();
			document.removeEventListener('visibilitychange', onVisible);
		};
	}, []);

	if (context.timeStartedAt) return null;

	const guide = watchGuide({ link: status.link, sessionOn: status.sessionOn, detector: status.detector });
	const showTip = !tipSeen && status.sessionOn && reachable;

	if (!guide && !showTip) return null;

	function dismissTip() {
		try {
			localStorage.setItem(FLICK_TIP_KEY, '1');
		} catch (e) {
			// Private mode: the tip just comes back next time.
		}
		setTipSeen(true);
	}

	return (
		<div className={b()}>
			{guide && <span className={b('line', { ready: guide === 'ready' })}>{t(`watch_timer.${guide}`)}</span>}
			{showTip && (
				<div className={b('tip')}>
					<p className={b('tip-text')}>{t('watch_timer.flick_tip')}</p>
					<button type="button" className={b('tip-ok')} onClick={dismissTip}>
						{t('watch_timer.flick_tip_ok')}
					</button>
				</div>
			)}
		</div>
	);
}
