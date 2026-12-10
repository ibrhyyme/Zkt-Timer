/**
 * A small QR code encoder for short links (the Kamera Timer's phone pairing): byte mode, error
 * correction M, versions 1-9 (up to 180 bytes), the mask with the lowest penalty. Written after
 * the ISO/IEC 18004 procedure as Project Nayuki's reference explains it (no code taken);
 * qr-svg.test.ts decodes every output with jsqr.
 */

// Error correction M per version: EC codewords per block, and data codewords per block.
const VERSIONS_M: { ec: number; blocks: number[] }[] = [
	{ ec: 10, blocks: [16] },
	{ ec: 16, blocks: [28] },
	{ ec: 26, blocks: [44] },
	{ ec: 18, blocks: [32, 32] },
	{ ec: 24, blocks: [43, 43] },
	{ ec: 16, blocks: [27, 27, 27, 27] },
	{ ec: 18, blocks: [31, 31, 31, 31] },
	{ ec: 22, blocks: [38, 38, 39, 39] },
	{ ec: 22, blocks: [36, 36, 36, 37, 37] },
];
const ALIGN: number[][] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];

function gfMul(x: number, y: number): number {
	let z = 0;
	for (let i = 7; i >= 0; i--) {
		z = (z << 1) ^ ((z >>> 7) * 0x11d);
		z ^= ((y >>> i) & 1) * x;
	}
	return z;
}

function rsDivisor(degree: number): number[] {
	const result = new Array(degree).fill(0);
	result[degree - 1] = 1;
	let root = 1;
	for (let i = 0; i < degree; i++) {
		for (let j = 0; j < degree; j++) {
			result[j] = gfMul(result[j], root);
			if (j + 1 < degree) result[j] ^= result[j + 1];
		}
		root = gfMul(root, 0x02);
	}
	return result;
}

function rsRemainder(data: number[], divisor: number[]): number[] {
	const result = new Array(divisor.length).fill(0);
	for (const b of data) {
		const factor = b ^ (result.shift() as number);
		result.push(0);
		divisor.forEach((coef, i) => {
			result[i] ^= gfMul(coef, factor);
		});
	}
	return result;
}

function utf8(text: string): number[] {
	return Array.from(new TextEncoder().encode(text));
}

/** The module matrix (true = dark), without the quiet zone. */
export function qrMatrix(text: string): boolean[][] {
	const bytes = utf8(text);
	const vi = VERSIONS_M.findIndex((v) => v.blocks.reduce((a, b) => a + b, 0) >= bytes.length + 2);
	if (vi < 0) throw new Error('qr: text too long');
	const version = vi + 1;
	const { ec, blocks } = VERSIONS_M[vi];
	const dataLen = blocks.reduce((a, b) => a + b, 0);

	// Bit stream: byte mode, 8-bit count (versions 1-9), data, terminator, pad.
	const bits: number[] = [];
	const put = (v: number, n: number) => {
		for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1);
	};
	put(0b0100, 4);
	put(bytes.length, 8);
	bytes.forEach((b) => put(b, 8));
	put(0, Math.min(4, dataLen * 8 - bits.length));
	while (bits.length % 8) bits.push(0);
	const data: number[] = [];
	for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
	for (let pad = 0xec; data.length < dataLen; pad ^= 0xec ^ 0x11) data.push(pad);

	// Blocks, their EC codewords, interleaved column by column.
	const divisor = rsDivisor(ec);
	const dataBlocks: number[][] = [];
	let off = 0;
	for (const n of blocks) {
		dataBlocks.push(data.slice(off, off + n));
		off += n;
	}
	const ecBlocks = dataBlocks.map((blk) => rsRemainder(blk, divisor));
	const codewords: number[] = [];
	const longest = Math.max(...blocks);
	for (let i = 0; i < longest; i++) dataBlocks.forEach((blk) => i < blk.length && codewords.push(blk[i]));
	for (let i = 0; i < ec; i++) ecBlocks.forEach((blk) => codewords.push(blk[i]));

	const size = version * 4 + 17;
	const modules: boolean[][] = Array.from({ length: size }, () => new Array(size).fill(false));
	const fixed: boolean[][] = Array.from({ length: size }, () => new Array(size).fill(false));
	const setFixed = (x: number, y: number, dark: boolean) => {
		modules[y][x] = dark;
		fixed[y][x] = true;
	};

	for (let i = 0; i < size; i++) {
		setFixed(6, i, i % 2 === 0);
		setFixed(i, 6, i % 2 === 0);
	}
	for (const [cx, cy] of [
		[3, 3],
		[size - 4, 3],
		[3, size - 4],
	]) {
		for (let dy = -4; dy <= 4; dy++) {
			for (let dx = -4; dx <= 4; dx++) {
				const x = cx + dx;
				const y = cy + dy;
				if (x < 0 || y < 0 || x >= size || y >= size) continue;
				const d = Math.max(Math.abs(dx), Math.abs(dy));
				setFixed(x, y, d !== 2 && d !== 4);
			}
		}
	}
	const align = ALIGN[vi];
	for (let i = 0; i < align.length; i++) {
		for (let j = 0; j < align.length; j++) {
			const last = align.length - 1;
			if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
			for (let dy = -2; dy <= 2; dy++) {
				for (let dx = -2; dx <= 2; dx++) setFixed(align[i] + dx, align[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
			}
		}
	}

	const drawFormat = (mask: number) => {
		const value = (0 << 3) | mask; // M = 00
		let rem = value;
		for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
		const f = ((value << 10) | rem) ^ 0x5412;
		const bit = (i: number) => ((f >>> i) & 1) === 1;
		for (let i = 0; i <= 5; i++) setFixed(8, i, bit(i));
		setFixed(8, 7, bit(6));
		setFixed(8, 8, bit(7));
		setFixed(7, 8, bit(8));
		for (let i = 9; i < 15; i++) setFixed(14 - i, 8, bit(i));
		for (let i = 0; i < 8; i++) setFixed(size - 1 - i, 8, bit(i));
		for (let i = 8; i < 15; i++) setFixed(8, size - 15 + i, bit(i));
		setFixed(8, size - 8, true);
	};
	drawFormat(0); // reserves the format areas

	if (version >= 7) {
		let rem = version;
		for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
		const v = (version << 12) | rem;
		for (let i = 0; i < 18; i++) {
			const dark = ((v >>> i) & 1) === 1;
			const a = size - 11 + (i % 3);
			const b = Math.floor(i / 3);
			setFixed(a, b, dark);
			setFixed(b, a, dark);
		}
	}

	// Data in the zigzag, two columns at a time from the bottom right, skipping the timing column.
	let k = 0;
	for (let right = size - 1; right >= 1; right -= 2) {
		if (right === 6) right = 5;
		for (let vert = 0; vert < size; vert++) {
			for (let j = 0; j < 2; j++) {
				const x = right - j;
				const upward = ((right + 1) & 2) === 0;
				const y = upward ? size - 1 - vert : vert;
				if (!fixed[y][x] && k < codewords.length * 8) {
					modules[y][x] = ((codewords[k >>> 3] >>> (7 - (k & 7))) & 1) === 1;
					k++;
				}
			}
		}
	}

	const maskAt = (mask: number, x: number, y: number): boolean => {
		switch (mask) {
			case 0:
				return (x + y) % 2 === 0;
			case 1:
				return y % 2 === 0;
			case 2:
				return x % 3 === 0;
			case 3:
				return (x + y) % 3 === 0;
			case 4:
				return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
			case 5:
				return ((x * y) % 2) + ((x * y) % 3) === 0;
			case 6:
				return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
			default:
				return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
		}
	};
	const applyMask = (mask: number) => {
		for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && maskAt(mask, x, y)) modules[y][x] = !modules[y][x];
	};

	let best = 0;
	let bestScore = Infinity;
	for (let mask = 0; mask < 8; mask++) {
		applyMask(mask);
		drawFormat(mask);
		const score = penalty(modules);
		if (score < bestScore) {
			bestScore = score;
			best = mask;
		}
		applyMask(mask); // XOR undoes it
	}
	applyMask(best);
	drawFormat(best);
	return modules;
}

// The standard's four penalty rules: long runs, 2x2 blocks, finder-like patterns, dark balance.
function penalty(m: boolean[][]): number {
	const size = m.length;
	let score = 0;
	const lines: boolean[][] = [];
	for (let i = 0; i < size; i++) {
		lines.push(m[i]);
		lines.push(m.map((row) => row[i]));
	}
	const finderA = [true, false, true, true, true, false, true, false, false, false, false];
	const finderB = [false, false, false, false, true, false, true, true, true, false, true];
	for (const line of lines) {
		let run = 1;
		for (let i = 1; i <= size; i++) {
			if (i < size && line[i] === line[i - 1]) {
				run++;
			} else {
				if (run >= 5) score += 3 + run - 5;
				run = 1;
			}
		}
		for (let i = 0; i + 11 <= size; i++) {
			let a = true;
			let b = true;
			for (let j = 0; j < 11; j++) {
				if (line[i + j] !== finderA[j]) a = false;
				if (line[i + j] !== finderB[j]) b = false;
			}
			if (a) score += 40;
			if (b) score += 40;
		}
	}
	let dark = 0;
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			if (m[y][x]) dark++;
			if (x + 1 < size && y + 1 < size && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
		}
	}
	const total = size * size;
	score += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
	return score;
}

/** An SVG of the code with a 4-module quiet zone, dark on light (scanners need the contrast). */
export function qrSvg(text: string): string {
	const m = qrMatrix(text);
	const quiet = 4;
	const n = m.length + quiet * 2;
	let d = '';
	m.forEach((row, y) =>
		row.forEach((dark, x) => {
			if (dark) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
		})
	);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
