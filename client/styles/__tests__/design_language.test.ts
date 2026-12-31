import fs from 'fs';
import path from 'path';

// Guard for the design language in styles/tokens.scss. The app read as AI-made because
// every page reinvented its own button, modal and card, each with a blur, a gradient or
// a glow on top. The shared primitives are now flat; these checks keep them flat and stop
// the rest of the stylesheet from growing new effects while the pages are migrated.
//
// The counts are a ratchet: they may only go down. When a migration removes blurs or
// gradients, lower the matching number here in the same change so the gain is locked in.

const CLIENT = path.resolve(__dirname, '../..');

const BASELINE = {
	// 26: the login/signup scene (zkt_auth) lost its orbs, halo, glass card, gradient button and glows (2026-11-26).
	// 24: the trainer's study screen lost its two glass panels (2026-12-27).
	// 17: the room, Offline Battle and the profile went onto the shared values (2026-12-30).
	scssBackdropBlur: 17,
	// 157: the competitions pages lost their loading-bar, search and skeleton gradients (2026-11-11).
	// 138: the same auth scene pass (2026-11-26). 139: one back on purpose, the black contact
	// shadow under the auth cube (owner-approved the same day; a shadow, not a halo).
	// 138: the messages list lost its gradient row divider (2026-12-08).
	// 139: the glowing pen tip on the launch logo, dark theme only (owner-approved 2026-12-27).
	// 134: the room, Offline Battle and the profile went onto the shared values (2026-12-30).
	scssGradient: 134,
	// 0: the room, Offline Battle and the profile went onto the shared values (2026-12-30).
	tsxBackdropBlur: 0,
	tsxBgGradient: 2,
	tsxInlineEffect: 6,
	// Added 2026-11-04, counted after the Timer, Sessions, Solves and Stats pass.
	// 553: the admin dashboard's five corners went onto tokens with the growth report (2026-11-04).
	// 548: the edge drawer cells, the Beta tag and Quick Settings' tabs, back button and
	// scrollbar lost their own corners (hairline grid, 2026-11-07).
	// 544: the switch copies went onto common/switch/Switch (2026-11-07).
	// 535: the solve card's old charts went with the new Overview chart (2026-11-07).
	// 533: the competition list row and its old ZKT badge went onto tokens (2026-11-09).
	// 443: the whole competitions section (list, competition, live, schedule) and the
	// calendar button went onto tokens (2026-11-11).
	// 425: the auth scene went onto the corner tokens (2026-11-26).
	// 401: the messages page went onto the corner tokens (2026-12-08).
	// 387: the admin panel rework (nav rail, site settings, users, user page) went onto tokens (2026-12-13).
	// 385: the trainer menu replaced the landing cards (2026-12-27); shadows and --button-color below too.
	// 330: the room, Offline Battle and the profile went onto the shared values (2026-12-30).
	scssHandRadius: 330,
	// 116: the WCA loading bar's glow went (2026-11-11).
	// 103: the auth scene's glows went (2026-11-26).
	// 102: the messages page's thread menu took zt-menu-panel (2026-12-08).
	// 83: the room, Offline Battle and the profile went onto the shared values (2026-12-30).
	scssDropShadow: 83,
	// 65: the admin user page lost its fixed Tailwind colours (2026-12-13).
	// 34: the room, Offline Battle and the profile went onto the shared values (2026-12-30).
	tsxFixedTailwindColor: 34,
	// 116: the competition list row's hover lost --button-color (2026-11-09).
	// 103: the competitions section's rows and the calendar button left --button-color (2026-11-11).
	// 90: the messages page's surfaces left --button-color (2026-12-08).
	// 88: the admin user page's surfaces left --button-color (2026-12-13).
	// 76: the trainer's category page became a table (2026-12-27).
	// 66: and its study screen took the control surface (2026-12-27).
	// 60: the room, Offline Battle and the profile went onto the shared values (2026-12-30).
	scssButtonColor: 60,
	// 10: the room, Offline Battle and the profile went onto the shared values (2026-12-30).
	tsxButtonColor: 10,
	// 65: the admin panel rework (2026-12-13).
	// 56: the announcement window and its admin form (2026-12-30).
	// 45: the room, Offline Battle and the profile went onto the shared values (2026-12-30).
	tsxRoundedXl: 45,
};

function stripComments(src: string): string {
	return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function files(dir: string, ext: string): string[] {
	const out: string[] = [];
	for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name === 'node_modules' || entry.name === '__tests__' || entry.name === '@types') continue;
			out.push(...files(full, ext));
		} else if (entry.name.endsWith(ext)) {
			out.push(full);
		}
	}
	return out;
}

function count(paths: string[], re: RegExp, strip = true): number {
	let n = 0;
	for (const p of paths) {
		const src = fs.readFileSync(p, 'utf8');
		n += ((strip ? stripComments(src) : src).match(re) || []).length;
	}
	return n;
}

/** Counts the declarations captured by `re` (group 1 = the value) that `bad` flags. */
function countDecls(paths: string[], re: RegExp, bad: (value: string) => boolean): number {
	let n = 0;
	for (const p of paths) {
		for (const m of stripComments(fs.readFileSync(p, 'utf8')).matchAll(re)) {
			if (bad(m[1].trim())) n++;
		}
	}
	return n;
}

// A corner is a token, 0, a circle or the pill value. A calc() built on a token (an inner
// corner one hairline smaller) is still the token.
const RADIUS_OK = /^(\$zt-radius-[\w-]+|0(px)?|50%|999px|inherit|initial|unset|!important)$/;

function isHandRadius(value: string): boolean {
	if (/calc\([^)]*\$zt-radius-/.test(value)) return false;
	return value.split(/[\s/]+/).some((part) => part && !RADIUS_OK.test(part));
}

// A shadow layer with a blur radius that is not inset: what makes a flat surface float or
// glow. Hairline frames (0 0 0 1px) and inset tints have no blur and are not counted; the
// float token ($zt-shadow-float) is a variable and is not a literal here.
function isDropShadow(value: string): boolean {
	const layers = value.split(/,(?![^(]*\))/);
	return layers.some((layer) => {
		const l = layer.trim();
		if (/^inset\b/.test(l) || /\binset$/.test(l)) return false;
		// Colours (rgba(...), var(...)) out; a $variable length reads as a non-zero length.
		const lengths = l.replace(/[\w-]*\([^()]*(\([^()]*\)[^()]*)*\)/g, ' ').replace(/\$[\w-]+/g, '1px');
		const nums = lengths.match(/-?\d*\.?\d+(px|rem|em)?/g) || [];
		return nums.length >= 3 && parseFloat(nums[2]) > 0;
	});
}

const read = (rel: string) => stripComments(fs.readFileSync(path.join(CLIENT, rel), 'utf8'));

const scss = files(CLIENT, '.scss');
const tsx = files(CLIENT, '.tsx');

describe('design language: shared primitives stay flat', () => {
	const PRIMITIVES = [
		'components/common/button/Button.scss',
		'components/common/modal/Modal.scss',
		'components/common/modal/modal_header/ModalHeader.scss',
		'components/common/icon_button/IconButton.scss',
		'components/common/choice_group/ChoiceGroup.scss',
		'components/common/tab_bar/TabBar.scss',
	];

	it.each(PRIMITIVES)('%s has no blur, gradient or hand-written radius', (rel) => {
		const src = read(rel);
		expect(src).not.toMatch(/backdrop-filter\s*:\s*blur/);
		expect(src).not.toMatch(/(linear|radial)-gradient\(/);
		// Corners come from $zt-radius-*; 0 is allowed for the full-screen states.
		const radii = src.match(/border-radius\s*:\s*[^;]+/g) || [];
		for (const decl of radii) {
			expect(decl).toMatch(/\$zt-radius-|:\s*0(\s|!|$)/);
		}
	});

	it('dark-glass no longer blurs', () => {
		const config = read('styles/config.scss');
		const mixin = config.slice(config.indexOf('@mixin dark-glass'));
		expect(mixin.slice(0, mixin.indexOf('}'))).not.toMatch(/backdrop-filter/);
	});

	it('the nav indicator is the user accent, not a fixed gradient', () => {
		const nav = read('components/layout/header_nav/HeaderNav.scss');
		const start = nav.indexOf('&__indicator');
		expect(start).toBeGreaterThan(-1);
		const indicator = nav.slice(start);
		const rule = indicator.slice(0, indicator.indexOf('}'));
		expect(rule).toMatch(/rgb\(var\(--primary-color\)\)/);
		expect(rule).not.toMatch(/gradient|box-shadow/);
	});
});

describe('design language: every menu has one source', () => {
	const MENUS = [
		'components/timer/header_control/FancyDropdown.scss',
		'components/timer/header_control/BucketPicker.scss',
		'components/common/inputs/dropdown/Dropdown.scss',
		'components/common/dropdown/OldDropdown.scss',
		'components/layout/nav/account_dropdown/AccountDropdown.scss',
		'components/solves/cube_filter/CubeFilterPicker.scss',
		'components/timer/tiles/TileMenu.scss',
		'components/quick-controls/SettingsDropdown.scss',
		'components/rooms/EditRoomDropdown.scss',
		'components/admin/Admin.scss',
		'components/admin/site_config/FeatureAccessControl.scss',
		'components/battle/Battle.scss',
		'components/rooms/RoomCard.scss',
		'components/common/action_menu/ActionMenu.scss',
		'components/rooms/FriendlyRoom.scss',
		'components/solves/Solves.scss',
		'components/common/color_picker/ColorPicker.scss',
		'components/trainer/panels/algorithm_selector/CasePage.scss',
	];

	it.each(MENUS)('%s takes its panel from zt-menu-panel', (rel) => {
		expect(read(rel)).toMatch(/@include zt-menu-panel/);
	});

	it('no native select: the browser draws its list, so it can never match the menus', () => {
		expect(count(tsx, /<select[\s>]/g)).toBe(0);
	});

	it('the set screens open the shared action menu, not a modal of their own', () => {
		expect(read('components/trainer/sets/set_actions.tsx')).toMatch(/useActionMenu/);
		expect(read('components/trainer/sets/parts.tsx')).not.toMatch(/function ActionSheet/);
	});

	it('the timer type menu is a FancyDropdown, not a copy of it', () => {
		const src = read('components/timer/header_control/TimerTypePicker.tsx');
		expect(src).toMatch(/FancyDropdown/);
		expect(src).not.toMatch(/@radix-ui/);
	});
});

describe('design language: phone menus stay small', () => {
	it('no menu spreads across a phone', () => {
		const panel = read('components/timer/header_control/FancyDropdown.scss');
		expect(panel).not.toMatch(/100vw - #\{2/);
		expect(panel).toMatch(/\$zt-menu-max-w-phone/);
		expect(panel).toMatch(/\$zt-menu-max-h-phone/);
	});
});

describe('design language: framed pages share one sheet', () => {
	it.each([
		'components/settings/page/SettingsPage.scss',
		'components/account/Account.scss',
		'components/help/Help.scss',
	])('%s takes its frame from zt-sheet', (rel) => {
		const src = read(rel);
		expect(src).toMatch(/@include zt-sheet;/);
		expect(src).toMatch(/@include zt-sheet-band;/);
	});

	it('the sheet has one fixed height: its content scrolls, not the page', () => {
		const tokens = read('styles/tokens.scss');
		const mixin = tokens.slice(tokens.indexOf('@mixin zt-sheet {'));
		expect(mixin.slice(0, mixin.indexOf('}'))).toMatch(/height: \$zt-sheet-height/);
	});

	it.each([
		'components/settings/page/SettingsPage.scss',
		'components/account/Account.scss',
		'components/help/Help.scss',
	])('%s scrolls its content column', (rel) => {
		expect(read(rel)).toMatch(/@include zt-sheet-content;/);
	});
});

describe('design language: no new effects (ratchet)', () => {
	it('backdrop blur in SCSS does not grow', () => {
		expect(count(scss, /backdrop-filter\s*:\s*blur/g)).toBeLessThanOrEqual(BASELINE.scssBackdropBlur);
	});

	it('gradients in SCSS do not grow', () => {
		expect(count(scss, /(linear|radial)-gradient\(/g)).toBeLessThanOrEqual(BASELINE.scssGradient);
	});

	it('Tailwind backdrop-blur in TSX does not grow', () => {
		expect(count(tsx, /\bbackdrop-blur(-[a-z0-9]+)?\b/g, false)).toBeLessThanOrEqual(BASELINE.tsxBackdropBlur);
	});

	it('Tailwind bg-gradient in TSX does not grow', () => {
		expect(count(tsx, /\bbg-gradient-to-[a-z]+\b/g, false)).toBeLessThanOrEqual(BASELINE.tsxBgGradient);
	});

	it('inline blur or gradient styles in TSX do not grow', () => {
		expect(count(tsx, /backdropFilter|linear-gradient\(/g, false)).toBeLessThanOrEqual(BASELINE.tsxInlineEffect);
	});

	it('hand-written corners in SCSS do not grow', () => {
		expect(countDecls(scss, /border(?:-[a-z]+)*-radius\s*:\s*([^;{}]+)/g, isHandRadius)).toBeLessThanOrEqual(
			BASELINE.scssHandRadius
		);
	});

	it('drop shadows outside the float token do not grow', () => {
		expect(countDecls(scss, /box-shadow\s*:\s*([^;{}]+)/g, isDropShadow)).toBeLessThanOrEqual(
			BASELINE.scssDropShadow
		);
	});

	it('fixed Tailwind palette colours in TSX do not grow', () => {
		expect(count(tsx, /\bbg-(?:blue|green|red|yellow)-\d{2,3}\b/g, false)).toBeLessThanOrEqual(
			BASELINE.tsxFixedTailwindColor
		);
	});

	it('--button-color does not spread to new surfaces', () => {
		expect(count(scss, /var\(--button-color\)/g)).toBeLessThanOrEqual(BASELINE.scssButtonColor);
		expect(count(tsx, /var\(--button-color\)|\b(?:bg|border|ring|from|to)-button\b/g, false)).toBeLessThanOrEqual(
			BASELINE.tsxButtonColor
		);
	});

	it('card-sized Tailwind corners in TSX do not grow', () => {
		expect(count(tsx, /\brounded(?:-[a-z]{1,2})?-(?:xl|2xl|3xl)\b/g, false)).toBeLessThanOrEqual(
			BASELINE.tsxRoundedXl
		);
	});
});

describe('design language: one on/off switch', () => {
	// The switch was once written by hand in 13 places, so a redesign left old ones behind.
	it('no stylesheet draws its own switch', () => {
		expect(count(scss, /(toggle|switch)-(knob|thumb|track)\b/g)).toBe(0);
	});

	it('no component draws a switch out of Tailwind classes', () => {
		expect(count(tsx, /\bh-[56] w-(9|11)\b[^`]*\brounded-full\b/g)).toBe(0);
	});

	it('the switch says it is one, and its state', () => {
		const src = read('components/common/switch/Switch.tsx');
		expect(src).toMatch(/role="switch"/);
		expect(src).toMatch(/aria-checked=\{on\}/);
	});
});

describe('design language: one close, one button', () => {
	it('the shared Button has no glow prop', () => {
		expect(read('components/common/button/Button.tsx')).not.toMatch(/\bglow\b/);
	});

	it('a desktop modal closes with the X; the written "Done" is the Pro modal\'s alone', () => {
		const users = tsx.filter((p) => /closeButtonText\s*:/.test(fs.readFileSync(p, 'utf8')));
		expect(users.map((p) => path.relative(CLIENT, p).replace(/\\/g, '/'))).toEqual([
			'components/common/pro_only/openProOnlyModal.tsx',
		]);
	});

	it('a phone sheet has no close button, X or written: its handle closes it', () => {
		const modal = read('components/common/modal/Modal.tsx');
		expect(modal).toMatch(/hideCloseButton \|\| phoneSheet\)/);
		expect(modal).toMatch(/<button[^>]*b\('grabber'\)[^>]*data-sheet-handle/);
		const history = read('components/modules/history/history_modal/HistoryModal.scss');
		expect(history).toMatch(/\.zt-modal--sheet \.zt-history-modal__mobile-done,\s*\.zt-modal--sheet \.zt-history-modal__card-bar \{\s*display: none/);
		// The solve and history bodies hide the shell's X by `> button`: never the handle with it.
		for (const rel of ['components/solve_info/SolveInfo.scss', 'components/modules/history/history_modal/HistoryModal.scss']) {
			expect(read(rel)).not.toMatch(/modal__center:has\([^)]*\)\s*>\s*button(?!:not\(\.zt-modal__grabber\))/);
		}
	});
});
