import {v4 as uuid} from 'uuid';
import {getPrisma} from '../database';
import {Prisma} from '@prisma/client';
import {getAverage} from '../../client/db/solves/stats/solves/average/average';
import {UserAccount} from '../schemas/UserAccount.schema';
import {Solve as SolveClientType} from '../schemas/Solve.schema';
import {publicIntegrationSelect} from './integration';

export async function deleteAllPublishedSolves(user) {
	return Promise.all([deleteAllTopSolves(user), deleteAllTopAverages(user)]);
}

export function deleteTopSolve(cubeType, user, scrambleSubset?: string | null) {
	return getPrisma().topSolve.deleteMany({
		where: {
			user_id: user.id,
			cube_type: cubeType,
			scramble_subset: scrambleSubset ?? null,
		},
	});
}

export function deleteAllTopSolves(user) {
	return getPrisma().topSolve.deleteMany({
		where: {
			user_id: user.id,
		},
	});
}

export function deleteAllTopAverages(user) {
	return getPrisma().topAverage.deleteMany({
		where: {
			user_id: user.id,
		},
	});
}

export function deleteTopSolveById(id: string, userId: string) {
	// Ownership zorunlu — sadece kayit sahibi silebilir
	return getPrisma().topSolve.deleteMany({
		where: {
			id,
			user_id: userId,
		},
	});
}

export function deleteTopAverage(cubeType, user, scrambleSubset?: string | null) {
	return getPrisma().topAverage.deleteMany({
		where: {
			user_id: user.id,
			cube_type: cubeType,
			scramble_subset: scrambleSubset ?? null,
		},
	});
}

export function deleteTopAverageById(id: string, userId: string) {
	// Ownership zorunlu — sadece kayit sahibi silebilir
	return getPrisma().topAverage.deleteMany({
		where: {
			id,
			user_id: userId,
		},
	});
}

export function submitTopSolve(user, solve) {
	return getPrisma().topSolve.create({
		data: {
			id: uuid(),
			user_id: user.id,
			time: solve.time,
			solve_id: solve.id,
			cube_type: solve.cube_type,
			scramble_subset: solve.scramble_subset ?? null,
		},
	});
}

export function submitTopAverage(user: UserAccount, solves: SolveClientType[]) {
	const avg = getAverage(solves);

	const data = {
		user_id: user.id,
		time: avg,
		cube_type: solves[0].cube_type,
		scramble_subset: solves[0].scramble_subset ?? null,
	};

	for (let i = 0; i < solves.length; i += 1) {
		data[`solve_${i + 1}_id`] = solves[i].id;
	}

	return getPrisma().topAverage.create({
		data: data as Prisma.TopAverageUncheckedCreateInput,
	});
}

/** `own`: the member reads their own records, notes included. */
export function getUserTopSolves(user, own = false) {
	return getPrisma().topSolve.findMany({
		where: {
			user_id: user.id,
		},
		orderBy: {
			time: 'asc',
		},
		include: own ? {...topSolveInclude, solve: true} : topSolveInclude,
	});
}

// Records are read by everyone; the notes on a solve are its owner's.
const publicSolve = {omit: {notes: true}} as const;

const topSolveInclude = {
	solve: publicSolve,
	user: {
		include: {
			badges: {
				include: {
					badge_type: true,
				},
			},
			integrations: {select: publicIntegrationSelect},
			profile: {
				include: {
					pfp_image: true,
				},
			},
		},
	},
};

const topAverageInclude = {
	solve_1: publicSolve,
	solve_2: publicSolve,
	solve_3: publicSolve,
	solve_4: publicSolve,
	solve_5: publicSolve,
	user: {
		include: {
			badges: {
				include: {
					badge_type: true,
				},
			},
			integrations: {select: publicIntegrationSelect},
			profile: {
				include: {
					pfp_image: true,
				},
			},
		},
	},
};

export function getTopSolve(id) {
	return getPrisma().topSolve.findUnique({
		where: {
			id,
		},
		include: topSolveInclude,
	});
}

const notBannedWhere = {
	user: {
		banned_forever: false,
	},
	OR: [
		{
			user: {
				banned_until: null,
			},
		},
		{
			user: {
				banned_until: {
					lt: new Date(),
				},
			},
		},
	],
};

export function getTopSolves(cubeType, page, scrambleSubset?: string | null) {
	const pageSize = 50;

	return getPrisma().topSolve.findMany({
		where: {
			cube_type: cubeType,
			scramble_subset: scrambleSubset ?? null,
			...notBannedWhere,
		},
		orderBy: {
			time: 'asc',
		},
		include: topSolveInclude,
		skip: page * pageSize,
		take: pageSize,
	});
}

/** `own`: the member reads their own averages, notes included. */
export function getUserTopAverages(user, own = false) {
	return getPrisma().topAverage.findMany({
		where: {
			user_id: user.id,
		},
		orderBy: {
			time: 'asc',
		},
		include: own
			? {...topAverageInclude, solve_1: true, solve_2: true, solve_3: true, solve_4: true, solve_5: true}
			: topAverageInclude,
	});
}

export function getTopAverage(id) {
	return getPrisma().topAverage.findUnique({
		where: {
			id,
		},
		include: topAverageInclude,
	});
}

export function getTopAverages(cubeType, page, scrambleSubset?: string | null) {
	const pageSize = 50;

	return getPrisma().topAverage.findMany({
		where: {
			cube_type: cubeType,
			scramble_subset: scrambleSubset ?? null,
			...notBannedWhere,
		},
		orderBy: {
			time: 'asc',
		},
		include: topAverageInclude,
		skip: page * pageSize,
		take: pageSize,
	});
}
