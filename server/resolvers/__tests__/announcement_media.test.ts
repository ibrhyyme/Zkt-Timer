import 'reflect-metadata';
import {Readable} from 'stream';
import {Jimp, JimpMime} from 'jimp';
import {getMetadataStorage} from 'type-graphql';

// The picture and the video of an announcement: admins only, checked on the server, and a file
// leaves the disk once no announcement shows it.

process.env.BASE_URI = 'https://zkt.test';

let rows: any[];
const disk = new Map<string, Buffer>();
let diskBroken = false;

const prisma: any = {
	announcement: {
		findUnique: async ({where}: any) => rows.find((r) => r.id === where.id) ?? null,
		create: async ({data}: any) => {
			const row = {id: `a${rows.length + 1}`, ...data, _count: {views: 0}};
			rows.push(row);
			return row;
		},
		update: async ({where, data}: any) => {
			const i = rows.findIndex((r) => r.id === where.id);
			rows[i] = {...rows[i], ...data, _count: {views: 0}};
			return rows[i];
		},
		delete: async ({where}: any) => rows.splice(rows.findIndex((r) => r.id === where.id), 1)[0],
		count: async ({where}: any) =>
			rows.filter((r) => where.OR.some((o: any) => Object.entries(o).every(([k, v]) => r[k] === v))).length,
	},
};
jest.mock('../../database', () => ({getPrisma: () => prisma}));
jest.mock('../../services/push', () => ({sendPushToAll: jest.fn(), sendPushToAllLocalized: jest.fn(), sendPushToPlatforms: jest.fn()}));
jest.mock('../../services/admin_audit', () => ({recordAdminAction: jest.fn(), changedFields: () => ({})}));
jest.mock('../../services/logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn()}}));
jest.mock('../../util/gemini', () => ({translateAnnouncement: jest.fn()}));
jest.mock('../../services/storage', () => ({
	uploadObject: async (buffer: Buffer, path: string) => void disk.set(path, buffer),
	deleteObject: async (path: string) => {
		if (diskBroken) throw new Error('EACCES');
		disk.delete(path);
	},
}));

import {AnnouncementResolver} from '../Announcement.resolver';
import {Role} from '../../middlewares/auth';
import {recordAdminAction} from '../../services/admin_audit';
import {logger} from '../../services/logger';

const resolver = new AnnouncementResolver();
const ctx: any = {prisma, user: {id: 'admin'}};
const text = {title: 'Title', content: 'Text', category: 'INFO', priority: 0, isDraft: true, showInApp: true, sendNotification: false};
const PREFIX = 'https://zkt.test/public/uploads/';

const upload = (filename: string, buffer: Buffer, video: boolean) =>
	resolver.uploadAnnouncementMedia(
		Promise.resolve({filename, mimetype: '', encoding: '', createReadStream: () => Readable.from([buffer])} as any),
		video
	);
const mp4 = (size = 64) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(size)]);
const png = (width: number, height: number) => new Jimp({width, height, color: 0xff0000ff}).getBuffer(JimpMime.png);

beforeEach(() => {
	rows = [];
	disk.clear();
	diskBroken = false;
	jest.clearAllMocks();
});

describe('announcement media', () => {
	it.each(['uploadAnnouncementMedia', 'createAnnouncement', 'updateAnnouncement', 'deleteAnnouncement'])(
		'%s is for admins only',
		(fieldName) => {
			const rule = getMetadataStorage().authorizedFields.find((f) => f.target === AnnouncementResolver && f.fieldName === fieldName);
			expect(rule?.roles).toEqual([Role.ADMIN]);
		}
	);

	it('stores an MP4 as it is and answers with its full address', async () => {
		const file = mp4();
		const url = await upload('clip.mp4', file, true);
		expect(url).toMatch(/^https:\/\/zkt\.test\/public\/uploads\/announcements\/\w+\.mp4$/);
		expect(disk.get(url.slice(PREFIX.length))).toEqual(file);
	});

	it('goes by the bytes, not by the name', async () => {
		await expect(upload('clip.mp4', Buffer.from('<html>not a video at all</html>'), true)).rejects.toThrow();
		await expect(upload('photo.png', Buffer.from('<html>not a picture at all</html>'), false)).rejects.toThrow();
		await expect(upload('photo.png', mp4(), false)).rejects.toThrow();
		expect(disk.size).toBe(0);
	});

	it('refuses a video above the limit', async () => {
		await expect(upload('clip.mp4', mp4(40 * 1024 * 1024), true)).rejects.toThrow('40 MB');
	});

	it('shrinks a large picture without cropping it and leaves a small one its size', async () => {
		const sizeOf = async (url: string) => {
			const image = await Jimp.read(disk.get(url.slice(PREFIX.length)));
			return [image.bitmap.width, image.bitmap.height];
		};
		expect(await sizeOf(await upload('a.png', await png(3200, 800), false))).toEqual([1600, 400]);
		expect(await sizeOf(await upload('b.png', await png(300, 500), false))).toEqual([300, 500]);
	});

	it.each(['https://www.youtube.com/watch?v=abc', 'http://example.com/a.mp4', 'javascript:alert(1)//.mp4', '/clip.mp4'])(
		'does not save %s as a video',
		async (videoUrl) => {
			await expect(resolver.createAnnouncement({...text, videoUrl} as any, ctx)).rejects.toThrow('MP4');
			expect(rows).toHaveLength(0);
		}
	);

	it('deletes a file with its last announcement, and never a pasted address', async () => {
		const videoUrl = await upload('clip.mp4', mp4(), true);
		const imageUrl = 'https://example.com/cover.png';
		const first = await resolver.createAnnouncement({...text, videoUrl, imageUrl} as any, ctx);
		const second = await resolver.createAnnouncement({...text, videoUrl} as any, ctx);

		await resolver.deleteAnnouncement(first.id, ctx);
		expect(disk.size).toBe(1);

		const updated = await resolver.updateAnnouncement(second.id, {videoUrl: ''} as any, ctx);
		expect(updated.videoUrl).toBeNull();
		expect(disk.size).toBe(0);
	});

	it('a file that cannot be deleted does not fail a saved change or skip the audit log', async () => {
		const videoUrl = await upload('clip.mp4', mp4(), true);
		const {id} = await resolver.createAnnouncement({...text, videoUrl} as any, ctx);
		diskBroken = true;

		expect((await resolver.updateAnnouncement(id, {videoUrl: ''} as any, ctx)).videoUrl).toBeNull();
		await resolver.updateAnnouncement(id, {videoUrl} as any, ctx);
		await expect(resolver.deleteAnnouncement(id, ctx)).resolves.toBe(true);

		expect(rows).toHaveLength(0);
		expect((recordAdminAction as jest.Mock).mock.calls.map(([entry]) => entry.action)).toEqual([
			'announcement_create',
			'announcement_update',
			'announcement_update',
			'announcement_delete',
		]);
		expect(logger.warn).toHaveBeenCalledTimes(2);
	});
});
