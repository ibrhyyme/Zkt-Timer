import {twistyStickering, twistyVisualization} from '../algorithm_engine';

const globals = globalThis as {document?: unknown};

/** A page whose canvas hands out `gl` as its WebGL context. */
function pageWith(gl: unknown) {
	globals.document = {createElement: () => ({getContext: () => gl})};
}

afterEach(() => {
	delete globals.document;
});

describe('twistyVisualization', () => {
	it('draws in 3D where WebGL works, and gives the test context back', () => {
		const loseContext = jest.fn();
		pageWith({getExtension: () => ({loseContext})});
		expect(twistyVisualization('Megaminx EO')).toBe('3D');
		expect(loseContext).toHaveBeenCalledTimes(1);
	});

	it('draws flat where the browser refuses WebGL, a megaminx from above', () => {
		pageWith(null);
		expect(twistyVisualization('Megaminx EO')).toBe('experimental-2D-LL');
		expect(twistyVisualization('FTO 1L3T')).toBe('2D');
		expect(twistyVisualization('5x5 L2E')).toBe('2D');
	});

	it('keeps every colour on a flat net, and the stickering of a flat megaminx', () => {
		expect(twistyStickering('FTO 1L3T')).toBe('experimental-fto-l3t');
		expect(twistyStickering('FTO 1L3T', '2D')).toBe('full');
		expect(twistyStickering('Megaminx EO', 'experimental-2D-LL')).toBe('EOLL');
	});

	it('asks again every time: a context can be refused later on the same page', () => {
		pageWith({getExtension: () => null});
		expect(twistyVisualization('Megaminx EO')).toBe('3D');
		pageWith(null);
		expect(twistyVisualization('Megaminx EO')).toBe('experimental-2D-LL');
	});
});
