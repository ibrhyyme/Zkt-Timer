/**
 * Runs a component without a page: its hooks work and its effects run, nothing is drawn. For what a component
 * does with what it hears (turns, reports, the gyroscope), which no pure module holds.
 */
import React from 'react';

type Cell = {[key: string]: any};

const internals = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
const same = (a?: unknown[], b?: unknown[]) => !!a && !!b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

export function runHooks<P>(component: (props: P) => unknown, first: P) {
	const cells: Cell[] = [];
	let props = first;
	let at = 0;
	let effects: (() => void)[] = [];
	let isDirty = true;

	const cell = (make: () => Cell): Cell => {
		if (at === cells.length) cells.push(make());
		return cells[at++];
	};
	const useMemo = (make: () => unknown, deps?: unknown[]) => {
		const kept = cell(() => ({}));
		if (!same(kept.deps, deps)) Object.assign(kept, {deps, value: make()});
		return kept.value;
	};
	const useEffect = (run: () => (() => void) | undefined, deps?: unknown[]) => {
		const kept = cell(() => ({}));
		if (same(kept.deps, deps)) return;
		kept.deps = deps;
		effects.push(() => {
			kept.stop?.();
			kept.stop = run();
		});
	};
	const useState = (start: unknown) => {
		const kept = cell(() => {
			const made: Cell = {value: typeof start === 'function' ? start() : start};
			made.set = (next: unknown) => {
				const value = typeof next === 'function' ? next(made.value) : next;
				if (!Object.is(value, made.value)) isDirty = true;
				made.value = value;
			};
			return made;
		});
		return [kept.value, kept.set];
	};
	const hooks = {
		useMemo,
		useEffect,
		useLayoutEffect: useEffect,
		useState,
		useRef: (start: unknown) => cell(() => ({current: start})),
		useCallback: (callback: unknown, deps?: unknown[]) => useMemo(() => callback, deps),
		useSyncExternalStore: (subscribe: (changed: () => void) => () => void, get: () => unknown) => {
			useEffect(() => subscribe(() => void (isDirty = true)), [subscribe]);
			return get();
		},
	};

	const settle = () => {
		while (isDirty) {
			isDirty = false;
			at = 0;
			const was = internals.H;
			internals.H = hooks;
			try {
				component(props);
			} finally {
				internals.H = was;
			}
			const due = effects;
			effects = [];
			due.forEach((effect) => effect());
		}
	};
	settle();

	return {
		/** Something happens to it, then it is rendered again. */
		act(event: () => void = () => undefined, next: P = props): void {
			event();
			props = next;
			isDirty = true;
			settle();
		},
		/** What it keeps in a ref of this class. */
		kept: <T>(kind: new (...args: any[]) => T): T => cells.find(({current}) => current instanceof kind)!.current,
	};
}
