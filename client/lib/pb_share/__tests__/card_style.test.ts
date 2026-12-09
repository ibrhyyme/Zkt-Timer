import {
	averageParts,
	countedSolves,
	hexToRgba,
	normalizePbCardStyle,
	normalizePbCardTemplates,
	resolveCardBackground,
	resolveCardPreset,
	rgbToHex,
} from '../card_style';
import { wrapWords } from '../render_card';

describe('normalizePbCardStyle', () => {
	it('keeps valid fields and lowercases colours', () => {
		expect(
			normalizePbCardStyle({
				background: 'preset',
				preset: 'galaxy',
				font: 'serif',
				textColor: '#FFAA00',
				accentColor: '#246bfd',
				bgColor: '#000000',
				showScramble: false,
				showName: true,
				scrambleView: '3d',
			})
		).toEqual({
			background: 'preset',
			preset: 'galaxy',
			font: 'serif',
			textColor: '#ffaa00',
			accentColor: '#246bfd',
			bgColor: '#000000',
			showScramble: false,
			showName: true,
			scrambleView: '3d',
		});
	});

	it('drops anything malformed so it follows the timer', () => {
		expect(
			normalizePbCardStyle({
				background: 'video',
				preset: 'nope',
				font: 'comic',
				textColor: 'red',
				accentColor: '#12345',
				showDate: 'yes',
				scrambleView: '4d',
			})
		).toEqual({});
		expect(normalizePbCardStyle(null)).toEqual({});
		expect(normalizePbCardStyle('x')).toEqual({});
	});
});

describe('normalizePbCardTemplates', () => {
	it('keeps at most five valid templates and a selection that exists', () => {
		const templates = [1, 2, 3, 4, 5, 6].map((i) => ({ id: `t${i}`, name: `  Name ${i}  `, style: { font: 'mono' } }));
		const out = normalizePbCardTemplates({ templates, selected: 't6' });
		expect(out.templates.map((t) => t.id)).toEqual(['t1', 't2', 't3', 't4', 't5']);
		expect(out.templates[0]).toEqual({ id: 't1', name: 'Name 1', style: { font: 'mono' } });
		expect(out.selected).toBeNull();
		expect(normalizePbCardTemplates({ templates, selected: 't2' }).selected).toBe('t2');
	});

	it('drops entries without an id, duplicates and anything not an object', () => {
		const out = normalizePbCardTemplates({
			templates: [null, 'x', { name: 'no id' }, { id: 'a', name: 'A', style: { font: 'comic' } }, { id: 'a', name: 'dup' }],
		});
		expect(out).toEqual({ templates: [{ id: 'a', name: 'A', style: {} }], selected: null });
		expect(normalizePbCardTemplates(null)).toEqual({ templates: [], selected: null });
	});
});

describe('resolveCardBackground', () => {
	const none = { preset: null, hasUpload: false };
	const scene = { preset: 'liquid' as const, hasUpload: true };
	const upload = { preset: null, hasUpload: true };

	it('follows the timer when the user picked nothing', () => {
		expect(resolveCardBackground({}, none)).toBe('theme');
		expect(resolveCardBackground({}, scene)).toBe('preset');
		expect(resolveCardBackground({}, upload)).toBe('photo');
	});

	it('uses the pick, except a photo the timer no longer has', () => {
		expect(resolveCardBackground({ background: 'theme' }, scene)).toBe('theme');
		expect(resolveCardBackground({ background: 'preset' }, none)).toBe('preset');
		expect(resolveCardBackground({ background: 'photo' }, upload)).toBe('photo');
		expect(resolveCardBackground({ background: 'photo' }, none)).toBe('theme');
	});

	it('picks the scene: the user, then the timer, then aurora', () => {
		expect(resolveCardPreset({ preset: 'waves' }, scene)).toBe('waves');
		expect(resolveCardPreset({}, scene)).toBe('liquid');
		expect(resolveCardPreset({}, none)).toBe('aurora');
	});
});

describe('averageParts', () => {
	const fmt = (t: number) => t.toFixed(2);

	it('puts best and worst in parentheses, oldest first', () => {
		const solves = [
			{ time: 11.35, ended_at: 4 },
			{ time: 13.41, ended_at: 5 },
			{ time: 10.94, ended_at: 1 },
			{ time: 9.98, ended_at: 2 },
			{ time: 11.52, ended_at: 3 },
		];
		expect(averageParts(solves, fmt).map((p) => p.text)).toEqual(['10.94', '(9.98)', '11.52', '11.35', '(13.41)']);
	});

	it('counts a DNF as the worst', () => {
		const solves = [
			{ time: 10, ended_at: 1 },
			{ time: 9, ended_at: 2, dnf: true },
			{ time: 11, ended_at: 3 },
			{ time: 12, ended_at: 4 },
			{ time: 8, ended_at: 5 },
		];
		expect(averageParts(solves, fmt).map((p) => p.text)).toEqual(['10.00', '(DNF)', '11.00', '12.00', '(8.00)']);
	});

	it('trims two different solves when all times are equal', () => {
		const solves = [1, 2, 3, 4, 5].map((i) => ({ time: 10, ended_at: i }));
		expect(averageParts(solves, fmt).filter((p) => p.trimmed)).toHaveLength(2);
	});

	it('trims one from each end of an Ao12 and keeps each scramble', () => {
		const times = [12, 11, 15, 10, 13, 9, 14, 16, 12.5, 11.5, 10.5, 13.5];
		const solves = times.map((time, i) => ({ time, ended_at: i, scramble: `S${i}` }));
		const parts = averageParts(solves, fmt);
		expect(parts.filter((p) => p.trimmed).map((p) => p.text)).toEqual(['(9.00)', '(16.00)']);
		expect(parts.map((p) => p.scramble)).toEqual(times.map((_, i) => `S${i}`));
	});
});

describe('countedSolves', () => {
	it('drops the same solves the card puts in parentheses', () => {
		const solves = [
			{ time: 12.16, ended_at: 1 },
			{ time: 8.59, ended_at: 2 },
			{ time: 11.62, ended_at: 3 },
			{ time: 9.47, ended_at: 4 },
			{ time: 12.93, ended_at: 5 },
		];
		expect(countedSolves(solves).map((s) => s.time)).toEqual([12.16, 11.62, 9.47]);
	});

	it('drops a DNF as the worst', () => {
		const solves = [10, 11, 12, 13, 9].map((time, i) => ({ time, ended_at: i, dnf: i === 1 }));
		expect(countedSolves(solves).map((s) => s.time)).toEqual([10, 12, 13]);
	});
});

describe('colour helpers', () => {
	it('converts between hex and rgb', () => {
		expect(hexToRgba('#ff8000', 0.5)).toBe('rgba(255, 128, 0, 0.5)');
		expect(rgbToHex([18, 20, 28])).toBe('#12141c');
	});
});

describe('wrapWords', () => {
	it('breaks at spaces without passing the width', () => {
		const measure = (t: string) => t.length;
		expect(wrapWords(measure, "R U R' U' F2 D", 6)).toEqual(["R U R'", "U' F2", 'D']);
	});
});
