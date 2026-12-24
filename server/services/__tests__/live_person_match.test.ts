import {matchWatchers, WatchedPerson} from '../live_person_match';

// Every kind of row the crons have to place, old and new, against a live result.
const ALI = 'Ali Yılmaz';
const result = (over: any = {}) => ({personName: ALI, personLiveId: 'key7', ...over});
const finds = (person: WatchedPerson, competitors: any[], zkt: boolean, over: any = {}) =>
	matchWatchers([person], (p) => p, competitors, zkt)(result(over)).length === 1;
const wca = (name: string, wcaId: string | null, liveId: string) => ({name, wcaId, liveId});
const zkt = (name: string, liveId: string) => ({name, wcaId: null, liveId, personKey: `key${liveId}`});

describe('WCA', () => {
	it('a WCA ID is enough, whatever the name says', () => {
		expect(finds({wcaId: '2020YILM01', name: 'Ali Yilmaz (old)'}, [], false, {personWcaId: '2020YILM01'})).toBe(true);
	});
	it('a newcomer without a WCA ID, listed or not yet listed', () => {
		expect(finds({name: ALI}, [wca(ALI, null, '7')], false)).toBe(true);
		expect(finds({name: ALI}, [], false)).toBe(true);
	});
	it('an old follow of a newcomer, saved with an empty WCA ID', () => {
		expect(finds({wcaId: '', registrantId: 12, name: ALI}, [wca(ALI, null, '7')], false)).toBe(true);
	});
	it('a newcomer who shares the name with a WCA member', () => {
		const both = [wca(ALI, null, '7'), wca(ALI, '2020YILM01', '8')];
		expect(finds({name: ALI}, both, false)).toBe(true);
		expect(finds({name: ALI}, both, false, {personWcaId: '2020YILM01'})).toBe(false);
	});
	it('two newcomers of one name: nobody is guessed', () => {
		expect(finds({name: ALI}, [wca(ALI, null, '7'), wca(ALI, null, '8')], false)).toBe(false);
	});
});

describe('ZKT', () => {
	it('the registration number, also between namesakes', () => {
		const both = [zkt(ALI, '7'), zkt(ALI, '9')];
		expect(finds({registrantId: 7, name: ALI}, both, true)).toBe(true);
		expect(finds({registrantId: 9, name: ALI}, both, true)).toBe(false);
	});
	it('an old follow saved with a WCA ID the federation no longer publishes', () => {
		expect(finds({registrantId: 7, wcaId: '2020YILM01', name: ALI}, [zkt(ALI, '7')], true)).toBe(true);
	});
	it('an old row without a registration number, by its name', () => {
		expect(finds({wcaId: '', registrantId: null, name: ALI}, [zkt(ALI, '7')], true)).toBe(true);
		expect(finds({wcaId: '', name: ALI}, [zkt(ALI, '7'), zkt(ALI, '9')], true)).toBe(false);
	});
	it('a name corrected on the site after the follow', () => {
		expect(finds({registrantId: 7, name: 'Ali Yilmaz'}, [zkt(ALI, '7')], true)).toBe(true);
	});
});

it('a row with nothing to go by matches nobody', () => {
	expect(finds({name: ''}, [], false, {personName: ''})).toBe(false);
	expect(finds({registrantId: 7, name: ALI}, [], true)).toBe(false);
});
