import 'reflect-metadata';
import {readUpcomingCompetitions} from '../../services/wca_page_cache';
import {WcaCompetitionResolver} from '../WcaCompetition.resolver';

jest.mock('../../services/wca_page_cache', () => ({readUpcomingCompetitions: jest.fn()}));
jest.mock('../../services/logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));

const list = readUpcomingCompetitions as jest.Mock;

it('the last evening in the Americas is still in the list when UTC has moved on', async () => {
	jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-13T02:00:00Z'));
	list.mockResolvedValue([
		{id: 'Denver', end_date: '2026-12-12', longitude_degrees: -105},
		{id: 'Istanbul', end_date: '2026-12-12', longitude_degrees: 29},
		{id: 'Ahead', end_date: '2026-12-20', longitude_degrees: 29},
	]);
	expect((await new WcaCompetitionResolver().wcaCompetitions({})).map((c) => c.id)).toEqual(['Denver', 'Ahead']);
});

it('a made-up country code costs nothing', async () => {
	list.mockClear();
	expect(await new WcaCompetitionResolver().wcaCompetitions({country_iso2: 'x:y/../'})).toEqual([]);
	expect(list).not.toHaveBeenCalled();
});
