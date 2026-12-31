import { v4 as uuid } from 'uuid';
import { IImportDataContext, ImportableData } from '../ImportData';
import { SolveInput } from '../../../../../@types/generated/graphql';
import { normalizeBucketForImport } from './normalize-bucket';
import { detectEventOfFile } from './detect-cube-from-scramble';
import { getCubeTypeBucketLabel } from '../../../../../util/cubes/util';

const TWISTY_TIMER_CUBETYPE_MAP: Record<string, string> = {
	'222': '222',
	'333': '333',
	'444': '444',
	'555': '555',
	'666': '666',
	'777': '777',
	mega: 'minx',
	pyra: 'pyraminx',
	skewb: 'skewb',
	clock: 'clock',
	sq1: 'sq1',
};

// Filename pattern: Solves_{puzzleType}_{category}_{date}_{time}.txt
const FILENAME_REGEX = /^Solves_(\w+?)_(.+?)_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}\.txt$/;

/**
 * Parse Twisty Timer time string to seconds.
 * Formats: "9.45" → 9.45, "1:23.45" → 83.45
 */
function parseTimeString(timeStr: string): number {
	if (timeStr.includes(':')) {
		const [minutes, seconds] = timeStr.split(':');
		return parseFloat(minutes) * 60 + parseFloat(seconds);
	}

	return parseFloat(timeStr);
}

/**
 * Parse a single CSV line with semicolon delimiter and quote wrapping.
 * Returns array of unquoted field values.
 */
function parseLine(line: string): string[] {
	const fields: string[] = [];
	let current = '';
	let inQuotes = false;

	for (let i = 0; i < line.length; i++) {
		const char = line[i];

		if (char === '"') {
			inQuotes = !inQuotes;
		} else if (char === ';' && !inQuotes) {
			fields.push(current);
			current = '';
		} else {
			current += char;
		}
	}

	fields.push(current);
	return fields;
}

function getCubeTypeFromFilename(filename: string): { cubeType: string; category: string } | null {
	const match = filename.match(FILENAME_REGEX);
	if (!match) return null;

	const ttCode = match[1].toLowerCase();
	const category = match[2];
	const cubeType = TWISTY_TIMER_CUBETYPE_MAP[ttCode];

	if (!cubeType) return null;

	return { cubeType, category };
}

export function parseTwistyTimerData(txt: string, context: IImportDataContext): ImportableData {
	const lines = txt.split('\n').filter((line) => line.trim().length > 0);

	if (lines.length === 0) {
		throw new Error('Empty file. No solves found.');
	}

	// 1) Parse all lines first — scramble detection needs the first valid scramble
	type ParsedRow = { rawTime: number; scramble: string; isDnf: boolean; startedAt: number; endedAt: number };
	const rows: ParsedRow[] = [];

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const fields = parseLine(line);

		if (fields.length < 3) {
			console.warn(`[TwistyTimer] Skipping invalid line ${i + 1}: expected at least 3 fields, got ${fields.length}`);
			continue;
		}

		const timeStr = fields[0];
		const scramble = fields[1].replace(/\s+/g, ' ').trim();
		const dateStr = fields[2];
		const penalty = fields[3]?.trim();

		const isDnf = penalty === 'DNF';
		const rawTime = parseTimeString(timeStr);

		if (isNaN(rawTime)) {
			console.warn(`[TwistyTimer] Skipping line ${i + 1}: invalid time "${timeStr}"`);
			continue;
		}

		const startedAt = new Date(dateStr).getTime();
		const endedAt = startedAt + rawTime * 1000;

		rows.push({ rawTime, scramble, isDnf, startedAt, endedAt });
	}

	if (rows.length === 0) {
		throw new Error('No valid solves found in Twisty Timer file.');
	}

	// 2) Cube type detection priority:
	//    a) User specified in context -> absolute priority
	//    b) Filename pattern (Solves_222_2x2_..._.txt) -> reliable
	//    c) Auto-detect from the scrambles
	//    d) All fail -> '333' default (user can override with CubePicker)
	let cubeType: string | null = null;
	let category = '';

	if (context.cubeType) {
		cubeType = context.cubeType;
	} else if (context.file?.name) {
		const fileInfo = getCubeTypeFromFilename(context.file.name);
		if (fileInfo) {
			cubeType = fileInfo.cubeType;
			category = fileInfo.category;
		}
	}

	if (!cubeType) {
		cubeType = detectEventOfFile(rows.map((r) => r.scramble));
	}

	const finalCubeType = cubeType || '333';

	// Normalize to WCA bucket
	const normalized = normalizeBucketForImport(finalCubeType);
	if (!normalized) {
		const skippedCount = rows.length;
		return {
			solves: [],
			sessions: [],
			skippedSolveCount: skippedCount,
			skippedCubeTypes: { [finalCubeType]: skippedCount },
		};
	}

	const sessionId = uuid();
	const cubeName = getCubeTypeBucketLabel(normalized.cube_type, normalized.scramble_subset);
	// "Normal" is the category every puzzle starts with in Twisty Timer.
	const sessionName = `Twisty Timer - ${cubeName}${category && category !== 'Normal' ? ` ${category}` : ''}`;

	const solves: SolveInput[] = rows.map(r => ({
		time: r.isDnf ? -1 : r.rawTime,
		raw_time: r.rawTime,
		plus_two: false,
		dnf: r.isDnf,
		scramble: r.scramble,
		cube_type: normalized.cube_type,
		scramble_subset: normalized.scramble_subset,
		session_id: sessionId,
		started_at: r.startedAt,
		ended_at: r.endedAt,
	}));

	console.log(`[TwistyTimer] Parsed ${solves.length} solves (bucket: ${normalized.cube_type}/${normalized.scramble_subset}, source: ${cubeType ? 'detected' : 'default'})`);

	// Set sessionIdCubeTypeMap -> ReviewImport renders CubePicker, user can override.
	// Picker shows WCA event ID (333/222/444/...), updateSessionCubeType normalizes.
	const sessionIdCubeTypeMap: Record<string, string> = {
		[sessionId]: normalized.scramble_subset ?? finalCubeType,
	};

	return {
		solves,
		sessions: [
			{
				id: sessionId,
				name: sessionName,
				order: 0,
			},
		],
		sessionIdCubeTypeMap,
	};
}
