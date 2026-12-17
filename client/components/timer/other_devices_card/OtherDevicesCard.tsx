import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router-dom';
// The feature tip's card: same place, same look.
import '../feature_tip/FeatureTip.scss';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import { CloseButton } from '../../common/icon_button/IconButton';
import { useGeneral } from '../../../util/hooks/useGeneral';
import { canReadSync } from '../../../lib/sync-gate';
import { getLongDate } from '../../../util/dates';
import { recoverBasicDataFromServer } from '../../layout/init';
import {
	announcementShownThisLoad,
	featureTipShownThisLoad,
	languageSwitchCardShownThisLoad,
	noteOtherDevicesCardShown,
} from '../../../lib/feature_tips/store';
import { clearOtherDevicesCheck, fetchOtherDeviceSolves, moveSolvesHere, otherDevicesCheckPending } from './other_devices';

const b = block('feature-tip');

// After the restored history is on screen.
const SHOW_DELAY_MS = 1500;
// The "moved" line stays a moment, then the card goes.
const DONE_VISIBLE_MS = 5000;

type Step = 'offer' | 'confirm' | 'moving' | 'done' | 'failed';

interface Props {
	/** A solve or inspection is running, or the screen is not the plain timer. */
	blocked: boolean;
}

/**
 * A Basic device that started from nothing restores only its own solves plus the untagged ones
 * (server/util/device_scope.ts). This card says what stayed on the other devices and offers
 * Pro (everything everywhere) or moving them here (once per 30 days, enforced by the server).
 *
 * It stays until answered: a solve starting hides it for this app open, and it comes back on
 * the next one until it is closed or the solves are moved.
 */
export default function OtherDevicesCard({ blocked }: Props) {
	const { t } = useTranslation();
	const history = useHistory();
	const modals = useGeneral('modals');
	const [count, setCount] = useState(0);
	const [nextMoveAt, setNextMoveAt] = useState<string | null>(null);
	const [step, setStep] = useState<Step | null>(null);

	const blockedRef = useRef(blocked);
	blockedRef.current = blocked;
	const modalOpenRef = useRef(false);
	modalOpenRef.current = Array.isArray(modals) && modals.length > 0;

	useEffect(() => {
		if (!otherDevicesCheckPending()) return undefined;
		// Pro (or Pro switched off): every device already has everything.
		if (canReadSync()) {
			clearOtherDevicesCheck();
			return undefined;
		}
		let cancelled = false;
		const timer = setTimeout(async () => {
			let info;
			try {
				info = await fetchOtherDeviceSolves();
			} catch {
				// Offline or the server is away: ask again on the next app open.
				return;
			}
			if (cancelled || !info) return;
			if (!info.count) {
				clearOtherDevicesCheck();
				return;
			}
			if (blockedRef.current || modalOpenRef.current) return;
			if (featureTipShownThisLoad() || languageSwitchCardShownThisLoad() || announcementShownThisLoad()) return;
			noteOtherDevicesCardShown();
			setCount(info.count);
			setNextMoveAt(info.next_move_at);
			setStep('offer');
		}, SHOW_DELAY_MS);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, []);

	// A solve starting takes the screen back at once (not mid-move: that finishes on its own).
	useEffect(() => {
		if (blocked && step !== 'moving') setStep(null);
	}, [blocked]);

	useEffect(() => {
		if (step !== 'done') return undefined;
		const timer = setTimeout(() => setStep(null), DONE_VISIBLE_MS);
		return () => clearTimeout(timer);
	}, [step]);

	if (!step) return null;

	function close() {
		clearOtherDevicesCheck();
		setStep(null);
	}

	function openPro() {
		setStep(null);
		history.push('/pro');
	}

	async function move() {
		setStep('moving');
		try {
			const result = await moveSolvesHere();
			if (!result.ok) {
				setNextMoveAt(result.next_move_at);
				setStep('offer');
				return;
			}
			await recoverBasicDataFromServer();
			clearOtherDevicesCheck();
			setStep('done');
		} catch {
			setStep('failed');
		}
	}

	const proButton = <Button small primary text={t('other_devices.see_everywhere')} onClick={openPro} />;

	let title = t('other_devices.title');
	let text = t('other_devices.text', { count });
	let actions: React.ReactNode;

	if (step === 'offer' || step === 'failed') {
		if (step === 'failed') text = t('other_devices.move_failed');
		actions = (
			<>
				{proButton}
				{!nextMoveAt && <Button small gray text={t('other_devices.move_here')} onClick={() => setStep('confirm')} />}
			</>
		);
		if (nextMoveAt && step === 'offer') {
			text = `${text} ${t('other_devices.next_move', { date: getLongDate(nextMoveAt) })}`;
		}
	} else if (step === 'confirm' || step === 'moving') {
		text = t('other_devices.confirm_text');
		actions = (
			<>
				<Button small primary text={t('other_devices.confirm_move')} loading={step === 'moving'} onClick={move} />
				<Button small gray text={t('other_devices.cancel')} disabled={step === 'moving'} onClick={() => setStep('offer')} />
			</>
		);
	} else {
		title = t('other_devices.done_title');
		text = t('other_devices.done_text');
		actions = null;
	}

	return (
		<div className={b()} role="status">
			<div className={b('body')}>
				<strong className={b('title')}>{title}</strong>
				<span className={b('text')}>{text}</span>
				{actions && <div className={b('actions')}>{actions}</div>}
			</div>
			{step !== 'moving' && <CloseButton size="sm" className={b('close')} onClick={close} />}
		</div>
	);
}
