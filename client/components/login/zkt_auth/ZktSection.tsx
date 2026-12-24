import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LINKED_SERVICES } from '../../../../shared/integration';
import { resourceUri } from '../../../util/storage';
import { ZKT_BADGE_ON_DARK } from '../../../util/hooks/useZktBadge';
import { createAndStoreOAuthState } from '../../../util/oauth_state';
import { storeLoginRedirect } from '../../../util/auth/login';
import { oauthRedirectUri, openOAuthAuthorize } from '../../../util/oauth-native';
import block from '../../../styles/bem';

const b = block('zkt-auth');

interface Props {
	onTrigger?: () => void;
	/** Signup tab says "sign up", not "log in" — same button, different promise. */
	mode?: 'login' | 'signup';
	/** Where a signed-in member lands. Default: the page's own `?redirect=`. */
	redirectTo?: string;
}

/**
 * "Continue with Zeka Küpü Türkiye" — the federation's own sign-in.
 *
 * Sits above the WCA button on purpose: ZKT is the identity that matters to a
 * Turkish competitor now (it is what their competition results are keyed on),
 * and WCA is the older door.
 */
export default function ZktSection({ onTrigger, mode = 'login', redirectTo }: Props) {
	const { t } = useTranslation();
	const [loading, setLoading] = useState(false);

	function handleClick() {
		if (loading) return;
		if (onTrigger) onTrigger();
		setLoading(true);

		storeLoginRedirect(redirectTo);
		const oauthState = createAndStoreOAuthState();
		const service = LINKED_SERVICES.zkt;
		const params = new URLSearchParams({
			client_id: service.clientId,
			response_type: service.responseType,
			scope: service.scope.join(' '),
			redirect_uri: oauthRedirectUri('/oauth/zkt/login'),
			state: oauthState,
		});

		openOAuthAuthorize(`${service.authEndpoint}?${params.toString()}`);
	}

	const label = t(mode === 'signup' ? 'zkt_auth.signup_with_zkt' : 'zkt_auth.continue_with_zkt');

	return (
		<button
			type="button"
			className={b('btn', { zkt: true })}
			onClick={handleClick}
			disabled={loading}
		>
			{/* The auth scene is dark in every theme, so always the white-lettered badge. */}
			<img
				src={resourceUri(ZKT_BADGE_ON_DARK)}
				alt=""
				className={b('zkt-logo-img')}
			/>
			<span>{loading ? t('zkt_auth.connecting') : label}</span>
		</button>
	);
}
