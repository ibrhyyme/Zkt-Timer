import 'reflect-metadata';
import {getIntegration} from '../../models/integration';
import {ensureNotificationState} from '../../services/WcaNotificationState';
import {ZktFederationService} from '../../services/ZktFederationService';
import {WcaScheduleResolver} from '../WcaSchedule.resolver';
import {ZktPublicResolver} from '../ZktPublic.resolver';

jest.mock('../../services/logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
jest.mock('../../models/integration', () => ({getIntegration: jest.fn()}));
jest.mock('../../services/rate_limit', () => ({checkRateLimit: async () => ({allowed: true})}));
jest.mock('../../services/CompetitionArchiveService', () => ({
	getArchivedCompetition: async (): Promise<any> => null,
	archiveCompetition: async () => ({success: false}),
	isCompetitionFinished: () => false,
	isStaleArchive: () => false,
}));
jest.mock('../../services/WcaNotificationState', () => ({ensureNotificationState: jest.fn(async () => undefined)}));
jest.mock('../../services/CompetitionLifecycleDiscovery', () => ({ensureLifecycleForViewer: jest.fn()}));
jest.mock('../../services/ZktFederationService', () => ({
	ZktFederationService: {
		fetchWcif: jest.fn(),
		fetchCompetitionDetail: jest.fn(async (): Promise<any> => null),
		fetchAccountCompetitions: jest.fn(),
		fetchPersonCompetitions: jest.fn(),
	},
}));

const federation = ZktFederationService as unknown as Record<string, jest.Mock>;
const secret = process.env.ZKT_INTERNAL_API_SECRET;

const DAY = {dayIndex: 1, dayLabel: '1. gün'};
const person = (status: string | null, roles: string[] = []) => ({
	registrantId: 17,
	name: 'Can Su',
	wcaId: null as string | null,
	wcaUserId: null as number | null,
	zktUserId: 'me',
	roles,
	registration: status && {status, eventIds: ['333']},
	assignments: [] as any[],
	extensions: status && status !== 'deleted' ? [{id: 'org.zktimer.zktRegistration.v1', data: DAY}] : [],
});
const wcif = (persons: any[]) => ({
	id: 'Prova',
	name: 'Prova',
	persons,
	events: [] as any[],
	schedule: {startDate: '2027-01-10', numberOfDays: 2, venues: [] as any[]},
	extensions: [
		{
			id: 'org.zktimer.zktCompetition.v1',
			data: {days: [{position: 1, label: '1. gün', date: '2027-01-10', named: false}, {position: 2, label: '2. gün', date: '2027-01-11', named: false}]},
		},
	],
});
const own = (registrationStatus: string) => ({
	id: 'cuid',
	slug: 'Prova',
	registrationStatus,
	registrationNumber: 17,
	dayLabel: '1. gün (10 Ocak)',
	dayDate: '2027-01-10T00:00:00.000Z',
});
const other = {...own('APPROVED'), id: 'x', slug: 'Baska'};

const open = () =>
	new WcaScheduleResolver().wcaCompetitionDetail({competitionId: 'zkt-Prova'} as any, {user: {id: 'u1'}} as any);

beforeEach(() => {
	jest.clearAllMocks();
	process.env.ZKT_INTERNAL_API_SECRET = 'test';
	(getIntegration as jest.Mock).mockImplementation(async (_user, service) =>
		service === 'zkt' ? {zkt_user_id: 'me', zkt_id: 'ZKT1'} : null
	);
	federation.fetchAccountCompetitions.mockReset().mockResolvedValue({items: [other]});
	federation.fetchWcif.mockReset();
});
afterAll(() => {
	if (secret === undefined) delete process.env.ZKT_INTERNAL_API_SECRET;
	else process.env.ZKT_INTERNAL_API_SECRET = secret;
});

// The site's WCIF used to list everyone who ever registered; it now lists the approved only.
describe.each([
	['approved', 'accepted', 'accepted', own('APPROVED'), 'accepted'],
	['pending', 'pending', null, own('PENDING'), 'pending'],
	['waitlisted', 'pending', null, own('WAITLISTED'), 'pending'],
	['rejected', 'deleted', null, null, null],
	['withdrawn', 'deleted', null, null, null],
] as const)('%s', (_name, oldStatus, newStatus, mine, shown) => {
	it.each([
		['old', oldStatus],
		['new', newStatus],
	])('reads the same on the %s WCIF', async (_which, status) => {
		federation.fetchWcif.mockResolvedValue(wcif(status ? [person(status)] : []));
		federation.fetchAccountCompetitions.mockResolvedValue({items: mine ? [other, mine] : [other]});
		const detail = await open();
		expect(detail.myRegistrationStatus).toBe(shown);
		expect(detail.myDayLabel).toBe(shown ? '1. gün' : null);
		expect(federation.fetchAccountCompetitions.mock.calls.length).toBeLessThanOrEqual(1);
	});
});

it('an approved competitor keeps the number and events of the WCIF, without a request of their own', async () => {
	federation.fetchWcif.mockResolvedValue(wcif([person('accepted')]));
	expect(await open()).toMatchObject({myRegistrantId: 17, myRegisteredEvents: ['333']});
	expect(federation.fetchAccountCompetitions).not.toHaveBeenCalled();
	expect(ensureNotificationState).toHaveBeenCalledTimes(1);
});

it('an organiser whose approval the WCIF does not show yet is not followed under a staff number', async () => {
	federation.fetchWcif.mockResolvedValue(wcif([person(null, ['organizer'])]));
	federation.fetchAccountCompetitions.mockResolvedValue({items: [own('APPROVED')]});
	expect((await open()).myRegistrationStatus).toBe('accepted');
	expect(ensureNotificationState).not.toHaveBeenCalled();
});

it('the page opens when the site does not say how the viewer is registered', async () => {
	federation.fetchWcif.mockResolvedValue(wcif([]));
	federation.fetchAccountCompetitions.mockRejectedValue(new Error('down'));
	expect(await open()).toMatchObject({competitionName: 'Prova', myRegistrationStatus: null});
});

it('the page opens when the site never answers', async () => {
	federation.fetchWcif.mockResolvedValue(wcif([]));
	federation.fetchAccountCompetitions.mockReturnValue(new Promise(() => undefined));
	expect(await open()).toMatchObject({competitionName: 'Prova', myRegistrationStatus: null});
}, 10000);

it('a viewer without a linked ZKT account costs no request', async () => {
	(getIntegration as jest.Mock).mockResolvedValue(null);
	federation.fetchWcif.mockResolvedValue(wcif([]));
	expect((await open()).myRegistrationStatus).toBeNull();
	expect(federation.fetchAccountCompetitions).not.toHaveBeenCalled();
});

// persons/<ZKT ID>/competitions is public and lists the approved only.
describe('"My competitions"', () => {
	const statuses = async () =>
		(await new ZktPublicResolver().zktPublicMyCompetitions({user: {id: 'u1'}} as any)).map((c) => c.registrationStatus);
	beforeEach(() => federation.fetchPersonCompetitions.mockReset().mockResolvedValue({items: [own('APPROVED')]}));

	it('keeps a pending entry for a member who has a ZKT ID, in one request', async () => {
		federation.fetchAccountCompetitions.mockResolvedValue({items: [own('PENDING')]});
		expect(await statuses()).toEqual(['PENDING']);
		expect(federation.fetchPersonCompetitions).not.toHaveBeenCalled();
	});

	it('finds a member whose account was merged into another by their ZKT ID', async () => {
		federation.fetchAccountCompetitions.mockResolvedValue({items: []});
		expect(await statuses()).toEqual(['APPROVED']);
		expect(federation.fetchPersonCompetitions).toHaveBeenCalledWith('ZKT1');
	});

	it('is empty for a newcomer with no entry and no ZKT ID', async () => {
		(getIntegration as jest.Mock).mockResolvedValue({zkt_user_id: 'me', zkt_id: null});
		federation.fetchAccountCompetitions.mockResolvedValue({items: []});
		expect(await statuses()).toEqual([]);
		expect(federation.fetchPersonCompetitions).not.toHaveBeenCalled();
	});

	it('a failed account list is an error, not an empty one', async () => {
		federation.fetchAccountCompetitions.mockRejectedValue(new Error('down'));
		await expect(statuses()).rejects.toThrow();
		expect(federation.fetchPersonCompetitions).not.toHaveBeenCalled();
	});
});
