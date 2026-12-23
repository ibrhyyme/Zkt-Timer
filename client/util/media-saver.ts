import {Capacitor, registerPlugin} from '@capacitor/core';
import {isNative} from './platform';
import {saveFile, shareImage, canShareImage, blobToBase64, ShareResult} from './save-file';

/**
 * Keeps a video in the phone's gallery.
 *
 * Native: the MediaSaver plugin (Android MediaStore, iOS add-only photo library). A binary
 * built before the plugin existed rejects the call, and Android 7-9 reports it unavailable;
 * both hand the file to the share sheet, whose "Save video" target does the same job.
 * Browser: iOS Safari's download lands in Files, not Photos, so an iPhone's browser uses the
 * share sheet as well. Android's browser and a computer download; on Android the download
 * shows in the gallery.
 */
interface MediaSaverNativePlugin {
	isAvailable(): Promise<{available: boolean}>;
	saveVideo(options: {path: string; name: string}): Promise<{saved: boolean}>;
}

// Behind the native guard: at module scope this would run inside Node on every SSR boot.
const MediaSaver = isNative() ? registerPlugin<MediaSaverNativePlugin>('MediaSaver') : null;

// Capacitor's iOS bridge can leave a call to an unknown plugin unsettled.
const PROBE_TIMEOUT_MS = 1500;

async function pluginAvailable(): Promise<boolean> {
	if (!MediaSaver) return false;
	if (Capacitor.getPlatform() === 'android' && !Capacitor.isPluginAvailable('MediaSaver')) return false;
	try {
		const r = await Promise.race([
			MediaSaver.isAvailable(),
			new Promise<null>((resolve) => setTimeout(() => resolve(null), PROBE_TIMEOUT_MS)),
		]);
		return r?.available === true;
	} catch {
		return false;
	}
}

export type SaveVideoResult = 'saved' | ShareResult | 'denied';

export async function saveVideoToGallery(blob: Blob, fileName: string): Promise<SaveVideoResult> {
	if (!isNative()) {
		if (canShareImage() && !/Android/i.test(navigator.userAgent || '')) return shareImage(blob, fileName);
		await saveFile(blob, fileName, blob.type || 'video/mp4');
		return 'downloaded';
	}

	if (!(await pluginAvailable())) return shareImage(blob, fileName);

	try {
		const {Filesystem, Directory} = await import('@capacitor/filesystem');
		const written = await Filesystem.writeFile({
			path: fileName,
			data: await blobToBase64(blob),
			directory: Directory.Cache,
		});
		try {
			await MediaSaver!.saveVideo({path: written.uri, name: fileName});
		} finally {
			Filesystem.deleteFile({path: fileName, directory: Directory.Cache}).catch(() => {});
		}
		return 'saved';
	} catch (e) {
		if ((e as any)?.code === 'denied') return 'denied';
		console.warn('[MediaSaver] save failed:', e);
		return 'failed';
	}
}
