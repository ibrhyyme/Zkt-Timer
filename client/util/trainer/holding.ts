/**
 * How the smart cube is held in the trainer.
 *
 * The cube reports its turns and its state for its own core: U is the white face, F the green
 * one, whichever way it is held. The trainer's algorithms, scrambles and 3D view are written for
 * the chosen top and front colour. With white on top and green in front the two are the same;
 * with yellow on top the solver's U is the cube's D, so every report is turned into the holding
 * first.
 *
 * Pure (cubejs, no cubing.js), so it is tested in node.
 */
import * as THREE from 'three';
import Cube from 'cubejs';
import {getAdjacentFaces, getDefaultFrontFace, getOrientationRotation, isLLCategory} from './algorithm_engine';
import {algTurns, modelAfter} from './case_cube';
import {frameToQuat} from '../cube_rotation_quat';
import type {CubeFace} from '../../components/trainer/types';

const FACES = 'URFDLB'.split('') as CubeFace[];

export interface Holding {
	topFace: CubeFace;
	frontFace: CubeFace;
	/** The rotation from white top, green front to this holding ('' for that one). */
	rotation: string;
	/** Core face -> the side it is on for the solver. */
	side: Record<CubeFace, CubeFace>;
	/** Turns directions of the cube's core into the solver's. */
	quat: THREE.Quaternion;
}

export function holdingFor(topFace: CubeFace, frontFace: CubeFace): Holding {
	const rotation = getOrientationRotation(topFace, frontFace);
	const turned = new Cube();
	if (rotation) turned.move(rotation);
	const centers = turned.asString();
	const side = {} as Record<CubeFace, CubeFace>;
	const coreAt = {} as Record<CubeFace, CubeFace>;
	FACES.forEach((face, i) => {
		coreAt[face] = centers[i * 9 + 4] as CubeFace;
		side[coreAt[face]] = face;
	});
	return {topFace, frontFace, rotation, side, quat: frameToQuat(coreAt)};
}

export const sameHolding = (a: Holding, b: Holding) => a.topFace === b.topFace && a.frontFace === b.frontFace;

/**
 * How the cube is held after these moves: cube rotations, wide and slice turns move its centres.
 * (calculateNetRotationQuat chains rotations in the wrong order, see frameToQuat.)
 */
export function holdingAfter(holding: Holding, moves: string[]): Holding {
	const turns = algTurns(moves.join(' ').replace(/[()]/g, ''));
	if (!turns) return holding;
	const centers = modelAfter([...holding.rotation.split(' ').filter(Boolean), ...turns]).getFacelets();
	return holdingFor(centers[4] as CubeFace, centers[2 * 9 + 4] as CubeFace);
}

/**
 * How the cube may be held as the first turn of these moves is made: as given, or with the cube
 * rotations done that the algorithm begins with (x R2' ...), which no turn tells of.
 */
export function startHoldings(holding: Holding, moves: string[]): Holding[] {
	const first = moves.findIndex((move) => !/^\(*[xyz]/.test(move));
	return first > 0 ? [holding, holdingAfter(holding, moves.slice(0, first))] : [holding];
}

/**
 * Can these moves be made with one front only? A turn of the front and one of the side (a slice has
 * both): nobody writes those for another front. With one side alone they can: what the left hand
 * does from here is what the right one does from behind (U' L U L' and U' R U R').
 */
export const tellsFront = (moves: string[]) => {
	const alg = moves.join(' ');
	return /[RLrlM]/.test(alg) && /[FBfbS]/.test(alg);
};

/** This top with each of its four fronts. */
export const holdingsWithTop = (topFace: CubeFace) => getAdjacentFaces(topFace).map((front) => holdingFor(topFace, front));

const OPPOSITE: Record<CubeFace, CubeFace> = {U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F'};

/** The cube tipped over the shortest way until this face is on top, the front staying in front where it can. */
export function tippedTo({topFace, frontFace}: Holding, top: CubeFace): Holding {
	if (top === frontFace) return holdingFor(top, OPPOSITE[topFace]);
	return holdingFor(top, top === OPPOSITE[frontFace] ? topFace : frontFace);
}

/**
 * The ways the cube may be held for the next case, the first one is shown.
 *
 * `left`: how the last case may have left it in the hand, the likeliest first ([] when not known).
 * The case goes on from there; whoever turns the cube back to the chosen holding first is followed
 * too, and so is any other front with the chosen top. When nothing is known, the chosen holding comes
 * first. On last layer cases the top colour is always the chosen one, with the front the cube was left
 * with, else the one found before (`found`), else the one that goes with the top.
 */
export function holdingsForCase(category: string, chosen: Holding, left: Holding[], found: Holding | null): Holding[] {
	const {topFace} = chosen;
	const known = [...left, found].find((holding) => holding?.topFace === topFace);
	const first = isLLCategory(category) ? [known ?? holdingFor(topFace, getDefaultFrontFace(topFace))] : [...left, chosen];
	return [...first, ...holdingsWithTop(topFace)].filter(
		(holding, i, all) => all.findIndex((other) => sameHolding(other, holding)) === i
	);
}

/** A turn the cube reported, as the solver made it. */
export function heldTurn(turn: string, holding: Holding): string {
	return (holding.side[turn[0] as CubeFace] ?? turn[0]) + turn.slice(1);
}

/** A side of the solver in one holding, as it is called in another. */
export function renamedTurn(turn: string, from: Holding, to: Holding): string {
	const face = FACES.find((core) => from.side[core] === turn[0]) as CubeFace;
	return to.side[face] + turn.slice(1);
}

/** The two sides of a slice turn as the cube reports them. */
const SLICES: Record<string, string> = {"L' R": 'M', "L R'": "M'", "D' U": 'E', "D U'": "E'", "B F'": 'S', "B' F": "S'"};
export const sliceOf = (turns: string[]): string | undefined => SLICES[[...turns].sort().join(' ')];

/** These two turns as the slice they are, where the algorithm has that one. Else they are two sides turned. */
export function sliceIn(alg: string[], turns: string[]): string | undefined {
	const slice = sliceOf(turns);
	return slice && alg.some((move) => move.includes(slice[0])) ? slice : undefined;
}

function invertRotation(rotation: string): string {
	return rotation
		.split(' ')
		.reverse()
		.map((r) => (r.endsWith('2') ? r : r.endsWith("'") ? r[0] : `${r}'`))
		.join(' ');
}

function turnState(facelets: string, rotation: string): string {
	if (!rotation) return facelets;
	const cube = new Cube();
	cube.move(invertRotation(rotation));
	cube.multiply(Cube.fromString(facelets));
	cube.move(rotation);
	return cube.asString();
}

/**
 * A cube state (54 facelets) written for one holding, as it reads in another. A malformed one is
 * left as it is, for faceletsToPattern to refuse: cubejs puts a solved piece where it cannot read
 * one, which would make a real-looking state out of it.
 */
export function reholdFacelets(facelets: string, from: Holding, to: Holding): string {
	if (from.rotation === to.rotation || Cube.fromString(facelets).asString() !== facelets) return facelets;
	return turnState(turnState(facelets, from.rotation && invertRotation(from.rotation)), to.rotation);
}

/** White top, green front: the cube's own frame. */
export const CORE_HOLDING = holdingFor('U', 'F');
