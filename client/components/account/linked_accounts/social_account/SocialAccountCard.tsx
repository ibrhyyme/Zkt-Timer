import React, {useState} from 'react';
import {Trans, useTranslation} from 'react-i18next';
import {Link} from 'react-router-dom';
import {ArrowRight, Check} from 'phosphor-react';
// Same classes as the ZKT and WCA cards, so all four cards match.
import '../integration_service/IntegrationService.scss';
import block from '../../../../styles/bem';
import Button from '../../../common/button/Button';
import SettingsCard from '../../common/settings_card/SettingsCard';
import {gqlMutateTyped} from '../../../api';
import {LinkSocialAccountDocument, UnlinkSocialAccountDocument} from '../../../../@types/generated/graphql';
import {SocialProvider} from '../../../../../shared/social_auth';
import {getSocialLoginFlow, isSocialLoginCancel, nativeSocialLogin} from '../../../../util/social-login';
import {toastError, toastSuccess} from '../../../../util/toast';
import SocialLogo from '../../../login/social/SocialLogo';
import {useSocialLoginVisible} from '../../../login/social/useSocialLoginVisible';
import {
	SOCIAL_LAST_METHOD_CODE,
	SOCIAL_PROVIDER_NAME,
	socialErrorCodeFromGql,
	socialErrorKey,
	socialStartUrl,
} from '../../../login/social/social-flow';

const b = block('integration');

const RETURN_PATH = '/account/linked-accounts';

interface Props {
	provider: SocialProvider;
	/** The linked identity, or null when this provider is not linked. */
	identity: {email?: string | null} | null;
	onChanged: () => void;
}

/**
 * One Google or Apple row in Linked Accounts. Linking runs the provider's own flow
 * (web: the server redirect in link mode; app: the native plugin). Unlinking is refused
 * by the server when it is the last way in; the card then points to setting a password.
 */
export default function SocialAccountCard({provider, identity, onChanged}: Props) {
	const {t} = useTranslation();
	const visible = useSocialLoginVisible(provider);
	const [linking, setLinking] = useState(false);
	const [needsPassword, setNeedsPassword] = useState(false);
	const name = SOCIAL_PROVIDER_NAME[provider];

	// Apple on Android signs in through the external browser, which has no app session,
	// so linking cannot ride it (v1): link on the web or an iPhone instead.
	const canLink = getSocialLoginFlow(provider) !== 'native-browser';

	// A linked provider stays visible so it can still be removed.
	if (!identity && (!visible || !canLink)) return null;

	async function handleLink() {
		if (linking || identity) return;
		setLinking(true);

		if (getSocialLoginFlow(provider) === 'web-redirect') {
			window.location.href = socialStartUrl(provider, 'link', RETURN_PATH);
			return;
		}

		let credential;
		try {
			credential = await nativeSocialLogin(provider);
		} catch (e) {
			setLinking(false);
			if (!isSocialLoginCancel(e)) toastError(t(socialErrorKey('failed')));
			return;
		}

		try {
			await gqlMutateTyped(LinkSocialAccountDocument, {
				provider: credential.provider,
				idToken: credential.idToken,
				nonce: credential.nonce,
				authorizationCode: credential.authorizationCode,
				firstName: credential.firstName,
				lastName: credential.lastName,
			});
			toastSuccess(t('social_login.linked_success', {provider: name}));
			onChanged();
		} catch (e) {
			toastError(t(socialErrorKey(socialErrorCodeFromGql(e))));
		}
		setLinking(false);
	}

	async function unlink() {
		try {
			await gqlMutateTyped(UnlinkSocialAccountDocument, {provider});
		} catch (e) {
			const code = socialErrorCodeFromGql(e);
			if (code === SOCIAL_LAST_METHOD_CODE) {
				// Closes the dialog; the card says what to do instead.
				setNeedsPassword(true);
				return;
			}
			throw new Error(t(socialErrorKey(code)));
		}
		onChanged();
	}

	// Draws its own card: a hidden provider must not leave an empty one in the grid.
	return (
		<SettingsCard>
			<div className={b()}>
				<div className={b('name')}>
					<SocialLogo provider={provider} className={b('glyph')} />
					<h4>{name}</h4>
				</div>
				<p className={b('description')}>
					{identity?.email
						? t('social_login.linked_as', {email: identity.email})
						: t(`social_login.${provider}_description`)}
				</p>
				<div className={b('actions')}>
					<Button
						fullWidth
						large
						primary
						disabled={!!identity || linking}
						loading={linking}
						text={identity ? t('integration.account_linked') : t('integration.link_account')}
						icon={identity ? <Check /> : <ArrowRight />}
						onClick={handleLink}
					/>
					{identity && !needsPassword && (
						<Button
							fullWidth
							danger
							text={t('integration.disconnect')}
							confirmModalProps={{
								title: t('integration.disconnect_title', {name}),
								description: t('integration.disconnect_confirm'),
								buttonText: t('integration.disconnect_button'),
								hideInput: true,
								triggerAction: unlink,
							}}
						/>
					)}
					{needsPassword && (
						<p className={b('note')}>
							<Trans
								i18nKey="social_login.unlink_needs_password"
								values={{provider: name}}
								components={{pwd: <Link to="/account/personal-info" />}}
							/>
						</p>
					)}
				</div>
			</div>
		</SettingsCard>
	);
}
