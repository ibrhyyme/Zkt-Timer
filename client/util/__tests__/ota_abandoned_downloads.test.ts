import { ABANDONED_AFTER_MS, clearAbandonedDownloads } from '../ota-abandoned-downloads';

const NOW = Date.parse('2026-12-17T20:00:00Z');

function bundle(id: string, status: string, startedMsAgo: number) {
	return { id, version: `1.0.${id}`, downloaded: new Date(NOW - startedMsAgo).toISOString(), checksum: '', status };
}

function fakeUpdater(bundles: any[], failDelete = false) {
	const deleted: string[] = [];
	return {
		deleted,
		list: async () => ({ bundles }),
		delete: async ({ id }: { id: string }) => {
			if (failDelete) throw new Error('nope');
			deleted.push(id);
		},
	};
}

describe('clearAbandonedDownloads', () => {
	it('deletes a download that started long ago and never finished', async () => {
		const u = fakeUpdater([bundle('stuck', 'downloading', ABANDONED_AFTER_MS + 1)]);
		await clearAbandonedDownloads(u as any, NOW);
		expect(u.deleted).toEqual(['stuck']);
	});

	it('leaves a download that may still be running', async () => {
		const u = fakeUpdater([bundle('live', 'downloading', 5_000)]);
		await clearAbandonedDownloads(u as any, NOW);
		expect(u.deleted).toEqual([]);
	});

	it('never touches finished, pending or failed bundles', async () => {
		const old = ABANDONED_AFTER_MS * 10;
		const u = fakeUpdater([bundle('a', 'success', old), bundle('b', 'pending', old), bundle('c', 'error', old)]);
		await clearAbandonedDownloads(u as any, NOW);
		expect(u.deleted).toEqual([]);
	});

	it('skips a row with an unreadable start time', async () => {
		const u = fakeUpdater([{ id: 'x', version: '1', downloaded: '', checksum: '', status: 'downloading' }]);
		await clearAbandonedDownloads(u as any, NOW);
		expect(u.deleted).toEqual([]);
	});

	it('keeps going when a delete fails', async () => {
		const u = fakeUpdater([bundle('stuck', 'downloading', ABANDONED_AFTER_MS + 1)], true);
		await expect(clearAbandonedDownloads(u as any, NOW)).resolves.toBeUndefined();
	});
});
