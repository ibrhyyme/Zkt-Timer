import Cube from 'cubejs';
import {CaseSetup, HOLDINGS} from '../case_setup';
import {algTurns} from '../case_cube';
import {before, cubeOps, inCore, readCube, sameCube, seenIn, turned, type CubeState} from '../drills/cube_ops';
import {casesOf, seeded} from '../drills/__fixtures__/drill';
import {faceTurns} from '../__fixtures__/face_turns';
import {CORE_HOLDING, holdingFor, holdingsWithTop, sameHolding, type Holding} from '../holding';

const YELLOW_TOP = holdingFor('D', 'F');
const SOLVED = new Cube().asString();
const MIXED = new Cube().move("R U2 F' L D B2 R' U F2 L' D2 B").asString();

/** The core's face that is on this side for the holder. */
const inCoreAt = (side: string, {side: at}: Holding) => HOLDINGS.map(({topFace}) => topFace).find((face) => at[face] === side)!;
const inverseTurn = (turn: string) => (turn.endsWith("'") ? turn[0] : `${turn}'`);
const caseOf = (category: string, i: number) => before(algTurns(casesOf(category)[i].algorithm)!).asString();
const OLL = caseOf('OLL', 26);

/** Three wrong turns, four into the way from MIXED to OLL, that no other holding explains better. */
const MEANINGLESS = 'L F D';

/** Someone who holds the cube their own way and makes the turns the screen shows. */
class Member {
	now = 1_000_000;
	made = 0;
	/** The longest list, how often another one came, and the most that was to be taken back. */
	longest = 0;
	lists = 0;
	/** Moves read off the screen. */
	read = 0;
	private last: string[] | null = null;
	private frame: any = new Cube();
	/** How the gyroscope sees the cube held. */
	seen: Holding | null = null;

	constructor(readonly setup: CaseSetup, private readonly holding: Holding, public inHand: CubeState) {
		if (holding.rotation) this.frame.move(holding.rotation);
		this.look();
	}

	private look() {
		const moves = this.setup.line?.moves ?? null;
		if (moves && moves !== this.last) {
			this.lists++;
			this.longest = Math.max(this.longest, moves.length);
		}
		this.last = moves;
	}

	/** Moves as the member sees the cube. `told`: the turns arrive. */
	make(moves: string, told = true): void {
		for (const turn of faceTurns(moves, this.frame)) {
			this.now += 100;
			this.made++;
			this.inHand = turned(this.inHand, turn);
			if (told && this.setup.line) this.setup.turn(turn, this.now, this.seen);
			this.look();
		}
	}

	report(): void {
		this.setup.report(this.inHand.asString(), this.now);
		this.look();
	}

	/** Follows the screen until the case is there, or for so many moves. `whole`: makes both turns of a hint before the next look. */
	follow(most = 60, whole = false): void {
		for (let i = 0; i < most && this.setup.line; i++) {
			const {moves, done, tone, fix} = this.setup.line;
			this.now += 400;
			if (fix.length === 0) this.readOff(tone === 'half' ? moves[done].replace('2', '') : moves[done]);
			else (whole ? fix.slice() : fix.slice(0, 1)).forEach((move) => this.setup.line && this.readOff(move));
		}
	}

	private readOff(move: string): void {
		this.read++;
		this.make(move);
	}

	/** The cube in the hand shows this case, as the member holds it. */
	shows(target: string): boolean {
		return this.setup.line === null && sameCube(seenIn(this.inHand, this.holding), readCube(target));
	}
}

const begin = (target: string, cube: string, holdings: Holding[], held = holdings[0], guessed = false) => {
	const setup = new CaseSetup();
	setup.begin(target, cube, holdings, guessed);
	return new Member(setup, held, readCube(cube));
};

describe('the way to a case', () => {
	it('leads there from any state, without a word when it is followed', () => {
		const random = seeded(5);
		let state = readCube(MIXED);
		let longest = 0;
		for (const category of ['OLL', 'PLL', 'F2L', 'COLL']) {
			for (let i = 0; i < 12; i++) {
				const target = caseOf(category, Math.floor(random() * casesOf(category).length));
				const holding = HOLDINGS[Math.floor(random() * 24)];
				const member = begin(target, state.asString(), [holding]);
				member.follow();
				expect(member.shows(target)).toBe(true);
				expect(member.lists).toBeLessThanOrEqual(1);
				longest = Math.max(longest, member.longest);
				state = member.inHand;
			}
		}
		expect(longest).toBeLessThanOrEqual(21);
	});

	it('is found again when the cube is held another way than shown, whatever is on top and in front', () => {
		for (const start of [MIXED, SOLVED]) {
			for (const held of HOLDINGS) {
				const member = begin(OLL, start, holdingsWithTop('D'), held);
				member.follow();
				expect(member.shows(OLL)).toBe(true);
				expect(sameHolding(member.setup.holding, held)).toBe(true);
				// From a solved cube the turns are the same for everyone: they stay on the screen. Else a quarter
				// of the holdings look like another one first, and the list changes once more.
				expect(member.lists).toBeLessThanOrEqual(start === SOLVED ? 1 : 3);
				expect(member.read).toBeLessThanOrEqual(25);
			}
		}
	});

	it('is found for someone who takes the cube another way after a case', () => {
		const next = caseOf('PLL', 4);
		for (const held of HOLDINGS) {
			const {setup, inHand} = begin(OLL, MIXED, [YELLOW_TOP]);
			new Member(setup, YELLOW_TOP, inHand).follow();
			setup.begin(next, setup.getCube(), [YELLOW_TOP]);
			const member = new Member(setup, held, readCube(setup.getCube()));
			member.follow();
			expect(member.shows(next)).toBe(true);
			expect(member.made).toBeLessThan(50);
		}
	});

	it('is written for the hold the gyroscope sees, mostly from the first turn that tells', () => {
		const needed = HOLDINGS.map((held) => {
			const member = begin(OLL, MIXED, [YELLOW_TOP], held);
			const {setup} = member;
			member.seen = held;
			let told = 0;
			while (!sameHolding(setup.holding, held)) {
				const {moves, done, fix} = setup.line!;
				const [side] = fix[0] ?? moves[done];
				// A face both have in the same place tells nothing yet.
				if (held.side[inCoreAt(side, setup.holding)] !== side) told++;
				member.follow(1);
			}
			member.follow();
			expect(member.shows(OLL)).toBe(true);
			expect(member.lists).toBeLessThanOrEqual(3);
			return told;
		});
		expect(Math.max(...needed)).toBeLessThanOrEqual(3);
		expect(needed.filter((told) => told > 1).length).toBeLessThanOrEqual(6);
	});

	it('is given up after a short list for someone who holds the cube another way than it was written for', () => {
		// Four turns from the case, as it is after a Roux case: seen another way it is as far as any.
		const near = inCore(turned(readCube(OLL), 'F', 'L2', "U'", 'R'), YELLOW_TOP).asString();
		for (const held of HOLDINGS) {
			const member = begin(OLL, near, [YELLOW_TOP], held);
			expect(member.setup.line!.moves).toHaveLength(4);
			member.follow();
			// Followed to its end, the last case may stand on it in another way than it is held.
			expect(sameCube(seenIn(member.inHand, member.setup.holding), readCube(OLL))).toBe(true);
			expect(member.lists).toBeLessThanOrEqual(3);
			expect(member.read).toBeLessThanOrEqual(4 + 21);
		}
	});

	it('is not needed when the cube is on the case already, with any front it can be shown with', () => {
		for (const holding of holdingsWithTop('D')) {
			const {setup} = begin(OLL, inCore(readCube(OLL), holding).asString(), holdingsWithTop('D'));
			expect(setup.line).toBeNull();
			expect(sameHolding(setup.holding, holding)).toBe(true);
		}
		expect(begin(OLL, inCore(readCube(OLL), CORE_HOLDING).asString(), [YELLOW_TOP]).setup.line).not.toBeNull();
	});
});

describe('another case', () => {
	it('chosen midway begins from where the cube is, also with a wrong turn on it', () => {
		const next = caseOf('F2L', 7);
		const member = begin(OLL, MIXED, [YELLOW_TOP]);
		member.follow(5);
		member.make('R');
		member.setup.begin(next, member.setup.getCube(), [YELLOW_TOP]);
		expect(member.setup.line).toMatchObject({done: 0, tone: null, fix: []});
		member.follow();
		expect(member.shows(next)).toBe(true);
	});

	it('that nothing leads to is only shown', () => {
		const setup = new CaseSetup();
		setup.begin(null, MIXED, [YELLOW_TOP]);
		expect(setup.line).toBeNull();
		expect(sameHolding(setup.holding, YELLOW_TOP)).toBe(true);
		expect(setup.getCube()).toBe(MIXED);
	});
});

describe('a wrong turn', () => {
	const midWay = () => {
		const member = begin(OLL, MIXED, [YELLOW_TOP]);
		member.follow(4);
		return member;
	};
	/** Turns that are not on the way. */
	const wrongAt = ({setup}: Member) => ['R', 'U', 'F'].filter((side) => side !== setup.line!.moves[setup.line!.done][0]);

	it('is said with what takes it back, and the way goes on from there', () => {
		const member = midWay();
		const {moves} = member.setup.line!;
		const [a, b] = wrongAt(member);
		member.make(a);
		expect(member.setup.line).toMatchObject({moves, done: 4, tone: 'wrong', fix: [`${a}'`]});
		member.make(b);
		expect(member.setup.line).toMatchObject({moves, done: 4, tone: 'wrong', fix: [`${b}'`, `${a}'`]});
		member.make(`${b}' ${a}'`);
		expect(member.setup.line).toEqual({moves, done: 4, tone: null, fix: []});
		member.follow();
		expect(member.shows(OLL)).toBe(true);
		expect(member.lists).toBe(1);
	});

	it('keeps its hint until all of it is taken back, also where the rest is half of the turn to make', () => {
		const member = begin(OLL, MIXED, [YELLOW_TOP]);
		while (!member.setup.line!.moves[member.setup.line!.done].endsWith('2') || member.setup.line!.done < 3) member.follow(1);
		const {moves, done} = member.setup.line!;
		const [side] = moves[done];
		const other = side === 'R' ? 'F' : 'R';
		member.make(`${side} ${other}`);
		expect(member.setup.line).toMatchObject({done, tone: 'wrong', fix: [`${other}'`, `${side}'`]});
		member.make(`${other}'`);
		expect(member.setup.line).toMatchObject({done, tone: 'wrong', fix: [`${side}'`]});
		// Who sees it goes on instead.
		member.make(side);
		expect(member.setup.line).toMatchObject({done: done + 1, tone: null, fix: []});
	});

	it('is one mistake, also when it is a half turn', () => {
		for (const side of ['U', 'R', 'F', 'D', 'L', 'B']) {
			const member = midWay();
			const {moves, done} = member.setup.line!;
			if (side === moves[done][0] || side === moves[done - 1][0]) continue;
			member.make(`${side}2`);
			expect(member.setup.line).toMatchObject({moves, done, tone: 'wrong'});
			member.follow();
			expect(member.shows(OLL)).toBe(true);
			expect(member.lists).toBe(1);
		}
	});

	it('gets a new way from where the cube is, after more than two', () => {
		const member = midWay();
		member.make(MEANINGLESS);
		expect(member.lists).toBe(2);
		expect(member.setup.line).toMatchObject({done: 0, tone: null, fix: []});
		member.follow();
		expect(member.shows(OLL)).toBe(true);
		expect(member.lists).toBe(2);
	});

	it('and two more that say nothing can look like another hold: the case is there all the same', () => {
		const random = seeded(5);
		const any = () => 'URFDLB'[Math.floor(random() * 6)] + (random() < 0.5 ? "'" : '');
		for (let i = 0; i < 40; i++) {
			const member = midWay();
			member.make(`${any()} ${any()} ${any()}`);
			const {moves, done, fix} = member.setup.line!;
			member.read = 0;
			member.follow();
			expect(member.shows(OLL)).toBe(true);
			expect(member.read).toBeLessThanOrEqual(moves.length - done + fix.length + 9);
		}
	});

	it('is one at once, also the first, for someone whose hold is known', () => {
		const member = begin(OLL, MIXED, [YELLOW_TOP]);
		member.follow();
		const next = caseOf('OLL', 3);
		member.setup.begin(next, member.inHand.asString(), [YELLOW_TOP]);
		const [a] = wrongAt(member);
		member.make(a);
		expect(member.setup.line).toMatchObject({done: 0, tone: 'wrong', fix: [`${a}'`]});
		member.follow();
		expect(member.shows(next)).toBe(true);
	});
});

describe('someone who misses a turn and reads on from memory', () => {
	/** So many slips: the moves made more than the screen asked for once they look up, the most first. */
	const extraMoves = (slips: number, start: (target: string, holding: Holding, random: () => number) => Member) => {
		const random = seeded(11);
		const extra: number[] = [];
		for (let i = 0; i < slips; i++) {
			const holding = HOLDINGS[Math.floor(random() * 24)];
			const target = caseOf('PLL', Math.floor(random() * casesOf('PLL').length));
			const member = start(target, holding, random);
			const {setup} = member;
			const {moves} = setup.line!;
			const at = i % 3;
			member.make(moves.slice(0, at).join(' '));
			// Left out, or made the other way round.
			if (i % 2) member.make(moves[at].endsWith('2') ? moves[at][0] : inverseTurn(moves[at]));
			member.make(moves.slice(at + 1, at + 4 + (i % 3)).join(' '));
			member.read = 0;
			const asked = setup.line!.moves.length - setup.line!.done + setup.line!.fix.length;
			member.follow(80);
			expect(member.shows(target)).toBe(true);
			expect(sameHolding(setup.holding, holding)).toBe(true);
			extra.push(member.read - asked);
		}
		return extra.sort((a, b) => b - a);
	};

	it('gets to the case all the same, held as the scramble before was made', () => {
		const [most] = extraMoves(60, (target, holding, random) => {
			const member = begin(caseOf('OLL', Math.floor(random() * 57)), MIXED, [holding]);
			member.follow();
			member.setup.begin(target, member.setup.getCube(), [holding]);
			return member;
		});
		expect(most).toBeLessThanOrEqual(5);
	});

	it('gets there where the gyroscope sees the hold, and on the first scramble', () => {
		const seen = (target: string, holding: Holding) => {
			const member = begin(target, MIXED, [holding]);
			member.seen = holding;
			return member;
		};
		expect(extraMoves(20, seen)[0]).toBeLessThanOrEqual(5);
		expect(extraMoves(20, (target, holding) => begin(target, MIXED, [holding]))[0]).toBeLessThanOrEqual(5);
	});

	it('is told the first wrong turn on the new list too', () => {
		const member = begin(OLL, MIXED, [YELLOW_TOP]);
		member.follow(4);
		for (const list of [1, 2, 3]) {
			expect(member.lists).toBe(list);
			const {moves, done} = member.setup.line!;
			const [first, ...others] = MEANINGLESS.split(' ');
			member.make(first);
			expect(member.setup.line).toMatchObject({moves, done, tone: 'wrong', fix: [inverseTurn(first)]});
			member.make(others.join(' '));
			member.now += 400;
			expect(member.setup.line).toMatchObject({done: 0, tone: null, fix: []});
		}
	});
});

describe('someone who holds the cube another way than shown', () => {
	/** The moves made more than the screen asked for at first, the most first; and the most until the holding was found. */
	const trials = (count: number, whole: boolean, {next, slip}: {next: boolean; slip: boolean}) => {
		const random = seeded(23);
		const extra: number[] = [];
		let foundAfter = 0;
		for (let i = 0; i < count; i++) {
			const target = caseOf('PLL', Math.floor(random() * casesOf('PLL').length));
			const shown = HOLDINGS[Math.floor(random() * 24)];
			const others = HOLDINGS.filter((one) => !sameHolding(one, shown) && (i % 2 || one.topFace === shown.topFace));
			const held = others[Math.floor(random() * others.length)];
			let member = begin(target, MIXED, [shown], held);
			if (next) {
				// The last case was made as shown, then the cube was turned in the hand.
				const before = begin(caseOf('OLL', Math.floor(random() * 57)), MIXED, [shown]);
				before.follow();
				before.setup.begin(target, before.setup.getCube(), [shown]);
				member = new Member(before.setup, held, before.inHand);
				member.now = before.now + 1000;
			}
			const {setup} = member;
			const asked = setup.line!.moves.length;
			if (slip) {
				const [first, second, third] = setup.line!.moves;
				member.make(`${first} ${third}`);
				if (i % 4 > 1) member.make(second);
			}
			member.read = 0;
			while (setup.line && member.read < 80) {
				member.follow(1, whole);
				if (!sameHolding(setup.holding, held)) foundAfter = Math.max(foundAfter, member.read);
			}
			expect(member.shows(target)).toBe(true);
			extra.push(member.read - asked);
		}
		return {most: extra.sort((a, b) => b - a)[0], foundAfter};
	};

	for (const whole of [false, true]) {
		const reads = whole ? 'makes both turns of a hint at once' : 'looks after every move';
		for (const next of [false, true]) {
			for (const slip of [false, true]) {
				const when = `${next ? 'after a case' : 'on the first scramble'}${slip ? ', and misses a turn' : ''}`;
				it(`gets to the case: ${reads}, ${when}`, () => {
					const {most, foundAfter} = trials(24, whole, {next, slip});
					expect(foundAfter).toBeLessThanOrEqual(7);
					expect(most).toBeLessThanOrEqual(14);
				});
			}
		}
	}

	it('is told to hold it as shown where the turns were planned anew twice and none was made', () => {
		const member = begin(OLL, MIXED, [YELLOW_TOP]);
		member.follow(4);
		const renew = () => {
			member.make(MEANINGLESS);
			member.now += 400;
		};
		renew();
		expect(member.setup.isLost()).toBe(false);
		renew();
		expect(member.setup.isLost()).toBe(true);
		member.follow(1);
		expect(member.setup.isLost()).toBe(false);
	});
});

describe("the cube's own report", () => {
	it('is where the way begins when the state was a guess', () => {
		const member = begin(OLL, SOLVED, [YELLOW_TOP], YELLOW_TOP, true);
		member.inHand = readCube(MIXED);
		member.report();
		expect(member.lists).toBe(2);
		member.follow();
		expect(member.shows(OLL)).toBe(true);
		expect(member.lists).toBe(2);
	});

	it('can be ahead of its turn: nothing changes on the screen', () => {
		const member = begin(OLL, MIXED, [YELLOW_TOP]);
		const [turn] = faceTurns(member.setup.line!.moves[0], new Cube().move(YELLOW_TOP.rotation));
		member.inHand = turned(member.inHand, turn);
		member.report();
		member.setup.turn(turn, member.now + 40);
		member.setup.check(member.now + 400);
		expect(member.lists).toBe(1);
		expect(member.setup.line).toMatchObject({tone: member.setup.line!.done === 1 ? null : 'half'});
	});

	it('tells a turn that got lost, and the way goes on from the cube as it is', () => {
		const member = begin(OLL, MIXED, [YELLOW_TOP]);
		member.follow(3);
		member.make(member.setup.line!.moves[member.setup.line!.done][0], false);
		member.report();
		expect(member.lists).toBe(1);
		member.setup.check(member.now + 400);
		member.follow();
		expect(member.shows(OLL)).toBe(true);
	});

	it('ends it when the last turn got lost', () => {
		const member = begin(OLL, MIXED, [YELLOW_TOP]);
		while (member.setup.line!.done < member.setup.line!.moves.length - 1) member.follow(1);
		member.make(member.setup.line!.moves.slice(-1)[0], false);
		expect(member.setup.line).not.toBeNull();
		member.report();
		expect(member.shows(OLL)).toBe(true);
	});

	it('of a cube no one can solve leaves the case without a way to it', () => {
		const twisted = new Cube().toJSON();
		twisted.co = [1, 0, 0, 0, 0, 0, 0, 0];
		expect(begin(OLL, new Cube(twisted).asString(), [YELLOW_TOP]).setup.line).toBeNull();
		expect(cubeOps.read('nonsense')).toBeNull();
	});
});
