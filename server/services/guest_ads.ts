import type {Request} from 'express';
import {getSiteConfig} from '../models/site_config';
import {hasGuestAds} from '../../shared/guest_ads';
import {matchSupportedLanguage} from '../../shared/i18n_language';
import {extractCountry} from '../util/request';
import {logger} from './logger';

/**
 * Countries without the ad. Türkiye by choice. The European Economic Area, the United Kingdom and
 * Switzerland because Google asks for a certified consent window there; their territories have
 * country codes of their own. NONE is an unknown country (extractCountry).
 */
const CLOSED_COUNTRIES = new Set([
	'NONE',
	'TR',
	// European Union
	'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU',
	'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
	'AX', 'GF', 'GP', 'MF', 'MQ', 'RE', 'YT',
	// The rest of the EEA, Switzerland
	'IS', 'LI', 'NO', 'CH',
	// United Kingdom
	'GB', 'GG', 'GI', 'IM', 'JE',
]);

/**
 * Whether the ad may be shown to whoever sent this request: a signed-out visitor on the web, in an
 * open country, while the switch is on. The page's headers (router.tsx) and /api/guest-ads both
 * ask here. Any doubt is a no: a `session` cookie counts as signed in even when it has expired.
 */
export async function guestAdsAllowed(req: Request): Promise<boolean> {
	if ((req as any).isWebView || req.cookies?.session) return false;
	if (CLOSED_COUNTRIES.has(extractCountry(req))) return false;
	if (!hasGuestAds(matchSupportedLanguage(req.cookies?.zkt_language))) return false;

	try {
		const config = await getSiteConfig();
		return config.guest_ads_enabled === true && !config.maintenance_mode;
	} catch (e) {
		logger.warn('Guest ads check failed', {error: (e as Error)?.message || e});
		return false;
	}
}
