import React, {ReactNode, useEffect} from 'react';
import {useLocation} from 'react-router-dom';
import {flushPersist} from '../../../db/persist';
import {isSignInPath} from '../../../util/auth/login';
import {hasAdScript} from './ad_loader';

/** A save that hangs must not keep a visitor from signing in. */
const SAVE_WAIT_MS = 2000;

/**
 * Keeps Google's script and a password field out of one page. Once an ad was asked for, the
 * sign-in pages are loaded anew, whatever led there. The address is already the new one, so its
 * `?redirect=` and the back button work as they do without an ad.
 */
export default function SignInApart({children}: {children: ReactNode}) {
	const {pathname} = useLocation();
	const reload = isSignInPath(pathname) && hasAdScript();

	useEffect(() => {
		if (!reload) return undefined;
		let current = true;
		// The last solve may not be written yet.
		const waited = new Promise((resolve) => setTimeout(resolve, SAVE_WAIT_MS));
		Promise.race([flushPersist(), waited]).then(() => {
			if (current) window.location.reload();
		});
		return () => {
			current = false;
		};
	}, [reload]);

	return reload ? null : <>{children}</>;
}
