import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LINKED_SERVICES } from '../../../../shared/integration';
import { resourceUri } from '../../../util/storage';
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

export default function WcaSection({ onTrigger, mode = 'login', redirectTo }: Props) {
	const { t } = useTranslation();
	const [loading, setLoading] = useState(false);

	function handleClick() {
		if (loading) return;
		if (onTrigger) onTrigger();
		setLoading(true);

		storeLoginRedirect(redirectTo);
		const oauthState = createAndStoreOAuthState();
		const service = LINKED_SERVICES.wca;
		const params = new URLSearchParams({
			client_id: service.clientId,
			response_type: service.responseType,
			scope: service.scope.join(' '),
			redirect_uri: oauthRedirectUri('/oauth/wca/login'),
			state: oauthState,
		});

		openOAuthAuthorize(`${service.authEndpoint}?${params.toString()}`);
	}

	const label = t(mode === 'signup' ? 'zkt_auth.signup_with_wca' : 'zkt_auth.continue_with_wca');

	return (
		<button
			type="button"
			className={b('btn', { wca: true })}
			onClick={handleClick}
			disabled={loading}
		>
			<img
				src={resourceUri('/images/logos/wca_logo.svg')}
				alt=""
				className={b('wca-logo-img')}
			/>
			<span>{loading ? t('zkt_auth.connecting') : label}</span>
		</button>
	);
}
