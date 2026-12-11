import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LINKED_SERVICES } from '../../../../shared/integration';
import { resourceUri } from '../../../util/storage';
import { createAndStoreOAuthState } from '../../../util/oauth_state';
import { oauthRedirectUri, openOAuthAuthorize } from '../../../util/oauth-native';
import block from '../../../styles/bem';

const b = block('zkt-auth');

interface Props {
	onTrigger?: () => void;
	/** Signup tab says "sign up", not "log in" — same button, different promise. */
	mode?: 'login' | 'signup';
	/** Half width beside ZKT, under the Apple and Google buttons: the label shrinks to the name. */
	compact?: boolean;
}

export default function WcaSection({ onTrigger, mode = 'login', compact = false }: Props) {
	const { t } = useTranslation();
	const [loading, setLoading] = useState(false);

	function handleClick() {
		if (loading) return;
		if (onTrigger) onTrigger();
		setLoading(true);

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
			className={b('btn', { wca: true, compact })}
			onClick={handleClick}
			disabled={loading}
			aria-label={compact && !loading ? label : undefined}
		>
			<img
				src={resourceUri('/images/logos/wca_logo.svg')}
				alt={compact ? '' : 'WCA'}
				className={b('wca-logo-img')}
			/>
			<span>{loading ? t('zkt_auth.connecting') : compact ? 'WCA' : label}</span>
		</button>
	);
}
