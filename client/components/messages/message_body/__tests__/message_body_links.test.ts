import * as fs from 'fs';
import * as path from 'path';
import * as React from 'react';
import * as ts from 'typescript';
import {isNative} from '../../../../util/platform';
import {openInAppBrowser} from '../../../../util/external-link';

const mockPush = jest.fn();
const closeWindow = jest.fn();
jest.mock('react', () => ({...jest.requireActual('react'), useState: (value: any) => [value, () => {}]}));
jest.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));
jest.mock('react-router-dom', () => ({useHistory: () => ({push: mockPush})}));
jest.mock('../../../../util/platform', () => ({isNative: jest.fn()}));
jest.mock('../../../../util/external-link', () => ({openInAppBrowser: jest.fn()}));
jest.mock('../../../../util/api-base', () => ({serverPath: (p: string) => p}));

// Jest here cannot load a stylesheet, so the component is compiled with its own import left out.
function loadMessageBody(): (props: {body: string; trusted: boolean; onOpenPage: () => void}) => React.ReactElement {
	const source = fs.readFileSync(path.join(__dirname, '../MessageBody.tsx'), 'utf8');
	const {outputText} = ts.transpileModule(source, {
		compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true},
	});
	const exports: any = {};
	const load = (id: string) => (id.endsWith('.scss') ? {} : require(id.startsWith('.') ? path.join(__dirname, '..', id) : id));
	new Function('require', 'exports', outputText)(load, exports);
	return exports.default;
}
const MessageBody = loadMessageBody();

type ClickListener = (e: any) => void;

/**
 * The listener the native app puts on the whole document, cut out of layout/App.tsx itself:
 * it sees every click before the message does and may keep it.
 */
function loadAppListener(origin: string): ClickListener {
	const source = fs.readFileSync(path.join(__dirname, '../../../layout/App.tsx'), 'utf8').replace(/\r\n/g, '\n');
	const found = /document\.addEventListener\(\s*'click',\s*(\(e\) => \{[\s\S]*?\n\t+\}),\s*true\s*\);/.exec(source);
	if (!found) throw new Error('The click listener in layout/App.tsx has moved');
	const {outputText} = ts.transpileModule(`return ${found[1]}`, {compilerOptions: {target: ts.ScriptTarget.ES2020}});
	return new Function('window', 'isLocalShell', 'releaseNativeBackButton', 'openInAppBrowser', outputText)(
		{location: {origin}},
		() => true,
		() => {},
		openInAppBrowser
	);
}

function anchors(node: any): any[] {
	if (Array.isArray(node)) return node.flatMap(anchors);
	if (!React.isValidElement(node)) return [];
	const {children} = node.props as any;
	return [...(node.type === 'a' ? [node] : []), ...anchors(children)];
}

/** Taps every link: the app's own listener first, then, unless it kept the click, the message. */
function press(body: string, native: string | null, trusted = true) {
	(isNative as jest.Mock).mockReturnValue(Boolean(native));
	const links = anchors(MessageBody({body, trusted, onOpenPage: closeWindow}));
	links.forEach((a) => {
		let kept = false;
		const anchor = {href: new URL(a.props.href, native ?? 'https://zktimer.app').href, hasAttribute: () => false};
		const event = {
			target: {closest: () => anchor},
			preventDefault() {},
			stopPropagation() {
				kept = true;
			},
		};
		if (native) loadAppListener(native)(event);
		if (!kept) a.props.onClick(event);
	});
	return links.length;
}

const ANDROID = 'https://localhost';
const IOS = 'capacitor://localhost';

beforeEach(() => jest.clearAllMocks());

it.each([ANDROID, IOS])('opens the Pro page inside the native app at %s', (origin) => {
	press('Hepsi zktimer.app/pro sayfasında', origin);
	expect(mockPush).toHaveBeenCalledWith('/pro');
	expect(closeWindow).toHaveBeenCalledTimes(1);
	expect(openInAppBrowser).not.toHaveBeenCalled();
});

it('keeps opening it like any other link on the web', () => {
	press('Hepsi zktimer.app/pro sayfasında', null);
	expect(openInAppBrowser).toHaveBeenCalledWith('https://zktimer.app/pro');
	expect(mockPush).not.toHaveBeenCalled();
});

it.each([ANDROID, IOS])('sends every other address on our own site to the browser at %s', (origin) => {
	press('zktimer.app/redeem?code=ABC https://zktimer.app/oauth/wca?code=1 zktimer.app/pro?x=1', origin);
	expect(mockPush).not.toHaveBeenCalled();
	expect(closeWindow).not.toHaveBeenCalled();
	expect(openInAppBrowser).toHaveBeenCalledTimes(3);
});

it('links nothing in a request that is not accepted yet', () => {
	expect(press('zktimer.app/pro', ANDROID, false)).toBe(0);
});
