import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Flashlight, VideoCamera } from 'phosphor-react';
import block from '../../styles/bem';
import Button, { CommonType } from '../common/button/Button';
import Header from '../layout/header/Header';
import { onNewLinkToken, readLinkToken } from '../../util/camera-timer/phone/link_token';
import { PhoneSender, phoneSenderSupported, SenderStatus } from '../../util/camera-timer/phone/sender';
import './CameraLink.scss';

const b = block('camera-link');

function usePortrait(): boolean {
	const [portrait, setPortrait] = useState(false);
	useEffect(() => {
		const mq = window.matchMedia('(orientation: portrait)');
		const update = () => setPortrait(mq.matches);
		update();
		mq.addEventListener('change', update);
		return () => mq.removeEventListener('change', update);
	}, []);
	return portrait;
}

/**
 * /camera-link#<token>: the page a phone opens from the Kamera Timer's QR. The phone films and
 * streams to the desktop on the same Wi-Fi; the desktop decides the time. No login here (the
 * token is the one-shot permission), no picture through any server.
 */
export default function CameraLink() {
	const { t } = useTranslation();
	const videoRef = useRef<HTMLVideoElement>(null);
	const senderRef = useRef<PhoneSender | null>(null);
	const [token, setToken] = useState<string | null>(null);
	const [status, setStatus] = useState<SenderStatus | null>(null);
	const [supported, setSupported] = useState(true);
	const portrait = usePortrait();

	useEffect(() => {
		setToken(readLinkToken());
		setSupported(phoneSenderSupported());
		const close = () => {
			senderRef.current?.close();
			senderRef.current = null;
		};
		// Another QR in this tab: the old link and its camera close, and the page starts over.
		const stop = onNewLinkToken((next) => {
			close();
			setStatus(null);
			setToken(next);
		});
		return () => {
			stop();
			close();
		};
	}, []);

	function start() {
		if (!token || !videoRef.current) return;
		senderRef.current?.close();
		const sender = new PhoneSender();
		senderRef.current = sender;
		sender.onStatus = (s) => setStatus(s);
		sender.start(token, videoRef.current);
	}

	const stage = status?.stage || 'idle';
	let line: string;
	if (!supported) line = t('camera_link.error_unsupported');
	else if (!token) line = t('camera_link.no_token');
	else if (stage === 'error') line = t(`camera_link.error_${status?.error || 'camera'}`);
	else if (stage === 'idle') line = t('camera_link.intro');
	else line = t(`camera_link.${stage}`);

	const live = stage !== 'idle' && !status?.ended;
	const canStart = supported && !!token && (stage === 'idle' || stage === 'error') && !status?.used;

	return (
		<div className={b()}>
			<Header path="/camera-link" title={t('camera_link.title')} />
			<div className={b('head')}>
				<VideoCamera weight="bold" aria-hidden="true" />
				<span>{t('camera_link.title')}</span>
			</div>

			<div className={b('preview', { off: !live })}>
				<video ref={videoRef} className={b('video')} muted playsInline />
			</div>

			<p className={b('line', { warn: stage === 'error' || stage === 'expired' || stage === 'lost' })}>{line}</p>
			{stage === 'error' && status?.used && <p className={b('line', { warn: true })}>{t('camera_link.expired')}</p>}
			{stage === 'connected' && portrait && <p className={b('line', { warn: true })}>{t('camera_link.landscape')}</p>}
			{stage === 'connected' && <p className={b('hint')}>{t('camera_link.keep_open')}</p>}

			<div className={b('actions')}>
				{canStart && <Button text={t('camera_link.start')} theme={CommonType.PRIMARY} large onClick={start} />}
				{live && status?.torch !== null && status?.torch !== undefined && (
					<Button
						text={t('camera_link.torch')}
						icon={<Flashlight weight={status.torch ? 'fill' : 'regular'} />}
						theme={status.torch ? CommonType.WARNING : CommonType.GRAY}
						onClick={() => senderRef.current?.setTorch(!status.torch)}
					/>
				)}
			</div>
		</div>
	);
}
