import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './SlamSensitivitySlider.scss';
import { setSetting } from '../../../db/settings/update';
import { useSettings } from '../../../util/hooks/useSettings';
import { READY_HOLD_MAX, READY_HOLD_MIN, watchReadyHold } from '../../../util/watch-timer/decision';

// Every write sends the whole platform prefs blob to the server: store the value once the
// drag settles, not on every tick.
const SAVE_DEBOUNCE_MS = 300;

/**
 * Watch Timer: how long the hand rests still on the table before the watch turns ready. The
 * value reaches the watch through its application context (util/watch-timer/availability.ts).
 */
export default function WatchReadyHoldSlider() {
	const { t } = useTranslation();
	const stored = watchReadyHold(useSettings('watch_ready_hold'));
	const [value, setValue] = useState(stored);
	const pending = useRef<number | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		if (pending.current === null) setValue(stored);
	}, [stored]);

	useEffect(() => {
		return () => {
			if (timer.current) clearTimeout(timer.current);
			if (pending.current !== null) setSetting('watch_ready_hold', pending.current);
		};
	}, []);

	function change(next: number) {
		const v = watchReadyHold(next);
		setValue(v);
		pending.current = v;
		if (timer.current) clearTimeout(timer.current);
		timer.current = setTimeout(() => {
			timer.current = null;
			const save = pending.current;
			pending.current = null;
			if (save !== null) setSetting('watch_ready_hold', save);
		}, SAVE_DEBOUNCE_MS);
	}

	const progress = ((value - READY_HOLD_MIN) / (READY_HOLD_MAX - READY_HOLD_MIN)) * 100;

	return (
		<div className="py-4 px-4 rounded-xl bg-module border border-text/[0.08] transition-all duration-200">
			<div className="flex items-center justify-between mb-1">
				<span className="font-medium text-text">{t('watch_timer.ready_hold')}</span>
				<span className="text-sm font-semibold text-primary tabular-nums">
					{t('watch_timer.ready_hold_value', { value: value.toFixed(1) })}
				</span>
			</div>
			<p className="text-sm text-text/60 mb-2">{t('watch_timer.ready_hold_desc')}</p>
			<input
				className="slam-sensitivity-slider w-full"
				style={{ '--slam-progress': `${progress}%` } as React.CSSProperties}
				type="range"
				min={READY_HOLD_MIN}
				max={READY_HOLD_MAX}
				step={0.1}
				value={value}
				onChange={(e) => change(Number(e.target.value))}
			/>
		</div>
	);
}
