import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {DEFAULT_TRAINER_OPTIONS} from '../../../../../util/trainer/trainer_options_sync';
import {createTrainerState} from '../../../trainer_reducer';
import TrainerSmartCube from '../TrainerSmartCube';

/*
 * What stands around the cube: everything while studying and in the endless practices, nothing that helps in
 * Attack (`bare`).
 */

let mockState: any;
const mockCreate = React.createElement;
jest.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string, {moves = ''} = {}) => `${key} ${moves}`.trim()})}));
jest.mock('../../../TrainerContext', () => ({useTrainerContext: () => ({state: mockState, dispatch: jest.fn()})}));
jest.mock('../useHandCube', () => ({useHandCube: () => ({containerRef: {}, cubeRef: {}, stanceRef: {}, secondCube: false})}));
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
