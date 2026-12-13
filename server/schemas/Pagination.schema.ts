import {ArgsType, ClassType, Field, InputType, Int, ObjectType, registerEnumType} from 'type-graphql';
import {Max, MaxLength, Min, MinLength} from 'class-validator';

@InputType()
export class PaginationArgsInput {
	@Field(() => Int)
	@Min(0)
	page: number = 0;

	@Field(() => Int)
	@Min(1)
	@Max(100)
	pageSize: number = 25;

	@Field()
	@MinLength(0)
	@MaxLength(250)
	searchQuery: string = '';
}

@ArgsType()
export class PaginationArgs {
	@Field(() => Int)
	@Min(0)
	page: number = 0;

	@Field(() => Int)
	@Min(1)
	@Max(100)
	pageSize: number = 25;

	@Field()
	@MinLength(0)
	@MaxLength(250)
	searchQuery: string = '';
}

@InputType()
export class AdminUserFiltersInput {
	@Field(() => Boolean, {nullable: true})
	admin?: boolean;

	@Field(() => Boolean, {nullable: true})
	mod?: boolean;

	@Field(() => Boolean, {nullable: true})
	is_pro?: boolean;

	@Field(() => Boolean, {nullable: true})
	email_verified?: boolean;

	@Field(() => Boolean, {nullable: true})
	verified?: boolean;

	@Field(() => Boolean, {nullable: true})
	banned?: boolean;

	/** Device group: WEB / ANDROID / IOS, any of them (OR). */
	@Field(() => [String], {nullable: true})
	platforms?: string[];

	/** Sign-in group: google / apple / wca / zkt, any of them (OR). */
	@Field(() => [String], {nullable: true})
	logins?: string[];

	/** Membership group: basic / pro / premium, any of them (OR). */
	@Field(() => [String], {nullable: true})
	tiers?: string[];

	/** Status group: email_verified / verified / banned, any of them (OR). */
	@Field(() => [String], {nullable: true})
	statuses?: string[];

	/** Role group: admin / mod, any of them (OR). */
	@Field(() => [String], {nullable: true})
	roles?: string[];

	@Field(() => Boolean, {nullable: true})
	has_wca?: boolean;

	/** Members with a linked Zeka Kupu Turkiye account. */
	@Field(() => Boolean, {nullable: true})
	has_zkt?: boolean;
}

/** Columns the admin user table can be sorted by. */
export enum AdminUserSortField {
	created_at = 'created_at',
	last_seen_at = 'last_seen_at',
	last_solve_at = 'last_solve_at',
}

registerEnumType(AdminUserSortField, {name: 'AdminUserSortField'});

export enum AdminUserSortDirection {
	asc = 'asc',
	desc = 'desc',
}

registerEnumType(AdminUserSortDirection, {name: 'AdminUserSortDirection'});

@InputType()
export class AdminUserSortInput {
	@Field(() => AdminUserSortField)
	field: AdminUserSortField;

	@Field(() => AdminUserSortDirection)
	direction: AdminUserSortDirection;
}

export interface PaginationOutput<T> {
	items: T[];
	total: number;
	hasMore: boolean;
}

export default function PaginatedResponse<TItem>(TItemClass: ClassType<TItem>) {
	@ObjectType({isAbstract: true})
	abstract class PaginationResult implements PaginationOutput<TItem> {
		@Field(() => [TItemClass])
		items: TItem[];

		@Field(() => Int)
		total: number;

		@Field()
		hasMore: boolean;
	}
	return PaginationResult;
}
