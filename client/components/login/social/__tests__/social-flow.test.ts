import {
	normalizeSocialErrorCode,
	readSocialErrorParams,
	readSocialSignupParams,
	socialErrorCodeFromGql,
	socialErrorKey,
	socialLoginVisible,
	socialSignupUrl,
	socialStartUrl,
} from '../social-flow';

describe('socialLoginVisible', () => {
	it('shows for everyone when the switch is on and the provider can run', () => {
		expect(socialLoginVisible(true, false, true)).toBe(true);
	});

	it('shows only to admins while the switch is off', () => {
		expect(socialLoginVisible(false, false, true)).toBe(false);
		expect(socialLoginVisible(false, true, true)).toBe(true);
	});

	it('shows from the first frame, before the config has arrived', () => {
		expect(socialLoginVisible(undefined, false, true)).toBe(true);
		expect(socialLoginVisible(null, false, true)).toBe(true);
	});

	it('never shows where the provider cannot run (old native build)', () => {
		expect(socialLoginVisible(true, true, false)).toBe(false);
	});
});

describe('URLs', () => {
	it('starts the web flow with the redirect path and mode', () => {
		expect(socialStartUrl('google', 'login', '/stats?x=1')).toBe(
			'/api/auth/google/start?redirect=%2Fstats%3Fx%3D1&mode=login'
		);
		expect(socialStartUrl('apple', 'link', '/account/linked-accounts')).toBe(
			'/api/auth/apple/start?redirect=%2Faccount%2Flinked-accounts&mode=link'
		);
	});

	it('keeps name and email out of the completion screen address', () => {
		expect(socialSignupUrl('apple', 'ayse_k', true)).toBe('/social-signup?provider=apple&username=ayse_k&relay=1');
		expect(socialSignupUrl('google', null, false)).toBe('/social-signup?provider=google');
	});

	it('reads the completion screen parameters back', () => {
		expect(readSocialSignupParams('?provider=apple&username=ayse_k&relay=1')).toEqual({
			provider: 'apple',
			username: 'ayse_k',
			isPrivateRelay: true,
		});
		expect(readSocialSignupParams('?provider=google')).toEqual({
			provider: 'google',
			username: '',
			isPrivateRelay: false,
		});
		expect(readSocialSignupParams('?provider=facebook&username=x')).toBeNull();
		expect(readSocialSignupParams('')).toBeNull();
	});
});

describe('error codes', () => {
	it('reads the web callback error and its provider', () => {
		expect(readSocialErrorParams('?social_error=access_denied&provider=google')).toEqual({
			code: 'access_denied',
			provider: 'google',
		});
		expect(readSocialErrorParams('?redirect=%2Ftimer')).toBeNull();
	});

	it('lower-cases server codes and sends unknown ones to failed', () => {
		expect(normalizeSocialErrorCode('IDENTITY_LINKED_ELSEWHERE')).toBe('identity_linked_elsewhere');
		expect(normalizeSocialErrorCode('something_new')).toBe('failed');
		expect(readSocialErrorParams('?social_error=<script>&provider=evil')).toEqual({code: 'failed', provider: null});
	});

	it('takes the code from a GraphQL error', () => {
		const gql = (extensions: any) => ({graphQLErrors: [{message: 'x', extensions}]});
		expect(socialErrorCodeFromGql(gql({socialCode: 'LAST_SIGN_IN_METHOD'}))).toBe('last_sign_in_method');
		expect(socialErrorCodeFromGql(gql({code: 'RATE_LIMITED'}))).toBe('rate_limited');
		expect(socialErrorCodeFromGql(gql({i18nKey: 'social_login.session_expired'}))).toBe('session_expired');
		expect(socialErrorCodeFromGql(new Error('Network error'))).toBe('failed');
	});

	it('maps every code to a key that exists in all five languages', () => {
		const langs = ['tr', 'en', 'es', 'ru', 'zh'];
		const codes = [
			'access_denied',
			'state_mismatch',
			'not_logged_in',
			'failed',
			'session_expired',
			'rate_limited',
			'social_login_disabled',
			'provider_not_configured',
			'invalid_token',
			'identity_linked_elsewhere',
			'provider_already_linked',
			'email_already_registered',
			'email_missing',
			'apple_exchange_failed',
			'last_sign_in_method',
			'email_not_verified',
		] as const;
		for (const lang of langs) {
			// eslint-disable-next-line @typescript-eslint/no-var-requires
			const tr = require(`../../../../i18n/locales/${lang}/translation.json`);
			for (const code of codes) {
				const value = socialErrorKey(code)
					.split('.')
					.reduce((o: any, k) => (o ? o[k] : undefined), tr);
				expect(typeof value === 'string' && value.length > 0).toBe(true);
			}
		}
	});
});
