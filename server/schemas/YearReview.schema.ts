import {Field, Float, Int, ObjectType} from 'type-graphql';

// The year in review (`yearReview` query). Mirrors server/services/year_review/compute.ts.

@ObjectType()
export class YearMilestone {
	@Field(() => Int)
	seconds: number;

	@Field()
	day: string;
}

@ObjectType()
export class YearStepMean {
	@Field()
	step: string;

	@Field(() => Float)
	time: number;
}

@ObjectType()
export class YearSolveStep {
	@Field()
	step: string;

	@Field(() => Float)
	time: number;

	@Field(() => Int)
	turns: number;
}

@ObjectType()
export class YearBestSolve {
	@Field()
	event: string;

	@Field(() => Float)
	time: number;

	@Field({nullable: true})
	day?: string;

	@Field({nullable: true})
	scramble?: string;

	@Field({nullable: true})
	cube_type?: string;

	@Field({nullable: true})
	scramble_subset?: string;

	@Field()
	is_smart_cube: boolean;

	@Field(() => Int, {nullable: true})
	turns?: number;

	@Field(() => Float, {nullable: true})
	tps?: number;

	@Field(() => [YearSolveStep])
	steps: YearSolveStep[];
}

@ObjectType()
export class YearCompetition {
	@Field()
	name: string;

	@Field()
	date: string;

	@Field(() => Int)
	gold: number;

	@Field(() => Int)
	silver: number;

	@Field(() => Int)
	bronze: number;

	@Field(() => Int)
	pbs: number;

	@Field(() => Int)
	records: number;
}

@ObjectType()
export class YearCompEvent {
	@Field()
	event: string;

	@Field({nullable: true})
	single?: string;

	@Field({nullable: true})
	average?: string;

	@Field(() => Int, {nullable: true})
	final_pos?: number;
}

@ObjectType()
export class YearEventStats {
	@Field()
	event: string;

	@Field(() => Int)
	count: number;

	@Field(() => Float, {nullable: true})
	best_single?: number;

	@Field(() => Float, {nullable: true})
	best_ao5?: number;

	@Field(() => Float, {nullable: true})
	best_ao12?: number;

	@Field(() => Int, {nullable: true})
	first_month?: number;

	@Field(() => Float, {nullable: true})
	first_month_mean?: number;

	@Field(() => Int, {nullable: true})
	last_month?: number;

	@Field(() => Float, {nullable: true})
	last_month_mean?: number;

	@Field(() => Int)
	pb_singles: number;

	@Field({nullable: true})
	best_single_day?: string;

	/** The best Ao5's five solves in order; -1 is a DNF. */
	@Field(() => [Float])
	best_ao5_solves: number[];

	@Field({nullable: true})
	best_ao5_day?: string;

	@Field(() => Float, {nullable: true})
	best_ao100?: number;

	@Field(() => Float, {nullable: true})
	mean?: number;

	@Field(() => [Float], {nullable: 'items'})
	month_means: (number | null)[];

	@Field(() => [Float], {nullable: 'items'})
	month_bests: (number | null)[];

	@Field(() => [YearMilestone])
	milestones: YearMilestone[];
}

@ObjectType()
export class YearTimerStats {
	@Field(() => Int)
	total_solves: number;

	@Field(() => Int)
	total_seconds: number;

	@Field(() => Int)
	dnf_count: number;

	@Field(() => Int)
	active_days: number;

	@Field(() => Int)
	longest_streak: number;

	@Field({nullable: true})
	busiest_day?: string;

	@Field(() => Int)
	busiest_day_count: number;

	@Field(() => [Int])
	months: number[];

	@Field(() => [Int])
	hours: number[];

	@Field(() => [Int])
	weekdays: number[];

	@Field(() => [YearEventStats])
	events: YearEventStats[];

	@Field(() => Int)
	smart_solves: number;

	@Field(() => Int)
	smart_turns: number;

	@Field(() => Float, {nullable: true})
	best_tps?: number;

	@Field(() => Int)
	trainer_solves: number;

	@Field({nullable: true})
	first_solve_day?: string;

	@Field(() => Int)
	plus_two_count: number;

	/** Solves per local day, Jan 1 first. */
	@Field(() => [Int])
	day_counts: number[];

	@Field(() => Int)
	longest_session_solves: number;

	@Field(() => Int)
	longest_session_minutes: number;

	@Field(() => Float, {nullable: true})
	avg_tps?: number;

	@Field(() => YearBestSolve, {nullable: true})
	best_solve?: YearBestSolve;

	@Field(() => [YearStepMean])
	step_means: YearStepMean[];
}

@ObjectType()
export class YearFederationStats {
	@Field(() => Int)
	competitions: number;

	@Field(() => Int)
	solves: number;

	@Field(() => Int)
	gold: number;

	@Field(() => Int)
	silver: number;

	@Field(() => Int)
	bronze: number;

	@Field(() => Int)
	records: number;

	@Field(() => Int)
	pb_events: number;

	@Field()
	first_year: boolean;

	@Field(() => [String])
	names: string[];

	@Field(() => [YearCompetition])
	comps: YearCompetition[];

	@Field(() => [YearCompEvent])
	events: YearCompEvent[];
}

@ObjectType()
export class YearBattleStats {
	@Field(() => Int)
	matches: number;

	@Field(() => Int)
	wins: number;

	@Field(() => Float, {nullable: true})
	rating?: number;

	@Field(() => Float, {nullable: true})
	peak_rating?: number;

	@Field(() => Int)
	longest_win_streak: number;

	/** 3x3 rating before the year's first rated match, then after each (sampled). */
	@Field(() => [Int])
	rating_points: number[];
}

@ObjectType()
export class YearReview {
	@Field(() => Int)
	year: number;

	@Field(() => YearTimerStats, {nullable: true})
	timer?: YearTimerStats;

	@Field(() => YearFederationStats, {nullable: true})
	wca?: YearFederationStats;

	@Field(() => YearFederationStats, {nullable: true})
	zkt?: YearFederationStats;

	@Field(() => YearBattleStats, {nullable: true})
	battle?: YearBattleStats;

	/** "Top X%" by solve count among everyone who solved this year; null below the top half. */
	@Field(() => Int, {nullable: true})
	top_percent?: number;

	/** How many accounts solved this year. */
	@Field(() => Int)
	solvers: number;

	@Field()
	persona: string;
}
