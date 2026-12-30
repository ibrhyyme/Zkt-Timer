/**
 * `.at()` for the browsers we build for that do not have it (esbuild.js `target`: Chrome and the
 * Android WebView before 92, Safari before 15.4). esbuild rewrites syntax, not missing methods.
 * cubing.js calls it while it prepares a puzzle, so there the Pyraminx, Megaminx and Skewb
 * picture on the timer never appeared. Everywhere else nothing is touched.
 *
 * Imported with the client entry, before cubing.js is loaded.
 */
function at(this: ArrayLike<unknown>, index?: number) {
	const i = Math.trunc(index) || 0;
	return this[i < 0 ? this.length + i : i];
}

for (const proto of [Array.prototype, String.prototype, Object.getPrototypeOf(Int8Array.prototype)]) {
	if (!proto.at) Object.defineProperty(proto, 'at', {value: at, writable: true, configurable: true});
}

// Nothing to hand out; without this TypeScript reads the file as a global script.
export {};
