import React, { useEffect, useMemo, useRef } from 'react';
import block from '../../../../styles/bem';
import { getStickering, getOrientationRotation, twistyAlg, twistyCamera, twistyStickering, twistyVisualization, getPuzzleType, isCubeShapePuzzle, isLLCategory as isLLCategoryFn, isIsometricCategory as isIsometricCategoryFn, getDefaultFrontFace, is2DPatternCategory, getPuzzlePatternType, isSQ1MirrorCategory } from '../../../../util/trainer/algorithm_engine';
import { getLLPattern, isLLPatternsLoaded, useLLPattern } from '../../../../util/trainer/ll_patterns';
import { getIsometricPattern, isIsometricPatternsLoaded } from '../../../../util/trainer/isometric_patterns';
import { getPuzzlePattern, isPuzzlePatternsLoaded } from '../../../../util/trainer/puzzle_patterns';
import { getRemappedMask } from '../../../../util/trainer/stickering_remap';
import { engineDrawsCase } from '../../../../util/trainer/case_drawing';
import { heldLLPattern } from '../../../../util/trainer/case_cube';
import CaseCube from '../../common/CaseCube';
import LLPatternView from '../LLPatternView';
import CubeIsometricView from '../CubeIsometricView';
import CubeTopPatternView from '../CubeTopPatternView';
import PyraminxPatternView from '../PyraminxPatternView';
import SkewbPatternView from '../SkewbPatternView';
import SQ1PatternView from '../SQ1PatternView';
import type { TwistyPlayer } from 'cubing/twisty';
import type { CubeFace, TrainerBackView } from '../../types';

const b = block('trainer');

interface CubeViewerProps {
	algorithm: string;
	category: string;
	/** Backwards-compatible: bool (true → top-right) veya 'none'/'side-by-side'/'top-right' */
	backView?: boolean | TrainerBackView;
	topFace?: CubeFace;
	frontFace?: CubeFace;
	/** Random AUF gibi durumlarda LL pattern JSON'da yoksa runtime uretilmis 21-char pattern (2D korunur) */
	llPatternOverride?: string | null;
	/** Stands as the smart cube's own view beside it, with the very front asked for (CaseCube, heldLLPattern) */
	held?: boolean;
}

export default function CubeViewer({ algorithm, category, backView, topFace = 'U', frontFace = 'F', llPatternOverride = null, held }: CubeViewerProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const playerRef = useRef<TwistyPlayer | null>(null);

	const puzzleType = getPuzzleType(category);
	const is3x3 = puzzleType === '3x3x3';
	const isCube = isCubeShapePuzzle(category);
	const stickering = category === 'custom' ? 'full' : getStickering(category);
	const isLL = isLLCategoryFn(category);
	const isIsometric = isIsometricCategoryFn(category);
	const effectiveFrontFace = !held && (isLL || isIsometric) ? getDefaultFrontFace(topFace) : frontFace;

	// Isometric pattern (WVLS, VHLS)
	const isometricPatternsLoaded = isIsometricPatternsLoaded();
	const isometricPattern = isIsometric ? getIsometricPattern(algorithm) : null;

	// LL pattern (3x3) — override varsa (AUF'lu runtime pattern) onu kullan, yoksa JSON lookup
	const llPatternsLoaded = isLLPatternsLoaded();
	const heldPattern = useMemo(() => (held && isLL ? heldLLPattern(algorithm) : null), [held, isLL, algorithm]);
	const fileLLPattern = isLL ? (heldPattern ?? llPatternOverride ?? getLLPattern(algorithm)) : null;
	// A case the pattern file lacks (newer categories) gets its pattern generated on the device.
	const generatedLL = useLLPattern(algorithm, isLL && !fileLLPattern);
	const llPattern = fileLLPattern ?? generatedLL.pattern;

	// Puzzle pattern (2x2, 4x4, pyraminx, skewb, sq1)
	const is2DPuzzle = is2DPatternCategory(category);
	const puzzlePatternType = getPuzzlePatternType(category);
	const puzzlePatternsLoaded = isPuzzlePatternsLoaded();
	const puzzlePattern = is2DPuzzle && puzzlePatternType ? getPuzzlePattern(puzzlePatternType, algorithm, category) : null;

	// 3D TwistyPlayer gerekli mi?
	const use3D = isIsometric
		? (isometricPatternsLoaded ? !isometricPattern : false)
		: isLL
			? (llPatternsLoaded ? !llPattern && !generatedLL.pending : false)
			: is2DPuzzle
				? (puzzlePatternsLoaded ? !puzzlePattern : false)
				: true;
	// 2x2 and 3x3 are drawn by our cube engine (CaseCube); other puzzles stay with cubing.js.
	const useEngine = use3D && engineDrawsCase(category, algorithm);
	// backView normalize: true → 'top-right', string olarak gelirse oldugu gibi
	const bv: TrainerBackView = backView === true ? 'top-right' : (backView || 'none');

	// 3D TwistyPlayer
	useEffect(() => {
		if (!use3D || useEngine || !containerRef.current) return;

		let cancelled = false;

		(async () => {
			const { TwistyPlayer } = await import('cubing/twisty');
			if (cancelled) return;

			if (playerRef.current && containerRef.current) {
				containerRef.current.innerHTML = '';
				playerRef.current = null;
			}

			const rotation = isCube ? getOrientationRotation(topFace, effectiveFrontFace) : '';
			const visualization = twistyVisualization(category);
			const baseStickering = category === 'custom' ? 'full' : twistyStickering(category, visualization);
			const customMask = is3x3 && baseStickering !== 'full' ? await getRemappedMask(baseStickering, rotation) : null;

			const player = new TwistyPlayer({
				puzzle: puzzleType as any,
				visualization,
				alg: twistyAlg(category, algorithm),
				experimentalSetupAnchor: 'end',
				controlPanel: 'none',
				hintFacelets: 'none',
				experimentalDragInput: 'none',
				background: 'none',
				...twistyCamera(category),
				...(rotation ? { experimentalSetupAlg: rotation } : {}),
				...(baseStickering !== 'full' ? { experimentalStickering: baseStickering as any } : {}),
			});

			if (bv !== 'none') {
				player.backView = bv as any;
			}

			if (containerRef.current && !cancelled) {
				containerRef.current.appendChild(player);
				playerRef.current = player;

				// Custom mask override: DOM'a eklendikten sonra uygula
				if (customMask) {
					(player as any).experimentalStickeringMaskOrbits = customMask;
				}
			}
		})();

		return () => {
			cancelled = true;
			if (containerRef.current) {
				containerRef.current.innerHTML = '';
			}
			playerRef.current = null;
		};
	}, [use3D, useEngine, algorithm, category, bv, topFace, effectiveFrontFace, stickering, puzzleType, isCube, is3x3]);

	// Isometric 3-yuz pattern (WVLS, VHLS)
	if (isometricPattern) {
		return (
			<div className={b('cube-viewer')}>
				<CubeIsometricView
					pattern={isometricPattern}
					topFace={topFace}
					frontFace={effectiveFrontFace}
					size={200}
				/>
			</div>
		);
	}

	// 3x3 LL 2D pattern
	if (llPattern) {
		return (
			<div className={b('cube-viewer')}>
				<LLPatternView
					pattern={llPattern}
					topFace={topFace}
					frontFace={effectiveFrontFace}
					stickering={stickering}
					size={200}
				/>
			</div>
		);
	}

	// 2D puzzle patterns
	if (puzzlePattern && puzzlePatternType) {
		return (
			<div className={b('cube-viewer')}>
				{puzzlePatternType === '2x2' && typeof puzzlePattern === 'string' && (
					<CubeTopPatternView pattern={puzzlePattern} layers={2} topFace={topFace} size={200} />
				)}
				{puzzlePatternType === '4x4' && typeof puzzlePattern === 'string' && (
					<CubeTopPatternView pattern={puzzlePattern} layers={4} topFace={topFace} size={200} />
				)}
				{puzzlePatternType === 'pyraminx' && typeof puzzlePattern === 'string' && (
					<PyraminxPatternView pattern={puzzlePattern} size={200} />
				)}
				{puzzlePatternType === 'skewb' && typeof puzzlePattern === 'string' && (
					<SkewbPatternView pattern={puzzlePattern} topFace={topFace} size={200} />
				)}
				{puzzlePatternType === 'sq1' && typeof puzzlePattern === 'object' && (
					<SQ1PatternView
						top={(puzzlePattern as any).t}
						bottom={(puzzlePattern as any).b}
						mirror={isSQ1MirrorCategory(category)}
						size={200}
					/>
				)}
			</div>
		);
	}

	if (useEngine) {
		return (
			<div className={b('cube-viewer')}>
				<CaseCube
					className={b('case-cube')}
					category={category}
					algorithm={algorithm}
					topFace={topFace}
					frontFace={effectiveFrontFace}
					backView={bv}
					held={held}
				/>
			</div>
		);
	}

	return <div ref={containerRef} className={b('cube-viewer')} />;
}
