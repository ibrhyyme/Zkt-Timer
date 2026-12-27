jest.mock('../../../components/api', () => ({gqlQueryTyped: jest.fn(), gqlMutateTyped: jest.fn()}));

import {gqlQueryTyped} from '../../../components/api';
import {fetchMyAlgSets} from '../api';
import {listSummary} from '../store';

const item = (algorithm: string) => ({algorithm}) as any;
const set = (extra: any) => ({id: 's', item_count: 2, ...extra}) as any;

describe('learned count of the set cards', () => {
	it('takes the algorithms from a complete answer and drops the rows', () => {
		const out: any = listSummary(set({items: [item('a'), item('b')], is_owner: true}), set({algorithms: ['old']}));
		expect(out.algorithms).toEqual(['a', 'b']);
		expect(out.items).toBeUndefined();
	});

	it('keeps the known ones when the answer has no rows (rename)', () => {
		expect(listSummary(set({items: []}), set({algorithms: ['a', 'b']})).algorithms).toEqual(['a', 'b']);
	});

	it('an emptied set has none', () => {
		expect(listSummary(set({item_count: 0, items: []}), set({algorithms: ['a']})).algorithms).toEqual([]);
	});

	it('reads them next to the lists, saved sets included', async () => {
		(gqlQueryTyped as jest.Mock).mockResolvedValue({
			data: {
				myAlgSets: {
					own: [{id: 'a'}, {id: 'empty'}],
					saved: [{set_id: 'b', set: {id: 'b'}}, {set_id: 'gone', unavailable: true, set: null}],
					algorithms: [{set_id: 'a', algorithms: ['x', 'y']}, {set_id: 'b', algorithms: ['z']}],
				},
			},
		});
		const list = await fetchMyAlgSets();
		expect(list.own.map((s) => s.algorithms)).toEqual([['x', 'y'], []]);
		expect(list.saved.map((s) => s.set?.algorithms)).toEqual([['z'], undefined]);
	});
});
