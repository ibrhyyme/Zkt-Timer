/**
 * cubing.js (the Pyraminx, Megaminx and Skewb preview, the trainer's player) builds its styles
 * with `new CSSStyleSheet()` while its module loads and pushes them onto a shadow root's
 * `adoptedStyleSheets`. Safari before 16.4 refuses the constructor ("Illegal constructor") and
 * Chrome before 99 keeps that list frozen, and either one took the whole timer page down. Both
 * are browsers we build for (esbuild.js `target`). Here they get the same two calls backed by
 * plain <style> elements; everywhere else nothing is touched.
 *
 * Imported with the client entry, before cubing.js is loaded.
 */

/** The part of CSSStyleSheet that cubing.js uses: the text is set once, before it is adopted. */
class StyleText {
	cssText = '';

	replaceSync(text: string) {
		this.cssText = text;
	}
}

function worksNatively(): boolean {
	try {
		const root = document.createElement('div').attachShadow({mode: 'open'});
		root.adoptedStyleSheets.push(new CSSStyleSheet());
		return root.adoptedStyleSheets.length === 1;
	} catch {
		return false;
	}
}

/** A list that keeps one <style> in the shadow root for every sheet in it. */
function createSheetList(root: ShadowRoot): StyleText[] {
	const list: StyleText[] = [];
	const elements = new Map<StyleText, HTMLStyleElement>();

	function sync() {
		elements.forEach((element, sheet) => {
			if (list.includes(sheet)) return;
			element.remove();
			elements.delete(sheet);
		});
		for (const sheet of list) {
			if (elements.has(sheet)) continue;
			const element = document.createElement('style');
			element.textContent = sheet.cssText;
			root.appendChild(element);
			elements.set(sheet, element);
		}
	}

	list.push = (...sheets) => {
		const length = Array.prototype.push.apply(list, sheets);
		sync();
		return length;
	};
	list.splice = (...args: any[]) => {
		const removed = Array.prototype.splice.apply(list, args as [number, number]);
		sync();
		return removed;
	};
	return list;
}

if (typeof window !== 'undefined' && typeof ShadowRoot !== 'undefined' && !worksNatively()) {
	const lists = new WeakMap<ShadowRoot, StyleText[]>();
	Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', {
		configurable: true,
		get(this: ShadowRoot) {
			if (!lists.has(this)) lists.set(this, createSheetList(this));
			return lists.get(this);
		},
	});
	Object.defineProperty(window, 'CSSStyleSheet', {value: StyleText, configurable: true, writable: true});
}

export {};
