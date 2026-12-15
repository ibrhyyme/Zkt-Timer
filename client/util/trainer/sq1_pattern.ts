/**
 * Square-1 case pattern computed on the device, for library categories that
 * puzzle-patterns.json lacks (SQ1 Parity, CO, Lin and newer cases). Same simulator as
 * scripts/generate-puzzle-patterns.mjs: pieces 0-7 start on top, 8-15 on the bottom,
 * even ids are corners (2 slots), odd ids edges (1 slot). The pattern is the state the
 * algorithm solves, so the inverted algorithm is applied to a solved puzzle.
 */

export interface SQ1Pattern {
	t: number[];
	b: number[];
}

const width = (piece: number) => (piece % 2 === 0 ? 2 : 1);

function turnFace(n: number, face: number[]): number[] {
	const total = face.reduce((sum, v) => sum + width(v), 0);
	if (n < 0) n = total + n;
	let count = 0;
	let index = 0;
	for (const value of face) {
		count += width(value);
		index++;
		if (count === n) break;
	}
	return face.slice(index).concat(face.slice(0, index));
}

function splitAtHalf(face: number[]): number {
	let count = 0;
	let index = 0;
	for (const value of face) {
		count += width(value);
		index++;
		if (count === 6) break;
	}
	return index;
}

function invert(tokens: string[]): string[] {
	return tokens
		.map((move) => {
			if (move === '/') return move;
			const [top, bottom] = move.split(',').map((n) => parseInt(n, 10));
			return `${-top},${-bottom}`;
		})
		.reverse();
}

export function generateSq1Pattern(algorithm: string): SQ1Pattern {
	const tokens = algorithm
		.replace(/[()]/g, ' ')
		.replace(/\//g, ' / ')
		.split(/\s+/)
		.filter((t) => t === '/' || /^-?\d+,-?\d+$/.test(t));

	let top = [0, 1, 2, 3, 4, 5, 6, 7];
	let bottom = [8, 9, 10, 11, 12, 13, 14, 15];

	for (const move of invert(tokens)) {
		if (move === '/') {
			const topIndex = splitAtHalf(top);
			const bottomIndex = splitAtHalf(bottom);
			const topTail = top.slice(topIndex);
			const bottomTail = bottom.slice(bottomIndex);
			top = top.slice(0, topIndex).concat(bottomTail.reverse());
			bottom = bottom.slice(0, bottomIndex).concat(topTail.reverse());
			continue;
		}
		const [u, d] = move.split(',').map((n) => parseInt(n, 10));
		top = turnFace(-u, top);
		bottom = turnFace(d, bottom);
	}

	return {t: top, b: bottom};
}
