import React, {useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {useTranslation} from 'react-i18next';
import {useDispatch} from 'react-redux';
import {VideoCamera, CameraRotate, GearSix} from 'phosphor-react';
import './SolveReel.scss';
import block from '../../../../styles/bem';
import {getStream} from '../../../../util/solve-reel/recorder';
import {
	useReelState,
	startReel,
	stopCamera,
	stopReel,
	flipCamera,
	shareReel,
	saveReel,
	discardReel,
	undoDiscard,
	makeReel,
	setReelAuto,
} from '../../../../util/solve-reel/session';
import {useMe} from '../../../../util/hooks/useMe';
import {getLastKnownSiteConfig, useSiteConfig} from '../../../../util/hooks/useSiteConfig';
import {openProOnlyModal} from '../../../common/pro_only/openProOnlyModal';
import Button from '../../../common/button/Button';
import {CloseButton} from '../../../common/icon_button/IconButton';
import ChoiceGroup from '../../../common/choice_group/ChoiceGroup';
import {toastError} from '../../../../util/toast';
import {isNative} from '../../../../util/platform';

const b = block('solve-reel');

// Where the user dragged the preview to, as an offset from its corner. Kept across visits.
const OFFSET_KEY = 'zkt_solve_reel_pos';
// The side drawers' handles take the taps this close to a side edge (EdgeDrawer.scss); the same
// as the overlay's `right` in SolveReel.scss, so a first drag does not jump.
const SIDE_GAP = 24;
type Offset = {x: number; y: number};

function readOffset(): Offset {
	try {
		const o = JSON.parse(localStorage.getItem(OFFSET_KEY) || 'null');
		if (Number.isFinite(o?.x) && Number.isFinite(o?.y)) return {x: o.x, y: o.y};
	} catch {
		// Unreadable value: start from the corner.
	}
	return {x: 0, y: 0};
}

/**
 * Drag the overlay by its preview. The transform is written straight to the element while the
 * finger moves, so a drag costs no renders; the offset is stored when it lifts.
 */
function useDrag(boxRef: React.RefObject<HTMLDivElement>) {
	const offset = useRef<Offset>(readOffset());
	const drag = useRef<{id: number; x: number; y: number; from: Offset; rect: DOMRect} | null>(null);

	const toCss = (o: Offset) => `translate(${o.x}px, ${o.y}px)`;
	const apply = (o: Offset) => {
		if (boxRef.current) boxRef.current.style.transform = toCss(o);
	};

	return {
		/** For the render: the same transform the last drag left on the element. */
		style: () => ({transform: toCss(offset.current)}),
		onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
			if ((e.target as HTMLElement).closest('button') || !boxRef.current) return;
			e.currentTarget.setPointerCapture(e.pointerId);
			drag.current = {id: e.pointerId, x: e.clientX, y: e.clientY, from: offset.current, rect: boxRef.current.getBoundingClientRect()};
		},
		onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
			const d = drag.current;
			if (!d || d.id !== e.pointerId) return;
			// Keep the whole overlay on screen, and its buttons out from under the drawer handles.
			const dx = Math.min(window.innerWidth - SIDE_GAP - d.rect.right, Math.max(SIDE_GAP - d.rect.left, e.clientX - d.x));
			const dy = Math.min(window.innerHeight - d.rect.bottom, Math.max(-d.rect.top, e.clientY - d.y));
			offset.current = {x: d.from.x + dx, y: d.from.y + dy};
			apply(offset.current);
		},
		onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
			if (drag.current?.id !== e.pointerId) return;
			drag.current = null;
			try {
				localStorage.setItem(OFFSET_KEY, JSON.stringify(offset.current));
			} catch {
				// Storage full or blocked: the position lasts for this visit only.
			}
		},
	};
}

/** Says why the camera did not open, in the words the app's other cameras use. */
function useCameraError() {
	const {t} = useTranslation();
	return (error: ReturnType<typeof useReelState>['error']) => {
		if (!error) return;
		const denied = isNative() ? 'zkt_comp.judge_scan_error_denied' : 'camera_link.error_permission';
		toastError(t(error === 'denied' ? denied : 'camera_link.error_camera'));
	};
}

/** The site's switch; while it is off only admins have the feature. */
function useReelAllowed(): boolean {
	// The last one seen while a fresh one is on its way: an unknown answer must not drop a video.
	const config = useSiteConfig() ?? getLastKnownSiteConfig();
	const me = useMe();
	return !!me?.admin || !!config?.solve_video_enabled;
}

/** Camera switch shown next to the cube's status while a cube is connected. */
export function SolveReelToggle({disabled}: {disabled?: boolean}) {
	const {t} = useTranslation();
	const s = useReelState();
	const showError = useCameraError();
	if (!useReelAllowed()) return null;
	return (
		<button
			type="button"
			className={b('toggle', {on: s.armed, busy: s.arming})}
			aria-pressed={s.armed}
			aria-label={t(s.armed ? 'solve_reel.turn_off' : 'solve_reel.turn_on')}
			disabled={disabled || s.arming}
			onClick={() => (s.armed ? stopCamera() : void startReel().then(showError))}
		>
			<VideoCamera size={18} weight={s.armed ? 'fill' : 'regular'} />
		</button>
	);
}

function Preview({drag, onSettings}: {drag: ReturnType<typeof useDrag>; onSettings: () => void}) {
	const {t} = useTranslation();
	const ref = useRef<HTMLVideoElement>(null);
	const s = useReelState();
	const showError = useCameraError();
	useEffect(() => {
		const v = ref.current;
		if (!v) return;
		v.srcObject = getStream();
		v.play().catch(() => {});
		return () => {
			v.srcObject = null;
		};
	}, [s.armed, s.facing, s.arming]);
	return (
		<div
			className={b('preview')}
			onPointerDown={drag.onPointerDown}
			onPointerMove={drag.onPointerMove}
			onPointerUp={drag.onPointerUp}
			onPointerCancel={drag.onPointerUp}
		>
			<video ref={ref} className={b('video', {mirror: s.facing === 'user'})} muted playsInline autoPlay />
			<button type="button" className={b('corner', {left: true})} aria-label={t('solve_reel.settings')} onClick={onSettings}>
				<GearSix size={16} />
			</button>
			<button type="button" className={b('corner')} aria-label={t('solve_reel.flip')} onClick={() => void flipCamera().then(showError)}>
				<CameraRotate size={16} />
			</button>
		</div>
	);
}

/** The camera's settings: when a video is made. */
function SettingsCard({onClose}: {onClose: () => void}) {
	const {t} = useTranslation();
	const {auto} = useReelState();
	return (
		<div className={b('card')}>
			<div className={b('head')}>
				<div className={b('title')}>{t('solve_reel.when')}</div>
				<CloseButton size="sm" label={t('common.close')} onClick={onClose} />
			</div>
			<ChoiceGroup
				className={b('choices')}
				label={t('solve_reel.when')}
				value={auto ? 'every' : 'asked'}
				onChange={(v) => setReelAuto(v === 'every')}
				options={[
					{value: 'asked', label: t('solve_reel.when_asked')},
					{value: 'every', label: t('solve_reel.when_every')},
				]}
			/>
		</div>
	);
}

function ResultCard() {
	const {t} = useTranslation();
	const dispatch = useDispatch();
	const {job, silent} = useReelState();
	const [saving, setSaving] = useState(false);
	if (!job) return null;

	async function handleSave() {
		setSaving(true);
		const result = await saveReel();
		setSaving(false);
		if (result === 'failed' || result === 'denied') toastError(t('solve_reel.save_failed'));
	}

	const busy = job.status === 'recording' || job.status === 'composing';
	const percent = Math.round(job.progress * 100);
	const title = busy ? 'solve_reel.preparing' : job.status === 'failed' ? 'solve_reel.failed' : 'solve_reel.ready';
	return (
		<div className={b('card')}>
			<div className={b('head')}>
				<div className={b('title')}>{t(title)}</div>
				<CloseButton size="sm" label={t('solve_reel.discard')} onClick={discardReel} />
			</div>
			{busy && (
				<div className={b('progress')}>
					<div className={b('bar')}>
						<div className={b('fill')} style={{width: `${percent}%`}} />
					</div>
					<span className={b('percent')}>{percent}%</span>
				</div>
			)}
			{job.status === 'ready' && (
				<>
					<div className={b('actions')}>
						<Button primary large fullWidth text={t('solve_reel.share')} onClick={() => void shareReel()} />
						<Button
							gray
							large
							fullWidth
							loading={saving}
							disabled={saving || job.saved}
							text={t(job.saved ? 'solve_reel.saved' : 'solve_reel.save')}
							onClick={() => void handleSave()}
						/>
					</div>
					{!job.pro && (
						<button type="button" className={b('upsell')} onClick={() => openProOnlyModal(dispatch, t, 'solve_reel')}>
							{t('solve_reel.pro_phases')}
						</button>
					)}
					{silent && <div className={b('note')}>{t('solve_reel.update_for_sound')}</div>}
				</>
			)}
		</div>
	);
}

/** Left on screen for a few seconds after the X, while the video can still come back. */
function DiscardedBar() {
	const {t} = useTranslation();
	return (
		<div className={b('discarded')} role="status">
			<span>{t('solve_reel.discarded')}</span>
			<button type="button" className={b('undo')} onClick={undoDiscard}>
				{t('solve_reel.undo')}
			</button>
		</div>
	);
}

/**
 * The draggable preview while waiting, with the offer of a video on it after a solve; the
 * result card once one is being made. Nothing while a solve runs.
 * The card sits in its own box in the middle of the screen: in the preview's box it followed the
 * drag and, being wider than the preview, ran off the edge when the preview sat in a corner.
 */
export function SolveReelOverlay() {
	const {t} = useTranslation();
	const s = useReelState();
	const allowed = useReelAllowed();
	const boxRef = useRef<HTMLDivElement>(null);
	const drag = useDrag(boxRef);
	useEffect(() => {
		if (!allowed && s.armed) stopReel();
	}, [allowed, s.armed]);
	const [settings, setSettings] = useState(false);
	const offered = s.job?.status === 'offered';
	useEffect(() => {
		if (!s.armed || s.solving || (s.job && !offered)) setSettings(false);
	}, [s.armed, s.solving, s.job, offered]);
	if (!(s.armed || s.job) || !allowed || s.solving || typeof document === 'undefined') return null;
	return ReactDOM.createPortal(
		<>
			{(!s.job || offered) && (
				<div ref={boxRef} className={b()} style={drag.style()}>
					{/* A fresh video element per camera: iOS draws a second camera small, on black, in a reused one. */}
					{s.armed && <Preview key={`${s.facing}-${s.arming}`} drag={drag} onSettings={() => setSettings(true)} />}
					{offered && (
						<button type="button" className={b('make', {over: s.armed})} onClick={makeReel}>
							{t('solve_reel.make')}
						</button>
					)}
				</div>
			)}
			{s.job && !offered && <div className={b('center')}>{s.discarded ? <DiscardedBar /> : <ResultCard />}</div>}
			{settings && (!s.job || offered) && (
				<div className={b('center')}>
					<SettingsCard onClose={() => setSettings(false)} />
				</div>
			)}
		</>,
		document.body
	);
}
