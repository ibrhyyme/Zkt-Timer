import {useEffect} from 'react';
import {useHistory, useLocation} from 'react-router-dom';
import {redeemPath} from '../../../shared/promo_code';
import {promoCodeFromSearch, readPendingPromo, savePendingPromo} from '../pending_promo';
import {isTimerPath} from '../timer_path';

/**
 * Keeps a scanned promo code through sign-in: /redeem saves it on the device, and the
 * first /timer of the signed-in member (where every sign-in path ends) leads back to it.
 */
export function useRedeemReturn(userId: string | null | undefined, appLoaded: boolean): void {
	const history = useHistory();
	const {pathname, search} = useLocation();

	// Before the app has loaded: an expired session is sent to /login without the code.
	useEffect(() => {
		if (userId || pathname !== '/redeem') return;
		const code = promoCodeFromSearch(search);
		if (code) savePendingPromo(code);
	}, [userId, pathname, search]);

	useEffect(() => {
		if (!userId || !appLoaded || !isTimerPath(pathname)) return;
		const code = readPendingPromo();
		if (code) history.replace(redeemPath(code));
	}, [userId, appLoaded, pathname]);
}
