import {Capacitor, registerPlugin} from '@capacitor/core';
import {isNative} from '../platform';
import {getApiBase} from '../api-base';
import {openInAppBrowser} from '../external-link';
import {NativeSocialCredential, SocialProvider, socialStartPath} from '../../../shared/social_auth';

// Google + Apple sign-in in the native shell, through @capgo/capacitor-social-login.
// Product rules: .claude/skills/security/SKILL.md, "Planned: Google + Apple sign-in".
//
// Flows:
//   web               the server redirect flow (socialStartPath), no plugin
//   iOS               plugin for both providers (GoogleSignIn SDK, AuthenticationServices)
//   iOS 2.0.53 Google external browser, see IOS_WITHOUT_GOOGLE_SCHEME
//   Android Google    plugin (Credential Manager)
//   Android Apple     external browser to the server redirect flow, back through a
//                     zkttimer:// deep link. The plugin's Android Apple modes either
//                     need its own backend contract plus a MainActivity hook, or post
//                     the result through the plugin author's Firebase host.

export type SocialLoginFlow = 'web-redirect' | 'native-plugin' | 'native-browser';

const PLUGIN_NAME = 'SocialLogin';

// Minimal typing of the parts used; the plugin's own JS wrapper is not imported, so
// the web bundle carries none of it.
interface SocialLoginNativePlugin {
	initialize(options: {
		google?: {webClientId?: string; iOSClientId?: string; mode?: 'online'};
		apple?: {clientId?: string; redirectUrl?: string; useProperTokenExchange?: boolean};
	}): Promise<void>;
	login(options: {provider: SocialProvider; options: {nonce?: string}}): Promise<{
		provider: SocialProvider;
		result: {
			idToken: string | null;
			authorizationCode?: string;
			profile?: {givenName?: string | null; familyName?: string | null};
		};
	}>;
}

// Behind the native guard: at module scope it would otherwise run in Node during SSR.
const SocialLogin = isNative() ? registerPlugin<SocialLoginNativePlugin>(PLUGIN_NAME) : null;

// Read inside functions: esbuild inlines them for the client, Node reads its env on SSR.
function googleWebClientId(): string {
	return process.env.GOOGLE_WEB_CLIENT_ID || '';
}

function googleIosClientId(): string {
	return process.env.GOOGLE_IOS_CLIENT_ID || '';
}

// This store build has no Google URL scheme, and GoogleSignIn answers that by crashing the app.
const IOS_WITHOUT_GOOGLE_SCHEME = '2.0.53';

// Null until the shell answers; the browser flow is used until then, it works on every build.
let iosAppVersion: string | null = null;
if (Capacitor.getPlatform() === 'ios') {
	import('@capacitor/app')
		.then(({App}) => App.getInfo())
		.then((info) => {
			iosAppVersion = info.version;
		})
		.catch(() => {});
}

function isNativeConfigured(): boolean {
	if (Capacitor.getPlatform() === 'ios') {
		return !!googleIosClientId() && !!googleWebClientId();
	}
	return !!googleWebClientId();
}

/**
 * Whether to show the button. Web: always (server redirect flow). Native: only on a
 * binary that ships the plugin (an npm plugin, so `isPluginAvailable` is reliable on
 * both platforms) and a bundle built with the Google client IDs. Both providers share
 * one answer: a build shows both buttons or none (App Store 4.8 and the product rule).
 */
export function isSocialLoginAvailable(_provider: SocialProvider): boolean {
	if (!isNative()) return true;
	return Capacitor.isPluginAvailable(PLUGIN_NAME) && isNativeConfigured();
}

export function getSocialLoginFlow(provider: SocialProvider): SocialLoginFlow {
	if (!isNative()) return 'web-redirect';
	if (provider === 'apple' && Capacitor.getPlatform() === 'android') return 'native-browser';
	if (provider === 'google' && Capacitor.getPlatform() === 'ios') {
		return iosAppVersion && iosAppVersion !== IOS_WITHOUT_GOOGLE_SCHEME ? 'native-plugin' : 'native-browser';
	}
	return 'native-plugin';
}

let initPromise: Promise<void> | null = null;

function ensureInitialized(): Promise<void> {
	if (!SocialLogin) return Promise.reject(new Error('SocialLogin plugin is not available'));
	if (!initPromise) {
		const ios = Capacitor.getPlatform() === 'ios';
		initPromise = SocialLogin.initialize({
			google: ios
				? {iOSClientId: googleIosClientId(), mode: 'online'}
				: {webClientId: googleWebClientId(), mode: 'online'},
			// iOS only (Android Apple goes through the browser). clientId is not used by
			// the OS, the plugin only needs it set; the token's audience is the bundle ID.
			// Empty redirectUrl keeps the plugin off the network; proper token exchange
			// makes it return the raw authorization code for our server to exchange.
			apple: ios ? {clientId: 'com.zktimer.app', redirectUrl: '', useProperTokenExchange: true} : undefined,
		}).catch((e) => {
			initPromise = null;
			throw e;
		});
	}
	return initPromise;
}

function randomHex(bytes: number): string {
	const buf = new Uint8Array(bytes);
	crypto.getRandomValues(buf);
	return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Runs the provider's native sign-in and returns the credential for the server.
 * The nonce goes to the provider unhashed (the plugin passes it through as is on both
 * platforms), so the ID token's `nonce` claim equals `credential.nonce`.
 * Only for flow 'native-plugin'.
 */
export async function nativeSocialLogin(provider: SocialProvider): Promise<NativeSocialCredential> {
	if (getSocialLoginFlow(provider) !== 'native-plugin') {
		throw new Error(`No native plugin flow for ${provider} on this platform`);
	}
	await ensureInitialized();

	const nonce = randomHex(32);
	const {result} = await SocialLogin!.login({provider, options: {nonce}});
	if (!result?.idToken) {
		throw new Error(`${provider} sign-in returned no ID token`);
	}

	const apple = provider === 'apple';
	return {
		provider,
		idToken: result.idToken,
		nonce,
		authorizationCode: apple ? result.authorizationCode || null : null,
		// Apple sends the name on the first authorization only; the plugin keeps it on
		// the device and returns it on later sign-ins too.
		firstName: apple ? result.profile?.givenName || null : null,
		lastName: apple ? result.profile?.familyName || null : null,
	};
}

/** True when the user closed the provider sheet: no error message for that. */
export function isSocialLoginCancel(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error ?? '');
	// Android Credential Manager, GoogleSignIn ("canceled") and AuthenticationServices
	// (ASAuthorizationError.canceled = 1001).
	return /cancel/i.test(message) || /error 1001/.test(message);
}

const VERIFIER_KEY = 'zkt_social_native_verifier';

function base64Url(bytes: ArrayBuffer): string {
	let binary = '';
	new Uint8Array(bytes).forEach((b) => {
		binary += String.fromCharCode(b);
	});
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Flow 'native-browser': opens the server redirect flow in the external browser.
 * The server answers with a one-time ticket in a zkttimer:// deep link; another app
 * registering the same scheme could catch that link, so redeeming the ticket also
 * needs this verifier, which never leaves the app until then. Stored in localStorage
 * because the deep link reloads the shell.
 */
export async function openNativeSocialBrowserLogin(provider: SocialProvider): Promise<void> {
	const verifier = randomHex(32);
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
	localStorage.setItem(VERIFIER_KEY, verifier);

	const params = new URLSearchParams({native: '1', challenge: base64Url(digest)});
	openInAppBrowser(`${getApiBase()}${socialStartPath(provider)}?${params.toString()}`);
}

/** Returns the stored verifier once (for the ticket redemption call) and forgets it. */
export function takeNativeSocialVerifier(): string | null {
	const verifier = localStorage.getItem(VERIFIER_KEY);
	localStorage.removeItem(VERIFIER_KEY);
	return verifier;
}
