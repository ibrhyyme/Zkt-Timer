// iOS 2.0.53 shipped without the Google URL scheme: calling the plugin there crashes the app,
// so Google takes the browser flow on that build and nowhere else.

let platform = 'ios';
const getInfo = jest.fn();
const login = jest.fn();
const initialize = jest.fn();

jest.mock('../../platform', () => ({isNative: () => platform !== 'web'}));
jest.mock('../../api-base', () => ({getApiBase: () => 'https://zktimer.app'}));
jest.mock('../../external-link', () => ({openInAppBrowser: jest.fn()}));
jest.mock('@capacitor/app', () => ({App: {getInfo: () => getInfo()}}));
jest.mock('@capacitor/core', () => ({
	Capacitor: {getPlatform: () => platform, isPluginAvailable: () => true},
	registerPlugin: () => ({initialize, login}),
}));

async function load(onPlatform: string, version?: string) {
	platform = onPlatform;
	getInfo.mockImplementation(() => (version ? Promise.resolve({version}) : new Promise(() => {})));
	jest.resetModules();
	const mod = require('../index');
	await new Promise((resolve) => setImmediate(resolve));
	return mod;
}

describe('getSocialLoginFlow', () => {
	beforeEach(() => jest.clearAllMocks());

	it('sends Google through the browser on iOS 2.0.53 and never calls the plugin', async () => {
		const social = await load('ios', '2.0.53');
		expect(social.getSocialLoginFlow('google')).toBe('native-browser');
		await expect(social.nativeSocialLogin('google')).rejects.toThrow();
		expect(initialize).not.toHaveBeenCalled();
		expect(login).not.toHaveBeenCalled();
	});

	it('sends Google through the browser on iOS until the version is known', async () => {
		expect((await load('ios')).getSocialLoginFlow('google')).toBe('native-browser');
	});

	it.each(['2.0.50', '2.0.52', '2.0.54', '2.0.530'])('keeps the plugin for Google on iOS %s', async (version) => {
		expect((await load('ios', version)).getSocialLoginFlow('google')).toBe('native-plugin');
	});

	it('leaves Apple, Android and web as they were', async () => {
		expect((await load('ios', '2.0.53')).getSocialLoginFlow('apple')).toBe('native-plugin');

		const android = await load('android', '2.0.53');
		expect(android.getSocialLoginFlow('google')).toBe('native-plugin');
		expect(android.getSocialLoginFlow('apple')).toBe('native-browser');

		const web = await load('web');
		expect(web.getSocialLoginFlow('google')).toBe('web-redirect');
		expect(web.getSocialLoginFlow('apple')).toBe('web-redirect');
		expect(getInfo).toHaveBeenCalledTimes(1);
	});
});
