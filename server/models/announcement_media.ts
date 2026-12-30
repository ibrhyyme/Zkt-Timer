import {Readable} from 'stream';
import {generateRandomCode} from '../../shared/code';
import {MAX_ANNOUNCEMENT_VIDEO_MB} from '../../shared/announcement_media';
import {getPrisma} from '../database';
import {logger} from '../services/logger';
import {deleteObject, uploadObject} from '../services/storage';
import {detectImageType, detectVideoType, getImageBufferFromFileStream} from '../util/image';
import {readStreamToBuffer} from './timer_background';

const FOLDER = 'announcements';
const IMAGE_EXTENSION = {png: 'png', jpeg: 'jpg', gif: 'gif', webp: 'webp'};

/** Full address: the native app reads the page from its own origin, where a bare path is nothing. */
function publicUrl(storagePath: string): string {
	return `${process.env.BASE_URI}/public/uploads/${storagePath}`;
}

/** Stores a picture or an MP4 for an announcement and returns its address. The type is read from the bytes. */
export async function storeAnnouncementMedia(
	filename: string,
	createReadStream: () => Readable,
	video: boolean
): Promise<string> {
	let buffer: Buffer;
	let extension: string;

	if (video) {
		buffer = await readStreamToBuffer(createReadStream, MAX_ANNOUNCEMENT_VIDEO_MB * 1024 * 1024);
		if (detectVideoType(buffer) !== 'mp4') throw new Error('INVALID_VIDEO');
		extension = 'mp4';
	} else {
		// Every member downloads it, so nothing is enlarged to the frame.
		buffer = await getImageBufferFromFileStream(filename, createReadStream, {width: 1600, height: 1600, shrinkOnly: true});
		extension = IMAGE_EXTENSION[detectImageType(buffer)];
	}

	const storagePath = `${FOLDER}/${generateRandomCode(10)}.${extension}`;
	await uploadObject(buffer, storagePath);
	return publicUrl(storagePath);
}

/**
 * Deletes an uploaded file once no announcement shows it any more. The same file can sit in two
 * announcements (one per platform), and a pasted link to another site is not ours to delete.
 * Never throws: the announcement is already saved by then, a file left behind is only logged.
 */
export async function releaseAnnouncementMedia(url: string | null | undefined): Promise<void> {
	const prefix = publicUrl(`${FOLDER}/`);
	if (!url?.startsWith(prefix)) return;
	const name = url.slice(prefix.length);
	if (!/^\w+\.\w+$/.test(name)) return;

	try {
		const users = await getPrisma().announcement.count({where: {OR: [{imageUrl: url}, {videoUrl: url}]}});
		if (users === 0) await deleteObject(`${FOLDER}/${name}`);
	} catch (error) {
		logger.warn('Failed to delete announcement media', {error, url});
	}
}
