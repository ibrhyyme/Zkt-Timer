import React, {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useParams} from 'react-router-dom';
import {getApiBase} from '../../util/api-base';
import {setSessionToken} from '../../util/auth/session-token';
import {storePendingSignupToken} from '../../util/auth/pending-signup';
import {takeNativeSocialVerifier} from '../../util/social-login';
import {
	SocialErrorCode,
	isSocialProvider,
	normalizeSocialErrorCode,
	socialErrorKey,
	socialSignupUrl,
} from '../login/social/social-flow';
import ZktAuthScene from '../login/zkt_auth/ZktAuthScene';
import {takeLoginRedirect} from '../../util/auth/login';

/**
 * Return leg of Apple sign-in on Android (flow 'native-browser', see
 * client/util/social-login). The server flow ran in the external browser and came back
 * through zkttimer://oauth/social/apple with a one-time ticket, or with an error code.
 * The ticket is worth nothing without the verifier this app kept, so another app that
 * caught the deep link cannot use it. Sign-in only: linking never takes this path.
 */
export default function SocialLoginCallback() {
	const {t} = useTranslation();
	const {provider: rawProvider} = useParams<{provider: string}>();
	const provider = isSocialProvider(rawProvider) ? rawProvider : 'apple';
	const [failure, setFailure] = useState<SocialErrorCode | null>(null);
	// The ticket is single-use: a second run of this effect (an i18next `t` swap, see
	// WcaLoginCallback) would always fail and paint over the real result.
	const startedRef = useRef(false);

	useEffect(() => {
		if (startedRef.current) return;
		startedRef.current = true;

		const params = new URLSearchParams(window.location.search);
		const error = params.get('error');
		if (error) {
			setFailure(normalizeSocialErrorCode(error));
			return;
		}
		const ticket = params.get('ticket');
		const verifier = takeNativeSocialVerifier();
		if (!ticket || !verifier) {
			setFailure('state_mismatch');
			return;
		}

		// Out of the address bar and history before it is used.
		try {
			window.history.replaceState(null, '', `/oauth/social/${provider}`);
		} catch {
			// Non-fatal: the ticket is single-use anyway.
		}

		fetch(`${getApiBase()}/api/auth/social/redeem`, {
			method: 'POST',
			credentials: 'include',
			headers: {'Content-Type': 'application/json', 'X-ZKT-Native': '1'},
			body: JSON.stringify({ticket, verifier}),
		})
			.then(async (res) => {
				const body = await res.json().catch(() => null);
				if (!res.ok) {
					// invalid_ticket: expired, already used or the verifier did not match.
					setFailure(body?.error === 'invalid_ticket' ? 'state_mismatch' : normalizeSocialErrorCode(body?.error));
					return;
				}
				if (body?.success && !body.needsUsername) {
					if (body.sessionToken) await setSessionToken(body.sessionToken);
					localStorage.setItem('zkt_has_auth', 'true');
					window.location.href = takeLoginRedirect();
				} else if (body?.needsUsername) {
					storePendingSignupToken('social', body.pendingToken);
					window.location.href = socialSignupUrl(provider, body.suggestedUsername, body.isPrivateRelay);
				} else {
					setFailure('failed');
				}
			})
			.catch(() => setFailure('failed'));
	}, []);

	if (failure) {
		return <ZktAuthScene initialMode="auth-failure" failureData={{detail: t(socialErrorKey(failure)), provider}} />;
	}

	return (
		<ZktAuthScene
			initialMode="legacy"
			legacyChild={
				<div className="flex flex-col items-center justify-center gap-4 py-8">
					<span className="zt-zkt-auth__btn-spinner" />
					<p className="text-sm text-text/70">{t('zkt_auth.connecting')}</p>
				</div>
			}
		/>
	);
}
