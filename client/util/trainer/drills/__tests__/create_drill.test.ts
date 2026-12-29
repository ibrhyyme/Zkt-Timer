import {trainerAlgText} from '../../set_queue';
import {createFlowDrill, endlessCards, endlessSetCards} from '../create_drill';

// An alternative its member typed in once, before the library had them all: kept as it was written.
const WRITTEN = {
	OLL: 'RUR`U`R`FRF`',
	PLL: "RUR'U'R'FR2U'R'U'RUR'F'",
};
const group = (category: keyof typeof WRITTEN) => [{subset: 'All', algorithms: [{name: 'One', algorithm: WRITTEN[category]}]}];

jest.mock('../../../../components/trainer/hooks/useAlgorithmData', () => ({
	initializeDefaultAlgorithms: async () => undefined,
	getSavedAlgorithms: () => ({OLL: group('OLL'), PLL: group('PLL')}),
	getBestTime: () => null,
	getLearnedStatus: () => 0,
}));

describe('the cases of the practices', () => {
	it('have their algorithm as the trainer writes it: marks and times are kept under that text', async () => {
		const flow = await createFlowDrill({target: null});
		expect(flow.view.oll.algorithm).toBe("R U R' U' R' F R F'");
		expect(flow.view.oll.algorithm).toBe(trainerAlgText(WRITTEN.OLL));

		const [card] = await endlessCards('PLL', 'all');
		expect(card.algorithm).toBe(trainerAlgText(WRITTEN.PLL));
	});

	it("of a set are its picked rows, or all of them, with the set's own algorithms, and only the 3x3 ones", () => {
		const row = (category: string, case_name: string, algorithm: string, position: number) => ({
			category, case_name, algorithm, position, subset: '',
		});
		const set = {
			id: '1', code: 'Aa1Bb2Cc3D', name: 'Mine', owner_name: 'me', is_owner: true,
			items: [
				row('PLL', 'One', "R2 U R U R' U' R' U' R' U R'", 0),
				row('2x2 CLL', 'Sune 1', "R U R' U R U2 R'", 1),
				row('OLL', 'One', "F R U R' U' F'", 2),
			],
		};
		const algorithms = (picked: string[]) => endlessSetCards(set, picked).map(({algorithm}) => algorithm);
		expect(algorithms([])).toEqual(["R2 U R U R' U' R' U' R' U R'", "F R U R' U' F'"]);
		expect(algorithms(['OLL::One', '2x2 CLL::Sune 1'])).toEqual(["F R U R' U' F'"]);
		expect(algorithms(['2x2 CLL::Sune 1'])).toEqual([]);
	});
});
