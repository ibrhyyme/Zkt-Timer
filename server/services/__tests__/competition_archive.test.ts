import {createCompetitionDb} from '../../__test__/fake_db';
import {getPrisma} from '../../database';
import {getWcaLiveData, fetchLiveRoundResults} from '../WcaLiveService';
import {WcaApiService} from '../WcaApiService';
import {FederationUnavailableError} from '../zkt_federation_cache';
import {archiveCompetition, freezeOldArchives, isStaleArchive} from '../CompetitionArchiveService';

jest.mock('../../database');
jest.mock('../logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
jest.mock('../search', () => ({getSearchClient: () => null, ARCHIVED_COMP_INDEX: 'x'}));
jest.mock('../WcaLiveService', () => ({getWcaLiveData: jest.fn(), fetchLiveRoundResults: jest.fn()}));

const liveData = getWcaLiveData as jest.Mock;
const roundResults = fetchLiveRoundResults as jest.Mock;

const wcif = {name: 'Comp', schedule: {startDate: '2026-11-14', numberOfDays: 2}, persons: [], events: []};
const map = [
	{activityCode: '333-r1', liveRoundId: '1'},
	{activityCode: '222-r1', liveRoundId: '2'},
];

let db: ReturnType<typeof createCompetitionDb>;
beforeEach(() => {
	jest.clearAllMocks();
	db = createCompetitionDb();
	(getPrisma as jest.Mock).mockReturnValue(db.prisma);
	liveData.mockResolvedValue({compId: '1', competitors: [], roundMap: map});
	roundResults.mockImplementation(async (id: string) => ({results: [{best: Number(id)}]}));
});
const saved = () => db.rows('archivedWcaCompetition')[0];

it('a round that fails to load keeps the copy already archived', async () => {
	await archiveCompetition('Comp2026', undefined, wcif);
	roundResults.mockImplementation(async (id: string) => {
		if (id === '2') throw new Error('timeout');
		return {results: [{best: 99}]};
	});
	await archiveCompetition('Comp2026', undefined, wcif);
	expect(saved().live_data.rounds['222-r1']).toEqual({results: [{best: 2}]});
	expect(saved().live_data.rounds['333-r1']).toEqual({results: [{best: 99}]});
});

it('an incomplete copy is tried again soon, not after a week', async () => {
	roundResults.mockRejectedValue(new Error('timeout'));
	await archiveCompetition('Comp2026', undefined, wcif);
	expect(isStaleArchive(saved() as any)).toBe(false);
	const inTwoDays = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 24 * 60 * 60 * 1000);
	expect(isStaleArchive(saved() as any)).toBe(true);
	inTwoDays.mockRestore();
});

it('a live source that is down leaves the archived live results alone', async () => {
	await archiveCompetition('Comp2026', undefined, wcif);
	liveData.mockRejectedValue(new Error('down'));
	await archiveCompetition('Comp2026', undefined, wcif);
	expect(Object.keys(saved().live_data.rounds)).toEqual(['333-r1', '222-r1']);
});

it('a competition that is not over costs no live request', async () => {
	const startDate = new Date().toISOString().slice(0, 10);
	const res = await archiveCompetition('Now2026', undefined, {...wcif, schedule: {startDate, numberOfDays: 2}}, {onlyIfFinished: true});
	expect(res.error).toBe('not_finished');
	expect(liveData).not.toHaveBeenCalled();
	expect(roundResults).not.toHaveBeenCalled();
});

it('a spent request budget delays the copy, it does not leave a hole', async () => {
	roundResults.mockRejectedValueOnce(new FederationUnavailableError('budget', 0.01));
	await archiveCompetition('Comp2026', undefined, wcif);
	expect(Object.values(saved().live_data.rounds).every(Boolean)).toBe(true);
});

it('views of the page at the same moment write one copy', async () => {
	await Promise.all([1, 2, 3].map(() => archiveCompetition('Comp2026', undefined, wcif)));
	expect(roundResults).toHaveBeenCalledTimes(map.length);
});

it('a later sync keeps the country and city only the import knew', async () => {
	await archiveCompetition('Comp2026', {country_iso2: 'BO', city: 'La Paz'}, wcif);
	await archiveCompetition('Comp2026', undefined, wcif);
	expect(saved()).toMatchObject({country_iso2: 'BO', city: 'La Paz'});
});

describe('freezing', () => {
	const old = {...wcif, schedule: {startDate: '2026-01-10', numberOfDays: 1}};
	beforeEach(() => jest.spyOn(WcaApiService, 'fetchCompetitionWcif').mockResolvedValue(old));

	it('a copy with a hole is completed first', async () => {
		roundResults.mockRejectedValue(new Error('429'));
		await archiveCompetition('Old2026', undefined, old);
		expect(saved().live_data.rounds['333-r1']).toBeNull();
		roundResults.mockImplementation(async (id: string) => ({results: [{best: Number(id)}]}));
		await freezeOldArchives();
		expect(saved().live_data.rounds['333-r1']).toEqual({results: [{best: 1}]});
		expect(saved().is_frozen).toBe(true);
	});

	it('a whole copy is frozen as it is', async () => {
		await archiveCompetition('Old2026', undefined, old);
		saved().last_synced_at = new Date(0);
		roundResults.mockClear();
		await freezeOldArchives();
		expect(roundResults).not.toHaveBeenCalled();
		expect(saved().is_frozen).toBe(true);
	});

	it('a source that never answers does not keep it from freezing', async () => {
		liveData.mockRejectedValue(new Error('down'));
		await archiveCompetition('Old2026', undefined, old);
		await freezeOldArchives();
		expect(saved().is_frozen).toBe(true);
	});
});
