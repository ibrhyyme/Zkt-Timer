import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SocialProvider } from '../../../../shared/social_auth';
import { SocialSignInDocument } from '../../../@types/generated/graphql';
import { gqlMutateTyped } from '../../api';
import { getRedirectLink, storeLoginRedirect, takeLoginRedirect } from '../../../util/auth/login';
import { storePendingSignupToken } from '../../../util/auth/pending-signup';
import {
	getSocialLoginFlow,
	isSocialLoginCancel,
	nativeSocialLogin,
	openNativeSocialBrowserLogin,
} from '../../../util/social-login';
import SocialLogo from '../social/SocialLogo';
import {
	SocialErrorCode,
	socialErrorCodeFromGql,
	socialSignupUrl,
	socialStartUrl,
} from '../social/social-flow';
import block from '../../../styles/bem';

const b = block('zkt-auth');

interface Props {
	/** Visible providers, top to bottom. Empty renders nothing. */
	providers: SocialProvider[];
	/** Login tab says "sign in with", signup tab "sign up with" (both allowed by Apple and Google). */
	mode: 'login' | 'signup';
	onTrigger?: () => void;
	onFailure: (code: SocialErrorCode, provider: SocialProvider) => void;
	/** Where a signed-in member lands. Default: the page's own `?redirect=`. */
	redirectTo?: string;
}

/**
 * "Sign in with Apple" / "Sign in with Google" ("Sign up with" on the signup tab): full
 * width, same size, stacked above ZKT and WCA. The tab only changes the words; the
 * provider still decides whether this is a first visit.
 *
 * Web: the server runs the redirect flow and comes back to the redirect path, the
 * completion screen or /login with an error code. App: the native plugin returns an
 * ID token and the `socialSignIn` mutation answers like the WCA one does; the session
 * token in its result is stored by the Apollo fetch layer.
 */
export default function SocialSection({ providers, mode, onTrigger, onFailure, redirectTo }: Props) {
	const { t } = useTranslation();
	const [busy, setBusy] = useState<SocialProvider | null>(null);

	if (providers.length === 0) return null;

	async function handleClick(provider: SocialProvider) {
		if (busy) return;
		if (onTrigger) onTrigger();
		setBusy(provider);
		storeLoginRedirect(redirectTo);

		const flow = getSocialLoginFlow(provider);
		if (flow === 'web-redirect') {
			window.location.href = socialStartUrl(provider, 'login', redirectTo || getRedirectLink());
			return;
		}

		// Apple on Android: the server flow in the external browser, back through a
		// zkttimer:// deep link that the /oauth/social route redeems.
		if (flow === 'native-browser') {
			try {
				await openNativeSocialBrowserLogin(provider);
			} catch (e) {
				onFailure('failed', provider);
			}
			setBusy(null);
			return;
		}

		let credential;
		try {
			credential = await nativeSocialLogin(provider);
		} catch (e) {
			setBusy(null);
			if (!isSocialLoginCancel(e)) onFailure('failed', provider);
			return;
		}

		try {
			const res = await gqlMutateTyped(SocialSignInDocument, {
				provider: credential.provider,
				idToken: credential.idToken,
				nonce: credential.nonce,
				authorizationCode: credential.authorizationCode,
				firstName: credential.firstName,
				lastName: credential.lastName,
			});
			const result = res?.data?.socialSignIn;
			if (result?.success && !result.needsUsername) {
				localStorage.setItem('zkt_has_auth', 'true');
				window.location.href = takeLoginRedirect();
			} else if (result?.needsUsername) {
				// iOS drops the pending cookie on cross-origin calls; the token rides in
				// sessionStorage to the completion screen instead (see pending-signup.ts).
				storePendingSignupToken('social', result.pendingToken);
				window.location.href = socialSignupUrl(provider, result.suggestedUsername, result.isPrivateRelay);
			} else {
				setBusy(null);
				onFailure('failed', provider);
			}
		} catch (e) {
			setBusy(null);
			onFailure(socialErrorCodeFromGql(e), provider);
		}
	}

	return (
		<div className={b('social-section')}>
			{providers.map((provider) => (
				<button
					key={provider}
					type="button"
					className={b('btn', { social: true, [provider]: true })}
					onClick={() => handleClick(provider)}
					disabled={!!busy}
				>
					<SocialLogo provider={provider} size={18} className={b('social-logo')} />
					<span>
						{busy === provider ? t('zkt_auth.connecting') : t(`social_login.${mode === 'signup' ? 'signup' : 'signin'}_with_${provider}`)}
					</span>
				</button>
			))}
		</div>
	);
}
