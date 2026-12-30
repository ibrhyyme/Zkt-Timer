import 'reflect-metadata';
import {graphql, GraphQLObjectType, GraphQLSchema} from 'graphql';
import {buildSchema} from 'type-graphql';

// The author line of an announcement: the admin who created it, as a name and a picture. Nothing
// else of that account may come out, and apps that never heard of authors must keep working.

let rows: any[];

const admin = {
	id: 'admin-id',
	username: 'ibrhyyme',
	email: 'secret@example.test',
	join_ip: '10.0.0.1',
	profile: {bio: 'x', pfp_image: {id: 'i', user_id: 'admin-id', storage_path: 'pfp/a.png'}},
};
const row = (id: string, author: any) => ({
	id,
	title: 'Title',
	content: 'Text',
	category: 'INFO',
	priority: 0,
	imageUrl: null,
	videoUrl: null,
	targetUrl: null,
	translations: null,
	isDraft: false,
	isActive: true,
	showInApp: true,
	createdAt: new Date(0),
	publishedAt: new Date(0),
	authorId: author?.id ?? null,
	author,
	views: [],
	_count: {views: 0},
});

// Answers with the whole account on purpose: what comes out must be the resolver's doing.
const prisma: any = {
	setting: {findUnique: async () => ({locale: 'en'})},
	announcement: {
		findMany: jest.fn(async () => rows),
		create: jest.fn(async ({data}: any) => ({...row('new', data.authorId === admin.id ? admin : null), ...data})),
	},
	announcementView: {findMany: jest.fn(async () => rows.map((announcement) => ({announcement})))},
};
jest.mock('../../database', () => ({getPrisma: () => prisma}));
jest.mock('../../services/push', () => ({sendPushToAll: jest.fn(), sendPushToAllLocalized: jest.fn(), sendPushToPlatforms: jest.fn()}));
jest.mock('../../services/admin_audit', () => ({recordAdminAction: jest.fn(), changedFields: () => ({})}));
jest.mock('../../services/logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn()}}));
jest.mock('../../util/gemini', () => ({translateAnnouncement: jest.fn()}));
jest.mock('../../services/storage', () => ({uploadObject: jest.fn(), deleteObject: jest.fn()}));

import {AnnouncementResolver} from '../Announcement.resolver';

let schema: GraphQLSchema;
const run = (source: string, variableValues?: any) =>
	graphql({schema, source, variableValues, contextValue: {prisma, user: {id: admin.id, admin: true}, req: {}}});

const LISTS = ['getActiveAnnouncements', 'getAllAnnouncements', 'getMyAnnouncementHistory'];
const AUTHOR = {username: 'ibrhyyme', avatarPath: 'pfp/a.png'};

beforeAll(async () => {
	schema = await buildSchema({resolvers: [AnnouncementResolver], authChecker: () => true, nullableByDefault: true, validate: false});
});

beforeEach(() => {
	rows = [row('a', admin), row('b', null)];
	jest.clearAllMocks();
});

describe('announcement author', () => {
	it.each(LISTS)('%s gives the name and the picture, and null without an author', async (list) => {
		const {data, errors} = await run(`{${list} {id author {username avatarPath}}}`);
		expect(errors).toBeUndefined();
		expect(data[list]).toEqual([
			{id: 'a', author: AUTHOR},
			{id: 'b', author: null},
		]);
	});

	it('an account without a picture keeps its line, one without a username has none', async () => {
		rows = [row('a', {...admin, profile: null}), row('b', {...admin, username: null})];
		const {data, errors} = await run('{getActiveAnnouncements {author {username avatarPath}}}');
		expect(errors).toBeUndefined();
		expect(data.getActiveAnnouncements).toEqual([{author: {username: 'ibrhyyme', avatarPath: null}}, {author: null}]);
	});

	it('opens nothing else of the account', async () => {
		expect(Object.keys((schema.getType('AnnouncementAuthor') as GraphQLObjectType).getFields())).toEqual(['username', 'avatarPath']);
		expect(Object.keys((schema.getType('Announcement') as GraphQLObjectType).getFields())).not.toContain('authorId');

		await run('{getActiveAnnouncements {id} getAllAnnouncements {id} getMyAnnouncementHistory {id}}');
		const only = {select: {username: true, profile: {select: {pfp_image: {select: {storage_path: true}}}}}};
		const includes = [
			...prisma.announcement.findMany.mock.calls.map(([args]: any) => args.include.author),
			...prisma.announcementView.findMany.mock.calls.map(([args]: any) => args.include.announcement.include.author),
		];
		expect(includes).toEqual([only, only, only]);
	});

	it('is the admin who creates it, and cannot be sent in', async () => {
		const create = (extra: string) =>
			run(`mutation {createAnnouncement(input: {title: "T", content: "C", category: "INFO", sendNotification: false${extra}}) {author {username avatarPath}}}`);

		expect((await create('')).data.createAnnouncement).toEqual({author: AUTHOR});
		expect(prisma.announcement.create.mock.calls[0][0].data.authorId).toBe(admin.id);

		expect((await create(', authorId: "someone"')).errors).toHaveLength(1);
		expect(prisma.announcement.create).toHaveBeenCalledTimes(1);
	});

	// The queries as the app sent them before authors, word for word.
	it('answers an older app as before', async () => {
		const fields = 'id title content category priority imageUrl videoUrl targetUrl createdAt';
		const {data, errors} = await run(
			`query($limit: Int!, $offset: Int!) {
				getActiveAnnouncements {${fields} hasViewed showInApp}
				getMyAnnouncementHistory(limit: $limit, offset: $offset) {${fields}}
			}`,
			{limit: 20, offset: 0}
		);
		expect(errors).toBeUndefined();
		expect(data.getActiveAnnouncements).toHaveLength(2);
		expect(data.getMyAnnouncementHistory).toHaveLength(2);
	});
});
