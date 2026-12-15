/**
 * 2D puzzle pattern verisi yukleyici.
 * puzzle-patterns.json'u bir kere yukler, sonra senkron erisim saglar.
 */

import {useState, useEffect} from 'react';
import {generateSq1Pattern, type SQ1Pattern} from './sq1_pattern';

type PuzzlePatterns = Record<string, Record<string, string | SQ1Pattern>>;

let cache: PuzzlePatterns | null = null;
let loading: Promise<PuzzlePatterns> | null = null;

export function loadPuzzlePatterns(): Promise<PuzzlePatterns> {
	if (cache) return Promise.resolve(cache);
	if (!loading) {
		loading = fetch('/public/trainer/puzzle-patterns.json?v=2')
			.then((res) => res.json())
			.then((data) => {
				cache = data;
				return data;
			})
			.catch((err) => {
				// A failed fetch (deploy swap, offline) must not stay cached: the next call retries.
				loading = null;
				throw err;
			});
	}
	return loading;
}

// Square-1 cases the file lacks (SQ1 Parity, CO, Lin...), made on this device. cubing.js has
// no 3D Square-1, so these cases have no other picture.
const generatedSq1 = new Map<string, SQ1Pattern>();

export function getPuzzlePattern(puzzleType: string, algorithm: string, category?: string): string | SQ1Pattern | null {
	if (!cache || !cache[puzzleType]) return null;
	if (category) {
		const catKey = `${category}::${algorithm}`;
		if (cache[puzzleType][catKey] !== undefined) return cache[puzzleType][catKey];
	}
	const stored = cache[puzzleType][algorithm];
	if (stored !== undefined) return stored;
	if (puzzleType !== 'sq1') return null;

	let pattern = generatedSq1.get(algorithm);
	if (!pattern) {
		pattern = generateSq1Pattern(algorithm);
		generatedSq1.set(algorithm, pattern);
	}
	return pattern;
}

export function isPuzzlePatternsLoaded(): boolean {
	return cache !== null;
}

/**
 * Pattern'ler yuklendiginde re-render tetikleyen hook.
 */
export function usePuzzlePatternsReady(): boolean {
	const [ready, setReady] = useState(cache !== null);

	useEffect(() => {
		if (ready) return;
		let cancelled = false;
		loadPuzzlePatterns()
			.then(() => {
				if (!cancelled) setReady(true);
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [ready]);

	return ready;
}
