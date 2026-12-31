import {AD_CLIENT} from './ad_units';

const SCRIPT_URL = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${AD_CLIENT}`;

/**
 * The key that lets a script run on this page. Only a page the server sent with the ad's policy
 * has one (server/util/security_headers.ts), so without it there is nothing to load.
 */
export function pageNonce(): string | null {
	return document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce || null;
}

let allowed: Promise<boolean> | null = null;

/** Whether this visitor may see the ad (server/services/guest_ads.ts). Asked once; a failed request again. */
export function askGuestAds(): Promise<boolean> {
	if (!allowed) {
		allowed = fetch('/api/guest-ads', {cache: 'no-store'})
			.then((res) => res.json())
			.then((answer) => answer?.allowed === true)
			.catch(() => {
				allowed = null;
				return false;
			});
	}
	return allowed;
}

let script: Promise<boolean> | null = null;
let scriptInPage = false;

/** Google's script is in this page, or on its way. It stays until the page is loaded again. */
export function hasAdScript(): boolean {
	return scriptInPage;
}

/** False when it could not be loaded, by an ad blocker for one. */
function loadScript(): Promise<boolean> {
	if (!script) {
		script = new Promise((resolve) => {
			const queue: any = ((window as any).adsbygoogle = (window as any).adsbygoogle || []);
			// Never personalised. Has to be there before the script is.
			queue.requestNonPersonalizedAds = 1;

			const tag = document.createElement('script');
			tag.async = true;
			tag.crossOrigin = 'anonymous';
			tag.nonce = pageNonce() || '';
			tag.src = SCRIPT_URL;
			tag.onload = () => resolve(true);
			tag.onerror = () => {
				scriptInPage = false;
				resolve(false);
			};
			document.head.appendChild(tag);
			scriptInPage = true;
		});
	}
	return script;
}

/** Asks for an ad in this element. True once one is in it, false when there is none to show. */
export async function requestAd(element: HTMLElement): Promise<boolean> {
	if (!(await loadScript()) || !element.isConnected) return false;

	return new Promise((resolve) => {
		const observer = new MutationObserver(() => {
			const status = element.getAttribute('data-ad-status');
			if (!status) return;
			observer.disconnect();
			resolve(status === 'filled');
		});
		observer.observe(element, {attributes: true, attributeFilter: ['data-ad-status']});
		try {
			(window as any).adsbygoogle.push({});
		} catch (e) {
			// Google's own code: whatever it runs into, the page goes on without the ad.
			observer.disconnect();
			resolve(false);
		}
	});
}
