let mockDrop: (files: File[]) => void;
jest.mock('react-dropzone', () => ({
	useDropzone: (options: { onDrop: (files: File[]) => void }) => {
		mockDrop = options.onDrop;
		return { getRootProps: () => ({}), getInputProps: () => ({}), isDragActive: false };
	},
}));
// The importer's root loads the whole import screen; only its context is needed here.
jest.mock('../../ImportData', () => ({ ImportDataContext: jest.requireActual('react').createContext(null) }));
jest.mock('../../import_section/ImportSection', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../../../../util/toast', () => ({ toastError: jest.fn() }));

import React from 'react';
import ReactDOM from 'react-dom/server';
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { ImportableData, ImportDataContext } from '../../ImportData';
import { parseTwistyTimerData } from '../../parse_data/twistytimer';

// Loaded by hand because Jest cannot resolve the stylesheet it imports.
function loadProcessData(): React.FC {
	const source = fs.readFileSync(path.join(__dirname, '../ProcessData.tsx'), 'utf8');
	const { outputText } = ts.transpileModule(source, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true },
	});
	const exports: any = {};
	const load = (id: string) => (id.endsWith('.scss') ? {} : require(id.startsWith('.') ? path.join(__dirname, '..', id) : id));
	new Function('require', 'exports', outputText)(load, exports);
	return exports.default;
}
const ProcessData = loadProcessData();

const g = global as any;
const realFileReader = g.FileReader;
beforeAll(() => {
	g.FileReader = class {
		listener: (e: unknown) => void;
		addEventListener(_: string, listener: (e: unknown) => void) {
			this.listener = listener;
		}
		readAsText(file: { text: string }) {
			this.listener({ target: { result: file.text } });
		}
	};
});
afterAll(() => {
	g.FileReader = realFileReader;
});

/** One import window: every drop lands on the last rendered screen, the way React runs it. */
function openWindow() {
	const state: { file: File; imported: ImportableData } = { file: null, imported: null };
	const context: any = {
		importing: false,
		timerImportData: { getImportableData: parseTwistyTimerData, acceptedFileTypes: ['.txt'] },
		setFile: (file: File) => (state.file = file),
		setImportableData: (data: ImportableData) => (state.imported = data),
	};
	return (name: string, scramble: string) => {
		ReactDOM.renderToStaticMarkup(
			<ImportDataContext.Provider value={{ ...context, file: state.file }}>
				<ProcessData />
			</ImportDataContext.Provider>
		);
		mockDrop([{ name, text: `"12.34";"${scramble}";"2026-12-01T10:00:00.000+03:00"` } as unknown as File]);
		return { cube: state.imported.solves[0].scramble_subset, session: state.imported.sessions[0].name };
	};
}

// Says nothing about the cube, so the answer can only come from the file name.
const ANY = "R U R' U'";

it('reads every dropped file by its own name, the first one and the ones after it', () => {
	const drop = openWindow();
	expect(drop('Solves_222_Normal_2026-12-01_10-00.txt', ANY)).toEqual({ cube: '222', session: 'Twisty Timer - 2x2' });
	expect(drop('Solves_555_Big_2026-12-01_10-00.txt', ANY)).toEqual({ cube: '555', session: 'Twisty Timer - 5x5 Big' });
	expect(drop('Solves_333_OH_2026-12-01_10-00.txt', ANY)).toEqual({ cube: '333', session: 'Twisty Timer - 3x3 OH' });
	expect(drop('backup.txt', ANY)).toEqual({ cube: '333', session: 'Twisty Timer - 3x3' });
	expect(drop('backup.txt', "R U R2 F R U2 F U2 R")).toEqual({ cube: '222', session: 'Twisty Timer - 2x2' });
	expect(drop('Solves_444_My_cat_2026-12-01_10-00.txt', ANY)).toEqual({ cube: '444', session: 'Twisty Timer - 4x4 My_cat' });
	expect(drop('Solves_pyra_Normal_2026-12-01_10-00.txt', ANY)).toEqual({ cube: 'pyram', session: 'Twisty Timer - Pyraminx' });
});
