import {createFakeDb} from '../../__test__/fake_db';
import {getPrisma} from '../../database';
import {ZktFederationService} from '../ZktFederationService';
import {runZktAnnouncementTick} from '../cron_zkt_announcements';

jest.mock('../../database');
jest.mock('../logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
jest.mock('../redis', () => ({...jest.requireActual('../redis'), acquireRedisLock: async () => ({release: async () => {}})}));
jest.mock('../push', () => ({sendPushToAllLocalized: jest.fn().mockResolvedValue({})}));
jest.mock('../ZktFederationService', () => ({ZktFederationService: {fetchCompetitions: jest.fn(), fetchWcif: jest.fn()}}));

it('a competition past its retention is not written and deleted again on every tick', async () => {
	const db = createFakeDb({zktCompetitionAnnouncement: {uniques: [['competition_id']]}});
	(getPrisma as jest.Mock).mockReturnValue(db.prisma);
	const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString();
	(ZktFederationService.fetchCompetitions as jest.Mock).mockResolvedValue({
		items: [
			{id: 'old', slug: 'old', name: 'Old', status: 'PUBLISHED', startDate: day(-90)},
			{id: 'recent', slug: 'recent', name: 'Recent', status: 'PUBLISHED', startDate: day(-10)},
		],
	});
	for (let i = 0; i < 3; i++) await runZktAnnouncementTick();
	expect(db.prisma.zktCompetitionAnnouncement.create).toHaveBeenCalledTimes(1);
	expect(db.rows('zktCompetitionAnnouncement').map((r) => r.competition_id)).toEqual(['recent']);
});
