import { VARIANT_MAP } from '../parse_data/normalize-bucket';
import { ScrambleSubset, getSubsetsForCube } from '../../../../../util/cubes/scramble_subsets';
import { toStoredSubset } from '../../../../../../shared/solve';

// Import only registers WCA events (cube_type='wca' + this subset).
// Method-based cube_type's (333cfop/roux/mehta/zz, 444yau, other, wca parent) are not shown.
export const WCA_IMPORT_EVENTS = ['333', '222', '444', '555', '666', '777', 'sq1', 'pyram', 'clock', 'skewb', 'minx'];

// Method-based cube_type's (333cfop/333roux/etc.) reduced to parent WCA event.
function getParentWcaEvent(input: string): string {
	if (!input) return '333';
	if (WCA_IMPORT_EVENTS.includes(input)) return input;
	const ct = VARIANT_MAP[input]?.cube_type ?? input;
	if (WCA_IMPORT_EVENTS.includes(ct)) return ct;
	if (ct.startsWith('333')) return '333';
	if (ct.startsWith('222')) return '222';
	if (ct.startsWith('444')) return '444';
	if (ct.startsWith('555')) return '555';
	return input;
}

interface SessionBucket {
	// WCA event shown in the CubePicker.
	cubeType: string;
	// The cube_type the solves are stored under when a subset is picked (333, 333cfop, ...).
	bucketCube: string;
	subset: string | null;
}

// Converts the value held as a single string in sessionIdCubeTypeMap to what the UI consumes.
// Accepted forms: a WCA event ('333' = wca/333), a VARIANT_MAP id ('333oh', 'pll'), or an
// explicit 'cube_type/subset' pair written by this screen ('444/RrUu').
export function deriveBucket(rawId: string): SessionBucket {
	if (!rawId) return { cubeType: '333', bucketCube: '333', subset: null };
	const slash = rawId.indexOf('/');
	if (slash > 0) {
		const ct = rawId.slice(0, slash);
		const sub = rawId.slice(slash + 1) || null;
		if (ct === 'wca') return deriveBucket(sub);
		return { cubeType: getParentWcaEvent(ct), bucketCube: ct, subset: sub };
	}
	const variant = VARIANT_MAP[rawId];
	if (variant) {
		return {
			cubeType: getParentWcaEvent(variant.cube_type),
			bucketCube: variant.cube_type,
			subset: variant.scramble_subset,
		};
	}
	return { cubeType: getParentWcaEvent(rawId), bucketCube: rawId, subset: null };
}

// The map value for a bucket: plain event id for wca/<event>, otherwise 'cube_type/subset'.
export function bucketMapKey(cubeType: string, subset: string | null): string {
	if (cubeType === 'wca') return subset ?? '333';
	if (!subset && WCA_IMPORT_EVENTS.includes(cubeType)) return cubeType;
	return `${cubeType}/${subset ?? ''}`;
}

// What the solves of a session are stored as once a row's cube and subset are picked.
// A WCA event with no subset is the wca/<event> bucket. A picked subset is a practice
// variant stored under the cube itself (333/333o, 444/RrUu): written as wca/333o it would
// land in a bucket that does not exist.
export function storedImportBucket(cubeType: string, subset: string | null): { cube_type: string; scramble_subset: string | null } {
	const isWca = !subset && WCA_IMPORT_EVENTS.includes(cubeType);
	return isWca
		? { cube_type: 'wca', scramble_subset: cubeType }
		: { cube_type: cubeType, scramble_subset: toStoredSubset(subset) };
}

// A choice in the cube panel, as the (cube, subset) pair the two menus would have written. A
// subset of the row's own cube belongs to its bucket cube: "OLL" of a PLL session is 333cfop,
// though the row shows 3x3. A cube alone, and the "WCA" entry of any list, is the WCA bucket.
export function pickedImportBucket(row: SessionBucket, cubeType: string, subset?: string | null): { cubeType: string; subset: string | null } {
	if (!subset) return { cubeType, subset: null };
	return { cubeType: cubeType === row.cubeType ? row.bucketCube : cubeType, subset };
}

// Subset choices for a session row. The empty choice is the WCA bucket itself, so it is listed
// first as "WCA": without it a WCA 3x3 session displayed its first practice subset, "Random
// Move", and a PLL session could not be turned into WCA 3x3.
export function getImportSubsets(bucketCube: string): ScrambleSubset[] {
	return [{ id: '', label: 'WCA' }, ...getSubsetsForCube(bucketCube).filter((s) => s.id !== '')];
}
