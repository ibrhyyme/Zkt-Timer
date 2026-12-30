import { Resolver, Query, Mutation, Arg, Ctx, Authorized, Int } from 'type-graphql';
import { GraphQLContext } from '../@types/interfaces/server.interface';
import {
	Announcement,
	AnnouncementAuthor,
	CreateAnnouncementInput,
	UpdateAnnouncementInput,
	AnnouncementFilterInput,
	UnreadAnnouncementCount
} from '../schemas/Announcement.schema';
import { TranslateAnnouncementResult } from '../schemas/Translation.schema';
import GraphQLError from '../util/graphql_error';
import { ErrorCode } from '../constants/errors';
import { Role } from '../middlewares/auth';
import { sendPushToAll, sendPushToAllLocalized, sendPushToPlatforms } from '../services/push';
import { translateAnnouncement } from '../util/gemini';
import { SUPPORTED_LANGUAGES, matchSupportedLanguage } from '../../shared/i18n_language';
import { changedFields, recordAdminAction } from '../services/admin_audit';
import { FileUpload, GraphQLUpload } from '../util/graphql_upload';
import { releaseAnnouncementMedia, storeAnnouncementMedia } from '../models/announcement_media';
import { MAX_ANNOUNCEMENT_VIDEO_MB, isPlayableVideoUrl } from '../../shared/announcement_media';
import { logger } from '../services/logger';

const ANNOUNCEMENT_CATEGORIES = ['FEATURE', 'BUGFIX', 'IMPORTANT', 'INFO'];
const MAX_ANNOUNCEMENT_TITLE_LENGTH = 200;
const MAX_ANNOUNCEMENT_CONTENT_LENGTH = 5000;

// Shared by create (all fields present) and update (fields optional). A field is
// only validated when provided, so partial updates skip absent fields.
function validateAnnouncementFields(title?: string, content?: string, category?: string, priority?: number) {
	if (title !== undefined) {
		if (!title.trim()) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Title is required');
		}
		if (title.length > MAX_ANNOUNCEMENT_TITLE_LENGTH) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, `Title must be at most ${MAX_ANNOUNCEMENT_TITLE_LENGTH} characters`);
		}
	}
	if (content !== undefined) {
		if (!content.trim()) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Content is required');
		}
		if (content.length > MAX_ANNOUNCEMENT_CONTENT_LENGTH) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, `Content must be at most ${MAX_ANNOUNCEMENT_CONTENT_LENGTH} characters`);
		}
	}
	if (category !== undefined && !ANNOUNCEMENT_CATEGORIES.includes(category)) {
		throw new GraphQLError(ErrorCode.BAD_INPUT, 'Invalid category');
	}
	if (priority !== undefined && (!Number.isInteger(priority) || priority < 0 || priority > 1000)) {
		throw new GraphQLError(ErrorCode.BAD_INPUT, 'Priority must be between 0 and 1000');
	}
}

// '' is a cleared field, undefined one the caller did not send.
function validateAnnouncementMedia(imageUrl?: string, videoUrl?: string) {
	if (imageUrl && !/^https?:\/\//i.test(imageUrl)) {
		throw new GraphQLError(ErrorCode.BAD_INPUT, 'Image must be a web address');
	}
	if (videoUrl && !isPlayableVideoUrl(videoUrl)) {
		throw new GraphQLError(ErrorCode.BAD_INPUT, 'Video must be the https address of an MP4 file');
	}
}

// The user's settings.locale first: the client keeps it equal to the app's language
// (client/i18n/server-locale-sync.ts). The zkt_language cookie alone is not enough,
// because the native app's cookie lives on its local origin and never reaches the API.
async function getLocale(context: GraphQLContext): Promise<string> {
	if (context.user?.id) {
		const settings = await context.prisma.setting.findUnique({
			where: { user_id: context.user.id },
			select: { locale: true },
		});
		const fromSettings = matchSupportedLanguage(settings?.locale);
		if (fromSettings) return fromSettings;
	}
	return matchSupportedLanguage(context.req.cookies?.zkt_language) || 'en';
}

function resolveLocale(announcement: any, lang: string) {
	if (lang === 'tr' || !announcement.translations) return announcement;
	const t = announcement.translations as Record<string, { title?: string; content?: string }>;
	// The admin writes the hand-made languages (en, es, ru, zh); the others read English, not
	// the Turkish original.
	return {
		...announcement,
		title: t[lang]?.title || t.en?.title || announcement.title,
		content: t[lang]?.content || t.en?.content || announcement.content,
	};
}

// The two things readers see of the author; nothing else of the account is read here.
const AUTHOR_INCLUDE = {
	select: { username: true, profile: { select: { pfp_image: { select: { storage_path: true } } } } }
} as const;

function toAuthor(author: any): AnnouncementAuthor | undefined {
	if (!author?.username) return undefined;
	return { username: author.username, avatarPath: author.profile?.pfp_image?.storage_path };
}

@Resolver()
export class AnnouncementResolver {

	// Active announcements not seen by the user (sorted by priority)
	@Query(() => [Announcement])
	async getActiveAnnouncements(@Ctx() context: GraphQLContext): Promise<Announcement[]> {
		if (!context.user) {
			throw new GraphQLError(ErrorCode.UNAUTHENTICATED);
		}

		try {
			const lang = await getLocale(context);

			// Using include to prevent N+1 problem
			const announcements = await context.prisma.announcement.findMany({
				where: {
					isActive: true,
					isDraft: false,
					publishedAt: { not: null }
				},
				include: {
					views: {
						where: { userId: context.user.id }
					},
					author: AUTHOR_INCLUDE,
					_count: {
						select: { views: true }
					}
				},
				orderBy: [
					{ priority: 'desc' },
					{ publishedAt: 'desc' }
				]
			});

			// Filter out announcements already seen by the user
			return announcements
				.filter(a => a.views.length === 0)
				.map(a => {
					const localized = resolveLocale(a, lang);
					return {
						...localized,
						category: a.category as string,
						viewCount: a._count.views,
						author: toAuthor(a.author),
						hasViewed: false
					};
				});
		} catch (error) {
			throw new GraphQLError(ErrorCode.INTERNAL_SERVER_ERROR, 'Failed to fetch announcements');
		}
	}

	// Unread announcement count (for NavBar badge)
	@Query(() => UnreadAnnouncementCount)
	async getUnreadAnnouncementCount(@Ctx() context: GraphQLContext): Promise<UnreadAnnouncementCount> {
		if (!context.user) {
			return { count: 0 };
		}

		try {
			const count = await context.prisma.announcement.count({
				where: {
					isActive: true,
					isDraft: false,
					publishedAt: { not: null },
					views: {
						none: { userId: context.user.id }
					}
				}
			});

			return { count };
		} catch (error) {
			console.error('Failed to get unread count:', error);
			return { count: 0 };
		}
	}

	// Admin - All announcements (with filter) — translations returned as raw strings
	@Authorized([Role.ADMIN])
	@Query(() => [Announcement])
	async getAllAnnouncements(
		@Arg('filter', { nullable: true }) filter: AnnouncementFilterInput,
		@Ctx() context: GraphQLContext
	): Promise<Announcement[]> {
		try {
			const where: any = {};
			if (filter?.category) where.category = filter.category;
			if (filter?.isActive !== undefined) where.isActive = filter.isActive;
			if (filter?.isDraft !== undefined) where.isDraft = filter.isDraft;

			const announcements = await context.prisma.announcement.findMany({
				where,
				include: {
					author: AUTHOR_INCLUDE,
					_count: { select: { views: true } }
				},
				orderBy: [
					{ priority: 'desc' },
					{ createdAt: 'desc' }
				]
			});

			return announcements.map(a => ({
				...a,
				category: a.category as string,
				viewCount: a._count.views,
				author: toAuthor(a.author),
				translations: a.translations ? JSON.stringify(a.translations) : undefined
			}));
		} catch (error) {
			throw new GraphQLError(ErrorCode.INTERNAL_SERVER_ERROR, 'Failed to fetch all announcements');
		}
	}

	// User's announcement viewing history (with pagination)
	@Query(() => [Announcement])
	async getMyAnnouncementHistory(
		@Arg('limit', () => Int, { defaultValue: 20 }) limit: number,
		@Arg('offset', () => Int, { defaultValue: 0 }) offset: number,
		@Ctx() context: GraphQLContext
	): Promise<Announcement[]> {
		if (!context.user) {
			throw new GraphQLError(ErrorCode.UNAUTHENTICATED);
		}

		try {
			const lang = await getLocale(context);

			const viewedAnnouncements = await context.prisma.announcementView.findMany({
				where: { userId: context.user.id },
				include: {
					announcement: {
						include: {
							author: AUTHOR_INCLUDE,
							_count: { select: { views: true } }
						}
					}
				},
				orderBy: { viewedAt: 'desc' },
				take: limit,
				skip: offset
			});

			return viewedAnnouncements.map(v => {
				const localized = resolveLocale(v.announcement, lang);
				return {
					...localized,
					category: v.announcement.category as string,
					viewCount: v.announcement._count.views,
					author: toAuthor(v.announcement.author),
					hasViewed: true
				};
			});
		} catch (error) {
			throw new GraphQLError(ErrorCode.INTERNAL_SERVER_ERROR, 'Failed to fetch announcement history');
		}
	}

	// Admin - Create announcement
	@Authorized([Role.ADMIN])
	@Mutation(() => Announcement)
	async createAnnouncement(
		@Arg('input') input: CreateAnnouncementInput,
		@Ctx() context: GraphQLContext
	): Promise<Announcement> {
		validateAnnouncementFields(input.title, input.content, input.category, input.priority);
		validateAnnouncementMedia(input.imageUrl, input.videoUrl);
		try {
			const announcement = await context.prisma.announcement.create({
				data: {
					authorId: context.user.id,
					title: input.title,
					content: input.content,
					category: input.category as any,
					priority: input.priority,
					imageUrl: input.imageUrl || null,
					videoUrl: input.videoUrl || null,
					isDraft: input.isDraft,
					showInApp: input.showInApp,
					publishedAt: input.isDraft ? null : new Date(),
					targetUrl: input.targetUrl || null,
					translations: input.translations ? JSON.parse(input.translations) : undefined
				},
				include: {
					author: AUTHOR_INCLUDE,
					_count: { select: { views: true } }
				}
			});

			// Send notification (fire-and-forget, does not block announcement creation)
			if (input.sendNotification && !input.isDraft) {
				const body = announcement.content.substring(0, 200);
				const pushData: Record<string, string> = {
					type: 'announcement',
					announcementId: announcement.id,
				};
				if (announcement.targetUrl) {
					pushData.link = announcement.targetUrl;
				}
				const platforms = input.notificationPlatforms && input.notificationPlatforms.length > 0
					? input.notificationPlatforms
					: undefined;
				// Translated: every device gets the push in its owner's language, the same
				// text resolveLocale shows in the app. Untranslated: the original for all.
				const pushPromise = announcement.translations
					? sendPushToAllLocalized({
						platforms,
						locales: SUPPORTED_LANGUAGES,
						fallbackLocale: 'en',
						build: (locale) => {
							const localized = resolveLocale(announcement, locale);
							return { title: localized.title, body: localized.content.substring(0, 200) };
						},
						data: pushData,
					})
					: platforms
						? sendPushToPlatforms(platforms, announcement.title, body, pushData)
						: sendPushToAll(announcement.title, body, pushData);
				// Persist delivery stats once the push finishes (still non-blocking)
				pushPromise
					.then((res) =>
						context.prisma.announcement.update({
							where: { id: announcement.id },
							data: {
								pushSentAt: new Date(),
								pushSuccessCount: res.successCount,
								pushTargetCount: res.totalTokens,
							},
						}),
					)
					.catch((err) => {
						console.error('[Push] Failed to send/record push for announcement:', err);
					});
			}

			await recordAdminAction({
				actorId: context.user.id,
				action: 'announcement_create',
				targetLabel: announcement.title,
				details: { announcement_id: announcement.id, draft: !!input.isDraft, push: !!input.sendNotification && !input.isDraft },
			});

			return {
				...announcement,
				category: announcement.category as string,
				viewCount: 0,
				author: toAuthor(announcement.author),
				targetUrl: announcement.targetUrl || undefined,
				translations: announcement.translations ? JSON.stringify(announcement.translations) : undefined
			};
		} catch (error) {
			throw new GraphQLError(ErrorCode.INTERNAL_SERVER_ERROR, 'Failed to create announcement');
		}
	}

	// Admin - Upload a picture or an MP4 for an announcement; returns its address
	@Authorized([Role.ADMIN])
	@Mutation(() => String)
	async uploadAnnouncementMedia(
		@Arg('file', () => GraphQLUpload) file: Promise<FileUpload>,
		@Arg('video') video: boolean
	): Promise<string> {
		const { createReadStream, filename } = await file;
		try {
			return await storeAnnouncementMedia(filename, createReadStream, video);
		} catch (error) {
			logger.warn('Failed to upload announcement media', { error });
			if (error.message === 'FILE_TOO_LARGE') {
				throw new GraphQLError(ErrorCode.BAD_INPUT, `File is larger than ${MAX_ANNOUNCEMENT_VIDEO_MB} MB`);
			}
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'File could not be read', {
				i18nKey: video ? 'create_announcement.invalid_video' : 'upload.invalid_file',
			});
		}
	}

	// Admin - Translate TR content to 4 languages (EN/ES/RU/ZH) using Gemini
	@Authorized([Role.ADMIN])
	@Mutation(() => TranslateAnnouncementResult)
	async translateAnnouncementContent(
		@Arg('title') title: string,
		@Arg('content') content: string,
	): Promise<TranslateAnnouncementResult> {
		try {
			return await translateAnnouncement({ title, content });
		} catch (err: any) {
			console.error('[Gemini] translate failed:', err?.message || err);
			throw new GraphQLError(ErrorCode.INTERNAL_SERVER_ERROR, err?.message || 'Translation failed');
		}
	}

	// Admin - Update announcement
	@Authorized([Role.ADMIN])
	@Mutation(() => Announcement)
	async updateAnnouncement(
		@Arg('id') id: string,
		@Arg('input') input: UpdateAnnouncementInput,
		@Ctx() context: GraphQLContext
	): Promise<Announcement> {
		validateAnnouncementFields(input.title, input.content, input.category, input.priority);
		validateAnnouncementMedia(input.imageUrl, input.videoUrl);
		try {
			const existing = await context.prisma.announcement.findUnique({ where: { id } });
			if (!existing) {
				throw new GraphQLError(ErrorCode.NOT_FOUND, 'Announcement not found');
			}

			// Update publishedAt when transitioning from draft to published
			const updateData: any = { ...input };
			if (existing.isDraft && input.isDraft === false && !existing.publishedAt) {
				updateData.publishedAt = new Date();
			}

			// Translations JSON string → object
			if (updateData.translations) {
				updateData.translations = JSON.parse(updateData.translations);
			}

			// Empty string → null (field was cleared)
			for (const field of ['targetUrl', 'imageUrl', 'videoUrl']) {
				if (updateData[field] === '') updateData[field] = null;
			}

			const announcement = await context.prisma.announcement.update({
				where: { id },
				data: updateData,
				include: {
					author: AUTHOR_INCLUDE,
					_count: { select: { views: true } }
				}
			});
			for (const field of ['imageUrl', 'videoUrl'] as const) {
				if (existing[field] !== announcement[field]) await releaseAnnouncementMedia(existing[field]);
			}
			// Field names only: the texts can be long and the announcement itself holds them.
			const changed = Object.keys(changedFields(existing, updateData));
			await recordAdminAction({
				actorId: context.user.id,
				action: 'announcement_update',
				targetLabel: announcement.title,
				details: { announcement_id: id, changed: changed.join(', ') || null, published: !!updateData.publishedAt },
			});

			return {
				...announcement,
				category: announcement.category as string,
				viewCount: announcement._count.views,
				author: toAuthor(announcement.author),
				translations: announcement.translations ? JSON.stringify(announcement.translations) : undefined
			};
		} catch (error) {
			if (error instanceof GraphQLError) throw error;
			throw new GraphQLError(ErrorCode.INTERNAL_SERVER_ERROR, 'Failed to update announcement');
		}
	}

	// Mark announcement as viewed
	@Mutation(() => Boolean)
	async markAnnouncementAsViewed(
		@Arg('announcementId') announcementId: string,
		@Ctx() context: GraphQLContext
	): Promise<boolean> {
		if (!context.user) {
			throw new GraphQLError(ErrorCode.UNAUTHENTICATED);
		}

		try {
			await context.prisma.announcementView.upsert({
				where: {
					userId_announcementId: {
						userId: context.user.id,
						announcementId
					}
				},
				create: {
					userId: context.user.id,
					announcementId
				},
				update: {}
			});

			return true;
		} catch (error) {
			console.error('Failed to mark announcement as viewed:', error);
			return false;
		}
	}

	// Admin - Delete announcement
	@Authorized([Role.ADMIN])
	@Mutation(() => Boolean)
	async deleteAnnouncement(
		@Arg('id') id: string,
		@Ctx() context: GraphQLContext
	): Promise<boolean> {
		try {
			const deleted = await context.prisma.announcement.delete({ where: { id } });
			await releaseAnnouncementMedia(deleted.imageUrl);
			await releaseAnnouncementMedia(deleted.videoUrl);
			await recordAdminAction({
				actorId: context.user.id,
				action: 'announcement_delete',
				targetLabel: deleted.title,
				details: { announcement_id: id },
			});
			return true;
		} catch (error) {
			throw new GraphQLError(ErrorCode.INTERNAL_SERVER_ERROR, 'Failed to delete announcement');
		}
	}
}
