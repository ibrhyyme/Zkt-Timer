import {solveSQ1} from '../gsolver';

// The solver's own state model: 12 slots per layer, '0'/'1' an edge, 'Aa'/'Bb' a corner.
function move(state: string, m: number): string {
	const p = state.split('|');
	if (m === 0) {
		const t = p[0].slice(6);
		p[0] = p[0].slice(0, 6) + p[1].slice(6);
		p[1] = p[1].slice(0, 6) + t;
	} else {
		const i = m > 0 ? 0 : 1;
		const a = Math.abs(m);
		p[i] = p[i].slice(a) + p[i].slice(0, a);
	}
	return p.join('|');
}

function parse(alg: string): number[] {
	const out: number[] = [];
	for (const seg of alg.replace(/`/g, '').split('/')) {
		const m = /^\s*\(?\s*(-?\d+)\s*,\s*(-?\d+)\s*\)?\s*$/.exec(seg);
		if (m) {
			if (+m[1]) out.push((+m[1] + 12) % 12);
			if (+m[2]) out.push(-((+m[2] + 12) % 12));
		}
		out.push(0);
	}
	out.pop();
	return out;
}

const apply = (state: string, alg: string) => parse(alg).reduce(move, state);

describe('solveSQ1', () => {
	// The random-state generator marks its phase boundary as `/`. The solver used to drop
	// the segments around the mark and solve a different position.
	it('solves a random-state scramble that carries the phase mark', () => {
		const scramble = ' (4,0)/ (5,2)/ (-2,4)/ (0,-3)/ (6,-3)/ (3,0)/ (-1,0)`/` (3,0)/ (3,0)/ (4,0)/ (4,-1)/ (-5,0)/ (0,-2) ';
		const [shape, color] = solveSQ1(scramble);
		const shapeSol = shape.solution.join(' ');
		const colorSol = color.solution.join(' ');

		const shapeState = apply(apply('0Aa0Aa0Aa0Aa|Aa0Aa0Aa0Aa0', scramble), shapeSol);
		expect(shapeState.replace(/\|.*/, '').replace(/^Aa/, '')).toMatch(/^(0Aa)+0?$/);
		expect(shapeState.replace(/.*\|/, '').replace(/^Aa/, '')).toMatch(/^(0Aa)+0?$/);

		const colorState = apply(apply(apply('0Aa0Aa0Aa0Aa|Bb1Bb1Bb1Bb1', scramble), shapeSol), colorSol);
		const [top, bottom] = colorState.split('|');
		expect(top).toMatch(/^[0Aa]+$/);
		expect(bottom).toMatch(/^[1Bb]+$/);
	});
});
