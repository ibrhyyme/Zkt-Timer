// First-launch language in the native app (E-4). The bootstrap in i18n.ts runs at module
// scope, so every case loads a fresh copy against stubbed browser globals.

type Env = {
	native: boolean;
	pluginAvailable?: boolean;
	deviceLanguage?: string;
	navigatorLanguage?: string;
	stored?: string | null;
	cookie?: string;
	/** Other cookies, e.g. the SSR router's zkt_lang_switch. */
	cookies?: Record<string, string>;
	/** Other localStorage entries. */
	storage?: Record<string, string>;
	/** window.location.search, e.g. "?lang=tr" (a translation's own address). */
	search?: string;
	beforeDeviceAnswers?: (i18n: any) => Promise<void> | void;
};

const flush = () => new Promise((r) => setImmediate(r));

async function boot(env: Env) {
	const store: Record<string, string> = {};
	if (env.stored) store.zkt_language = env.stored;
	Object.assign(store, env.storage);
	const localStorage = {
		getItem: (k: string) => (k in store ? store[k] : null),
		setItem: (k: string, v: string) => { store[k] = String(v); },
		removeItem: (k: string) => { delete store[k]; },
	};
	const cookieJar: Record<string, string> = {};
	if (env.cookie) cookieJar.zkt_language = env.cookie;
	Object.assign(cookieJar, env.cookies);
	const document = {
		documentElement: { lang: '' },
		get cookie() {
			return Object.entries(cookieJar).map(([k, v]) => `${k}=${v}`).join('; ');
		},
		set cookie(value: string) {
			const [pair] = value.split(';');
			const [k, v] = pair.split('=');
			cookieJar[k.trim()] = v;
		},
	};
	const navigatorLanguage = env.navigatorLanguage || 'en-US';
	const location = { search: env.search || '', hash: '', pathname: '/' };
	Object.assign(globalThis, { window: { localStorage, document, location }, document });
	Object.defineProperty(globalThis, 'navigator', {
		value: { language: navigatorLanguage, languages: [navigatorLanguage] },
		configurable: true,
		writable: true,
	});
	(globalThis as any).localStorage = localStorage;

	const getLanguageCode = jest.fn(async () => {
		await flush();
		return { value: env.deviceLanguage || 'en' };
	});

	let i18n: any;
	jest.isolateModules(() => {
		jest.doMock('@capacitor/core', () => ({
			Capacitor: {
				isNativePlatform: () => env.native,
				isPluginAvailable: (name: string) => name === 'Device' && env.pluginAvailable !== false,
			},
		}));
		jest.doMock('@capacitor/device', () => ({ Device: { getLanguageCode } }));
		i18n = require('../i18n').default;
	});

	if (env.beforeDeviceAnswers) await env.beforeDeviceAnswers(i18n);
	for (let i = 0; i < 5; i++) await flush();

	return { i18n, getLanguageCode, store, cookieJar, document };
}

afterEach(() => {
	delete (globalThis as any).window;
	delete (globalThis as any).document;
	delete (globalThis as any).localStorage;
	jest.resetModules();
});

describe('native first launch language', () => {
	it('follows a Turkish phone even when the WebView reports English (iOS)', async () => {
		const { i18n, getLanguageCode, store, cookieJar, document } = await boot({ native: true, deviceLanguage: 'tr', navigatorLanguage: 'en-US' });
		expect(getLanguageCode).toHaveBeenCalled();
		expect(i18n.language).toBe('tr');
		expect(store.zkt_language).toBe('tr');
		expect(cookieJar.zkt_language).toBe('tr');
		expect(document.documentElement.lang).toBe('tr');
	});

	it('opens German on a German phone', async () => {
		const { i18n } = await boot({ native: true, deviceLanguage: 'de', navigatorLanguage: 'de-DE' });
		expect(i18n.language).toBe('de');
	});

	it('opens English on a phone in a language we do not ship', async () => {
		const { i18n } = await boot({ native: true, deviceLanguage: 'sv', navigatorLanguage: 'sv-SE' });
		expect(i18n.language).toBe('en');
	});

	it('maps a regional Chinese tag to zh', async () => {
		const { i18n } = await boot({ native: true, deviceLanguage: 'zh-Hans', navigatorLanguage: 'zh-CN' });
		expect(i18n.language).toBe('zh');
	});

	it('never overrides a saved choice', async () => {
		const { i18n } = await boot({ native: true, deviceLanguage: 'tr', navigatorLanguage: 'tr-TR', stored: 'en' });
		expect(i18n.language).toBe('en');
		const spanish = await boot({ native: true, deviceLanguage: 'vi', navigatorLanguage: 'vi-VN', stored: 'es' });
		expect(spanish.i18n.language).toBe('es');
	});

	it('keeps the navigator guess when the shell has no Device plugin', async () => {
		const { i18n, getLanguageCode } = await boot({ native: true, pluginAvailable: false, deviceLanguage: 'ru', navigatorLanguage: 'tr-TR' });
		expect(getLanguageCode).not.toHaveBeenCalled();
		expect(i18n.language).toBe('tr');
	});

	it('drops the device answer when the user picked a language meanwhile', async () => {
		const { i18n } = await boot({
			native: true,
			deviceLanguage: 'tr',
			navigatorLanguage: 'en-US',
			beforeDeviceAnswers: (i18n) => i18n.changeLanguage('es'),
		});
		expect(i18n.language).toBe('es');
	});

	it('lets ?lang= win over a saved choice on the web, and keeps it', async () => {
		const { i18n, store } = await boot({ native: false, navigatorLanguage: 'en-US', stored: 'en', cookie: 'en', search: '?lang=tr' });
		expect(i18n.language).toBe('tr');
		expect(store.zkt_language).toBe('tr');
	});

	it('does not ask the device on the web, where the SSR cookie decides', async () => {
		const { i18n, getLanguageCode } = await boot({ native: false, deviceLanguage: 'ru', navigatorLanguage: 'en-US', cookie: 'tr' });
		expect(getLanguageCode).not.toHaveBeenCalled();
		expect(i18n.language).toBe('tr');
	});
});

// One-time move off English for browsers saved as 'en' before their language shipped
// (shared/language_switch.ts).
describe('one-time language switch', () => {
	it('native: moves a saved English to the phone language once, and leaves a card notice', async () => {
		const { i18n, store } = await boot({ native: true, deviceLanguage: 'vi', navigatorLanguage: 'en-US', stored: 'en' });
		expect(i18n.language).toBe('vi');
		expect(store.zkt_language).toBe('vi');
		expect(store.zkt_lang_switch).toBe('vi');
		expect(store.zkt_lang_switch_notice).toBe('vi');
	});

	it('native: never runs a second time', async () => {
		const { i18n } = await boot({ native: true, deviceLanguage: 'vi', stored: 'en', storage: { zkt_lang_switch: '0' } });
		expect(i18n.language).toBe('en');
	});

	it('web: follows the language the SSR router switched to, so hydration matches', async () => {
		const { i18n, store } = await boot({
			native: false,
			navigatorLanguage: 'vi-VN',
			stored: 'en',
			cookie: 'vi',
			cookies: { zkt_lang_switch: 'vi' },
		});
		expect(i18n.language).toBe('vi');
		expect(store.zkt_language).toBe('vi');
		expect(store.zkt_lang_switch).toBe('vi');
		expect(store.zkt_lang_switch_notice).toBe('vi');
	});

	it('web: follows the server when it decided not to switch', async () => {
		const { i18n, store } = await boot({
			native: false,
			navigatorLanguage: 'vi-VN',
			stored: 'en',
			cookie: 'en',
			cookies: { zkt_lang_switch: '0' },
		});
		expect(i18n.language).toBe('en');
		expect(store.zkt_lang_switch).toBe('0');
		expect(store.zkt_lang_switch_notice).toBeUndefined();
	});

	it('web: an old server switch does not undo English picked since', async () => {
		// localStorage was cleared; the cookies remember the switch and the later pick.
		const { i18n } = await boot({ native: false, navigatorLanguage: 'vi-VN', cookie: 'en', cookies: { zkt_lang_switch: 'vi' } });
		expect(i18n.language).toBe('en');
	});

	it('web: leaves a Turkish browser on the English it chose', async () => {
		const { i18n, store, cookieJar } = await boot({ native: false, navigatorLanguage: 'tr-TR', stored: 'en', cookie: 'en' });
		expect(i18n.language).toBe('en');
		expect(store.zkt_lang_switch).toBe('0');
		expect(cookieJar.zkt_lang_switch).toBe('0');
	});
});
