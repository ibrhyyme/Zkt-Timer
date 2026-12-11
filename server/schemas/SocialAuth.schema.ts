import {Field, ObjectType} from 'type-graphql';

/** GraphQL shape of shared/social_auth.ts SocialSignInResult (native path). */
@ObjectType()
export class SocialSignInResult {
	@Field()
	success: boolean;

	/** No account yet: the client shows the completion screen (username + consent). */
	@Field()
	needsUsername: boolean;

	// Native shell auth: session JWT in the response body for the local bundle.
	@Field(() => String, {nullable: true})
	sessionToken?: string | null;

	/** Signup-pending token for the native shell, where iOS drops the pending cookie. */
	@Field(() => String, {nullable: true})
	pendingToken?: string | null;

	@Field(() => String, {nullable: true})
	suggestedUsername?: string | null;

	@Field(() => String, {nullable: true})
	firstName?: string | null;

	@Field(() => String, {nullable: true})
	lastName?: string | null;

	@Field(() => String, {nullable: true})
	email?: string | null;

	/** Apple "Hide my email": the completion screen points such users at linking instead. */
	@Field({nullable: true})
	isPrivateRelay?: boolean;
}

/** One linked Google / Apple account, as Linked Accounts lists it. */
@ObjectType()
export class SocialIdentityView {
	/** 'google' | 'apple' */
	@Field()
	provider: string;

	@Field(() => String, {nullable: true})
	email?: string | null;

	@Field()
	created_at: Date;
}
