import { folderState } from '../clip/folder';

const denied = Object.assign(new Error('x'), { name: 'SecurityError' });

/** A remembered folder after the browser was restarted: writing is only granted once reading is. */
function folder(o: { read?: boolean; late?: boolean; gone?: boolean } = {}) {
	const granted = { read: !!o.read, readwrite: false };
	const asked: string[] = [];
	return {
		asked,
		queryPermission: async ({ mode }: { mode: 'read' | 'readwrite' }) => (granted[mode] ? 'granted' : 'prompt'),
		requestPermission: async ({ mode }: { mode: 'read' | 'readwrite' }) => {
			asked.push(mode);
			if (mode === 'readwrite' && !granted.read) {
				granted.read = true;
				return 'prompt';
			}
			if (mode === 'readwrite' && o.late) throw denied;
			granted[mode] = true;
			return 'granted';
		},
		keys: () => ({
			next: async () => {
				if (o.gone) throw Object.assign(new Error('x'), { name: 'NotFoundError' });
				return { done: true };
			},
		}),
	};
}

describe('folderState', () => {
	it('gets writing back with one click after a restart', async () => {
		const dir = folder();
		expect(await folderState(dir as any, false)).toBe('permission');
		expect(dir.asked).toEqual([]);
		expect(await folderState(dir as any, true)).toBe('ok');
		expect(await folderState(dir as any, false)).toBe('ok');
	});

	it('stays without permission when the browser refuses to ask again', async () => {
		expect(await folderState(folder({ late: true }) as any, true)).toBe('permission');
	});

	it('knows a folder that is gone', async () => {
		expect(await folderState(folder({ gone: true }) as any, true)).toBe('missing');
	});
});
