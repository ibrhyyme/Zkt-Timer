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
import {getOrientationRotation} from './algorithm_engine';
import {frameToQuat} from '../cube_rotation_quat';
import type {CubeFace} from '../../components/trainer/types';

const FACES = 'URFDLB'.split('') as CubeFace[];

export interface Holding {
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
	return {rotation, side, quat: frameToQuat(coreAt)};
}

/** A turn the cube reported, as the solver made it. */
export function heldTurn(turn: string, holding: Holding): string {
	return (holding.side[turn[0] as CubeFace] ?? turn[0]) + turn.slice(1);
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
