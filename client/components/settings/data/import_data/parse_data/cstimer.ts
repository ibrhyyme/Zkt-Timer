import {IImportDataContext, ImportableData} from '../ImportData';
import {v4 as uuid} from 'uuid';
import {SessionInput, SolveInput} from '../../../../../@types/generated/graphql';
import {normalizeBucketForImport} from './normalize-bucket';
import {detectCubeFromScramble, LAST_LAYER} from './detect-cube-from-scramble';

// csTimer scrType -> Zkt-Timer flat WCA event ID.
// All WCA variants (oh/bld/fm/mirror/cll/eg/method-trainers) fall back to parent event.
// normalizeBucketForImport converts this value to WCA bucket (cube_type='wca' + subset).
// scrType NOT in this map -> session skip + reported.
const CSTIMER_ZKTTIMER_CUBETYPE_MAP: Record<string, string> = {
	// 3x3 and all 3x3 methods/variants -> 333
	'333': '333',
	'333wca': '333',
	'333o': '333',
	'333oh': '333',
	'333ft': '333',
	'333fm': '333',
	'333bf': '333',
	'333bld': '333',
	'333ni': '333',
	'333mbld': '333',
	'333noob': '333',
	'333mirror': '333',
	lsemu: '333',
	lsll: '333',
	cll: '333',
	ll: '333',
	pll: '333',
	oll: '333',
	eo: '333',
	roux: '333',
	f2l: '333',
	cmll: '333',
	cmll2: '333',

	// 2x2 and all variants -> 222
	'222': '222',
	'222o': '222',
	'222so': '222',
	'222nb': '222',
	'222oh': '222',
	'222eg': '222',
	'222eg0': '222',
	'222eg1': '222',
	'222eg2': '222',
	'222tcll': '222',
	'222cll': '222',
	'222lbl': '222',
	'2223': '222',

	// 4x4 -> 444
	'444': '444',
	'444wca': '444',
	'444m': '444',
	'444yj': '444',
	'444bld': '444',
	'444bl': '444',
	'4edge': '444',

	// 5x5 -> 555
	'555': '555',
	'555wca': '555',
	'555bld': '555',
	'555bl': '555',
	'5edge': '555',

	// 6x6 -> 666
	'666': '666',
	'666wca': '666',
	'666p': '666',
	'666s': '666',
	'666si': '666',
	'6edge': '666',

	// 7x7 -> 777
	'777': '777',
	'777wca': '777',
	'777p': '777',
	'777s': '777',
	'777si': '777',
	'7edge': '777',

	// Megaminx family -> minx
	mgmp: 'minx',
	mgmo: 'minx',
	mgmc: 'minx',
	mgms2l: 'minx',
	klmso: 'minx',
	klmp: 'minx',
	mlsll: 'minx',
	minx2g: 'minx',

	// Pyraminx family -> pyraminx
	pyrso: 'pyraminx',
	pyro: 'pyraminx',
	pyrm: 'pyraminx',
	pyrl4e: 'pyraminx',
	pyr4c: 'pyraminx',
	pyrnb: 'pyraminx',
	mpyr: 'pyraminx',
	mpyrso: 'pyraminx',

	// Skewb family -> skewb
	skbso: 'skewb',
	skbo: 'skewb',
	skb: 'skewb',
	skbnb: 'skewb',

	// Square-1 family -> sq1
	sqrs: 'sq1',
	sq1t: 'sq1',
	sq1h: 'sq1',
	sqrcsp: 'sq1',
	sq1pll: 'sq1',
	sq2: 'sq1',
	ssq1t: 'sq1',
	bsq: 'sq1',

	// Clock family -> clock
	clkwca: 'clock',
	clkwcab: 'clock',
	clknf: 'clock',
	clk: 'clock',
	clko: 'clock',
	clkc: 'clock',
	clke: 'clock',
};

// Penalty (-1 = DNF, 2000 = +2), Solve Time
type CsTimerSolveTime = [number, number];

// Solve Time, Scramble, Notes, Started At
type CsTimerSolve = [CsTimerSolveTime, string, string, number];

interface CsTimerSession {
	id: string;
	key: string;
	name: string;
	rank: number;
	cubeType: string;
	// Sessions with unrecognized cube_type — solves not included in import.
	skip?: boolean;
	scrambleSubset?: string | null;
	originalCubeType?: string;
}

interface CsTimerProperties {
	sessionData: CsTimerSession[];
	useIns: string;
	input: string;
	color: string;
	scrFlt: string;
	session: string | number;
	srcType: string;
}

export function parseCsTimerData(txt: string, context: IImportDataContext): ImportableData {
	const csTimerData = parseAndValidateInput(txt);
	const properties = getCsTimerProperties(csTimerData);

	// Filter out sessions with unrecognized cube_type — solves not included in import.
	const skippedCubeTypes: Record<string, number> = {};
	let skippedSolveCount = 0;
	const validSessions: CsTimerSession[] = [];
	for (const ses of properties.sessionData) {
		if (ses.skip) {
			const csSolves = csTimerData[`session${ses.key}`] || [];
			skippedSolveCount += csSolves.length;
			const key = ses.originalCubeType || 'unknown';
			skippedCubeTypes[key] = (skippedCubeTypes[key] || 0) + csSolves.length;
			continue;
		}
		validSessions.push(ses);
	}

	const solves = getAllSolves(csTimerData, validSessions);
	const sessions = getSessionInputFromCsTimerSessionData(validSessions);

	console.log('[csTimer Parse] Parsed data summary:', {
		sessionCount: sessions.length,
		solveCount: solves.length,
		skippedSolveCount,
		skippedCubeTypes,
	});

	// Show user-facing WCA event ID in CubePicker (333/222/444...).
	// Since detection is at solve level, use MAJORITY subset in session
	// — in mixed sessions, most common cube appears; in ReviewImport user sees
	// "Mixed" badge and can split if needed.
	const sessionIdCubeTypeMap: Record<string, string> = {};
	for (const session of validSessions) {
		const sessionSolves = solves.filter(s => s.session_id === session.id);
		if (sessionSolves.length === 0) {
			sessionIdCubeTypeMap[session.id] = session.scrambleSubset ?? session.cubeType;
			continue;
		}
		const counts: Record<string, number> = {};
		for (const sv of sessionSolves) {
			const key = sv.scramble_subset ?? sv.cube_type;
			counts[key] = (counts[key] || 0) + 1;
		}
		const majority = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
		sessionIdCubeTypeMap[session.id] = majority ?? session.scrambleSubset ?? session.cubeType;
	}

	const sessionIds = new Set(sessions.map(s => s.id));
	const orphanSolves = solves.filter(solve => !sessionIds.has(solve.session_id));
	if (orphanSolves.length > 0) {
		console.error('[csTimer Parse] Found orphan solves without valid session_id:', orphanSolves.length);
	}

	return {
		solves,
		sessions,
		sessionIdCubeTypeMap,
		skippedSolveCount: skippedSolveCount || undefined,
		skippedCubeTypes: Object.keys(skippedCubeTypes).length ? skippedCubeTypes : undefined,
	};
}

function getSessionInputFromCsTimerSessionData(sessionData: CsTimerSession[]): SessionInput[] {
	return sessionData.map((ses) => ({
		id: ses.id,
		name: ses.name,
		order: ses.rank,
	}));
}

function parseAndValidateInput(txt: string) {
	let data: Record<string, any>;

	if (typeof txt === 'string') {
		try {
			data = JSON.parse(txt);
		} catch (e) {
			throw new Error('Invalid input. Could not parse csTimer data.');
		}
	} else if (typeof txt === 'object') {
		data = txt;
	} else {
		throw new Error('Invalid input. Could not parse csTimer data.');
	}

	if (!data.properties) {
		throw new Error('Invalid input. csTimer data is missing required properties.');
	}

	return data;
}

function getCsTimerProperties(data: Record<string, any>): CsTimerProperties {
	const props = data.properties;
	const sessionData = getSessionData(props.sessionData);

	return {
		...props,
		sessionData,
	};
}

function getSessionData(sesData: string | object) {
	let sessionData = sesData;
	if (typeof sesData === 'string') {
		sessionData = JSON.parse(sesData);
	}

	const sessionInput: CsTimerSession[] = [];
	const sessionKeys = Object.keys(sessionData);
	for (const sessionId of sessionKeys) {
		const ses = sessionData[sessionId];

		const srcType = ses?.opt?.scrType;
		// A fresh id per import, like the Zkt-Timer importer. Derived from the csTimer key alone
		// ("1", "2", ...), it was the same for every account: the first account to import
		// owned it, and every later one had that session's solves refused. It also could not be
		// imported again after a deletion, the server keeps deleted ids (DeletedRecord).
		const importId = uuid();

		// srcType exists but not in map -> non-WCA puzzle (gear/fto/relay/15p etc). Skip.
		if (srcType && !CSTIMER_ZKTTIMER_CUBETYPE_MAP[srcType]) {
			sessionInput.push({
				id: importId,
				key: String(sessionId),
				name: String(ses.name),
				rank: ses.rank,
				cubeType: srcType,
				originalCubeType: srcType,
				skip: true,
			});
			continue;
		}

		// Try detailed normalization first (VARIANT_MAP has sub-subsets like 222eg0, cmll, pll).
		// Otherwise fall back from CSTIMER_MAP to flat parent event, normalize to WCA bucket.
		let normalized = srcType ? normalizeBucketForImport(srcType) : null;
		const mappedFlat = srcType ? CSTIMER_ZKTTIMER_CUBETYPE_MAP[srcType] : '333';
		if (!normalized) {
			normalized = normalizeBucketForImport(mappedFlat);
		}

		if (!normalized) {
			// Should not reach here (all map values are WCA events); defensive skip.
			sessionInput.push({
				id: importId,
				key: String(sessionId),
				name: String(ses.name),
				rank: ses.rank,
				cubeType: mappedFlat,
				originalCubeType: srcType || mappedFlat,
				skip: true,
			});
			continue;
		}

		sessionInput.push({
			id: importId,
			key: String(sessionId),
			name: String(ses.name),
			rank: ses.rank,
			cubeType: normalized.cube_type,
			scrambleSubset: normalized.scramble_subset,
		});
	}

	return sessionInput;
}

function getAllSolves(data: Record<string, CsTimerSolve[]>, sessionData: CsTimerProperties['sessionData']) {
	const solves: SolveInput[] = [];
	for (const session of sessionData) {
		const sessionKey = `session${session.key}`;
		const csSolves: CsTimerSolve[] = data[sessionKey] || [];

		const sessionEvent = getSessionEvent(csSolves, session);
		for (const solve of csSolves) {
			const input = getSolveInputFromCsTimerSolve(solve, session, sessionEvent);
			solves.push(input);
		}
	}

	return solves;
}

// The event that decides scrambles whose notation fits more than one cube.
function getSessionEvent(csSolves: CsTimerSolve[], session: CsTimerSession): string | null {
	const isLastLayer = session.cubeType === '333cfop';
	if (!isLastLayer && session.scrambleSubset !== 'pyram') {
		return session.cubeType === 'wca' ? session.scrambleSubset : session.cubeType.slice(0, 3);
	}

	// One Pyraminx scramble in 81 has no tip turns and reads like a Skewb one, and one last
	// layer scramble in 200 reads like a 2x2 or Skewb one. More of them than that means the
	// session holds real solves of the other cube; a single one never does, however short the
	// session is.
	const own = isLastLayer ? ['333'] : ['pyram'];
	const lookalikes = isLastLayer ? ['222', 'skewb'] : ['skewb'];
	const count = (cubes: string[]) =>
		csSolves.filter((solve) => cubes.includes(detectCubeFromScramble(solve[1])?.scramble_subset)).length;
	const others = count(lookalikes);
	if (others > 1 && others > count(own) / 10) return null;
	return isLastLayer ? LAST_LAYER : 'pyram';
}

function getSolveInputFromCsTimerSolve(
	csSolve: CsTimerSolve,
	session: CsTimerSession,
	sessionEvent: string | null
): SolveInput {
	// Handle solve time
	const solveTime = csSolve[0];
	const penalty = solveTime[0];
	let rawTime = solveTime[1];
	const plusTwo = penalty === 2000;
	const dnf = penalty === -1;
	let time = rawTime;

	// Handle scramble
	let scramble = csSolve[1];
	scramble = scramble.replace(/\s+/g, ' ');
	scramble = scramble.trim();

	// Handle notes
	const notes = csSolve[2] || '';

	// Handle start time
	const startTime = Number(csSolve[3]) * 1000;
	const endTime = startTime + rawTime;

	rawTime /= 1000;
	time /= 1000;

	if (plusTwo) {
		time += 2;
	} else if (dnf) {
		time = -1;
	}

	// FIRST look at scramble content — detect real cube. Fall back to
	// session-level scrType if detection fails. Critical for csTimer mixed sessions
	// (user may have solved both 2x2 and 3x3 in same session).
	const detected = detectCubeFromScramble(scramble, sessionEvent);
	const cube_type = detected?.cube_type ?? session.cubeType;
	const scramble_subset = detected?.scramble_subset ?? session.scrambleSubset ?? null;

	return {
		time,
		raw_time: rawTime,
		plus_two: plusTwo,
		dnf,
		scramble,
		cube_type,
		scramble_subset,
		session_id: session.id,
		notes,
		started_at: startTime,
		ended_at: endTime,
	};
}
