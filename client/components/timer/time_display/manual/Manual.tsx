import React, { useContext, useRef, useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'phosphor-react';
import Button from '../../../common/button/Button';
import './Manual.scss';
import { convertTimeStringToSeconds } from '../../../../util/time';
import { TimerContext } from '../../Timer';
import block from '../../../../styles/bem';
import { resetScramble } from '../../helpers/scramble';
import { saveSolve } from '../../helpers/save';
import StartInstructions from '../start_instructions/StartInstructions';
import { useActiveSessionId } from '../../../../util/hooks/useActiveSessionId';
import { useElementListener } from '../../../../util/hooks/useListener';
import { useGeneral } from '../../../../util/hooks/useGeneral';
import { isNative, isAndroidNative } from '../../../../util/platform';
import SolveDiff from '../SolveDiff';
import Scramble from '../../../modules/scramble/ScrambleVisual';
import { formatStatsBlockValue, getStatsBlockValueFromFilter } from '../../../modules/quick_stats/util';
import { getStatLabel } from '../../../modules/quick_stats/stat_label';
import { useSolveDb } from '../../../../util/hooks/useSolveDb';
import { StatsModuleBlock } from '../../../../../server/schemas/StatsModule.schema';

const b = block('manual-time-entry');

interface Props {
	/** TimeDisplay's cube label (the cube the solve is stamped with), or null when hidden. */
	cubeLabel?: React.ReactNode;
}

export default function Manual({ cubeLabel }: Props) {
	const { t } = useTranslation();
	const manualInput = useRef<HTMLInputElement>(null);

	const [manualTime, setManualTime] = useState('');
	const [error, setError] = useState(false);

	const context = useContext(TimerContext);
	const { scramble, originalScramble, disabled, hideTime, cubeType, scrambleSubset, solvesFilter } = context;
	const visualCubeType = (cubeType === 'wca' && scrambleSubset) ? scrambleSubset : cubeType;

	const mobileMode = useGeneral('mobile_mode');
	const sessionId = useActiveSessionId();

	useSolveDb();

	const compactStats = useMemo(() => {
		if (!mobileMode) return null;

		const statBlocks: StatsModuleBlock[] = [
			{ statType: 'average', sortBy: 'current', averageCount: 5, session: true, colorName: 'primary' },
			{ statType: 'average', sortBy: 'current', averageCount: 12, session: true, colorName: 'primary' },
			{ statType: 'average', sortBy: 'current', averageCount: 100, session: true, colorName: 'primary' },
			{ statType: 'mean', sortBy: 'current', averageCount: 0, session: true, colorName: 'primary' },
		];

		return statBlocks.map((block) => {
			const stat = getStatsBlockValueFromFilter(block, solvesFilter, sessionId);
			// Session scope is implied here, as in the bottom stats bar
			const { key, params } = getStatLabel({ ...block, session: false });
			return { label: t(key, params), time: formatStatsBlockValue(stat) };
		});
	}, [mobileMode, solvesFilter, sessionId, t]);

	useEffect(() => {
		if (!disabled && manualInput.current) {
			manualInput.current.focus({ preventScroll: true });
		}
	}, [disabled]);

	// iOS: Klavye scroll'unu engelle + Done butonu goster
	useEffect(() => {
		if (!isNative() || isAndroidNative()) return;

		let cleanup = false;

		(async () => {
			const { Keyboard } = await import('@capacitor/keyboard');
			if (cleanup) return;
			// iOS'un klavye acildiginda sayfayi scroll etmesini engelle
			await Keyboard.setScroll({ isDisabled: true });
			// Klavyenin ustune "Done" butonu ekle
			await Keyboard.setAccessoryBarVisible({ isVisible: true });
		})();

		return () => {
			cleanup = true;
			(async () => {
				const { Keyboard } = await import('@capacitor/keyboard');
				await Keyboard.setScroll({ isDisabled: false });
				await Keyboard.setAccessoryBarVisible({ isVisible: false });
			})();
		};
	}, []);

	// Android: when the keyboard opens, the WebView shrinks and Chromium scrolls the
	// nearest scrollable ancestor (mobile-layout) to keep the focused input in view,
	// sliding the whole page up and leaving it shifted after the keyboard closes.
	// overflow-y:hidden alone doesn't stop programmatic scrolls (the element is still
	// a scroll container), so hard-pin scrollTop to 0 while manual mode is mounted.
	useEffect(() => {
		if (!isAndroidNative() || !mobileMode) return;

		const container =
			(manualInput.current?.closest('.zt-timer__mobile-layout') as HTMLElement | null) ??
			document.querySelector<HTMLElement>('.zt-timer__mobile-layout');
		if (!container) return;

		const pinScroll = () => {
			if (container.scrollTop !== 0) {
				container.scrollTop = 0;
			}
		};

		pinScroll();
		container.addEventListener('scroll', pinScroll);
		return () => container.removeEventListener('scroll', pinScroll);
	}, [mobileMode]);

	useElementListener(manualInput.current, 'keydown', addManualTime, [manualInput?.current, manualTime]);

	function submitTime() {
		if (error) return;

		try {
			const seconds = convertTimeStringToSeconds(manualTime, false);
			const endedAt = new Date().getTime();
			const startedAt = endedAt - seconds.timeMilli;

			saveSolve(context, seconds.timeMilli, scramble, startedAt, endedAt, seconds.dnf, seconds.plusTwo);
			resetScramble(context);

			setManualTime('');
			setError(false);

			// Odağı koru - React state güncellemelerinin tamamlanmasını bekle
			requestAnimationFrame(() => {
				manualInput.current?.focus({ preventScroll: true });
			});
		} catch (err) {
			// Do nothing
		}
	}

	function addManualTime(e) {
		if (e.key === 'Enter') {
			e.preventDefault();
			submitTime();
		}
	}

	function handleManualEntryChange(e) {
		const val = e.target.value;

		let manualEntryErr = false;
		let time;
		try {
			time = convertTimeStringToSeconds(val, false);

			if (time.timeSeconds <= 0 && !time.dnf) {
				manualEntryErr = true;
			}
		} catch (err) {
			manualEntryErr = true;
		}

		setManualTime(val);
		setError(manualEntryErr);
	}

	let input = (
		<input
			ref={manualInput}
			onBlur={(e) => {
				const target = e.target;
				const relatedTarget = e.relatedTarget as HTMLElement | null;
				if (!disabled) {
					// Submit butonuna tiklandiysa, submitTime refocus yapacak
					if (relatedTarget?.closest('.zt-manual-time-entry__submit-btn')) return;
					// Baska bir elemente tiklandiysa, blur'a izin ver (klavye kapansin)
					if (relatedTarget) return;
					// Mobilde bos alana tiklaninca klavye kapansin
					if (mobileMode) return;
					// Desktop'ta accidental blur'u onle
					const refocus = () => {
						if (document.activeElement === document.body || !document.activeElement) {
							target.focus({ preventScroll: true });
						}
					};
					requestAnimationFrame(refocus);
				}
			}}
			disabled={disabled}
			style={{
				fontSize: '42px',
			}}
			onChange={handleManualEntryChange}
			value={manualTime}
			inputMode="decimal"
			className={b({
				error: error && !!manualTime,
			})}
		/>
	);

	if (hideTime) {
		input = null;
	}

	// translate="no" for the reason given in TimeDisplay, which returns this component before its
	// own root: a translated page crashed here when the diff was replaced (a DNF entry).
	return (
		<div translate="no" className={b('wrapper')} onClick={(e) => {
			const target = e.target as HTMLElement;
			if (mobileMode && !disabled && !target.closest('button') && manualInput.current) {
				manualInput.current.focus();
			}
		}}>
			<div className={b('input-container')}>
				{input}
				{!hideTime && (
					<Button
						onClick={submitTime}
						icon={<Check weight="bold" />}
						className={b('submit-btn')}
						title={t('time_display.manual_submit')}
					/>
				)}
			</div>

			{!hideTime && (
				<StartInstructions>{t('time_display.manual_hint')}</StartInstructions>
			)}
			<SolveDiff />

			{!hideTime && cubeLabel}

			{/* Mobilde: Scramble visual + kompakt AO stats */}
			{mobileMode && !hideTime && (
				<div className={b('context-row')}>
					<div className={b('scramble-compact')}>
						<Scramble cubeType={visualCubeType} scramble={originalScramble || scramble} width="100px" />
					</div>
					<div className={b('stats-compact')}>
						{compactStats?.map(({ label, time }) => (
							<div key={label} className={b('stat-item')}>
								<span className={b('stat-label')}>{label}</span>
								<span className={b('stat-value')}>{time}</span>
							</div>
						))}
					</div>
				</div>
			)}
		</div>
	);
}
