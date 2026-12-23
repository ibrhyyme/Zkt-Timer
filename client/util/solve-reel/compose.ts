import type {SolveReelComposer} from './compose-types';

let loading: Promise<SolveReelComposer> | null = null;

/** Loads dist/solve-reel.js once and returns its composer. */
export function loadComposer(): Promise<SolveReelComposer> {
	const ready = (window as any).__zktSolveReel as SolveReelComposer | undefined;
	if (ready) return Promise.resolve(ready);
	if (loading) return loading;
	loading = new Promise((resolve, reject) => {
		const v = (window as any).__ASSET_VERSION__ || '';
		const script = document.createElement('script');
		script.src = '/dist/solve-reel.js' + (v ? '?v=' + v : '');
		script.async = true;
		script.onload = () => {
			const c = (window as any).__zktSolveReel;
			if (c) resolve(c);
			else reject(new Error('composer missing'));
		};
		script.onerror = () => {
			loading = null;
			script.remove();
			reject(new Error('composer failed to load'));
		};
		document.head.appendChild(script);
	});
	return loading;
}
