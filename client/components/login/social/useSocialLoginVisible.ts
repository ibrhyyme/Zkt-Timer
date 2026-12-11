import {SocialProvider} from '../../../../shared/social_auth';
import {useSiteConfig} from '../../../util/hooks/useSiteConfig';
import {useMe} from '../../../util/hooks/useMe';
import {isSocialLoginAvailable} from '../../../util/social-login';
import {socialLoginVisible} from './social-flow';

/**
 * Whether one provider's button shows: site switch on (admins always), and the provider
 * can run here (always on the web; in the app only on a build that ships the plugin).
 */
export function useSocialLoginVisible(provider: SocialProvider): boolean {
	const config = useSiteConfig();
	const me = useMe();
	return socialLoginVisible(config?.social_login_enabled, !!me?.admin, isSocialLoginAvailable(provider));
}
