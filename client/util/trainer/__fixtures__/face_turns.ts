import Cube from 'cubejs';
import {algTurns} from '../case_cube';

/** Wide, slice and cube turns as the core sees them: the outer faces that turn, and how the core goes. */
const CORE: Record<string, [string[], string]> = {
	r: [['L'], 'x'], l: [['R'], "x'"], u: [['D'], 'y'], d: [['U'], "y'"], f: [['B'], 'z'], b: [['F'], "z'"],
	M: [['R', "L'"], "x'"], E: [['U', "D'"], "y'"], S: [["F'", 'B'], 'z'],
	x: [[], 'x'], y: [[], 'y'], z: [[], 'z'],
};

const inverse = (turn: string) => (turn.endsWith("'") ? turn[0] : `${turn}'`);

/**
 * The quarter turns of the cube's own faces a written algorithm makes, named in the frame it was
 * started in. With `frame`, a cube held some way, they are the faces the cube reports, and it is left
 * the way the algorithm leaves the cube in the hand.
 */
export function faceTurns(alg: string, frame: Cube = new Cube()): string[] {
	const out: string[] = [];
	for (const turn of algTurns(alg) as string[]) {
		const [faces, rotation] = CORE[turn[0]] ?? [[turn[0]], ''];
		const back = turn.endsWith("'");
		for (let i = 0; i < Number(/[23]/.exec(turn)?.[0] ?? 1); i++) {
			const centers = frame.asString();
			for (const face of faces) {
				const made = back ? inverse(face) : face;
				out.push(centers['URFDLB'.indexOf(made[0]) * 9 + 4] + made.slice(1));
			}
			if (rotation) frame.move(back ? inverse(rotation) : rotation);
		}
	}
	return out;
}
