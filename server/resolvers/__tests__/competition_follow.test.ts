import 'reflect-metadata';
import {createCompetitionDb} from '../../__test__/fake_db';
import {getPrisma} from '../../database';
import {fetchLiveRoundResults, getWcaLiveData} from '../../services/WcaLiveService';
import {CompetitionFollowResolver} from '../CompetitionFollow.resolver';

jest.mock('../../database');
jest.mock('../../models/integration', () => ({getIntegration: jest.fn().mockResolvedValue(null)}));
jest.mock('../../services/logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
jest.mock('../../services/CompetitionLifecycleDiscovery', () => ({ensureWatches: jest.fn().mockResolvedValue(new Map())}));
jest.mock('../../services/WcaLiveService', () => ({
	getWcaLiveData: jest.fn(),
	fetchLiveRoundResults: jest.fn(),
	fetchLiveRoundStates: jest.fn().mockResolvedValue(null),
}));

let db: ReturnType<typeof createCompetitionDb>;
const follow = (n: number) =>
	new CompetitionFollowResolver().followCompetitor(
		{user: {id: 'fan'}} as any,
		{competition_id: 'Comp2026', registrant_id: n, wca_id: `2020AAAA0${n}`, name: `P${n}`} as any
	);

beforeEach(() => {
	db = createCompetitionDb();
	(getPrisma as jest.Mock).mockReturnValue(db.prisma);
	(getWcaLiveData as jest.Mock).mockResolvedValue({compId: '1', competitors: [], roundMap: []});
});

it('eight follows sent at once stop at the limit', async () => {
	const all = await Promise.allSettled([1, 2, 3, 4, 5, 6, 7, 8].map(follow));
	expect(all.filter((r) => r.status === 'rejected')).toHaveLength(3);
	expect(db.rows('competitionFollow')).toHaveLength(5);
});

it('the same follow sent twice at once is one follow for both', async () => {
	const [a, b] = await Promise.all([follow(1), follow(1)]);
	expect(a.id).toBe(b.id);
	expect(db.rows('competitionFollow')).toHaveLength(1);
});

it("somebody else's result in the round does not swallow the followed person's", async () => {
	(getWcaLiveData as jest.Mock).mockResolvedValue({
		compId: '1',
		competitors: [],
		roundMap: [{activityCode: '333-r1', liveRoundId: '1'}, {activityCode: '222-r1', liveRoundId: '2'}],
	});
	(fetchLiveRoundResults as jest.Mock).mockImplementation(async (id: string) => ({
		finished: false,
		numberOfAttempts: 5,
		results: [{best: 900, attempts: [], personName: 'X', personLiveId: 'x', personWcaId: id === '1' ? '2020AAAA01' : '2019OTHE01'}],
	}));
	await follow(1);
	expect(db.rows('competitionFollowNotifiedRound').map((r) => r.activity_code)).toEqual(['333-r1']);
});
