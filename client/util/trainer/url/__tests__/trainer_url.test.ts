import {
	parseTrainerPath,
	buildTrainerPath,
	parseSetPath,
	trainerViewForPath,
	parseTrainerSearch,
	buildAlgorithmsPath,
	buildSetPath,
	setPathSegment,
	legacyAlgorithmsTarget,
	keepLanguageParam,
	recognitionSubToView,
	recognitionViewToSub,
	efficiencySubToView,
	efficiencyViewToSub,
	MY_SETS_PATH,
	COMMUNITY_PATH,
	MODES_PATH,
} from '../trainer_url';

const viewOf = (path: string) => trainerViewForPath(parseTrainerPath(path));

describe('parseTrainerPath', () => {
	it('non-trainer path', () => {
		expect(parseTrainerPath('/stats')).toMatchObject({isTrainer: false, entry: null, mode: null, sub: null, unknownMode: false});
	});

	it('bare /trainer = hub', () => {
		expect(parseTrainerPath('/trainer')).toMatchObject({isTrainer: true, entry: null, mode: null, sub: null, unknownMode: false});
		expect(parseTrainerPath('/trainer/')).toMatchObject({isTrainer: true, entry: null, mode: null, unknownMode: false});
	});

	it('entries that are their own mode', () => {
		expect(parseTrainerPath('/trainer/recognition')).toMatchObject({entry: 'recognition', mode: 'recognition', sub: null});
		expect(parseTrainerPath('/trainer/efficiency')).toMatchObject({entry: 'efficiency', mode: 'efficiency', sub: null});
		expect(parseTrainerPath('/trainer/recognition/setup')).toMatchObject({mode: 'recognition', sub: 'setup'});
		expect(parseTrainerPath('/trainer/efficiency/settings')).toMatchObject({mode: 'efficiency', sub: 'settings'});
	});

	it('the smart cube practices are modes of their own', () => {
		for (const mode of ['oll-to-pll', 'endless-f2l', 'endless-2-look-oll', 'endless-set'] as const) {
			expect(parseTrainerPath(`/trainer/${mode}`)).toMatchObject({entry: mode, mode, unknownMode: false});
			expect(buildTrainerPath(mode)).toBe(`/trainer/${mode}`);
		}
		for (const path of ['/trainer/endless-4x4-pll-parity', '/trainer/endless-', '/trainer/endless-pll/train']) {
			expect(parseTrainerPath(path)).toMatchObject({mode: null, unknownMode: true});
		}
	});

	it('algorithm trainer: the path carries no study mode', () => {
		expect(parseTrainerPath('/trainer/algorithms')).toMatchObject({entry: 'algorithms', mode: null, sub: null, legacyMode: null, categorySlug: null});
		expect(parseTrainerPath('/trainer/algorithms/train')).toMatchObject({entry: 'algorithms', sub: 'train', categorySlug: null});
		expect(parseTrainerPath('/trainer/algorithms/community')).toMatchObject({entry: 'algorithms', sub: 'community', categorySlug: null});
	});

	it('a category page carries its slug, lowercased', () => {
		expect(parseTrainerPath('/trainer/algorithms/pll')).toMatchObject({entry: 'algorithms', sub: null, categorySlug: 'pll'});
		expect(parseTrainerPath('/trainer/algorithms/2x2-cll')).toMatchObject({categorySlug: '2x2-cll'});
		expect(parseTrainerPath('/trainer/algorithms/ZBLL')).toMatchObject({categorySlug: 'zbll'});
	});

	it('a malformed category segment is not a slug', () => {
		expect(parseTrainerPath('/trainer/algorithms/pll/extra')).toMatchObject({categorySlug: null, sub: 'pll'});
		expect(parseTrainerPath('/trainer/algorithms/a_b')).toMatchObject({categorySlug: null, sub: 'a_b'});
		expect(parseTrainerPath('/trainer/algorithms/%E0%A4%A')).toMatchObject({categorySlug: null});
		expect(parseTrainerPath('/trainer/algorithms/' + 'x'.repeat(65))).toMatchObject({categorySlug: null});
	});

	it('the Trainers page and Community Sets are entries of their own', () => {
		expect(parseTrainerPath('/trainer/modes')).toMatchObject({entry: 'modes', mode: null, unknownMode: false});
		expect(parseTrainerPath('/trainer/community')).toMatchObject({entry: 'community', mode: null, unknownMode: false});
		expect(parseTrainerPath('/trainer/modes/extra')).toMatchObject({entry: null, unknownMode: true});
		expect(parseTrainerPath('/trainer/community/extra')).toMatchObject({entry: null, unknownMode: true});
	});

	it('legacy /trainer/standard and /trainer/smart parse as the algorithm trainer', () => {
		expect(parseTrainerPath('/trainer/standard')).toMatchObject({entry: 'algorithms', mode: null, legacyMode: 'standard', sub: null});
		expect(parseTrainerPath('/trainer/smart/train')).toMatchObject({entry: 'algorithms', legacyMode: 'smart', sub: 'train'});
	});

	it('set pages', () => {
		expect(parseTrainerPath('/trainer/sets/Ab3dE6gH9k')).toMatchObject({entry: 'sets', setCode: 'Ab3dE6gH9k', sub: null});
		expect(parseTrainerPath('/trainer/sets/Ab3dE6gH9k/add')).toMatchObject({entry: 'sets', setCode: 'Ab3dE6gH9k', sub: 'add'});
		expect(parseTrainerPath('/trainer/sets')).toMatchObject({entry: 'sets', setCode: null, unknownMode: false});
	});

	it('unknown entry → unknownMode flag', () => {
		expect(parseTrainerPath('/trainer/foo')).toMatchObject({isTrainer: true, entry: null, mode: null, unknownMode: true});
		// The removed OLLCP recognition trainer: the URL hook sends an unknown entry to the hub.
		expect(parseTrainerPath('/trainer/ollcp/train')).toMatchObject({isTrainer: true, entry: null, mode: null, unknownMode: true});
	});
});

describe('parseSetPath', () => {
	it('code and picker', () => {
		expect(parseSetPath('/trainer/sets/abc123')).toEqual({code: 'abc123', add: false, segment: 'abc123'});
		expect(parseSetPath('/trainer/sets/abc123/add')).toEqual({code: 'abc123', add: true, segment: 'abc123'});
		expect(parseSetPath('/trainer/sets/abc123/')).toEqual({code: 'abc123', add: false, segment: 'abc123'});
	});

	it('anything else is not a set path', () => {
		expect(parseSetPath('/trainer/sets')).toBeNull();
		expect(parseSetPath('/trainer/sets/abc/edit')).toBeNull();
		expect(parseSetPath('/trainer/sets/abc/add/more')).toBeNull();
		expect(parseSetPath('/trainer/algorithms/sets')).toBeNull();
		expect(parseSetPath('/trainer/sets/%E0%A4%A')).toBeNull(); // broken escape
		expect(parseSetPath('/trainer/sets/' + 'x'.repeat(129))).toBeNull();
		expect(parseSetPath('/trainer/sets/name-')).toBeNull(); // slug with no code
	});
});

describe('trainerViewForPath', () => {
	it('hub, Trainers page, algorithm trainer and set views', () => {
		expect(viewOf('/trainer')).toBe('landing');
		expect(viewOf('/trainer/modes')).toBe('modes');
		expect(viewOf('/trainer/algorithms')).toBe('catalog');
		expect(viewOf('/trainer/algorithms/pll')).toBe('selection');
		expect(viewOf('/trainer/algorithms/train')).toBe('training');
		expect(viewOf('/trainer/sets')).toBe('sets');
		expect(viewOf('/trainer/community')).toBe('community');
		expect(viewOf('/trainer/sets/abc')).toBe('set');
		expect(viewOf('/trainer/sets/abc/add')).toBe('set-add');
	});

	it('the old tabs have no view of their own (rewritten first)', () => {
		expect(viewOf('/trainer/algorithms/sets')).toBeNull();
		expect(viewOf('/trainer/algorithms/community')).toBeNull();
	});

	it('legacy paths map to the category list and training only', () => {
		expect(viewOf('/trainer/standard')).toBe('catalog');
		expect(viewOf('/trainer/smart/train')).toBe('training');
		expect(viewOf('/trainer/standard/sets')).toBeNull();
	});

	it('unknown sub-views and other entries → null', () => {
		expect(viewOf('/trainer/algorithms/pll/extra')).toBeNull();
		expect(viewOf('/trainer/algorithms/a_b')).toBeNull();
		expect(viewOf('/trainer/sets/abc/edit')).toBeNull();
		expect(viewOf('/trainer/recognition')).toBeNull();
		expect(viewOf('/trainer/foo')).toBeNull();
		expect(viewOf('/stats')).toBeNull();
	});
});

describe('parseTrainerSearch', () => {
	it('reads cat, set and mode', () => {
		expect(parseTrainerSearch('?cat=pll&mode=smart')).toEqual({cat: 'pll', set: null, mode: 'smart'});
		expect(parseTrainerSearch('?set=Ab3dE6gH9k')).toEqual({cat: null, set: 'Ab3dE6gH9k', mode: null});
		expect(parseTrainerSearch('?mode=standard')).toMatchObject({mode: 'standard'});
	});

	it('an unknown mode is not set', () => {
		expect(parseTrainerSearch('?mode=recognition').mode).toBeNull();
		expect(parseTrainerSearch('').mode).toBeNull();
		expect(parseTrainerSearch(null)).toEqual({cat: null, set: null, mode: null});
	});
});

describe('buildAlgorithmsPath', () => {
	it('category list and category page, smart only when smart', () => {
		expect(buildAlgorithmsPath(null)).toBe('/trainer/algorithms');
		expect(buildAlgorithmsPath(null, {mode: 'smart'})).toBe('/trainer/algorithms?mode=smart');
		expect(buildAlgorithmsPath(null, {cat: 'pll'})).toBe('/trainer/algorithms/pll');
		expect(buildAlgorithmsPath(null, {cat: 'pll', mode: 'smart'})).toBe('/trainer/algorithms/pll?mode=smart');
		expect(buildAlgorithmsPath(null, {cat: 'pll', mode: 'standard'})).toBe('/trainer/algorithms/pll');
	});

	it('a category page round trips through the parser', () => {
		const [path, query] = buildAlgorithmsPath(null, {cat: '2x2-cll', mode: 'smart'}).split('?');
		expect(viewOf(path)).toBe('selection');
		expect(parseTrainerPath(path).categorySlug).toBe('2x2-cll');
		expect(parseTrainerSearch('?' + query).mode).toBe('smart');
	});

	it('training: set wins over category', () => {
		expect(buildAlgorithmsPath('train', {set: 'Ab3dE6gH9k', cat: 'pll', mode: 'smart'})).toBe(
			'/trainer/algorithms/train?set=Ab3dE6gH9k&mode=smart'
		);
		expect(buildAlgorithmsPath('train', {cat: '2x2-cll'})).toBe('/trainer/algorithms/train?cat=2x2-cll');
	});

	it('set list addresses', () => {
		expect(MY_SETS_PATH).toBe('/trainer/sets');
		expect(COMMUNITY_PATH).toBe('/trainer/community');
		expect(MODES_PATH).toBe('/trainer/modes');
	});

	it('round trip through the parser', () => {
		const url = buildAlgorithmsPath('train', {set: 'Ab3dE6gH9k', mode: 'smart'});
		const [path, query] = url.split('?');
		expect(viewOf(path)).toBe('training');
		expect(parseTrainerSearch('?' + query)).toEqual({cat: null, set: 'Ab3dE6gH9k', mode: 'smart'});
	});
});

describe('buildSetPath', () => {
	it('page and picker, round trip', () => {
		expect(buildSetPath({code: 'Ab3dE6gH9k', name: '2-Look OLL'})).toBe('/trainer/sets/2-look-oll-Ab3dE6gH9k');
		expect(buildSetPath({code: 'Ab3dE6gH9k', name: 'Öğrenmem gerekenler'}, true)).toBe(
			'/trainer/sets/ogrenmem-gerekenler-Ab3dE6gH9k/add'
		);
		expect(parseSetPath(buildSetPath({code: 'Ab3dE6gH9k', name: '2-Look OLL'}, true))).toEqual({
			code: 'Ab3dE6gH9k',
			add: true,
			segment: '2-look-oll-Ab3dE6gH9k',
		});
	});

	it('name unknown or without a slug: the bare code', () => {
		expect(buildSetPath({code: 'Ab3dE6gH9k'})).toBe('/trainer/sets/Ab3dE6gH9k');
		expect(buildSetPath({code: 'Ab3dE6gH9k', name: '公式集'})).toBe('/trainer/sets/Ab3dE6gH9k');
	});

	it('an old bare-code link and a renamed slug open the same set', () => {
		expect(parseSetPath('/trainer/sets/Ab3dE6gH9k')?.code).toBe('Ab3dE6gH9k');
		expect(parseSetPath('/trainer/sets/old-name-Ab3dE6gH9k')?.code).toBe('Ab3dE6gH9k');
		expect(parseTrainerPath('/trainer/sets/2-look-oll-Ab3dE6gH9k/add')).toMatchObject({setCode: 'Ab3dE6gH9k', sub: 'add'});
		expect(viewOf('/trainer/sets/2-look-oll-Ab3dE6gH9k')).toBe('set');
		expect(setPathSegment({code: 'Ab3dE6gH9k', name: '2-Look OLL'})).toBe('2-look-oll-Ab3dE6gH9k');
	});
});

describe('legacyAlgorithmsTarget', () => {
	const target = (path: string, search = '') => legacyAlgorithmsTarget(parseTrainerPath(path), search);

	it('the four old addresses (2.5), query kept', () => {
		expect(target('/trainer/standard')).toBe('/trainer/algorithms');
		expect(target('/trainer/standard/train', '?cat=pll')).toBe('/trainer/algorithms/train?cat=pll');
		expect(target('/trainer/smart')).toBe('/trainer/algorithms?mode=smart');
		expect(target('/trainer/smart/train', '?cat=oll')).toBe('/trainer/algorithms/train?cat=oll&mode=smart');
	});

	it('a mode already in the query wins', () => {
		expect(target('/trainer/smart', '?mode=standard')).toBe('/trainer/algorithms?mode=standard');
	});

	it('the old selector address moves its category into the path, other params kept', () => {
		expect(target('/trainer/algorithms', '?cat=pll')).toBe('/trainer/algorithms/pll');
		expect(target('/trainer/algorithms', '?cat=OLL&mode=smart')).toBe('/trainer/algorithms/oll?mode=smart');
		expect(target('/trainer/standard', '?cat=pll')).toBe('/trainer/algorithms/pll');
		expect(target('/trainer/smart', '?cat=oll')).toBe('/trainer/algorithms/oll?mode=smart');
	});

	it('a category page and category training are not rewritten', () => {
		expect(target('/trainer/algorithms/pll')).toBeNull();
		expect(target('/trainer/algorithms/pll', '?cat=oll')).toBeNull();
		expect(target('/trainer/algorithms/train', '?cat=pll')).toBeNull();
	});

	it('the old set tabs move to their own pages, query kept', () => {
		expect(target('/trainer/algorithms/sets')).toBe('/trainer/sets');
		expect(target('/trainer/algorithms/community', '?q=oll&sort=new')).toBe('/trainer/community?q=oll&sort=new');
	});

	it('current addresses and prototype keys are not legacy', () => {
		expect(target('/trainer/algorithms')).toBeNull();
		expect(target('/trainer/algorithms/train', '?cat=pll')).toBeNull();
		expect(target('/trainer/algorithms/constructor')).toBeNull();
		expect(target('/trainer/sets')).toBeNull();
	});

	it('not a legacy path → null', () => {
		expect(target('/trainer/algorithms')).toBeNull();
		expect(target('/trainer/recognition')).toBeNull();
	});
});

describe('buildTrainerPath', () => {
	it('landing', () => expect(buildTrainerPath(null)).toBe('/trainer'));
	it('mode entries', () => {
		expect(buildTrainerPath('recognition')).toBe('/trainer/recognition');
		expect(buildTrainerPath('recognition', 'setup')).toBe('/trainer/recognition/setup');
		expect(buildTrainerPath('recognition', null)).toBe('/trainer/recognition');
	});
	it('standard and smart go to the algorithm trainer', () => {
		expect(buildTrainerPath('standard')).toBe('/trainer/algorithms');
		expect(buildTrainerPath('smart', 'train')).toBe('/trainer/algorithms/train');
	});
});

describe('round-trip: parse(build(x)) === x for mode entries', () => {
	const cases: Array<['recognition' | 'efficiency', string | null]> = [
		['recognition', null],
		['recognition', 'setup'],
		['recognition', 'glossary'],
		['efficiency', 'settings'],
	];
	cases.forEach(([mode, sub]) => {
		it(`${mode}/${sub}`, () => {
			const parsed = parseTrainerPath(buildTrainerPath(mode, sub));
			expect(parsed.mode).toBe(mode);
			expect(parsed.sub).toBe(sub);
		});
	});
});

describe('recognition sub ↔ view', () => {
	it('null ↔ home', () => {
		expect(recognitionSubToView(null)).toBe('home');
		expect(recognitionViewToSub('home')).toBeNull();
	});
	it('train ↔ trainer (isim farki)', () => {
		expect(recognitionSubToView('train')).toBe('trainer');
		expect(recognitionViewToSub('trainer')).toBe('train');
	});
	it('identik isimler', () => {
		(['setup', 'results', 'settings', 'history', 'glossary'] as const).forEach((v) => {
			expect(recognitionSubToView(v)).toBe(v);
			expect(recognitionViewToSub(v)).toBe(v);
		});
	});
	it('bilinmeyen sub → null', () => {
		expect(recognitionSubToView('bogus')).toBeNull();
	});
});

describe('efficiency sub ↔ view', () => {
	it('null ↔ trainer', () => {
		expect(efficiencySubToView(null)).toBe('trainer');
		expect(efficiencyViewToSub('trainer')).toBeNull();
	});
	it('settings ↔ settings', () => {
		expect(efficiencySubToView('settings')).toBe('settings');
		expect(efficiencyViewToSub('settings')).toBe('settings');
	});
	it('bilinmeyen sub → null', () => {
		expect(efficiencySubToView('bogus')).toBeNull();
	});
});

describe('keepLanguageParam', () => {
	it('carries ?lang= from the current address onto a category page', () => {
		expect(keepLanguageParam('/trainer/algorithms/pll', '?lang=tr')).toBe('/trainer/algorithms/pll?lang=tr');
	});

	it('adds it next to the address\'s own query', () => {
		expect(keepLanguageParam(buildAlgorithmsPath(null, {cat: 'oll', mode: 'smart'}), '?lang=de&mode=smart')).toBe('/trainer/algorithms/oll?mode=smart&lang=de');
	});

	it('leaves the target alone without ?lang= or when it already has one', () => {
		expect(keepLanguageParam('/trainer/algorithms/pll', '')).toBe('/trainer/algorithms/pll');
		expect(keepLanguageParam('/trainer/algorithms/pll', '?mode=smart')).toBe('/trainer/algorithms/pll');
		expect(keepLanguageParam('/trainer/community?lang=ja&q=x', '?lang=ja&q=x')).toBe('/trainer/community?lang=ja&q=x');
	});
});
