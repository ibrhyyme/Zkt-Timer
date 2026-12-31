import { configure } from 'react-hotkeys';
import { getTimerStore } from '../../../util/store/getTimer';
import { virtualCubeOwnsKeyboard } from './virtual_cube';

/**
 * Keys that went down while the timer was using the keyboard and have not come up yet.
 *
 * The key that stops the timer is still on its way to the shortcuts when the timer reads as
 * stopped, and the rest of its combination (the Z of Alt+Z) follows while it is held.
 */
const solveKeys = new Set<string>();

/**
 * Keys that may never report their release: Caps Lock on a Mac does so only when it is switched
 * off again, and the language keys of Japanese and Korean keyboards may not at all.
 */
const MODE_KEYS = new Set([
	'CapsLock', 'Alphanumeric', 'Eisu', 'Hankaku', 'Hiragana', 'HiraganaKatakana', 'KanaMode', 'KanjiMode',
	'Katakana', 'Romaji', 'Zenkaku', 'ZenkakuHankaku', 'HangulMode', 'HanjaMode', 'JunjaMode',
]);

/** A solve or an inspection is running, or Space is held to start one. */
function timerUsesKeyboard(): boolean {
	return (
		!!getTimerStore('timeStartedAt') ||
		!!getTimerStore('inInspection') ||
		!!getTimerStore('spaceTimerStarted') ||
		virtualCubeOwnsKeyboard()
	);
}

/**
 * Whether the app's keyboard shortcuts are off. A key pressed for a solve must never change,
 * delete or switch anything, so every timer page shortcut asks here.
 */
export function shortcutsBlocked(): boolean {
	return solveKeys.size > 0 || timerUsesKeyboard();
}

/** Whether this key went down during a solve or an inspection and is still held. */
export function heldSinceSolve(code: string): boolean {
	return solveKeys.has(code);
}

// Set up on load, before any component mounts: react-hotkeys keeps the condition it finds when a
// GlobalHotKeys mounts, and this listener has to see a key before the one that ends the solve.
if (typeof window !== 'undefined') {
	configure({
		ignoreTags: ['input', 'select', 'textarea'],
		ignoreEventsCondition: (e: any) => {
			if (e && e.target && ['input', 'select', 'textarea'].indexOf(e.target.localName) > -1) {
				return true;
			}
			// Escape gives up an inspection, so it works in the middle of one. Not during a solve:
			// react-hotkeys would keep the press from the page's own listeners.
			if (e?.key === 'Escape' && getTimerStore('inInspection') && !getTimerStore('timeStartedAt')) {
				return false;
			}
			return shortcutsBlocked();
		},
	});

	window.addEventListener(
		'keydown',
		(e) => {
			if (!e.repeat && !MODE_KEYS.has(e.key) && shortcutsBlocked()) solveKeys.add(e.code);
		},
		true
	);
	window.addEventListener(
		'keyup',
		(e) => {
			// macOS reports no release for a key let go while Cmd is down.
			if (e.key === 'Meta') solveKeys.clear();
			else solveKeys.delete(e.code);
		},
		true
	);
	window.addEventListener('blur', () => solveKeys.clear());
}
