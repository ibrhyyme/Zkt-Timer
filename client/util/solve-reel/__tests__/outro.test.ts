import {OUTRO_FADE_SEC, outroPose} from '../outro';

describe('outroPose', () => {
	it('starts on the card and covers it once the fade is over', () => {
		expect(outroPose(0).ground).toBe(0);
		expect(outroPose(OUTRO_FADE_SEC).ground).toBe(1);
	});
});
