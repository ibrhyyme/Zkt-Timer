import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch } from 'react-redux';
import { useHistory, useParams } from 'react-router-dom';
import { SpeakerHigh, SpeakerSlash } from 'phosphor-react';
import block from '../../styles/bem';
import { gqlQueryTyped } from '../api';
import { YearReviewDocument } from '../../@types/generated/graphql';
import { useMe } from '../../util/hooks/useMe';
import { openModal } from '../../actions/general';
import Header from '../layout/header/Header';
import IconButton, { CloseButton } from '../common/icon_button/IconButton';
import Button from '../common/button/Button';
import LoadingIcon from '../common/LoadingIcon';
import { markFeatureTipSeen } from '../../lib/feature_tips/store';
import { buildYearSlides, YEAR_REVIEW_YEAR, YearReviewData, YearSlide } from '../../lib/year_review/slides';
import { createYearMusic, isYearMusicOn, setYearMusicOn, YearMusic } from '../../lib/year_review/music';
import { sceneOfCard, sceneUrl } from '../../lib/year_review/scenes';
import YearSlideView from './YearSlideView';
import YearShareSheet from './YearShareSheet';
import './YearReview.scss';

const b = block('year');

/** How long a card stays before the next one, unless held. */
const SLIDE_MS = 7000;
/** A press longer than this pauses instead of moving on. */
const HOLD_MS = 220;
/** Cards that wait for a press: the start (music needs a gesture), the share card and an empty year. */
const MANUAL: YearSlide[] = ['intro', 'share', 'empty'];
/** Without WebGL2 (no scenes): cards on the accent ground; the rest sit on the page colour. */
const ACCENT: YearSlide[] = ['intro', 'months', 'smart', 'battle', 'community', 'persona'];

export const YEAR_REVIEW_TIP_ID = 'year_review_2026';

/**
 * The year in review (`/year/:year`): a full-screen story of the user's year, from the
 * `yearReview` query. Cards move on by themselves, by a tap (left third back, the rest
 * forward) or the arrow keys; holding pauses. The last card opens the share picture.
 */
export default function YearReview() {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const history = useHistory();
	const me = useMe();
	const params = useParams<{ year?: string }>();
	const year = Number(params.year) || YEAR_REVIEW_YEAR;

	const [review, setReview] = useState<YearReviewData | null>(null);
	const [error, setError] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [index, setIndex] = useState(0);
	const [held, setHeld] = useState(false);
	const [hidden, setHidden] = useState(false);
	const [musicOn, setMusicOn] = useState(isYearMusicOn);
	const [scenes, setScenes] = useState<Record<string, string | null>>({});
	const music = useRef<YearMusic | null>(null);
	const press = useRef<{ at: number; x: number; timer: number | null } | null>(null);

	useEffect(() => {
		markFeatureTipSeen(YEAR_REVIEW_TIP_ID);
	}, []);

	useEffect(() => {
		let cancelled = false;
		setError(false);
		const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		gqlQueryTyped(YearReviewDocument, { year, timeZone }, { fetchPolicy: 'no-cache' })
			.then((res) => {
				if (!cancelled) setReview(res.data.yearReview);
			})
			.catch((e) => {
				console.warn('[YearReview] load failed:', e);
				if (!cancelled) setError(true);
			});
		return () => {
			cancelled = true;
		};
	}, [year, attempt]);

	const slides = useMemo(() => (review ? buildYearSlides(review) : []), [review]);
	const slide = slides[index];
	const paused = held || hidden || MANUAL.includes(slide);

	// Each card's ground: the scene of this card and the next, drawn once each.
	useEffect(() => {
		let live = true;
		for (const n of [index, index + 1]) {
			if (n > 0 && n >= slides.length) continue;
			const scene = sceneOfCard(n);
			sceneUrl(scene).then((url) => {
				if (live) setScenes((m) => (scene.key in m ? m : { ...m, [scene.key]: url }));
			});
		}
		return () => {
			live = false;
		};
	}, [index, slides.length]);
	const scene = sceneOfCard(index);
	const sceneImage = scenes[scene.key];

	// Music and the story stop when the app goes to the background.
	useEffect(() => {
		const onVisibility = () => setHidden(document.hidden);
		document.addEventListener('visibilitychange', onVisibility);
		return () => document.removeEventListener('visibilitychange', onVisibility);
	}, []);

	useEffect(() => {
		if (!music.current) return;
		if (hidden || !musicOn) music.current.pause();
		else music.current.play();
	}, [hidden, musicOn]);

	useEffect(
		() => () => {
			music.current?.dispose();
			music.current = null;
		},
		[]
	);

	const close = useCallback(() => {
		if (window.history.length > 1) history.goBack();
		else history.push('/');
	}, [history]);

	const go = useCallback(
		(delta: number) => {
			setIndex((i) => Math.min(Math.max(0, i + delta), Math.max(0, slides.length - 1)));
		},
		[slides.length]
	);

	function start() {
		if (musicOn) {
			if (!music.current) music.current = createYearMusic();
			music.current.play();
		}
		go(1);
	}

	function toggleMusic() {
		const next = !musicOn;
		setMusicOn(next);
		setYearMusicOn(next);
		// Turned on past the start card: this press is the gesture the browser needs.
		if (next && slide !== 'intro') {
			if (!music.current) music.current = createYearMusic();
			music.current.play();
		}
	}

	function openShare() {
		dispatch(
			openModal(<YearShareSheet review={review} />, {
				title: t('year_review.share_sheet_title', { year }),
				width: 760,
			})
		);
	}

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') close();
			else if (e.key === 'ArrowRight') go(1);
			else if (e.key === 'ArrowLeft') go(-1);
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [go, close]);

	// A press on the card: short is a step (left third back), long is a pause until release.
	function onPointerDown(e: React.PointerEvent) {
		if ((e.target as HTMLElement).closest('button, a')) return;
		const timer = window.setTimeout(() => setHeld(true), HOLD_MS);
		press.current = { at: Date.now(), x: e.clientX, timer };
	}

	function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
		const p = press.current;
		press.current = null;
		if (!p) return;
		if (p.timer) window.clearTimeout(p.timer);
		setHeld(false);
		if (Date.now() - p.at >= HOLD_MS || MANUAL.includes(slide)) return;
		const rect = e.currentTarget.getBoundingClientRect();
		go(p.x - rect.left < rect.width / 3 ? -1 : 1);
	}

	function onPointerCancel() {
		if (press.current?.timer) window.clearTimeout(press.current.timer);
		press.current = null;
		setHeld(false);
	}

	let body: React.ReactNode;
	if (error) {
		body = (
			<div className={b('state')}>
				<p>{t('year_review.error')}</p>
				<Button gray text={t('year_review.retry')} onClick={() => setAttempt((n) => n + 1)} />
			</div>
		);
	} else if (!review) {
		body = (
			<div className={b('state')}>
				<LoadingIcon />
				<p>{t('year_review.loading')}</p>
			</div>
		);
	} else {
		body = (
			<div
				className={b('stage')}
				onPointerDown={onPointerDown}
				onPointerUp={onPointerUp}
				onPointerCancel={onPointerCancel}
				onPointerLeave={onPointerCancel}
				onContextMenu={(e) => e.preventDefault()}
			>
				<YearSlideView
					key={slide}
					slide={slide}
					review={review}
					username={me?.username || ''}
					onStart={start}
					onShare={openShare}
					onReplay={() => setIndex(0)}
					onTimer={() => history.push('/')}
				/>
			</div>
		);
	}

	const tone = sceneImage ? 'scene' : slide && ACCENT.includes(slide) ? 'accent' : 'base';

	return (
		<div className={b()}>
			<Header path={`/year/${year}`} title={t('year_review.page_title', { year })} />
			<div className={b('frame', { [tone]: true })}>
				{sceneImage && <div key={scene.key} className={b('scene')} style={{ backgroundImage: `url(${sceneImage})` }} />}
				<div className={b('top')}>
					{slides.length > 1 && (
						<div className={b('progress')}>
							{slides.map((s, i) => (
								<span key={s} className={b('segment')}>
									<span
										className={b('segment-fill', {
											done: i < index,
											active: i === index && !MANUAL.includes(s),
											paused: i === index && paused,
										})}
										style={i === index ? { animationDuration: `${SLIDE_MS}ms` } : undefined}
										onAnimationEnd={i === index ? () => go(1) : undefined}
									/>
								</span>
							))}
						</div>
					)}
					<div className={b('bar')}>
						<span className={b('brand')}>{t('year_review.brand', { year })}</span>
						<div className={b('actions')}>
							<IconButton
								variant="ghost"
								label={t(musicOn ? 'year_review.music_off' : 'year_review.music_on')}
								icon={musicOn ? <SpeakerHigh weight="bold" /> : <SpeakerSlash weight="bold" />}
								onClick={toggleMusic}
							/>
							<CloseButton onClick={close} />
						</div>
					</div>
				</div>
				{body}
			</div>
		</div>
	);
}
