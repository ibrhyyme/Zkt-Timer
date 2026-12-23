/**
 * Camera recording for solve videos. While armed, one MediaRecorder runs; when idle it is
 * replaced every ROTATE_AFTER_MS by a fresh one (overlapping by OVERLAP_MS) so memory stays
 * small and the seconds before a start are always on file. Nothing is drawn while recording.
 */

export type Facing = 'user' | 'environment';

export interface Segment {
	rec: MediaRecorder;
	chunks: Blob[];
	/** Date.now() right before rec.start(): the file's time axis starts here. */
	startedAt: number;
	stoppedAt: number;
	stopped: Promise<void>;
}

export interface ArmResult {
	ok: boolean;
	error?: 'denied' | 'unsupported' | 'failed';
	/** disarm() or another arm() came while the camera was opening; it was closed again. */
	cancelled?: boolean;
	/** Camera only: the microphone was refused. */
	silent?: boolean;
}

const ROTATE_AFTER_MS = 20000;
const OVERLAP_MS = 3000;
const PRE_ROLL_MS = 2000;
const TYPES = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4'];

let stream: MediaStream | null = null;
let mime = '';
let segments: Segment[] = [];
/** Recordings of finished solves still taking their tail; no longer in `segments`. */
let ending: Segment[] = [];
/** Goes up with every arm() and disarm(), so a camera that opens too late is noticed. */
let generation = 0;
let onLost: (() => void) | null = null;
let solving = false;
let rotateTimer: ReturnType<typeof setInterval> | null = null;

export function pickMime(): string {
	if (typeof MediaRecorder === 'undefined') return '';
	return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

export function recorderSupported(): boolean {
	return (
		typeof navigator !== 'undefined' &&
		!!navigator.mediaDevices?.getUserMedia &&
		!!pickMime() &&
		typeof (window as any).VideoEncoder !== 'undefined' &&
		typeof (window as any).VideoDecoder !== 'undefined'
	);
}

function videoConstraints(facing: Facing): MediaTrackConstraints {
	return {facingMode: facing, width: {ideal: 1920}, height: {ideal: 1080}, frameRate: {ideal: 30}};
}

async function open(facing: Facing): Promise<{stream: MediaStream; silent: boolean}> {
	try {
		const s = await navigator.mediaDevices.getUserMedia({
			video: videoConstraints(facing),
			audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false},
		});
		return {stream: s, silent: false};
	} catch (e) {
		if ((e as any)?.name !== 'NotAllowedError') throw e;
		// The microphone may be refused while the camera is allowed: record without sound.
		const s = await navigator.mediaDevices.getUserMedia({video: videoConstraints(facing), audio: false});
		return {stream: s, silent: true};
	}
}

function startSegment(): Segment {
	const rec = new MediaRecorder(stream!, {mimeType: mime, videoBitsPerSecond: 6e6, audioBitsPerSecond: 128000});
	const seg: Segment = {rec, chunks: [], startedAt: 0, stoppedAt: 0, stopped: null as any};
	rec.ondataavailable = (e) => {
		if (e.data.size) seg.chunks.push(e.data);
	};
	seg.stopped = new Promise((resolve) => {
		rec.onstop = () => {
			// Not stopped by us: the camera went away.
			if (!seg.stoppedAt) seg.stoppedAt = Date.now();
			resolve();
		};
	});
	seg.startedAt = Date.now();
	rec.start(1000);
	return seg;
}

function stopSegment(seg: Segment) {
	if (seg.rec.state !== 'inactive') {
		seg.stoppedAt = Date.now();
		seg.rec.stop();
	}
}

function drop(seg: Segment) {
	stopSegment(seg);
	seg.chunks = [];
	segments = segments.filter((s) => s !== seg);
}

/** The camera is gone (a call, the screen lock, another app took it): close down and say so. */
function lose() {
	const notify = onLost;
	disarm();
	notify?.();
}

function rotate() {
	if (stream && !stream.active) return lose();
	if (solving || segments.length !== 1 || !stream) return;
	const current = segments[0];
	if (Date.now() - current.startedAt < ROTATE_AFTER_MS) return;
	segments.push(startSegment());
	setTimeout(() => {
		if (!solving && segments.includes(current) && segments.length > 1) drop(current);
	}, OVERLAP_MS);
}

/** `lost` is called once if the camera goes away on its own; the recorder is disarmed by then. */
export async function arm(facing: Facing, lost: () => void): Promise<ArmResult> {
	disarm();
	const mine = generation;
	mime = pickMime();
	if (!mime || !navigator.mediaDevices?.getUserMedia) return {ok: false, error: 'unsupported'};
	try {
		const opened = await open(facing);
		if (mine !== generation) {
			opened.stream.getTracks().forEach((t) => t.stop());
			return {ok: false, cancelled: true};
		}
		stream = opened.stream;
		onLost = lost;
		// Not fired by our own stop(). The microphone going alone leaves a silent video, not a lost one.
		stream.getVideoTracks().forEach((t) => t.addEventListener('ended', () => mine === generation && lose()));
		segments = [startSegment()];
		rotateTimer = setInterval(rotate, 2000);
		return {ok: true, silent: opened.silent};
	} catch (e) {
		if (mine !== generation) return {ok: false, cancelled: true};
		const name = (e as any)?.name;
		return {ok: false, error: name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'failed'};
	}
}

export function disarm() {
	generation++;
	onLost = null;
	if (rotateTimer) clearInterval(rotateTimer);
	rotateTimer = null;
	[...segments, ...ending].forEach(stopSegment);
	segments = [];
	stream?.getTracks().forEach((t) => t.stop());
	stream = null;
	solving = false;
}

export function getStream(): MediaStream | null {
	return stream;
}

/** The timer started at `wallMs`: keep the one recording that holds the pre-roll. */
export function markSolveStart(wallMs: number) {
	if (!stream) return;
	solving = true;
	const covering = segments.filter((s) => s.startedAt <= wallMs - PRE_ROLL_MS);
	const keep = covering.length ? covering[covering.length - 1] : segments[0];
	segments.filter((s) => s !== keep).forEach(drop);
}

/**
 * The solve ended: after `tailMs` more footage, hands over the recording that holds it. A fresh
 * one takes over at once, so a solve started during the tail is recorded too.
 */
export async function takeSolveRecording(tailMs: number): Promise<{blob: Blob; startedAt: number; lengthSec: number} | null> {
	solving = false;
	const seg = segments[0];
	if (!stream || !seg) return null;
	segments = [startSegment()];
	ending.push(seg);
	await new Promise((r) => setTimeout(r, tailMs));
	stopSegment(seg);
	await seg.stopped;
	ending = ending.filter((s) => s !== seg);
	const blob = new Blob(seg.chunks, {type: seg.rec.mimeType || mime});
	return {blob, startedAt: seg.startedAt, lengthSec: (seg.stoppedAt - seg.startedAt) / 1000};
}

/** The solve was abandoned: keep recording, nothing to hand over. */
export function cancelSolve() {
	solving = false;
}
