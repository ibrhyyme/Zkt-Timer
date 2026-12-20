// updateThemeColors after the <head> script restored the colours from the snapshot: the
// base colour already matches, but the derived "--theme-*-opposite" pair must still be
// written, or a light primary keeps white labels on its buttons (support ticket, 2026-12-18).

const settings: Record<string, string> = {};

jest.mock('../../../db/settings/query', () => ({
	getSetting: (key: string) => settings[key],
}));
jest.mock('../../store', () => ({
	getStore: () => ({getState: () => ({account: {me: {id: 'u1'}}})}),
}));

function fakeHtml(inline: Record<string, string>) {
	const props = new Map(Object.entries(inline));
	const classes = new Set<string>();
	let writes = 0;
	return {
		style: {
			getPropertyValue: (k: string) => props.get(k) || '',
			setProperty: (k: string, v: string) => {
				writes++;
				props.set(k, v);
			},
			removeProperty: (k: string) => props.delete(k),
		},
		classList: {add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c)},
		props,
		writes: () => writes,
	};
}

describe('updateThemeColors', () => {
	const white = '255, 255, 255';
	let html: ReturnType<typeof fakeHtml>;

	beforeEach(() => {
		Object.assign(settings, {
			primary_color: white,
			secondary_color: '65, 176, 88',
			background_color: '18, 20, 28',
			module_color: '12, 13, 23',
			text_color: white,
			button_color: '30, 36, 44',
		});
		// What the <head> script leaves: base colours only, no derived pair.
		html = fakeHtml({'--primary-color': white, '--background-color': '18, 20, 28'});
		(global as any).document = {getElementsByTagName: () => [html]};
		(global as any).window = {location: {pathname: '/sessions'}};
		(global as any).localStorage = {setItem: () => undefined};
	});

	afterEach(() => {
		delete (global as any).document;
		delete (global as any).window;
		delete (global as any).localStorage;
	});

	it('writes dark labels for a white primary restored by the head script', () => {
		const {updateThemeColors} = require('../themes');
		updateThemeColors();
		expect(html.props.get('--theme-primary-opposite')).toBe('0, 0, 0');
	});

	it('rewrites nothing on a second run with the same colours', () => {
		const {updateThemeColors} = require('../themes');
		updateThemeColors();
		const after = html.writes();
		updateThemeColors();
		expect(html.writes()).toBe(after);
	});
});
