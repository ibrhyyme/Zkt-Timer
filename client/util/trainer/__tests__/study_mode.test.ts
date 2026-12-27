/** Study mode rules (trainer-sets 2.3): which mode a link, the last pick or nothing opens. */
import {isStudyMode, parseStudyModeParam, resolveStudyMode} from '../study_mode';

describe('study mode', () => {
	it('knows only standard and smart', () => {
		expect(isStudyMode('standard')).toBe(true);
		expect(isStudyMode('smart')).toBe(true);
		expect(isStudyMode('recognition')).toBe(false);
		expect(isStudyMode(undefined)).toBe(false);
	});

	it('reads ?mode= and ignores anything else', () => {
		expect(parseStudyModeParam('?mode=smart')).toBe('smart');
		expect(parseStudyModeParam('?cat=pll&mode=standard')).toBe('standard');
		expect(parseStudyModeParam('?mode=SMART')).toBeNull();
		expect(parseStudyModeParam('?mode=efficiency')).toBeNull();
		expect(parseStudyModeParam('')).toBeNull();
		expect(parseStudyModeParam(null)).toBeNull();
	});

	it('URL first, then lastMode, then Standard', () => {
		expect(resolveStudyMode('smart', 'standard')).toBe('smart');
		expect(resolveStudyMode('standard', 'smart')).toBe('standard');
		expect(resolveStudyMode(null, 'smart')).toBe('smart');
		expect(resolveStudyMode(undefined, undefined)).toBe('standard');
	});
});
