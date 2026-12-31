import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

/** Draws the confirmation and returns what it does with a key pressed anywhere on the page. */
function openConfirm(triggerAction: () => Promise<unknown>): (e: unknown) => Promise<void> {
	let onKey: (e: unknown) => Promise<void>;
	const stubs: Record<string, any> = {
		react: { createElement: () => null, useState: (first: unknown) => [first, jest.fn()] },
		'react-i18next': { useTranslation: () => ({ t: (key: string) => key }) },
		'../../../util/hooks/useListener': { useWindowListener: (_event: string, handler: any) => (onKey = handler) },
		'../../../styles/bem': { __esModule: true, default: () => () => '' },
	};
	const source = fs.readFileSync(path.join(__dirname, '../ConfirmModal.tsx'), 'utf8');
	const { outputText } = ts.transpileModule(source, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true },
	});
	const exports: any = {};
	new Function('require', 'exports', outputText)((id: string) => stubs[id] ?? {}, exports);
	exports.default({ buttonText: 'Delete all', hideInput: true, triggerAction });
	return onKey;
}
const enter = (repeat: boolean) => ({ keyCode: 13, repeat, preventDefault: jest.fn() });

it('confirms on Enter', async () => {
	const action = jest.fn(async () => undefined);
	await openConfirm(action)(enter(false));
	expect(action).toHaveBeenCalledTimes(1);
});

it('does not confirm on an Enter held down since before the question came up', async () => {
	const action = jest.fn(async () => undefined);
	await openConfirm(action)(enter(true));
	expect(action).not.toHaveBeenCalled();
});
