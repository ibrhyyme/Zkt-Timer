import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {DEFAULT_TRAINER_OPTIONS} from '../../../../../util/trainer/trainer_options_sync';
import type {CheckedAlgorithm} from '../../../types';
import {createTrainerState} from '../../../trainer_reducer';
import SessionStrip from '../SessionStrip';

/* The strip with the case squares and without them (`showCaseBoxes`). */

let mockState: any;
const mockCreate = React.createElement;
jest.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string, {count = ''} = {}) => `${key} ${count}`.trim()})}));
jest.mock('../../../TrainerContext', () => ({useTrainerContext: () => ({state: mockState, dispatch: jest.fn()})}));
jest.mock('../../../common/CasePattern', () => ({__esModule: true, default: () => mockCreate('i')}));
jest.mock('../../../hooks/useAlgorithmData', () => ({getEffectiveTime: ({t}: {t: number}) => t, getLastTimes: () => [{t: 1234}]}));
jest.mock('../../../../../util/hooks/useTrainerDb', () => ({useTrainerDb: () => 0}));
jest.mock('../useStripRoom', () => ({useStripRoom: () => ({width: 500, tile: 40, gap: 0})}));

const card = (name: string): CheckedAlgorithm => ({category: 'PLL', subset: '', name, algorithm: name, bestTime: null});
const strip = (names: string[], showCaseBoxes: boolean, at = 0) => {
	const algorithmQueue = names.map(card);
	mockState = {
		...createTrainerState({...DEFAULT_TRAINER_OPTIONS, showCaseBoxes}, {mode: null, view: 'training'}),
		algorithmQueue,
		queueIndex: at,
		currentAlgorithm: algorithmQueue[at],
	};
	return renderToStaticMarkup(<SessionStrip topFace="U" frontFace="F" />);
};
const arrows = (html: string) => html.match(/aria-label="trainer.study.(previous|next)_case"/g)?.length ?? 0;

describe('the strip over the study screen', () => {
	it('has a square for every case, with the arrows at both ends', () => {
		const html = strip(['A', 'B', 'C', 'D'], true, 2);
		expect(html.match(/zt-trainer__strip-tile[" ]/g)).toHaveLength(4);
		expect(arrows(html)).toBe(2);
	});

	it('without the squares: the place, how many are left, the arrows and the session stay', () => {
		const html = strip(['A', 'B', 'C', 'D'], false, 2);
		expect(html).not.toMatch(/strip-tile|strip-row|<i>/);
		expect(html).toContain('3/4');
		expect(html).toContain('trainer.study.left 1');
		expect(html).toContain('trainer.study.average');
		expect(arrows(html)).toBe(2);
	});

	it('a single case: its last times go with the squares, there is nothing to leaf through', () => {
		expect(strip(['A'], true)).toContain('1.234');
		const html = strip(['A'], false);
		expect(html).not.toContain('1.234');
		expect(html).toContain('trainer.study.single_case');
		expect(arrows(html)).toBe(0);
	});
});
