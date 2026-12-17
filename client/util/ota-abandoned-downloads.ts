import type { CapacitorUpdaterPlugin } from '@capgo/capacitor-updater';

// Capgo before 8.54.4 (upstream fix: Cap-go/capacitor-updater PR #1024) leaves a bundle whose
// download was cut off (app killed or suspended mid-download) in "downloading" forever. The next
// check finds that version on the device, skips the download and calls setNextBundle, which fails
// without a word because the folder has no index.html: the device never moves to that version.
// Seen on an iPhone (TestFlight 2.0.52) on 2026-12-17, stuck for every deploy since 2026-12-15.
// Deleting the row lets the next foreground check download the version again. Remove this once
// every store build ships Capgo >= 8.54.4.
//
// `downloaded` is stamped when the download starts; a real download takes seconds, so a row
// older than this is abandoned, never one in progress.
export const ABANDONED_AFTER_MS = 10 * 60 * 1000;

type Updater = Pick<CapacitorUpdaterPlugin, 'list' | 'delete'>;

export async function clearAbandonedDownloads(updater: Updater, now = Date.now()): Promise<void> {
	const { bundles } = await updater.list();
	for (const bundle of bundles) {
		if (bundle.status !== 'downloading') continue;
		const started = Date.parse(bundle.downloaded);
		if (!Number.isFinite(started) || now - started < ABANDONED_AFTER_MS) continue;
		await updater.delete({ id: bundle.id }).catch(() => {});
	}
}
