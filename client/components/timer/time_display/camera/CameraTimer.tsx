import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, unstable_batchedUpdates } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { CaretDown, DeviceMobileCamera, DownloadSimple, Flashlight, VideoCamera, Warning, X } from 'phosphor-react';
import block from '../../../../styles/bem';
import { ITimerContext, TimerContext } from '../../Timer';
import StartInstructions from '../start_instructions/StartInstructions';
import ConnectTrigger from '../../common/ConnectTrigger';
import FancyDropdown from '../../header_control/FancyDropdown';
import { useMe } from '../../../../util/hooks/useMe';
import { useSettings } from '../../../../util/hooks/useSettings';
import { getSetting, getSettings } from '../../../../db/settings/query';
import { getStore } from '../../../store';
import { getCubeTypeInfoById } from '../../../../util/cubes/util';
import { isAppVisible, onVisibilityChange } from '../../../../util/app-visibility';
import { getTimerStore } from '../../../../util/store/getTimer';
import { setTimerParams } from '../../helpers/params';
import { endTimer, getInspectionStartedAt, resetTimerParams, startInspection, startTimer } from '../../helpers/events';
import { canUseCameraTimer } from '../../../../lib/camera-timer-access';
import { useCameraTimerAvailability } from '../../../../util/camera-timer/availability';
import { BrainResult, CameraTimerEngine, EngineStatus, INITIAL_STATUS } from '../../../../util/camera-timer/engine';
import {
	CAMERA_CUT_HINT_MS,
	cameraGreen,
	cameraHoldsSolve,
	cameraStopApplies,
	CameraTimerSide,
	CameraWarning,
	decideOnCameraStart,
	EARLY_LEAVE,
	padDisplacement,
	QUALITY,
	cameraMissedStop,
	solveFrameToEpoch,
	stopHoldProgress,
} from '../../../../util/camera-timer/decision';
import {
	resetCameraTimerStatus,
	setCameraPendingStop,
	setCameraTimerStatus,
	useCameraTimerStatus,
} from '../../../../util/camera-timer/status_store';
import { PLACEMENT } from '../../../../util/camera-timer/placement';
import { playCameraSound } from '../../../../util/camera-timer/sounds';
import { startBlockReason } from '../../../../util/magnet-start/start_guard';
import { useCameraViewSlot } from './view_slot';
import { useCubeCheck } from './useCubeCheck';
import { cubeMoments } from '../../../../util/camera-timer/cube_check';
import { SwitchFace } from '../../../common/switch/Switch';
import { computeTargetFacelets } from '../../../../util/smart_cube/solve_engine';
import { DEFAULT_SOLVED_STATE } from '../../../../util/smart_cube/facelets';
import CameraClip from '../camera_clip/CameraClip';
import { clipsSupported } from '../../../../util/camera-timer/clip/recorder';
import { cameraLinkUrl, phoneReceiverSupported } from '../../../../util/camera-timer/phone/receiver';
import { qrSvg } from '../../../../util/qr-svg';
import './CameraTimer.scss';

const b = block('camera-timer');
// The camera panel is one of the timer's modules to look at: same card, head and title.
const tile = block('timer-tile');

// The phone's row in the camera picker, next to the device ids of this computer's cameras.
const PHONE = 'phone';

// Warnings the user closed: not shown again until the page is loaded anew.
const closedWarnings = new Set<CameraWarning>();

const BLIND_SUBSET = /(ni|bld)$/;

// Hold ring radius around a palm, in hand sizes (wrist to middle knuckle): clear of the fingers.
const HOLD_RING = 1.3;

// Which camera the user picked last: the computer's own or a phone. A phone needs no browser
// permission (the QR is the permission), so it pairs again as soon as the timer opens.
const SOURCE_STORAGE_KEY = 'zkt_camera_timer_source';

function readSource(): 'local' | 'phone' {
	try {
		return window.localStorage.getItem(SOURCE_STORAGE_KEY) === 'phone' ? 'phone' : 'local';
	} catch (e) {
		return 'local';
	}
}

function storeSource(source: 'local' | 'phone'): void {
	try {
		window.localStorage.setItem(SOURCE_STORAGE_KEY, source);
	} catch (e) {
		// a convenience only
	}
}

// MediaPipe's 21 hand points, joined as bones.
const BONES: [number, number][] = [
	[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11],
	[11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

function readSide(ctx: ITimerContext): CameraTimerSide {
	// Read at event time, never from the render closure: the brain's results arrive outside
	// React, between a store update and the render that would refresh a closure.
	const state = getStore()?.getState() || ({} as any);
	const timer = state.timer || {};
	const modals = state.general?.modals || [];
	const settings = getSettings();
	return {
		guard: startBlockReason({
			timerType: settings.timer_type,
			owner: 'camera',
			manualEntry: !!settings.manual_entry,
			modalCount: modals.length,
			inModal: !!ctx.inModal,
			matchMode: !!ctx.matchMode,
			startEnabled: !!timer.startEnabled,
			timerDisabled: !!timer.timerDisabled,
			disabled: !!ctx.disabled || !!timer.disabled,
			editScramble: !!timer.editScramble,
			validCubeType: !!getCubeTypeInfoById(ctx.cubeType),
			visible: isAppVisible(),
			testMode: false,
		}),
		solving: !!timer.timeStartedAt,
		inInspection: !!timer.inInspection,
		dnfTime: !!timer.dnfTime,
		inspectionEnabled: !!settings.inspection,
		exceptBld: !!getSetting('inspection_except_bld') && BLIND_SUBSET.test(ctx.scrambleSubset || ''),
		inspectionStartedAt: getInspectionStartedAt(),
		inspectionDelayMs: (settings.inspection_delay ?? 15) * 1000,
		now: Date.now(),
	};
}

// Green promises that lifting a hand starts: not while a start would be refused (an open modal,
// the scramble editor, a DNF still on screen).
function greenNow(engine: CameraTimerEngine, r: BrainResult, ctx: ITimerContext): boolean {
	return (
		cameraGreen(r.snap, !!getTimerStore('timeStartedAt'), engine.leaveFar) &&
		!engine.cube?.holdsStart(r.t) &&
		decideOnCameraStart(readSide(ctx), Date.now()).kind !== 'none'
	);
}

function handleResult(engine: CameraTimerEngine, r: BrainResult, ctx: ITimerContext): void {
	const startedAt: Date | null = getTimerStore('timeStartedAt');
	setCameraPendingStop(
		startedAt && r.snap.state === 'solving' && r.snap.pendingStopT !== null && r.snap.startT === engine.solveStartT
			? solveFrameToEpoch(r.snap.pendingStopT, engine.solveStartT, startedAt.getTime())
			: null
	);
	if (engine.cube && r.snap.state === 'idle') {
		// Not in inspection: there the answer is only a line of text and nothing waits for it.
		const ahead = r.snap.armMs > 0 && !getTimerStore('inInspection') && decideOnCameraStart(readSide(ctx), Date.now()).kind !== 'none';
		engine.cube.resting(ahead ? r.snap.armMs : 0, r.t, () => computeTargetFacelets(getTimerStore('scramble')), r.snap.palms);
	}
	if (!r.events.length) {
		setCameraTimerStatus({ green: greenNow(engine, r, ctx) });
		return;
	}

	// Worker messages are outside React 17's batching: one render for all of it.
	unstable_batchedUpdates(() => {
		for (const ev of r.events) {
			if (ev.type === 'start') {
				const action = decideOnCameraStart({ ...readSide(ctx), scrambleRefused: engine.cube?.refused }, engine.toEpoch(ev.t));
				engine.note('decision', {
					action: action.kind,
					reason: action.kind === 'none' ? action.reason : undefined,
					addTwo: action.kind === 'startTimer' ? action.addTwo : undefined,
					frame: ev.frame,
				});
				if (action.kind === 'startInspection') {
					setCameraTimerStatus({ green: false });
					startInspection(ctx, action.onset);
					// An answer still on its way refuses nothing any more: it is only said.
					engine.cube?.release();
					// The hands go back on the pads after inspection, like on a StackMat.
					engine.reset();
				} else if (action.kind === 'startTimer') {
					setCameraTimerStatus({ green: false });
					setTimerParams({ canStart: false, spaceTimerStarted: 0 });
					engine.solveStartT = ev.t;
					startTimer(action.onset);
					playCameraSound('start');
					if (action.addTwo !== undefined) {
						// startTimer stopped the inspection interval, so nothing overwrites this before save.
						setTimerParams({ addTwoToSolve: action.addTwo });
					}
				} else if (action.reason !== 'solving') {
					// The brain thinks a solve began and nothing did (a modal was open, DNF):
					// back to idle, or it would wait for a stop that means nothing.
					engine.reset();
				}
			} else if (ev.type === 'ready') {
				setCameraTimerStatus({ cubeSays: null, startRefused: false });
				const expected =
					engine.cube && decideOnCameraStart(readSide(ctx), Date.now()).kind !== 'none' ? computeTargetFacelets(getTimerStore('scramble')) : null;
				if (expected) engine.cube.ready(expected, r.snap.pads, r.t, !getTimerStore('inInspection'));
				else engine.cube?.forget();
			} else if (ev.type === 'stop') {
				const solving: Date | null = getTimerStore('timeStartedAt');
				if (cameraStopApplies(!!solving, ev, engine.solveStartT)) {
					setCameraPendingStop(null);
					setCameraTimerStatus({ holdHint: false });
					endTimer(ctx, ev.timeMs, undefined, Math.round(solveFrameToEpoch(ev.t, engine.solveStartT, solving.getTime())));
					if (!getTimerStore('timeStartedAt')) playCameraSound('stop');
					engine.note('stopped', { timeMs: ev.timeMs, frame: ev.frame });
					if (cubeMoments(ctx.cubeType, ctx.scrambleSubset).includes('stop')) {
						engine.cube?.ask('stop', DEFAULT_SOLVED_STATE, r.snap.pads, r.t);
					}
				} else if (solving) {
					engine.note('stop_ignored', { timeMs: ev.timeMs, frame: ev.frame });
				}
			} else if (ev.type === 'abort') {
				// A hand twitched off its pad and came back: a false start, never a solve. Dropped
				// as Escape drops it, keeping the scramble (the cube was never solved).
				if (cameraStopApplies(!!getTimerStore('timeStartedAt'), ev, engine.solveStartT)) {
					setCameraPendingStop(null);
					resetTimerParams(ctx, true);
					engine.note('aborted', { timeMs: ev.timeMs, frame: ev.frame });
				}
			}
		}
		setCameraTimerStatus({ green: greenNow(engine, r, ctx) });
	});
}

// The stickers read while a cube is learnt, each in the colour it was read as.
const STICKER: Record<string, string> = { U: '#fff', R: '#d32f2f', F: '#2e9e4f', D: '#f7d417', L: '#f57c00', B: '#1f5fd0' };

// The hands by the pad timer's state. They lie on a picture, so no theme changes them, and a dark
// edge sets them off from a light table.
const HAND: Record<string, string> = { idle: '#fff', ready: '#2dbd61', solving: '#246bfd', stopped: '#fff' };
const HAND_EDGE = 'rgba(0, 0, 0, 0.6)';

// What the timer sees: each hand's points and bones in the colour of the pad timer's state
// and, while armed, a ring around each pad: a hand leaving its ring starts the timer. While the
// hands sit in the stop pose, a ring around each hand fills over the stop confirmation: the
// digits froze, and leaving before it is full lets the time run on. Rings are ellipses because
// the timer measures in normalized image units, as the model reports.
function drawOverlay(canvas: HTMLCanvasElement, engine: CameraTimerEngine): void {
	const w = canvas.clientWidth;
	const h = canvas.clientHeight;
	if (!w || !h) return;
	const dpr = window.devicePixelRatio || 1;
	if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
		canvas.width = Math.round(w * dpr);
		canvas.height = Math.round(h * dpr);
	}
	const ctx = canvas.getContext('2d');
	if (!ctx) return;
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	ctx.clearRect(0, 0, w, h);
	const { hands, snap } = engine.latest;
	const state = snap?.state || 'idle';
	// A hand already on its way off the pad drops the green with the digits (cameraGreen).
	const d = state === 'ready' && snap ? padDisplacement(snap.pads, snap.palms) : null;
	const leaving = d !== null && d > EARLY_LEAVE * engine.leaveFar;
	const color = (leaving ? HAND.idle : HAND[state]) || HAND.idle;
	ctx.strokeStyle = color;
	if (state === 'ready' && snap?.pads) {
		const r = engine.leaveFar;
		ctx.lineWidth = 2;
		ctx.setLineDash([6, 6]);
		for (const p of snap.pads) {
			ctx.beginPath();
			ctx.ellipse(p.x * w, p.y * h, r * p.scale * w, r * p.scale * h, 0, 0, Math.PI * 2);
			ctx.stroke();
		}
		ctx.setLineDash([]);
	}
	const hold = stopHoldProgress(snap, engine.stopMs);
	if (hold !== null && snap) {
		ctx.save();
		ctx.strokeStyle = HAND.ready;
		ctx.lineWidth = 3;
		for (const p of snap.palms) {
			const rx = HOLD_RING * p.scale * w;
			const ry = HOLD_RING * p.scale * h;
			ctx.globalAlpha = 0.3;
			ctx.beginPath();
			ctx.ellipse(p.x * w, p.y * h, rx, ry, 0, 0, Math.PI * 2);
			ctx.stroke();
			ctx.globalAlpha = 1;
			ctx.beginPath();
			ctx.ellipse(p.x * w, p.y * h, rx, ry, 0, -Math.PI / 2, -Math.PI / 2 + hold * Math.PI * 2);
			ctx.stroke();
		}
		ctx.restore();
	}
	for (const [paint, edge] of [[HAND_EDGE, 1.25], [color, 0]] as const) {
		ctx.strokeStyle = paint;
		ctx.fillStyle = paint;
		ctx.lineWidth = 2 + 2 * edge;
		for (const lm of hands) {
			ctx.beginPath();
			for (const [a, c] of BONES) {
				ctx.moveTo(lm[a * 3] * w, lm[a * 3 + 1] * h);
				ctx.lineTo(lm[c * 3] * w, lm[c * 3 + 1] * h);
			}
			ctx.stroke();
			for (let i = 0; i < 21; i++) {
				ctx.beginPath();
				ctx.arc(lm[i * 3] * w, lm[i * 3 + 1] * h, 2.5 + edge, 0, Math.PI * 2);
				ctx.fill();
			}
		}
	}
	ctx.strokeStyle = '#000';
	ctx.lineWidth = 1.5;
	for (const m of engine.cube?.marks || []) {
		ctx.fillStyle = (m.read && STICKER[m.read]) || '#888';
		ctx.beginPath();
		ctx.arc(m.x * w, m.y * h, 4, 0, Math.PI * 2);
		ctx.fill();
		ctx.stroke();
	}
}

function useEngineStatus(engine: CameraTimerEngine | null): EngineStatus | null {
	const [status, setStatus] = useState<EngineStatus | null>(engine ? engine.status : null);
	useEffect(() => {
		if (!engine) {
			setStatus(null);
			return;
		}
		setStatus(engine.status);
		return engine.subscribe(() => setStatus(engine.status));
	}, [engine]);
	return status;
}

/**
 * The Kamera Timer's input (timer_type 'camera', desktop, admins while it is tested): the
 * camera panel (the picture with the hands and pads drawn over it, the camera picker in its
 * title, what is wrong with the picture) and the line under the digits saying what to do. The
 * hands leaving the pads start the solve (or inspection), both hands coming back stop it; the
 * brain that decides is a private worker (engine.ts).
 */
export default function CameraTimer() {
	const { t } = useTranslation();
	const context = useContext(TimerContext);
	const me = useMe();
	const allowed = canUseCameraTimer(me);
	const manifest = useCameraTimerAvailability(allowed);
	const inspectionOn = useSettings('inspection');
	const { holdHint, cubeSays, startRefused } = useCameraTimerStatus();

	const videoRef = useRef<HTMLVideoElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	// CameraClip is drawn into this element, and the element is put into the panel's bottom row
	// whenever there is one: the recorder it holds outlives the row.
	const [clipHost] = useState(() => (typeof document === 'undefined' ? null : document.createElement('div')));
	const placeClip = useCallback(
		(row: HTMLDivElement | null) => {
			if (row && clipHost) row.appendChild(clipHost);
		},
		[clipHost]
	);
	// Draws again once a warning is closed (closedWarnings).
	const [, setClosed] = useState(0);
	// The camera panel left of the digits, or null: then the picture stays in the box here.
	const slot = useCameraViewSlot();
	const contextRef = useRef(context);
	contextRef.current = context;

	// Draws the overlay for the latest result, while there is a picture to draw on.
	const drawRef = useRef<(() => void) | null>(null);

	const [engine, setEngine] = useState<CameraTimerEngine | null>(null);
	// Off until the engine exists: the video element has to be on the page before the engine
	// effect below runs, or a remembered camera permission would find no element to open into.
	const status = useEngineStatus(engine) || INITIAL_STATUS;
	const brain = manifest ? manifest.brain : null;

	useEffect(() => {
		if (!manifest) return;
		const created = new CameraTimerEngine(manifest);
		created.onResult = (r) => {
			handleResult(created, r, contextRef.current);
			drawRef.current?.();
		};
		setEngine(created);
		const unsubscribe = onVisibilityChange((visible) => created.setHidden(!visible));
		created.setHidden(!isAppVisible());

		// The user picked this input; once the browser remembers the camera permission the
		// camera opens with the page. The first time it waits for the button (a permission
		// prompt nobody asked for on page load is worse than one click). A phone the user paired
		// last time shows its QR at once.
		let alive = true;
		const perms: any = (navigator as any).permissions;
		if (readSource() === 'phone' && phoneReceiverSupported()) {
			if (videoRef.current) created.openPhone(videoRef.current);
		} else if (perms?.query) {
			perms
				.query({ name: 'camera' })
				.then((p: any) => {
					if (alive && p?.state === 'granted' && videoRef.current) created.open(videoRef.current);
				})
				.catch(() => {});
		}

		return () => {
			alive = false;
			unsubscribe();
			created.close();
			resetCameraTimerStatus();
			setEngine(null);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [brain]);

	const stage = status.stage;
	const cube = useCubeCheck(engine, manifest, context, stage === 'running', () => drawRef.current?.());

	useEffect(() => {
		// A picture that comes back starts without the green it was lost with.
		setCameraTimerStatus({ engaged: stage === 'running', green: false });
		// No picture, no stop to wait for: frozen digits would look like a saved solve.
		if (stage !== 'running') setCameraPendingStop(null);
	}, [stage]);

	// Admins get the phone's last minute of video with the log download.
	const isAdmin = !!me?.admin;
	useEffect(() => {
		engine?.setRecordVideo(isAdmin);
	}, [engine, isAdmin]);

	// The video element moved (the camera panel came or went) after the camera opened:
	// the stream is still on the old element.
	useEffect(() => {
		const video = videoRef.current;
		if (!engine || !video || engine.status.stage === 'off' || engine.status.stage === 'error') return;
		if (video.srcObject) return;
		engine.attachVideo(video);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [slot]);

	// A solve that ended some other way (Space, Escape) while the brain still waits for the
	// hands: back to idle so its late stop does not land on the next attempt, and tell the user
	// to hold the hands on the table next time (the camera missed the stop).
	const timeStartedAt = context.timeStartedAt;
	useEffect(() => {
		if (!engine || timeStartedAt) return;
		setCameraPendingStop(null);
		engine.solveEnded(context.scrambleSubset !== '333oh');
		if (cameraMissedStop(engine.latest.snap?.state, !!timeStartedAt)) {
			setCameraTimerStatus({ holdHint: true });
			engine.note('missed_stop', {});
			engine.reset();
		}
	}, [timeStartedAt, engine]);

	// The overlay is drawn once per result of the brain, and not at all while there is nothing
	// to show (no hand, no pads) and the canvas is already empty.
	useEffect(() => {
		const canvas = canvasRef.current;
		if (!engine || !canvas || stage !== 'running') return;
		let raf = 0;
		let empty = true;
		drawRef.current = () => {
			const { hands, snap } = engine.latest;
			const nothing = !hands.length && snap?.state !== 'ready' && !engine.cube?.marks.length;
			if (raf || (nothing && empty)) return;
			empty = nothing;
			raf = requestAnimationFrame(() => {
				raf = 0;
				drawOverlay(canvas, engine);
			});
		};
		return () => {
			drawRef.current = null;
			cancelAnimationFrame(raf);
			canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
		};
		// slot: the canvas is a different element once the picture moves into the panel.
	}, [engine, stage, slot]);

	// The picture went away during a solve. It may come back in a moment and the camera goes on
	// with the same solve, so only a longer cut is said.
	const cut = !!timeStartedAt && stage !== 'running';
	const [longCut, setLongCut] = useState(false);
	useEffect(() => {
		if (!cut) return;
		const id = setTimeout(() => setLongCut(true), CAMERA_CUT_HINT_MS);
		return () => {
			clearTimeout(id);
			setLongCut(false);
		};
	}, [cut]);

	function openCamera(deviceId?: string) {
		if (!engine || !videoRef.current) return;
		storeSource('local');
		engine.open(videoRef.current, deviceId);
	}

	function openPhone() {
		if (!engine || !videoRef.current) return;
		storeSource('phone');
		engine.openPhone(videoRef.current);
	}

	const phoneToken = status.phone?.token || null;
	const qr = useMemo(
		() => (phoneToken && typeof window !== 'undefined' ? qrSvg(cameraLinkUrl(window.location.origin, phoneToken)) : null),
		[phoneToken]
	);

	function downloadLog() {
		if (!engine) return;
		const d = new Date();
		const p = (n: number) => String(n).padStart(2, '0');
		const base = `kamera-timer-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
		const save = (blob: Blob, name: string) => {
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = name;
			document.body.appendChild(a);
			a.click();
			a.remove();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		};
		save(engine.exportLog(), base + '.json');
		// With a phone camera, the same minute's video goes along (admins only, never uploaded).
		const video = engine.exportVideo();
		if (video) save(video, base + '.video.bin');
	}

	// Nothing until the manifest is known (it also keeps the server render empty).
	if (!manifest) return null;

	const solving = !!context.timeStartedAt;
	const inInspection = !!context.inInspection;
	const running = stage === 'running';
	const padState = status.padState;

	const phone = status.source === 'phone' ? status.phone : null;
	const rotation = phone?.rotation || 0;

	let line: string | null = null;
	let lineWarns = false;
	if (solving) {
		if (longCut || (engine && !cameraHoldsSolve(engine.latest.snap, engine.solveStartT))) {
			line = t('camera_timer.stop_with_space');
		} else if (running && status.missingHand) {
			line = t(`camera_timer.missing_hand_${status.missingHand}`);
			lineWarns = true;
		} else if (holdHint) {
			// The camera missed the last stop (ended by hand): say to hold the hands on the table.
			line = t('camera_timer.hold_to_stop');
		}
	} else if (stage === 'error') {
		line = t(`camera_timer.error_${status.error || 'camera'}`);
	} else if (stage === 'off') {
		line = t('camera_timer.intro');
	} else if (stage === 'starting' && phone) {
		line = phone.stage === 'pairing' ? t('camera_timer.phone_scan') : t('camera_timer.phone_connecting');
	} else if (stage === 'starting') {
		line = t('camera_timer.starting');
	} else if (stage === 'loading') {
		line = t('camera_timer.loading');
	} else if (phone && (rotation === 90 || rotation === 270)) {
		// The pad rules measure in the frame as it comes; a picture on its side would also
		// squeeze the panel. Landscape first.
		line = t('camera_timer.phone_landscape');
	} else if (cube.learning) {
		line = t(`camera_timer.cube_learn_${cube.badLight ? 'light' : cube.learning}`);
		lineWarns = cube.badLight;
	} else if (cubeSays) {
		line = t(`camera_timer.cube_${cubeSays}`);
		lineWarns = true;
	} else if (padState === 'ready') {
		line = inspectionOn && !inInspection ? t('camera_timer.ready_inspection') : t('camera_timer.ready');
	} else if (padState === 'stopped') {
		line = t('camera_timer.lift_to_rearm');
	} else {
		line = inInspection ? t('camera_timer.place_hands_inspection') : t('camera_timer.place_hands');
	}

	// Said between solves only, never over hands on the pads.
	const onPhone = status.source === 'phone';
	const calm = running && !solving && !inInspection && padState !== 'ready' && padState !== 'stopped';
	const warning = calm && status.warning && !closedWarnings.has(status.warning) ? status.warning : null;
	const showControls = !solving && !inInspection;
	// Where the wrists belong in a phone's picture, until the phone stands well.
	const placing = running && onPhone && status.placing && showControls && !cube.learning && rotation % 180 === 0;
	const note = warning
		? t(`camera_timer.warning_${warning}${onPhone && warning === 'low_fps' ? '_phone' : ''}`, {
				fps: status.cameraFps,
				min: QUALITY.minFps,
				height: status.height,
				ms: status.modelMs,
		  })
		: placing && calm
		? t('camera_timer.placement')
		: null;
	const pictureHidden = !running && stage !== 'loading';
	const aspect = status.width && status.height ? { aspectRatio: `${status.width} / ${status.height}` } : undefined;
	// A phone held the other way round: the picture and the drawing over it turn together.
	const turn = rotation === 180 ? { transform: 'rotate(180deg)' } : undefined;
	const showQr = !!qr && stage === 'starting';
	const phoneOffered = phoneReceiverSupported();
	const lostPhone = status.error === 'phone_lost';
	const showOpen = showControls && (stage === 'off' || stage === 'error') && status.error !== 'unsupported';

	// This computer's cameras are only known once one of them was opened.
	const sources = status.cameras.length
		? status.cameras.map((c) => ({ value: c.deviceId, label: c.label }))
		: [{ value: 'local', label: t('camera_timer.open_camera') }];
	if (phoneOffered) sources.push({ value: PHONE, label: t('camera_timer.open_phone') });
	const showPicker = showControls && stage !== 'off' && status.error !== 'unsupported' && sources.length > 1;

	// Divs and spans, not buttons: a focused button would take the Space that stops the timer.
	const cubeLink = (text: string, onClick: () => void, title?: string) => (
		<span className={b('cube-link')} role="button" title={title} onClick={onClick}>
			{text}
		</span>
	);
	const panel = (
		<div className={`${tile()} ${b('panel')}`}>
			<div className={tile('head')}>
				{showPicker ? (
					<FancyDropdown
						value={status.source === 'phone' ? PHONE : status.deviceId || 'local'}
						onValueChange={(id) => (id === PHONE ? openPhone() : openCamera(id === 'local' ? undefined : id))}
						options={sources}
						ariaLabel={t('camera_timer.camera')}
						noTriggerStyles
						className={tile('title')}
						triggerContent={
							<>
								{t('camera_timer.camera')}
								<CaretDown weight="bold" className={tile('title-caret')} />
							</>
						}
					/>
				) : (
					<span className={tile('title')}>{t('camera_timer.camera')}</span>
				)}
				{showControls && running && (
					<div className={b('tools')}>
						{phone?.torch === true && (
							<span
								className={b('tool')}
								role="button"
								title={t('camera_timer.torch_off')}
								aria-label={t('camera_timer.torch_off')}
								onClick={() => engine?.setPhoneTorch(false)}
							>
								<Flashlight weight="fill" />
							</span>
						)}
						{me?.admin && (
							<span
								className={b('tool')}
								role="button"
								title={t('camera_timer.download_log')}
								aria-label={t('camera_timer.download_log')}
								onClick={downloadLog}
							>
								<DownloadSimple weight="bold" />
							</span>
						)}
					</div>
				)}
			</div>
			<div className={b('picture', { off: pictureHidden })} style={aspect}>
				<video ref={videoRef} className={b('video')} style={turn} />
				<canvas ref={canvasRef} className={b('overlay')} style={turn} />
				{placing && <div className={b('placement')} style={{ bottom: `${100 - PLACEMENT.line * 100}%` }} />}
				{showQr && <div className={b('qr')} dangerouslySetInnerHTML={{ __html: qr }} />}
				{pictureHidden && !showQr && (
					<div className={b('empty')}>
						{showOpen ? (
							<>
								{lostPhone && (
									<ConnectTrigger
										state="idle"
										icon={DeviceMobileCamera}
										text={t('camera_timer.phone_reconnect')}
										onClick={() => engine?.repairPhone()}
									/>
								)}
								<ConnectTrigger
									state="idle"
									icon={VideoCamera}
									text={t('camera_timer.open_camera')}
									onClick={() => openCamera()}
								/>
								{!lostPhone && phoneOffered && (
									<ConnectTrigger
										state="idle"
										icon={DeviceMobileCamera}
										text={t('camera_timer.open_phone')}
										onClick={openPhone}
									/>
								)}
							</>
						) : (
							<VideoCamera className={b('empty-icon')} aria-hidden="true" />
						)}
					</div>
				)}
				{note && (
					<div className={b('warning')}>
						<Warning weight="fill" className={b('warning-icon')} aria-hidden="true" />
						<span>
							{note}{' '}
							{warning === 'dark' && phone?.torch === false && (
								<span className={b('torch')} role="button" onClick={() => engine?.setPhoneTorch(true)}>
									{t('camera_timer.torch_on')}
								</span>
							)}
						</span>
						{warning && (
							<span
								className={b('warning-close')}
								role="button"
								aria-label={t('common.close')}
								onClick={() => {
									closedWarnings.add(warning);
									setClosed((n) => n + 1);
								}}
							>
								<X weight="bold" />
							</span>
						)}
					</div>
				)}
			</div>
			{running && (cube.offered || clipsSupported()) && (
				<div className={b('options', { hidden: !showControls })}>
					<div ref={placeClip} className={b('clip')} />
					{cube.offered && (
						<div className={b('cube', { wide: !!cube.learning || !!cube.setting })}>
							{cube.learning ? (
								<>
									{cube.badLight ? cubeLink(t('camera_timer.cube_learn_restart'), cube.learn) : <span>{t('camera_timer.cube_learn_hint')}</span>}
									{cubeLink(t('camera_timer.cube_learn_cancel'), cube.cancel)}
								</>
							) : cube.setting ? (
								<>
									<span
										className={b('cube-switch')}
										role="switch"
										aria-checked={cube.setting.on}
										title={t('camera_timer.cube_learn_about')}
										onClick={() => cube.setOn(!cube.setting.on)}
									>
										<SwitchFace on={cube.setting.on} small />
										{t('camera_timer.cube_check')}
									</span>
									{cubeLink(t('camera_timer.cube_relearn'), cube.learn)}
								</>
							) : (
								cubeLink(t('camera_timer.cube_learn'), cube.learn, t('camera_timer.cube_learn_about'))
							)}
						</div>
					)}
				</div>
			)}
		</div>
	);

	// The line keeps its place while it is empty, and the desktop panel is there in every state:
	// the digits never move when the camera opens or a solve starts. Where the timer has no
	// place for the panel (mobile layout), it stands under the line.
	return (
		<div className={b()}>
			<div className={b('line', { warns: lineWarns })}>
				{line && (
					<StartInstructions>
						{lineWarns && <Warning weight="fill" className={b('line-icon')} aria-hidden="true" />}
						{line}
						{startRefused && !solving && (cubeSays === 'mismatch' || cubeSays === 'orientation') && (
							<> {cubeLink(t('camera_timer.cube_start_anyway'), cube.startAnyway)}</>
						)}
					</StartInstructions>
				)}
			</div>
			{slot ? createPortal(panel, slot) : panel}
			{clipHost && createPortal(<CameraClip engine={engine} status={status} />, clipHost)}
		</div>
	);
}
