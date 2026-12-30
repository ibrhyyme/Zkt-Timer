import type {TrainerCubeView} from '../../../components/trainer/types';
import {shownCubeView, type CubeScreen} from '../cube_view';
import {DEFAULT_TRAINER_OPTIONS} from '../trainer_options_sync';

const SCREENS: CubeScreen[] = ['study', 'endless', 'attack'];

const shown = (cubeView: TrainerCubeView, screen: CubeScreen, {name = true, moves = true} = {}) =>
	shownCubeView({options: {...DEFAULT_TRAINER_OPTIONS, cubeView, showCaseName: name}, isMoveMasked: !moves}, screen);

describe('what is drawn in the place of the cube', () => {
	it.each(SCREENS)('%s: the 3D cube and the picture as picked, whatever else is on the screen', (screen) => {
		for (const picked of ['3d', '2d'] as const) {
			for (const name of [true, false]) {
				for (const moves of [true, false]) expect(shown(picked, screen, {name, moves})).toBe(picked);
			}
		}
	});

	it('hidden while studying: the case is on the cube in the hand', () => {
		expect(shown('hidden', 'study')).toBe('hidden');
		expect(shown('hidden', 'study', {name: false, moves: false})).toBe('hidden');
	});

	it('hidden in an endless practice: only while its name or its moves tell the case', () => {
		expect(shown('hidden', 'endless')).toBe('hidden');
		expect(shown('hidden', 'endless', {moves: false})).toBe('hidden');
		expect(shown('hidden', 'endless', {name: false})).toBe('hidden');
		expect(shown('hidden', 'endless', {name: false, moves: false})).toBe('2d');
	});

	it('hidden in Attack: the picture, neither name nor moves are shown there', () => {
		expect(shown('hidden', 'attack')).toBe('2d');
	});
});
