import type {Request, Response} from 'express';
import {guestAdsAllowed} from '../services/guest_ads';

/**
 * Whether this visitor may see the ad. Asked on its own and never stored: the page itself is kept
 * on the device for offline use, so an answer written into it could be from another country.
 */
export async function guestAdsHandler(req: Request, res: Response): Promise<void> {
	res.setHeader('Cache-Control', 'no-store');
	res.json({allowed: await guestAdsAllowed(req)});
}
