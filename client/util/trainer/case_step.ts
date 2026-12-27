/**
 * When is a case solved, whichever algorithm it was solved with?
 *
 * The state asked about is the case itself with the turns of the attempt on it (54 facelets, as
 * the solver holds the cube, centres home), not the cube in the hand: that one was never set up.
 *
 * Only the steps that end before the cube is solved need a rule. PLL and the rest that end on a
 * solved cube reach the drilled algorithm's own end whichever way they get there, and the tracker
 * sees that. A category without a rule here (L6E, custom sets) ends as it always did.
 */

const FACES = 'URFDLB';

/** Facelets that must have their centre's colour once the first two layers are done. */
const FIRST_TWO_LAYERS = [...FACES].flatMap((face, f) =>
	face === 'U' ? [] : Array.from({length: 9}, (_, i) => f * 9 + i).filter((i) => face === 'D' || i % 9 >= 3)
);
/** The Roux blocks: the lower two rows of L and R, the columns beside them and the bottom's sides. */
const BLOCKS = [12, 13, 14, 15, 16, 17, 39, 40, 41, 42, 43, 44, 21, 23, 24, 26, 48, 50, 51, 53, 27, 29, 30, 32, 33, 35];
const TOP_EDGES = [1, 3, 5, 7];
const TOP_CORNERS = [0, 2, 6, 8];
/** The top row's corner stickers, going round: F, R, B, L, left one first. */
const CORNER_SIDES = [[18, 20], [9, 11], [45, 47], [36, 38]];

const own = (state: string, places: number[]) => places.every((i) => state[i] === FACES[Math.floor(i / 9)]);

const firstTwoLayers = (state: string) => own(state, FIRST_TWO_LAYERS);
const edgesUp = (state: string) => own(state, TOP_EDGES);
const cornersUp = (state: string) => own(state, TOP_CORNERS);

/** The top corners stand right to each other; a last U turn does not matter. */
function cornersPlaced(state: string): boolean {
	const sides = CORNER_SIDES.map(([left, right]) => (state[left] === state[right] ? state[left] : ''));
	return sides.every(Boolean) && 'FRBLFRB'.includes(sides.join(''));
}

type Step = (state: string) => boolean;

/** The cube turned over once around R (x): the same colours, seen from below. */
function turnX(state: string): string {
	const [U, R, F, D, L, B] = [0, 9, 18, 27, 36, 45].map((i) => state.slice(i, i + 9));
	const pick = (face: string, order: string) => [...order].map((i) => face[Number(i)]).join('');
	return F + pick(R, '630741852') + D + pick(B, '876543210') + pick(L, '258147036') + pick(U, '876543210');
}

/** Roux: a solution can leave the middle slice, and with it the centres, a turn off (r, M). */
const roux = (step: Step): Step => (state) => {
	const quarter = turnX(state);
	const half = turnX(quarter);
	return [state, quarter, half, turnX(half)].some((s) => own(s, BLOCKS) && step(s));
};

const OLL: Step = (s) => firstTwoLayers(s) && edgesUp(s) && cornersUp(s);
const CORNERS: Step = (s) => cornersUp(s) && cornersPlaced(s);

const STEPS: Record<string, Step> = {
	F2L: firstTwoLayers,
	FRUF: firstTwoLayers,
	OLL,
	'2-Look OLL': OLL,
	'2-Look OLL/Edges': (s) => firstTwoLayers(s) && edgesUp(s),
	'2-Look PLL/Corners': (s) => OLL(s) && cornersPlaced(s),
	COLL: (s) => OLL(s) && cornersPlaced(s),
	OLLCP: (s) => OLL(s) && cornersPlaced(s),
	WVLS: OLL,
	SV: OLL,
	VLS: OLL,
	CLS: OLL,
	VHLS: (s) => firstTwoLayers(s) && edgesUp(s),
	ZBLS: (s) => firstTwoLayers(s) && edgesUp(s),
	CMLL: roux(CORNERS),
	'OH-CMLL': roux(CORNERS),
	'2-Look CMLL': roux(CORNERS),
	'2-Look CMLL/Orient': roux(cornersUp),
};

/** The rule for a case, or null when there is none. */
export function caseStep(category: string, subset: string): Step | null {
	return STEPS[`${category}/${subset}`] ?? STEPS[category] ?? null;
}
