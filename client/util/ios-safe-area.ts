import {Capacitor, registerPlugin} from '@capacitor/core';
import {isNative} from './platform';

/**
 * iOS safe-area insets from UIKit instead of WebKit.
 *
 * WKWebView sometimes starts the page with env(safe-area-inset-*) at 0 and never
 * corrects it (WebKit bug 191872): the header slides under the status bar and the
 * bottom row under the home indicator until the app is relaunched. The native
 * SafeArea plugin (ios/App/App/SafeAreaPlugin.swift) reports UIKit's value, and
 * this writes it to the same --safe-area-inset-* variables Capacitor's SystemBars
 * writes on Android. Every stylesheet reads those variables, never env() directly.
 *
 * A binary built before the plugin rejects the call (or, on Capacitor's iOS
 * bridge, may never settle it): nothing is written and the variables keep their
 * env() default from styles/config.scss.
 */
export interface SafeAreaInsets {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

interface SafeAreaNativePlugin {
	getInsets(): Promise<SafeAreaInsets>;
	addListener(event: 'change', listener: (insets: SafeAreaInsets) => void): Promise<unknown>;
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const PROBE_TIMEOUT_MS = 1500;

// Behind the platform guard: at module scope it would otherwise run in Node on SSR.
const SafeArea = isNative() && Capacitor.getPlatform() === 'ios' ? registerPlugin<SafeAreaNativePlugin>('SafeArea') : null;

export function applySafeAreaInsets(style: Pick<CSSStyleDeclaration, 'setProperty'>, insets: SafeAreaInsets): void {
	for (const side of SIDES) {
		const value = insets?.[side];
		if (typeof value !== 'number' || !Number.isFinite(value)) return;
	}
	for (const side of SIDES) {
		style.setProperty(`--safe-area-inset-${side}`, `${Math.round(insets[side])}px`);
	}
}

export function initIosSafeArea(): void {
	if (!SafeArea) return;
	const apply = (insets: SafeAreaInsets) => applySafeAreaInsets(document.documentElement.style, insets);

	// Listener first: UIKit's first layout can land between the read and the subscription.
	SafeArea.addListener('change', apply).catch(() => {});

	Promise.race([
		SafeArea.getInsets(),
		new Promise<null>((resolve) => setTimeout(() => resolve(null), PROBE_TIMEOUT_MS)),
	])
		.then((insets) => {
			if (insets) apply(insets);
		})
		.catch(() => {
			// Binary without the plugin: keep env().
		});
}
