import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {DEFAULT_TRAINER_OPTIONS} from '../../../../../util/trainer/trainer_options_sync';
import {createTrainerState} from '../../../trainer_reducer';
import TrainerSmartCube from '../TrainerSmartCube';

/*
 * What stands around the cube: everything while studying and in the endless practices, nothing that helps in
 * Attack (`bare`). And in its place: the 3D cube, the flat picture's place, or nothing.
 */

let mockState: any;
const mockCreate = React.createElement;
jest.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string, {moves = ''} = {}) => `${key} ${moves}`.trim()})}));
jest.mock('../../../TrainerContext', () => ({useTrainerContext: () => ({state: mockState, dispatch: jest.fn()})}));
const mockWanted = jest.fn();
jest.mock('../useHandCube', () => ({
	useHandCube: (_: unknown, wanted: boolean) => {
		mockWanted(wanted);
		return {containerRef: {}, cubeRef: {}, stanceRef: {}, secondCube: false};
	},
}));
jest.mock('../../../../../util/smart_cube/connection_manager', () => ({getSmartCubeManager: jest.fn()}));
jest.mock('../../../hooks/useAlgorithmData', () => ({}));
jest.mock('../../../../../util/hooks/useWakeLock', () => ({useWakeLock: jest.fn()}));
jest.mock('../../../../../util/hooks/useGeneral', () => ({useGeneral: () => []}));
jest.mock('../../../../../util/hooks/useSettings', () => ({useSettings: () => '255,255,255'}));
jest.mock('../../../../timer/time_display/timer_scramble/smart_scramble/ScrambleMoveList', () => ({
	__esModule: true,
	default: ({moves}: {moves: string[]}) => mockCreate('i', null, moves.join(' ')),
	isGreenBaseColor: () => false,
}));

const start = createTrainerState(DEFAULT_TRAINER_OPTIONS, {mode: null, view: 'training'});
const drawn = (over: object, props: object = {}) => {
	mockState = {...start, smartConnected: true, smartPuzzle: '333', userAlg: ['R', 'U', "R'"], ...over};
	return renderToStaticMarkup(<TrainerSmartCube drilled={null} {...props} />);
};
const strayed = {smartPhase: 'solving', matchedMoveCount: 1, badAlg: ['F']};

describe('around the cube', () => {
	it.each([
		['studying', {}],
		['in an endless practice', {tell: jest.fn()}],
	])('%s: the moves, the first turn, the way back from a mistake', (_, props) => {
		const ready = drawn({smartPhase: 'ready'}, props);
		expect(ready).toContain("<i>R U R&#x27;</i>");
		expect(ready).toContain('trainer.ble_make_first_move');
		expect(drawn(strayed, props)).toContain("trainer.smart_fix F&#x27;");
		expect(drawn({smartPhase: 'ready', smartConnected: false}, props)).toContain('trainer.drill.connect_title');
	});

	it('in Attack: the cube and how to hold it, no word that helps', () => {
		const attack = {tell: jest.fn(), bare: true};
		const ready = drawn({smartPhase: 'ready'}, attack);
		expect(ready).toContain('smart-cube-viewer');
		expect(ready).toContain('smart-hold');
		for (const over of [{smartPhase: 'ready'}, strayed, {smartPhase: 'ready', smartConnected: false}]) {
			expect(drawn(over, attack)).toBe(ready);
		}
		expect(ready).not.toMatch(/<i>|trainer\./);
	});
});

describe('in the place of the cube', () => {
	const view = (cubeView: string, over: object = {}, props: object = {}) => {
		const html = drawn({smartPhase: 'ready', showCameraPad: true, options: {...start.options, cubeView}, ...over}, props);
		return {html, engine: mockWanted.mock.lastCall[0]};
	};

	it('the 3D cube is built only where it is shown, and the camera pad is only there', () => {
		expect(view('3d')).toEqual({html: expect.stringMatching(/smart-cube-viewer.*smart-camera-pad/), engine: true});
		for (const cubeView of ['2d', 'hidden']) {
			const {html, engine} = view(cubeView);
			expect(engine).toBe(false);
			expect(html).not.toMatch(/smart-cube-viewer|smart-camera-pad/);
		}
	});

	it('hidden: no place is kept, the moves and how to hold the cube are still told', () => {
		const {html} = view('hidden');
		expect(html).not.toContain('smart-cube-wrapper');
		expect(html).toContain("<i>R U R&#x27;</i>");
		expect(html).toContain('smart-hold');
		expect(html).toContain('trainer.ble_make_first_move');
	});

	it('hidden in Attack: the place of the picture is there', () => {
		const {html, engine} = view('hidden', {}, {tell: jest.fn(), bare: true});
		expect(html).toContain('smart-cube-wrapper');
		expect(engine).toBe(false);
	});
});

it('while the cube is scrambled the algorithm is there too, waiting; hidden moves stay hidden', () => {
	expect(drawn({smartPhase: 'scrambling'})).toMatch(/smart-moves--waiting[^>]*><i>R U R/);
	expect(drawn({smartPhase: 'ready'})).not.toContain('smart-moves--waiting');
	expect(drawn({smartPhase: 'scrambling', isMoveMasked: true})).toContain('smart-moves--hidden');
});
