import fs from 'fs';
import path from 'path';
import {TraceMap, originalPositionFor} from '@jridgewell/trace-mapping';
import {logger} from '../../services/logger';
import {formatFrame, parseStack, ResolvedFrame, StackFrame} from './stack';

/**
 * Turns minified frames of the main bundle back into source file and line.
 *
 * The map is written by esbuild.js into sourcemaps/ (repo root, /app/sourcemaps in the
 * image), never into dist/: dist/ is served publicly and copied into the native bundle
 * and the OTA zip. Only the map of the running build exists, so a report resolves only
 * when its release matches this server's RELEASE_NAME; older ones keep the raw stack.
 */
const MAP_FILE = path.join(process.cwd(), 'sourcemaps', 'app.min.js.map');
const BUNDLE_FILE = /\/dist\/app\.min\.js(?:[?#]|$)/;

let traceMap: TraceMap | null | undefined; // undefined = not loaded yet, null = none

function getTraceMap(): TraceMap | null {
	if (traceMap !== undefined) return traceMap;
	try {
		traceMap = new TraceMap(fs.readFileSync(MAP_FILE, 'utf8'));
	} catch (e) {
		// Dev builds are not minified and write no map; that is the normal case there.
		traceMap = null;
	}
	// Outside the try: the logger is set up by initLogger(), and a logging failure must
	// not pass for a missing map.
	logger?.info('[ClientCrash] source map ' + (traceMap ? 'loaded' : 'not found'), {file: MAP_FILE});
	return traceMap;
}

/** esbuild writes sources relative to dist/ ("../client/..."). */
function cleanSource(source: string): string {
	return source.replace(/^(\.\.\/)+/, '');
}

export function canResolve(release: string | null): boolean {
	const own = process.env.RELEASE_NAME;
	return !!own && release === own && !!getTraceMap();
}

export function resolveFrame(frame: StackFrame): ResolvedFrame | null {
	const map = getTraceMap();
	if (!map || !BUNDLE_FILE.test(frame.file)) return null;
	// Browser columns are 1-based, trace-mapping's are 0-based.
	const pos = originalPositionFor(map, {line: frame.line, column: Math.max(0, frame.column - 1)});
	if (!pos.source) return null;
	return {fn: frame.fn, source: cleanSource(pos.source), line: pos.line, column: pos.column + 1, name: pos.name};
}

export interface ResolvedStack {
	frames: StackFrame[];
	resolved: Array<ResolvedFrame | null>;
	/** Readable stack, or null when nothing resolved. */
	text: string | null;
}

// "    at span (<anonymous>)" in a component stack (Chrome, React), "span@" in Safari and Firefox.
const PAGE_ELEMENT = /^\s*(?:at ([a-z][a-z0-9-]*) \(<anonymous>\)|([a-z][a-z0-9-]*)@)\s*$/;

export function resolveStack(stack: string, release: string | null): ResolvedStack {
	const frames = parseStack(stack);
	if (!frames.length || !canResolve(release)) {
		return {frames, resolved: frames.map(() => null), text: null};
	}
	const resolved = frames.map(resolveFrame);
	if (!resolved.some(Boolean)) return {frames, resolved, text: null};
	// Page elements have no position to resolve, yet in a hydration error they are the only
	// thing that says which element did not match.
	let next = 0;
	const text = stack.split('\n').flatMap((line) => {
		const [frame] = parseStack(line);
		if (frame) return [formatFrame(resolved[next++] || frame)];
		const element = line.match(PAGE_ELEMENT);
		return element ? [`at <${element[1] || element[2]}>`] : [];
	}).join('\n');
	return {frames, resolved, text};
}
