import React, { useMemo, useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import './HistoryModal.scss';
import { Copy, ShareNetwork, PencilSimple, CheckCircle, ImageSquare } from 'phosphor-react';
import block from '../../../../styles/bem';
import { getTimeString } from '../../../../util/time';
import SolvesText from '../../solves_text/SolvesText';
import Button from '../../../common/button/Button';
import { Solve } from '../../../../../server/schemas/Solve.schema';

const b = block('history-modal');

import { FilterSolvesOptions } from '../../../../db/solves/query';
import { StatsModuleBlock } from '../../../../../server/schemas/StatsModule.schema';
import { formatStatsBlockValue, getStatsBlockValueFromFilter } from '../../quick_stats/util';
import { blockWindowIsTrimmed } from '../../quick_stats/block_options';
import { getTrimCount } from '../../../../db/solves/stats/solves/average/window_math';
import { useSolveDb } from '../../../../util/hooks/useSolveDb';
import { useActiveSessionId } from '../../../../util/hooks/useActiveSessionId';
import { useDispatch } from 'react-redux';
import { closeModal, openModal } from '../../../../actions/general';
import SolveInfo from '../../../solve_info/SolveInfo';
import { useGeneral } from '../../../../util/hooks/useGeneral';
import { copyText } from '../../../common/copy_text/CopyText';
import { generateAverageText } from '../../../../util/average_text';
import { toastSuccess } from '../../../../util/toast';
import { shareContent } from '../../../../util/native-plugins';
import { useMe } from '../../../../util/hooks/useMe';
import PbShareSheet from '../../../timer/pb_share/PbShareSheet';
import { SHARE_CARD_AVERAGES } from '../../../../lib/pb_share/source';

interface Props {
	solves?: Solve[];
	description?: string;
	time?: number;
	disabled?: boolean;
	showAsText?: boolean;
	statOptions?: StatsModuleBlock;
	filterOptions?: FilterSolvesOptions;
	onAoCountChange?: (newCount: number) => void;
}

// The solves an average drops, bracketed in the list. None for a list that is not one
// average's window (a mean of N, the solves a BPA or target keeps).
function getTrimmedSolveIds(solves: Solve[], trimmed: boolean): Set<string> {
	const ids = new Set<string>();
	if (!trimmed || solves.length < 5) return ids;

	const sorted = [...solves].sort((a, b) => {
		const aTime = a.dnf ? Infinity : a.time;
		const bTime = b.dnf ? Infinity : b.time;
		return aTime - bTime;
	});

	const dropCount = getTrimCount(solves.length);

	for (let i = 0; i < dropCount; i++) {
		ids.add(sorted[i].id);
		ids.add(sorted[sorted.length - 1 - i].id);
	}

	return ids;
}

export default function HistoryModal(props: Props) {
	const { t } = useTranslation();
	const { description, showAsText, statOptions, filterOptions, onAoCountChange } = props;
	// Default to ascending (oldest first, 1..N) for mobile to match reference
	// But let's check: reference shows "1. 0.514", "2. 0.394"... and dates are 12/02/26
	// This implies standard order (1 is first solve).
	// Existing code sorted by `started_at` descending (newest first).
	// To match reference "1. ...", we usually want Oldest -> Newest if we are indexing 1 to N properly.
	// Let's stick with the user's wish for "Reference Style".
	// The reference image has 1 at top.
	// Sıralama: eskiden yeniye (1..N)
	// solves = sort(b.started - a.started) => Newest First
	// reverseOrder=true => [...solves].reverse() => Oldest First
	const reverseOrder = true;

	const dispatch = useDispatch();
	const mobileMode = useGeneral('mobile_mode');
	const me = useMe();

	const [editingAo, setEditingAo] = useState(false);
	const [aoEditValue, setAoEditValue] = useState('');
	const aoInputRef = useRef<HTMLInputElement>(null);
	const [localStatOptions, setLocalStatOptions] = useState(statOptions);

	useEffect(() => {
		if (editingAo && aoInputRef.current) {
			aoInputRef.current.focus();
			aoInputRef.current.select();
		}
	}, [editingAo]);

	const sessionId = useActiveSessionId();
	useSolveDb(); // Trigger re-render on DB changes

	// Live data calculation
	const liveData = useMemo(() => {
		if (localStatOptions) {
			return getStatsBlockValueFromFilter(localStatOptions, filterOptions, sessionId);
		}
		return null;
	}, [localStatOptions, filterOptions, sessionId, useSolveDb()]); // useSolveDb returns version/trigger

	// Eğer canlı moddaysak ve veri gelmiyorsa (örn: AO12 için 11 süre kaldıysa), modalı kapat
	React.useEffect(() => {
		if (localStatOptions && liveData === null) {
			dispatch(closeModal());
		}
	}, [localStatOptions, liveData]);

	const effectiveSolves = liveData ? liveData.solves : props.solves;
	const effectiveTime = liveData ? liveData.time : props.time;

	// The block's own text when live: a target that cannot be reached is "-", not a DNF.
	const timeString = liveData ? formatStatsBlockValue(liveData) : getTimeString(effectiveTime);

	const solves = useMemo(() => {
		if (!effectiveSolves) return [];
		return [...effectiveSolves].sort((a, b) => b.started_at - a.started_at);
	}, [effectiveSolves]);

	const trimmedIds = useMemo(
		() => getTrimmedSolveIds(solves, blockWindowIsTrimmed(localStatOptions)),
		[solves, localStatOptions]
	);

	// An Ao5 or Ao12 of your own can go out as a picture (owner, 2026-12-06); the card carries
	// your name and picture, so not someone else's average from their profile.
	const imageShown =
		SHARE_CARD_AVERAGES.includes(solves.length) &&
		blockWindowIsTrimmed(localStatOptions) &&
		typeof effectiveTime === 'number' &&
		solves.every((s) => !s.user_id || s.user_id === me?.id);

	function handleImageShare() {
		dispatch(
			openModal(<PbShareSheet sources={[{ kind: 'average', solves, time: effectiveTime, pb: false }]} />, {
				title: t('pb_share.as_image'),
				width: 760,
			})
		);
	}

	const imageButton = imageShown && (
		<Button
			large
			fullWidth
			iconFirst
			icon={<ImageSquare weight="bold" />}
			text={t('pb_share.image')}
			onClick={handleImageShare}
		/>
	);

	const lastSolve = solves[solves.length - 1];
	const isSingleSolve = solves.length === 1;

	// Mobil kopyala/paylaş fonksiyonları
	function handleCopy() {
		// Use reverseOrder directly to match view
		const text = generateAverageText(description, effectiveTime, solves, reverseOrder);
		copyText(text);
		toastSuccess(t('solve_info.average_copied'));
	}

	async function handleShare() {
		const text = generateAverageText(description, effectiveTime, solves, reverseOrder);
		const shared = await shareContent({ title: description || 'Average', text });
		if (!shared) {
			copyText(text);
			toastSuccess(t('solve_info.average_copied'));
		}
	}

	function handleDone() {
		dispatch(closeModal());
	}

	function handleAoEditStart() {
		if (!onAoCountChange || !localStatOptions?.averageCount) return;
		setAoEditValue(String(localStatOptions.averageCount));
		setEditingAo(true);
	}

	function handleAoEditCommit() {
		const num = parseInt(aoEditValue, 10);
		if (!isNaN(num) && num >= 1 && num <= 2000 && onAoCountChange && localStatOptions) {
			onAoCountChange(num);
			setLocalStatOptions({ ...localStatOptions, averageCount: num });
		}
		setEditingAo(false);
	}

	function handleAoEditCancel() {
		setEditingAo(false);
	}

	function openSolve(solve: Solve) {
		dispatch(openModal(<SolveInfo solve={solve} solveId={solve.id} />, { width: 1000 }));
	}

	// Mobil layout (tek çözüm hariç)
	if (mobileMode && !isSingleSolve) {
		const displaySolves = reverseOrder ? [...solves].reverse() : solves;

		// Calculate Best and Worst (excluding DNFs if possible, or handling them)
		// worst is usually max time.
		let bestTime = Infinity;
		let worstTime = -1;

		solves.forEach(s => {
			if (!s.dnf) {
				if (s.time < bestTime) bestTime = s.time;
				if (s.time > worstTime) worstTime = s.time;
			}
		});

		return (
			<div className={b({ mobile: true })}>
				<div className={b('mobile-header')}>
					<div className={b('mobile-header-top')}>
						<div className={b('mobile-title')}>{t('solve_info.stat_detail')}</div>
						<div className={b('mobile-done')} onClick={handleDone}>{t('solve_info.done')}</div>
					</div>
					<div className={b('mobile-header-main')}>
						<div className={b('mobile-time')}>{timeString}</div>
						<div className={b('mobile-desc')}>
							<span>{description}</span>
						</div>
						{onAoCountChange && (
							<div className={b('edit-ao-section')}>
								{!editingAo ? (
									<div className={b('edit-ao-label')} onClick={handleAoEditStart}>
										<span>{t('timer_modules.stat_avg_of', { num: localStatOptions?.averageCount })}</span>
										<PencilSimple weight="fill" size={14} />
									</div>
								) : (
									<div className={b('edit-ao-row')}>
										<span className={b('edit-ao-prefix')}>{t('timer_modules.average_count_label')}</span>
										<input
											ref={aoInputRef}
											className={b('edit-ao-input')}
											type="number"
											min={1}
											max={2000}
											value={aoEditValue}
											onChange={(e) => {
											const raw = e.target.value;
											if (raw === '') {
												setAoEditValue('');
												return;
											}
											const num = parseInt(raw, 10);
											if (isNaN(num)) return;
											setAoEditValue(String(Math.min(2000, Math.max(0, num))));
										}}
											onKeyDown={(e) => {
												if (e.key === 'Enter') handleAoEditCommit();
												if (e.key === 'Escape') handleAoEditCancel();
											}}
										/>
										<div className={b('edit-ao-confirm')} onClick={handleAoEditCommit}>
											<CheckCircle weight="fill" size={24} />
										</div>
									</div>
								)}
							</div>
						)}
					</div>
				</div>

				<div className={b('mobile-actions')}>
					<Button
						large
						fullWidth
						iconFirst
						icon={<Copy weight="bold" />}
						text={t('solve_info.copy')}
						onClick={handleCopy}
					/>
					<Button
						large
						fullWidth
						iconFirst
						icon={<ShareNetwork weight="bold" />}
						text={t('solve_info.share')}
						onClick={handleShare}
					/>
					{imageButton}
				</div>

				<div className={b('mobile-section-title')}>{t('solve_info.times')}</div>
				<div className={b('mobile-solves')}>
					{displaySolves.map((solve, i) => {
						const displayIndex = reverseOrder ? i + 1 : solves.length - i;
						const time = getTimeString(solve);
						const isTrimmed = trimmedIds.has(solve.id);
						const date = new Date(solve.ended_at).toLocaleDateString();

						const isBest = !solve.dnf && solve.time === bestTime;
						const isWorst = !solve.dnf && solve.time === worstTime;

						return (
							<div key={solve.id} className={b('mobile-row')} onClick={() => openSolve(solve)} style={{ cursor: 'pointer' }}>
								<div className={b('mobile-row-header')}>
									<div className={b('mobile-row-index')}>{displayIndex}.</div>
									<div className={b('mobile-row-time', {
										trimmed: isTrimmed,
										dnf: solve.dnf,
										plusTwo: solve.plus_two,
										best: isBest,
										worst: isWorst
									})}>{displayTime(solve, isTrimmed)}</div>
									<div className={b('mobile-row-date')}>{date}</div>
								</div>
								<div className={b('mobile-row-scramble')}>
									{solve.scramble || t('solve_info.no_scramble_data')}
								</div>
							</div>
						);
					})}
				</div>
			</div>
		);
	}

	function displayTime(solve: Solve, isTrimmed: boolean) {
		const str = getTimeString(solve);
		return isTrimmed ? `(${str})` : str;
	}

	// showAsText modunda (ScrambleInfo'dan açıldığında) SolvesText göster
	if (showAsText) {
		return (
			<div className={b({ card: true })}>
				<div className={b('card-header')}>
					<div className={b('card-bar')}>
						<button type="button" className={b('card-done')} onClick={handleDone}>{t('solve_info.done')}</button>
					</div>
					<div className={b('card-time')}>{timeString}</div>
					<div className={b('card-desc')}>
						<span>{description}</span>
					</div>
				</div>
				<div className={b('body')}>
					<SolvesText reverseOrder={reverseOrder} description={description} time={effectiveTime} solves={solves} />
				</div>
			</div>
		);
	}

	// Web layout - kart tasarımı (mobil ile aynı stil)
	const displaySolves = reverseOrder ? [...solves].reverse() : solves;

	let bestTime = Infinity;
	let worstTime = -1;
	solves.forEach(s => {
		if (!s.dnf) {
			if (s.time < bestTime) bestTime = s.time;
			if (s.time > worstTime) worstTime = s.time;
		}
	});

	return (
		<div className={b({ card: true })}>
			<div className={b('card-bar')}>
				<button type="button" className={b('card-done')} onClick={handleDone}>{t('solve_info.done')}</button>
			</div>
			<div className={b('card-header')}>
				<div className={b('card-time')}>{timeString}</div>
				<div className={b('card-desc')}>
					<span>{description}</span>
				</div>
			</div>

			<div className={b('card-actions')}>
				<Button
					large
					fullWidth
					iconFirst
					icon={<Copy weight="bold" />}
					text={t('solve_info.copy')}
					onClick={handleCopy}
				/>
				<Button
					large
					fullWidth
					iconFirst
					icon={<ShareNetwork weight="bold" />}
					text={t('solve_info.share')}
					onClick={handleShare}
				/>
				{imageButton}
			</div>

			<div className={b('card-section-title')}>{t('solve_info.times')}</div>
			<div className={b('card-solves')}>
				{displaySolves.map((solve, i) => {
					const displayIndex = reverseOrder ? i + 1 : solves.length - i;
					const isTrimmed = trimmedIds.has(solve.id);
					const date = new Date(solve.ended_at).toLocaleDateString();
					const isBest = !solve.dnf && solve.time === bestTime;
					const isWorst = !solve.dnf && solve.time === worstTime;

					return (
						<div key={solve.id} className={b('mobile-row')} onClick={() => openSolve(solve)} style={{ cursor: 'pointer' }}>
							<div className={b('mobile-row-header')}>
								<div className={b('mobile-row-index')}>{displayIndex}.</div>
								<div className={b('mobile-row-time', {
									trimmed: isTrimmed,
									dnf: solve.dnf,
									plusTwo: solve.plus_two,
									best: isBest,
									worst: isWorst
								})}>{displayTime(solve, isTrimmed)}</div>
								<div className={b('mobile-row-date')}>{date}</div>
							</div>
							<div className={b('mobile-row-scramble')}>
								{solve.scramble || t('solve_info.no_scramble_data')}
							</div>
						</div>
					);
				})}
			</div>
		</div>
	);
}

