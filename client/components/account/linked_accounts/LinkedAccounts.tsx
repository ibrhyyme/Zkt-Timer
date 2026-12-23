import React, {useEffect} from 'react';
import {useTranslation} from 'react-i18next';
import {useQuery} from '@apollo/client';
import './LinkedAccounts.scss';
import block from '../../../styles/bem';
import IntegrationService from './integration_service/IntegrationService';
import SettingsCard from '../common/settings_card/SettingsCard';
import Loading from '../../common/loading/Loading';
import SocialAccountCard from './social_account/SocialAccountCard';
import {MySocialIdentitiesDocument} from '../../../@types/generated/graphql';
import {SOCIAL_ERROR_PARAM, SOCIAL_LINKED_PARAM, SocialProvider} from '../../../../shared/social_auth';
import {
	SOCIAL_PROVIDER_NAME,
	isSocialProvider,
	readSocialErrorParams,
	socialErrorKey,
} from '../../login/social/social-flow';
import {toastError, toastSuccess} from '../../../util/toast';

const b = block('account-linked-accounts');

// Apple first, as on the sign-in screen.
const SOCIAL_ORDER: SocialProvider[] = ['apple', 'google'];

export default function LinkedAccounts() {
	const {t} = useTranslation();
	// Cached like the ZKT and WCA cards: asking the server first drew Google as not linked and
	// added Apple a moment later on every visit.
	const {data, loading, refetch} = useQuery(MySocialIdentitiesDocument, {fetchPolicy: 'cache-and-network'});
	const unknown = loading && !data;
	const identities = data?.mySocialIdentities ?? [];

	// The web link flow comes back here with ?social_linked=<provider> or
	// ?social_error=<code>&provider=<p>. Said once, then dropped from the address.
	useEffect(() => {
		const params = new URLSearchParams(window.location.search);
		const linked = params.get(SOCIAL_LINKED_PARAM);
		const failure = readSocialErrorParams(window.location.search);
		if (!failure && !linked) return;
		if (failure) {
			toastError(t(socialErrorKey(failure.code)));
		} else if (isSocialProvider(linked)) {
			toastSuccess(t('social_login.linked_success', {provider: SOCIAL_PROVIDER_NAME[linked]}));
		}
		params.delete(SOCIAL_LINKED_PARAM);
		params.delete(SOCIAL_ERROR_PARAM);
		params.delete('provider');
		const rest = params.toString();
		window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// Hidden rather than unmounted on the first visit, so the ZKT and WCA cards load meanwhile
	// and all four appear together.
	return (
		<>
			{unknown && <Loading />}
			<div className={b()} style={unknown ? {display: 'none'} : undefined}>
				{/* ZKT first: it is the federation that runs the competitions these
				    accounts are for, and the identity ZKT Timer matches them on. */}
				<SettingsCard>
					<IntegrationService integrationType="zkt" />
				</SettingsCard>
				<SettingsCard>
					<IntegrationService integrationType="wca" />
				</SettingsCard>
				{SOCIAL_ORDER.map((provider) => (
					<SocialAccountCard
						key={provider}
						provider={provider}
						identity={identities.find((i) => i?.provider === provider) ?? null}
						onChanged={() => refetch()}
					/>
				))}
			</div>
		</>
	);
}
