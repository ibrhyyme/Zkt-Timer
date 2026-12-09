import * as fs from 'fs';
import * as path from 'path';
import { applySafeAreaInsets } from '../ios-safe-area';

function fakeStyle() {
	const props: Record<string, string> = {};
	return { props, setProperty: (name: string, value: string) => { props[name] = value; } };
}

describe('applySafeAreaInsets', () => {
	it('writes UIKit insets to the --safe-area-inset-* variables', () => {
		const style = fakeStyle();
		applySafeAreaInsets(style, { top: 59, right: 0, bottom: 34, left: 0 });
		expect(style.props).toEqual({
			'--safe-area-inset-top': '59px',
			'--safe-area-inset-right': '0px',
			'--safe-area-inset-bottom': '34px',
			'--safe-area-inset-left': '0px',
		});
	});

	it('rounds fractional points', () => {
		const style = fakeStyle();
		applySafeAreaInsets(style, { top: 47.33, right: 0, bottom: 20.5, left: 0 });
		expect(style.props['--safe-area-inset-top']).toBe('47px');
		expect(style.props['--safe-area-inset-bottom']).toBe('21px');
	});

	it('writes nothing for a malformed answer, so env() stays in charge', () => {
		const style = fakeStyle();
		applySafeAreaInsets(style, { top: 59, bottom: 34 } as any);
		applySafeAreaInsets(style, null as any);
		expect(style.props).toEqual({});
	});
});

describe('stylesheets read safe areas through the variables', () => {
	// iOS fills --safe-area-inset-* from UIKit because WebKit can leave env() at 0;
	// a raw env() would bypass that and slide under the status bar again.
	const clientRoot = path.join(__dirname, '..', '..');
	const allowed = path.join(clientRoot, 'styles', 'config.scss');

	function walk(dir: string, out: string[] = []): string[] {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (entry.name !== '__tests__' && entry.name !== 'node_modules') walk(full, out);
			} else if (/\.(scss|css|tsx)$/.test(entry.name)) {
				out.push(full);
			}
		}
		return out;
	}

	it('has no env(safe-area-inset-*) outside styles/config.scss', () => {
		const offenders = walk(clientRoot).filter(
			(file) => file !== allowed && /env\(safe-area-inset-/.test(fs.readFileSync(file, 'utf8'))
		);
		expect(offenders.map((f) => path.relative(clientRoot, f))).toEqual([]);
	});
});
