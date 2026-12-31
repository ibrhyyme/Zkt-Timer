import type {Response} from 'express';
import helmet from 'helmet';

type CspDirectives = Record<string, string[]>;

/** The Content-Security-Policy of every response that shows no ad. */
export const CSP_DIRECTIVES: CspDirectives = {
	defaultSrc: ["'self'"],
	scriptSrc: [
		"'self'",
		"'unsafe-inline'", // SSR window.__STORE__ + Apollo inline scripts
		"'unsafe-eval'",   // Apollo Client dev tools, esbuild dynamic
		"https://challenges.cloudflare.com",
		"https://static.cloudflareinsights.com", // Cloudflare Web Analytics (auto-injected)
		// No Google Ads / Analytics hosts: the AW-354788011 tag inherited from the
		// CubeDesk fork sent every visit to CubeDesk's Google Ads account and was
		// removed. Our own ad for signed-out visitors has a policy of its own below.
		"https://www.youtube.com",                // Room music player: IFrame API loader and its www-widgetapi.js
	],
	// Inline event handlers (onclick, onload) — present in legacy code patterns.
	// Long-term: refactor to addEventListener. For now, allow via 'unsafe-inline'.
	scriptSrcAttr: ["'unsafe-inline'"],
	styleSrc: ["'self'", "'unsafe-inline'"],
	fontSrc: ["'self'", "data:"], // every font is self-hosted (styles/fonts*.scss)
	imgSrc: ["'self'", "data:", "blob:", "https:"],
	connectSrc: [
		"'self'",
		"https://www.worldcubeassociation.org",
		"https://api.revenuecat.com",
		"https://static.cloudflareinsights.com", // Cloudflare Insights beacon
		"https://firebaseinstallations.googleapis.com", // FCM web push - installation token
		"https://fcmregistrations.googleapis.com",      // FCM web push - registration
		"https://fcm.googleapis.com",                   // FCM legacy endpoint
		// GIF search (KLIPY). Their terms require the call to come from the user's
		// own device, so it cannot go through our server like /api/yt-thumb does.
		// The media itself loads under imgSrc's https:.
		"https://api.klipy.com",
		"wss:",
		"ws:",
	],
	frameSrc: [
		"'self'",
		"https://challenges.cloudflare.com",
		"https://www.openstreetmap.org",          // ZKT competition venue map embed
		"https://www.youtube-nocookie.com",       // Room music player: the YT.Player iframe itself
	],
	// https: for a video an admin links into an announcement, the way imgSrc lets a linked picture in.
	mediaSrc: ["'self'", "blob:", "https:"],
	objectSrc: ["'none'"],
	workerSrc: ["'self'", "blob:"],
	upgradeInsecureRequests: [],
};

/**
 * The policy of a page that may show the ad (services/guest_ads.ts). Google supports AdSense only
 * under a nonce, not under a list of hosts, because the hosts change:
 * https://support.google.com/adsense/answer/16283098
 *
 * With a nonce the browser ignores 'unsafe-inline', so every script tag of the page must carry it
 * (html_template.ts); one left out does not run. 'strict-dynamic' lets those scripts load others.
 */
export function adPageCspDirectives(nonce: string): CspDirectives {
	return {
		...CSP_DIRECTIVES,
		scriptSrc: [`'nonce-${nonce}'`, "'unsafe-inline'", "'unsafe-eval'", "'strict-dynamic'", 'https:', 'http:'],
		connectSrc: ["'self'", 'https:', 'wss:', 'ws:'],
		frameSrc: ["'self'", 'https:'],
		baseUri: ["'none'"],
	};
}

/** Replaces the headers the global middleware has already set on this response. */
export function setAdPageHeaders(res: Response, nonce: string): void {
	helmet.contentSecurityPolicy({directives: adPageCspDirectives(nonce)})(res.req, res, (err?: unknown) => {
		if (err) throw err;
	});
	// Google learns which site the ad is on, never the page address, from this header.
	res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
	// The nonce belongs to this visitor's copy, so no shared cache may keep the page.
	res.setHeader('Cache-Control', 'private, max-age=60');
}
