import * as THREE from 'three';
import {CORE_HOLDING, holdingFor} from '../../holding';
import {casesOf, seeded} from '../__fixtures__/drill';
import {drillLooks} from '../drill_looks';
import {F2LDrill} from '../f2l_drill';
import {F2L_SLOTS} from '../../case_rows';

const NONE = new THREE.Vector3();
const PLACES = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => new THREE.Vector3(x, y, z))));
const SOLVED = [...'URFDLB'].map((face) => face.repeat(9)).join('');

it('OLL to PLL: the two layers below are dim, their centres too', () => {
	const looks = drillLooks('oll-to-pll', SOLVED, 'D');
	for (const place of PLACES.filter((one) => one.lengthSq() > 0)) {
		expect([place, looks(place, NONE)]).toEqual([place, place.y === -1 ? 'regular' : 'dim']);
	}
});

it('endless F2L: the eight last layer pieces are grey wherever they were dealt', () => {
	for (const holding of [CORE_HOLDING, holdingFor('D', 'F'), holdingFor('R', 'U')]) {
		const drill = new F2LDrill({
			cases: casesOf('F2L'),
			holding,
			settings: {target: null, openSlots: [...F2L_SLOTS]},
			random: seeded(4),
		});
		const {facelets} = drill.view;
		const looks = drillLooks('endless-f2l', facelets, holding.topFace);
		const grey = PLACES.filter((place) => looks(place, NONE) === 'ignored');
		expect(grey).toHaveLength(8);
		expect(grey.every((place) => place.lengthSq() > 1)).toBe(true);
		// Four pairs are out: they took the places of last layer pieces.
		const top = new THREE.Vector3(...({U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0]} as any)[holding.topFace]);
		expect(grey.every((place) => place.dot(top) === 1)).toBe(false);
	}
});
