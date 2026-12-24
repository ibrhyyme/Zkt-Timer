import React, { useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import block from '../../../../styles/bem';
import { TimerContext } from '../../Timer';
import { useEventListener } from '../../../../util/event_handler';
import type { CameraTimerEngine, EngineStatus } from '../../../../util/camera-timer/engine';
import { ClipRecorder, clipsSupported } from '../../../../util/camera-timer/clip/recorder';
import { clipsOn, folderState, loadFolder, pickFolder, setClipsOn } from '../../../../util/camera-timer/clip/folder';
import type { ClipError } from '../../../../util/camera-timer/clip/messages';
import './CameraClip.scss';

const b = block('camera-clip');

interface Props {
	engine: CameraTimerEngine | null;
	status: EngineStatus;
}

/**
 * Saves a video of every solve into a folder of this computer (util/camera-timer/clip): the
 * switch, the folder and what went wrong. Off by default. It stays mounted during a solve, when
 * the panel hides it, because it is also what connects the recorder to the engine and the timer.
 */
export default function CameraClip({ engine, status }: Props) {
	const { t } = useTranslation();
	const { timeStartedAt } = useContext(TimerContext);

	// Read after mount: the server renders this page too.
	const [supported, setSupported] = useState(false);
	const [folder, setFolder] = useState<FileSystemDirectoryHandle | null>(null);
	/** The folder is there and may be written to. */
	const [open, setOpen] = useState(false);
	const [error, setError] = useState<ClipError | null>(null);
	const recorder = useRef<ClipRecorder | null>(null);

	async function use(dir: FileSystemDirectoryHandle, ask: boolean) {
		const state = await folderState(dir, ask);
		setFolder(dir);
		setOpen(state === 'ok');
		setError(state === 'ok' ? null : state);
	}

	useEffect(() => {
		if (!clipsSupported()) return;
		setSupported(true);
		if (!clipsOn()) return;
		let alive = true;
		loadFolder().then((dir) => {
			if (alive && dir) use(dir, false);
		});
		return () => {
			alive = false;
		};
	}, []);

	useEffect(() => {
		if (!engine || !folder || !open) return;
		const created = new ClipRecorder(folder);
		created.onSaved = () => setError(null);
		created.onError = (e) => {
			setError(e);
			if (e === 'permission' || e === 'missing' || e === 'stopped') setOpen(false);
		};
		recorder.current = created;
		engine.setClip(created);
		return () => {
			recorder.current = null;
			engine.setClip(null);
			created.close();
		};
	}, [engine, folder, open]);

	const rotation = status.phone?.rotation || 0;
	useEffect(() => {
		if (recorder.current) recorder.current.rotation = rotation;
	}, [rotation, engine, folder, open]);

	useEventListener('startTimerEvent', ({ timeStartedAt: at }) => recorder.current?.timerStarted(at.getTime()));
	useEventListener('solveSavedEvent', (solve) => recorder.current?.solveSaved(solve));
	useEffect(() => {
		if (!timeStartedAt) recorder.current?.timerEnded();
	}, [timeStartedAt]);

	async function choose() {
		const dir = await pickFolder();
		if (!dir) return;
		setClipsOn(true);
		await use(dir, true);
	}

	function turnOff() {
		setClipsOn(false);
		setFolder(null);
		setOpen(false);
		setError(null);
	}

	if (!supported || status.stage !== 'running') return null;

	// A div or span, not a button: a focused button would take the Space that stops the timer.
	const link = (text: string, onClick: () => void, title?: string) => (
		<span className={b('link')} role="button" title={title} onClick={onClick}>
			{text}
		</span>
	);

	if (!folder) {
		return <div className={b()}>{link(t('camera_timer.clip_save'), choose, t('camera_timer.clip_save_hint'))}</div>;
	}
	return (
		<div className={b({ on: true })}>
			<span className={b('line', { error: !!error })} title={error ? undefined : t('camera_timer.clip_saving', { folder: folder.name })}>
				{error ? t(`camera_timer.clip_error_${error}`, { folder: folder.name }) : t('camera_timer.clip_folder', { folder: folder.name })}
			</span>
			<span className={b('actions')}>
				{error === 'permission' && link(t('camera_timer.clip_allow'), () => use(folder, true))}
				{link(t('camera_timer.clip_change_folder'), choose)}
				{link(t('camera_timer.clip_stop'), turnOff)}
			</span>
		</div>
	);
}
