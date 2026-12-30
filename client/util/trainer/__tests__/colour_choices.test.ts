import {colourChoices, getEffectiveOrientation, pickColour} from '../algorithm_engine';

describe('colourChoices', () => {
	it('asks for the top only where the front follows from it', () => {
		for (const category of ['PLL', 'OLL', 'COLL', '2x2 CLL', '4x4 PLL Parity']) {
			expect({category, ...colourChoices([category])}).toEqual({category, top: true, front: false});
		}
	});

	it('asks for the front too as soon as one category of a set is drawn by it', () => {
		expect(colourChoices(['F2L'])).toEqual({top: true, front: true});
		expect(colourChoices(['PLL', 'OLL', 'F2L'])).toEqual({top: true, front: true});
		expect(colourChoices(['Megaminx PLL', 'PLL'])).toEqual({top: true, front: false});
	});

	it('offers nothing without a cube', () => {
		expect(colourChoices([])).toEqual({top: false, front: false});
		expect(colourChoices(['Megaminx PLL', 'Pyraminx L4E', 'SQ1 PBL'])).toEqual({top: false, front: false});
	});
});

describe('pickColour', () => {
	const off = {topFace: 'B', frontFace: 'R', whiteOnBottom: false} as const;
	const whiteDown = {...off, whiteOnBottom: true};

	it('keeps the front while it fits the new top, else takes the usual one', () => {
		expect(pickColour(off, 'top', 'D')).toEqual({topFace: 'D', frontFace: 'R', whiteOnBottom: false});
		expect(pickColour(off, 'top', 'L')).toEqual({topFace: 'L', frontFace: 'F', whiteOnBottom: false});
		expect(pickColour(off, 'front', 'U')).toEqual({topFace: 'B', frontFace: 'U', whiteOnBottom: false});
	});

	it('ends "White on Bottom", so what was picked is what is studied', () => {
		for (const [side, face, seen] of [
			['top', 'B', {topFace: 'B', frontFace: 'U'}],
			['top', 'R', {topFace: 'R', frontFace: 'F'}],
			['front', 'L', {topFace: 'D', frontFace: 'L'}],
		] as const) {
			expect(getEffectiveOrientation({...whiteDown, ...pickColour(whiteDown, side, face)})).toEqual(seen);
		}
	});
});
