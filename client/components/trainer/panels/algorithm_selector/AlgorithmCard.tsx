import React, { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import block from '../../../../styles/bem';
import { algToId } from '../../../../util/trainer/algorithm_engine';
import { getBestTime, averageOfFive, getLearnedStatus, setLearnedStatus, getLastTimes } from '../../hooks/useAlgorithmData';
import { useTrainerDb } from '../../../../util/hooks/useTrainerDb';
import { BookmarkSimple, Check, PencilSimple, Plus } from 'phosphor-react';
import CasePattern from '../../common/CasePattern';
import { casePictureLabel, hasCategoryText } from '../../../../util/trainer/category_page';
import type { CubeFace, LearnedStatus } from '../../types';

const b = block('trainer');

interface AlgorithmCardProps {
	name: string;
	algorithm: string;
	category: string;
	subset: string;
	checked: boolean;
	onToggle: (algorithm: string, name: string, checked: boolean) => void;
	onDetail: (algorithm: string, name: string, category: string, subset: string) => void;
	topFace: CubeFace;
	frontFace: CubeFace;
}

function formatTimeShort(ms: number | null): string {
	if (!ms) return '-';
	const seconds = Math.floor(ms / 1000);
	const millis = Math.floor(ms % 1000);
	return `${seconds}.${millis.toString().padStart(3, '0')}`;
}

export default function AlgorithmCard({
	name,
	algorithm,
	category,
	subset,
	checked,
	onToggle,
	onDetail,
	topFace,
	frontFace,
}: AlgorithmCardProps) {
	const { t } = useTranslation();
	// Re-render when trainer stats change (best time, learned flag).
	useTrainerDb();
	const algId = algToId(algorithm);
	const best = getBestTime(algId);
	const ao5 = averageOfFive(algId);
	const learned = getLearnedStatus(algId);
	const solveCount = getLastTimes(algId).length;

	const cycleLearnedStatus = useCallback(
		(e: React.MouseEvent) => {
			e.stopPropagation();
			const next = ((learned + 1) % 3) as LearnedStatus;
			setLearnedStatus(algId, next);
		},
		[algId, learned]
	);

	// Pages with a text write each algorithm out, to read and copy. Selecting it must not tick the
	// card: a drag that ends elsewhere on the card clicks the card itself, so what counts is where
	// the press began.
	const writtenOut = hasCategoryText(category);
	const cardRef = useRef<HTMLDivElement>(null);
	const algRef = useRef<HTMLParagraphElement>(null);
	const pressedOnAlg = useRef(false);
	const handleCardClick = () => {
		if (pressedOnAlg.current) return;
		const selection = window.getSelection();
		if (selection && !selection.isCollapsed && cardRef.current?.contains(selection.anchorNode)) return;
		onToggle(algorithm, name, !checked);
	};

	const learnedColor =
		learned === 2 ? 'var(--green-color, #66bb6a)' : learned === 1 ? '#ffa726' : undefined;

	return (
		<div
			ref={cardRef}
			className={b('alg-card', { checked })}
			onPointerDown={(e) => {
				pressedOnAlg.current = !!algRef.current?.contains(e.target as Node);
			}}
			onClick={handleCardClick}
		>
			<div className={b('alg-card-header')}>
				<span className={b('alg-card-name')} title={algorithm}>
					{name}
				</span>
				<button
					className={b('alg-card-bookmark')}
					onClick={cycleLearnedStatus}
					title={t('trainer.card_learned_status')}
					aria-label={t('trainer.card_learned_status')}
				>
					<BookmarkSimple
						size={20}
						weight={learned > 0 ? 'fill' : 'regular'}
						color={learnedColor}
					/>
				</button>
			</div>

			<div className={b('alg-card-stats')}>
				<div className={b('alg-card-stat')}>
					<span className={b('alg-card-stat-label')}>{t('trainer.card_best')}</span>
					<span className={b('alg-card-stat-value')}>{formatTimeShort(best)}</span>
				</div>
				<div className={b('alg-card-stat')}>
					<span className={b('alg-card-stat-label')}>{t('trainer.card_ao5')}</span>
					<span className={b('alg-card-stat-value')}>{formatTimeShort(ao5)}</span>
				</div>
			</div>

			<div className={b('alg-card-preview')}>
				<CasePattern
					category={category}
					algorithm={algorithm}
					topFace={topFace}
					frontFace={frontFace}
					label={writtenOut ? casePictureLabel(category, name, subset, t) : undefined}
				/>
			</div>

			{writtenOut && (
				<p ref={algRef} className={b('alg-card-alg')}>
					{algorithm}
				</p>
			)}

			<div className={b('alg-card-toggle')}>
				<div className={b('alg-card-checkbox', { checked })}>
					{checked ? <Check size={14} weight="bold" /> : <Plus size={14} />}
				</div>
				{solveCount > 0 && (
					<span className={b('alg-card-solves')}>
						<Check size={12} /> {solveCount}
					</span>
				)}
				<button
					className={b('alg-card-edit')}
					onClick={(e) => {
						e.stopPropagation();
						onDetail(algorithm, name, category, subset);
					}}
				>
					<PencilSimple size={16} />
				</button>
			</div>
		</div>
	);
}
