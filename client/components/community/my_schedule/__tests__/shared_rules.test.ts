import {
	advancementLabel, compareResults, foldText, formatDateRange, formatDayMonth, formatResult, formatRoundFormat, formatSeed, formatTimeRange, isViewer,
	isFinalOfCompetitor, isMeanOf3, liveFormatLabel, liveRoundPath, liveRowResolver, localDayKey, scheduleRoundTitle,
} from '../shared';
import {goBackOr, replacePage} from '../page-history';

const t = (key: string, args?: any) => (args ? `${key}:${args.level}` : key);

describe('formats', () => {
	it('names a live round by its attempts and what ranks it', () => {
		expect(liveFormatLabel(5, 'average')).toBe('Ao5');
		expect(liveFormatLabel(12, 'average')).toBe('Ao12');
		expect(liveFormatLabel(3, 'average')).toBe('Mo3');
		expect(liveFormatLabel(3, 'best')).toBe('Bo3');
		expect(liveFormatLabel(1, 'best')).toBe('Bo1');
	});

	it('writes a format the same from WCA and from the site', () => {
		expect(['1', '2', '3', 'm', 'a'].map(formatRoundFormat)).toEqual(['Bo1', 'Bo2', 'Bo3', 'Mo3', 'Ao5']);
		expect(['BO1', 'BO2', 'BO3', 'MO3', 'AO5', 'AO12'].map(formatRoundFormat)).toEqual(['Bo1', 'Bo2', 'Bo3', 'Mo3', 'Ao5', 'Ao12']);
	});

	it('knows a mean of 3 by either name, so an FMC limit is read as a mean', () => {
		expect(['m', 'MO3', 'a', 'AO5', '3', 'BO3'].map(isMeanOf3)).toEqual([true, true, false, false, false, false]);
		expect(advancementLabel(t, 'attemptResult', 2433, '333fm', isMeanOf3('MO3'))).toBe('my_schedule.advancement: < 24.33');
	});

	it('reads a seed in its own event', () => {
		expect(formatSeed(910360002, '333mbf')).toBe('10/12 1:00:00');
		expect(formatSeed(22, '333fm')).toBe('22');
		expect(formatSeed(2433, '333fm')).toBe('24.33');
		expect(formatSeed(1234, '333')).toBe(formatResult(1234, '333'));
	});

	it('says what it takes to advance', () => {
		expect(advancementLabel(t, 'percent', 75, '333', true)).toBe('my_schedule.advancement_top_percent:75');
		expect(advancementLabel(t, 'ranking', 16, '333', true)).toBe('my_schedule.advancement_top_ranking:16');
		expect(advancementLabel(t, 'attemptResult', 1500, '333', true)).toBe('my_schedule.advancement: < 15.00');
		expect(advancementLabel(t, null, null, '333', true)).toBeNull();
	});

	it('puts missing results last', () => {
		expect([null, 900, undefined, 700, null].sort(compareResults)).toEqual([700, 900, null, null, undefined]);
	});

	it('finds Turkish names typed without Turkish letters', () => {
		expect(foldText('Işıl ŞAHİN')).toBe('isil sahin');
		expect(foldText('  ibrahim ')).toBe(foldText('İBRAHİM'));
	});
});

describe('dates', () => {
	it('lists an instant under the day its time is shown in', () => {
		const evening = new Date(2026, 11, 5, 23, 30);
		expect(localDayKey(evening.toISOString())).toBe('2026-12-05');
	});

	it('reads a calendar date the same in every zone', () => {
		expect(formatDayMonth('2026-12-05T00:00:00.000Z', 'en-US')).toBe('December 5');
		expect(formatDayMonth('2026-12-05', 'en-US')).toBe('December 5');
	});

	it('writes the start alone when no end was set', () => {
		const at = (h: number) => new Date(2026, 11, 5, h).toISOString();
		expect(formatTimeRange(at(17), at(18), 'tr-TR')).toBe('17:00 - 18:00');
		expect(formatTimeRange(at(17), at(17), 'tr-TR')).toBe('17:00');
		expect(formatTimeRange(at(17), null, 'tr-TR')).toBe('17:00');
	});

	it('writes a date range, and a missing date does not throw', () => {
		expect(formatDateRange('2026-12-05', '2026-12-05', 'en-US')).toBe('Dec 5, 2026');
		expect(formatDateRange('2026-12-31', '2027-01-02', 'en-US')).toBe('Dec 31 - Jan 2, 2027');
		expect(formatDateRange('2026-12-05', '2026-12-06', 'tr-TR')).toBe('5 Ara - 6 Ara 2026');
		expect(formatDateRange('', '', 'en-US')).toBe('Invalid Date');
	});
});

describe('who a live row belongs to', () => {
	const veteran = {registrantId: 1, name: 'Ali Veli', wcaId: '2015VELI01'};
	const newcomer = {registrantId: 2, name: 'Ali Veli', wcaId: null};
	const other = {registrantId: 3, name: 'Can Su', wcaId: null};
	const twin = {registrantId: 4, name: 'Can Su', wcaId: null};

	it('tells two people with one name apart by the id', () => {
		const of = liveRowResolver([veteran, newcomer]);
		expect(of({personName: 'Ali Veli', personWcaId: '2015VELI01'})).toBe(veteran);
		expect(of({personName: 'Ali Veli', personWcaId: null})).toBe(newcomer);
	});

	it('names nobody when two newcomers could be meant', () => {
		expect(liveRowResolver([other, twin])({personName: 'Can Su'})).toBeNull();
	});

	it('goes by the registration number on ZKT', () => {
		const of = liveRowResolver([other, twin, veteran]);
		// personLiveId is the federation's opaque key, never the number.
		const row = {personName: 'Can Su', personLiveId: '9f2c1ab04d7e6633'};
		expect(of({...row, personRegistrantId: 4})).toBe(twin);
		expect(of({...row, personRegistrantId: 3})).toBe(other);
		// A device copy from before the field, and a person the list does not hold.
		expect(of(row)).toBeNull();
		expect(of({...row, personName: 'Ali Veli'})).toBe(veteran);
		expect(of({...row, personRegistrantId: 99})).toBeNull();
	});

	it('knows the viewer by either key', () => {
		expect(isViewer(newcomer, '2019XXXX01', 2)).toBe(true);
		expect(isViewer(veteran, '2015VELI01', null)).toBe(true);
		expect(isViewer(other, '2015VELI01', 1)).toBe(false);
	});
});

it('carries the day in the address of a day-split round', () => {
	expect(liveRoundPath('zkt-x', '333', 1, 2)).toBe('/competitions/zkt-x/wca-live/333/1?day=2');
	expect(liveRoundPath('X', '333', 1, 0)).toBe('/competitions/X/wca-live/333/1');
});

describe('back', () => {
	const fake = (location: any) => {
		const history: any = {location, goBack: jest.fn()};
		history.replace = jest.fn((path: string, state?: any) => {
			history.location = {key: 'k', state, path};
		});
		return history;
	};

	it('returns to the page before when there is one', () => {
		const history = fake({key: 'a'});
		goBackOr(history, '/parent');
		expect(history.goBack).toHaveBeenCalled();
	});

	it('goes to the parent page when the address was opened directly', () => {
		const history = fake({});
		goBackOr(history, '/parent');
		expect(history.goBack).not.toHaveBeenCalled();
		expect(history.location.path).toBe('/parent');
	});

	it('still knows after the first page replaced itself', () => {
		const history = fake({});
		replacePage(history, '/round/2');
		goBackOr(history, '/parent');
		expect(history.goBack).not.toHaveBeenCalled();
		expect(history.location.path).toBe('/parent');
	});
});

describe('round names', () => {
	const words: Record<string, string> = {'wca_events.333': '3x3', 'wca_events.333bf': '3x3 Blindfolded', 'zkt_comp.round_final': 'Final'};
	const en = (key: string, args?: any) =>
		key === 'zkt_comp.round_n' ? `Round ${args.n}` : key === 'zkt_comp.chance_n' ? `Chance ${args.n}` : words[key] ?? key;

	it("names a ZKT block of the programme in the viewer's language", () => {
		expect(scheduleRoundTitle(en, '333', {name: '3x3 1. Tur', roundNumber: 1})).toBe('3x3 Round 1');
		expect(scheduleRoundTitle(en, '333', {name: '3x3 1. Tur, Şans 2', roundNumber: 1, chance: 2})).toBe('3x3 Round 1, Chance 2');
		expect(scheduleRoundTitle(en, '333bf', {name: '3x3 Gözü Kapalı Final', roundNumber: 2, isFinal: true})).toBe('3x3 Blindfolded Final');
	});

	it('keeps the name WCA gave, and the one of an item that is no round', () => {
		expect(scheduleRoundTitle(en, '333', {name: '3x3x3 Cube, Round 1'})).toBe('3x3x3 Cube, Round 1');
		expect(scheduleRoundTitle(en, undefined, {name: 'Ödül Töreni'})).toBe('Ödül Töreni');
	});

	it("knows a competitor's final by the rounds of their own day", () => {
		const events = [
			{eventId: '333', rounds: [{roundNumber: 1, dayRoundNumber: 1, dayLabel: 'A'}, {roundNumber: 2, dayRoundNumber: 1, dayLabel: 'B'}, {roundNumber: 3, dayRoundNumber: 2}]},
			{eventId: '222', rounds: [{roundNumber: 1, dayRoundNumber: 1, dayLabel: 'A'}, {roundNumber: 2, dayRoundNumber: 2, dayLabel: 'A'}, {roundNumber: 3, dayRoundNumber: 1, dayLabel: 'B'}]},
			{eventId: '444', rounds: [{roundNumber: 1}, {roundNumber: 2}]},
		];
		const final = (eventId: string, n: number, day?: string | null) => isFinalOfCompetitor(events, eventId, n, day);
		expect([final('333', 1, 'A'), final('333', 1, 'B'), final('333', 2, 'B')]).toEqual([false, false, true]);
		expect([final('222', 1, 'A'), final('222', 2, 'A'), final('222', 1, 'B')]).toEqual([false, true, true]);
		expect([final('444', 1), final('444', 2)]).toEqual([false, true]);
		expect([final('222', 1, null), final('777', 1)]).toEqual([false, false]);
	});
});
