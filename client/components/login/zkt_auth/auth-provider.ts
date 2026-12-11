/** Every outside identity the auth scene can sign in with. */
export type AuthProvider = 'wca' | 'zkt' | 'google' | 'apple';

export const AUTH_PROVIDER_NAME: Record<AuthProvider, string> = {
	wca: 'WCA',
	zkt: 'Zeka Küpü Türkiye',
	google: 'Google',
	apple: 'Apple',
};
