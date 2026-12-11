import {Arg, Authorized, Ctx, Mutation, Query, Resolver} from 'type-graphql';
import {GraphQLContext} from '../@types/interfaces/server.interface';
import {SocialIdentityView, SocialSignInResult} from '../schemas/SocialAuth.schema';
import {PublicUserAccount} from '../schemas/UserAccount.schema';
import {SOCIAL_PROVIDERS, SocialProvider, VerifiedSocialIdentity} from '../../shared/social_auth';
import {
	SOCIAL_PENDING_COOKIE,
	SocialAuthError,
	appleClientIdFromIdToken,
	appleConfigured,
	clearSocialPendingCookie,
	completeSocialSignIn,
	createSocialIdentity,
	exchangeAppleCode,
	isSocialLoginEnabled,
	readSocialPendingPayload,
	revokeAppleToken,
	usernameError,
	verifyAppleIdToken,
	verifyGoogleIdToken,
} from '../services/social_auth';
import {createUserAccount, getUserByEmail, getUserByUsername, sanitizeUser} from '../models/user_account';
import {createSetting} from '../models/settings';
import {createNotificationPreference} from '../models/notification_preference';
import {createDefaultSession} from '../models/session';
import {getJwtString, readPendingSignupToken, setSessionCookie, sessionTokenForBody} from '../util/auth';
import GraphQLError from '../util/graphql_error';
import {ErrorCode} from '../constants/errors';
import {getPrisma} from '../database';
import {notifyAdminsOfNewUser} from '../services/admin_notification';
import {checkRateLimit} from '../services/rate_limit';
import {extractCountry, extractIp} from '../util/request';
import {logger} from '../services/logger';

function parseProvider(value: string): SocialProvider {
	if (!SOCIAL_PROVIDERS.includes(value as SocialProvider)) {
		throw new GraphQLError(ErrorCode.BAD_INPUT, 'Gecersiz saglayici');
	}
	return value as SocialProvider;
}

async function limit(key: string, max: number, windowSec: number) {
	const result = await checkRateLimit(key, max, windowSec);
	if (!result.allowed) {
		logger.warn('[SocialAuth] rate limit', {key, count: result.count});
		throw new GraphQLError(ErrorCode.RATE_LIMITED, 'Cok fazla deneme. Lutfen birkac dakika sonra tekrar deneyin.');
	}
}

function sessionExpiredError() {
	return new GraphQLError(ErrorCode.BAD_INPUT, 'Oturum suresi doldu. Lutfen tekrar giris yapin.', {
		i18nKey: 'social_login.session_expired',
	});
}

function clampName(value: string | null | undefined): string | null {
	const trimmed = (value || '').trim();
	return trimmed ? trimmed.slice(0, 100) : null;
}

interface NativeCredentialArgs {
	provider: string;
	idToken: string;
	nonce?: string | null;
	authorizationCode?: string | null;
	firstName?: string | null;
	lastName?: string | null;
}

/**
 * Verifies what the native plugin handed over. For Apple it also exchanges the
 * authorization code for the refresh token that account deletion has to revoke.
 */
async function verifyNativeCredential(args: NativeCredentialArgs): Promise<{
	identity: VerifiedSocialIdentity;
	appleRefreshToken: string | null;
	appleClientId: string | null;
}> {
	const provider = parseProvider(args.provider);
	// The app always sends one. Without it the token is not bound to this sign-in.
	const nonce = args.nonce || null;
	if (!nonce) throw new SocialAuthError('INVALID_TOKEN');

	if (provider === 'google') {
		return {identity: await verifyGoogleIdToken(args.idToken, nonce), appleRefreshToken: null, appleClientId: null};
	}

	// Without the key we could sign people in but never revoke their grant on deletion.
	if (!appleConfigured()) throw new SocialAuthError('PROVIDER_NOT_CONFIGURED');
	const verified = await verifyAppleIdToken(args.idToken, nonce);
	const identity: VerifiedSocialIdentity = {
		...verified,
		// Apple sends the name to the client on the first authorization only.
		firstName: clampName(args.firstName),
		lastName: clampName(args.lastName),
	};

	let appleRefreshToken: string | null = null;
	const appleClientId = appleClientIdFromIdToken(args.idToken);
	if (args.authorizationCode && appleClientId) {
		try {
			appleRefreshToken = (await exchangeAppleCode(args.authorizationCode, appleClientId, null)).refreshToken;
		} catch {
			// The ID token already proved the identity. A failed exchange only means no
			// refresh token this time; the next sign-in stores one.
		}
	}
	return {identity, appleRefreshToken, appleClientId};
}

@Resolver()
export class SocialAuthResolver {
	/** Native sign-in (Google / Apple through the Capacitor plugin). The web uses server/api/social_oauth.ts. */
	@Mutation(() => SocialSignInResult)
	async socialSignIn(
		@Ctx() context: GraphQLContext,
		@Arg('provider') provider: string,
		@Arg('idToken') idToken: string,
		@Arg('nonce', () => String, {nullable: true}) nonce?: string | null,
		@Arg('authorizationCode', () => String, {nullable: true}) authorizationCode?: string | null,
		@Arg('firstName', () => String, {nullable: true}) firstName?: string | null,
		@Arg('lastName', () => String, {nullable: true}) lastName?: string | null
	): Promise<SocialSignInResult> {
		const {req, res} = context;
		const ip = extractIp(req);
		if (ip) await limit(`social_login:ip:${ip}`, 30, 600);

		const {identity, appleRefreshToken, appleClientId} = await verifyNativeCredential({
			provider,
			idToken,
			nonce,
			authorizationCode,
			firstName,
			lastName,
		});
		return completeSocialSignIn(req, res, identity, {appleRefreshToken, appleClientId});
	}

	@Mutation(() => PublicUserAccount)
	async completeSocialSignup(
		@Ctx() context: GraphQLContext,
		@Arg('username') username: string,
		// Explicit non-nullable: schema-wide nullableByDefault would otherwise emit
		// `Boolean`, and consent must not be omissible.
		@Arg('acceptedTerms', {nullable: false}) acceptedTerms: boolean,
		// Native carrier for the pending cookie; see pendingSignupTokenForBody.
		@Arg('pendingToken', () => String, {nullable: true}) pendingTokenArg?: string | null
	): Promise<PublicUserAccount> {
		const {req, res} = context;

		// Enforced server-side: the client checkbox is bypassable over raw GraphQL.
		if (acceptedTerms !== true) {
			throw new GraphQLError(
				ErrorCode.BAD_INPUT,
				'Devam etmek icin Gizlilik Politikasi ve Kullanim Kosullari kabul edilmelidir.'
			);
		}

		const ip = extractIp(req);
		if (ip) await limit(`social_signup:ip:${ip}`, 10, 3600);

		const payload = readSocialPendingPayload(readPendingSignupToken(req, SOCIAL_PENDING_COOKIE, pendingTokenArg));
		if (!payload) throw sessionExpiredError();
		// completeSocialSignIn no longer issues these; a token from before that change still could.
		if (!payload.emailVerified) throw new SocialAuthError('EMAIL_NOT_VERIFIED');

		// A new account can never be an admin, so there is no bypass here.
		if (!(await isSocialLoginEnabled())) throw new SocialAuthError('SOCIAL_LOGIN_DISABLED');

		const trimmed = (username || '').trim();
		const invalid = usernameError(trimmed);
		if (invalid) throw new GraphQLError(ErrorCode.BAD_INPUT, invalid);
		const owners = await getUserByUsername(trimmed);
		if (owners && owners.length) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Bu kullanici adi zaten kullaniliyor');
		}

		// Re-checked: the sign-in and this request are minutes apart.
		if (await getUserByEmail(payload.email)) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Bu e-posta adresi zaten kullanimda');
		}
		const taken = await getPrisma().socialIdentity.findUnique({
			where: {provider_subject: {provider: payload.provider, subject: payload.subject}},
			select: {id: true},
		});
		if (taken) throw new SocialAuthError('IDENTITY_LINKED_ELSEWHERE');

		const user = await createUserAccount(
			payload.firstName || '',
			payload.lastName || '',
			payload.email,
			trimmed,
			null,
			ip as string,
			extractCountry(req)
		);

		await getPrisma().userAccount.update({where: {id: user.id}, data: {email_verified: true}});

		const locale = req.cookies?.zkt_language || 'tr';
		await createSetting(user, locale);
		await createNotificationPreference(user);
		await createDefaultSession(user, locale);

		await createSocialIdentity(
			user.id,
			{
				provider: payload.provider,
				subject: payload.subject,
				email: payload.email,
				emailVerified: payload.emailVerified,
				isPrivateRelay: payload.isPrivateRelay,
				firstName: payload.firstName,
				lastName: payload.lastName,
			},
			{appleRefreshToken: payload.appleRefreshToken, appleClientId: payload.appleClientId}
		);

		clearSocialPendingCookie(res);

		const jwtToken = getJwtString(user);
		setSessionCookie(req, res, jwtToken);

		logger.info(`[Signup] method=${payload.provider}`, {userId: user.id});
		notifyAdminsOfNewUser(user, payload.provider).catch((err) =>
			logger.warn('[SocialAuth] admin signup notification failed', {message: err?.message})
		);

		return {...sanitizeUser(user), session_token: sessionTokenForBody(req, jwtToken)} as PublicUserAccount;
	}

	/** Account > Linked Accounts, native path. The web links through the redirect flow. */
	@Authorized()
	@Mutation(() => SocialSignInResult)
	async linkSocialAccount(
		@Ctx() context: GraphQLContext,
		@Arg('provider') provider: string,
		@Arg('idToken') idToken: string,
		@Arg('nonce', () => String, {nullable: true}) nonce?: string | null,
		@Arg('authorizationCode', () => String, {nullable: true}) authorizationCode?: string | null,
		@Arg('firstName', () => String, {nullable: true}) firstName?: string | null,
		@Arg('lastName', () => String, {nullable: true}) lastName?: string | null
	): Promise<SocialSignInResult> {
		const {req, res, user} = context;
		await limit(`social_link:user:${user.id}`, 20, 600);

		const {identity, appleRefreshToken, appleClientId} = await verifyNativeCredential({
			provider,
			idToken,
			nonce,
			authorizationCode,
			firstName,
			lastName,
		});
		return completeSocialSignIn(req, res, identity, {loggedInUser: user, appleRefreshToken, appleClientId});
	}

	/** Refused when it would leave no way in: no password, no other provider, no WCA/ZKT login. */
	@Authorized()
	@Mutation(() => Boolean)
	async unlinkSocialAccount(@Ctx() context: GraphQLContext, @Arg('provider') providerArg: string): Promise<boolean> {
		const {user} = context;
		const provider = parseProvider(providerArg);
		await limit(`social_link:user:${user.id}`, 20, 600);

		if (!user.admin && !(await isSocialLoginEnabled())) throw new SocialAuthError('SOCIAL_LOGIN_DISABLED');

		const prisma = getPrisma();
		const account = await prisma.userAccount.findUnique({
			where: {id: user.id},
			select: {
				password: true,
				social_identities: {select: {id: true, provider: true, apple_refresh_token: true, apple_client_id: true}},
				integrations: {select: {service_name: true, wca_user_id: true, wca_id: true, zkt_user_id: true}},
			},
		});
		const row = account?.social_identities.find((s) => s.provider === provider);
		if (!account || !row) return false;

		// WCA and ZKT sign-in match on the provider identity (WcaAuth / ZktAuth resolvers),
		// so a link that carries one is a working way in.
		const otherWayIn =
			Boolean(account.password) ||
			account.social_identities.some((s) => s.provider !== provider) ||
			account.integrations.some(
				(i) =>
					(i.service_name === 'wca' && Boolean(i.wca_user_id || i.wca_id)) ||
					(i.service_name === 'zkt' && Boolean(i.zkt_user_id))
			);
		if (!otherWayIn) throw new SocialAuthError('LAST_SIGN_IN_METHOD');

		await prisma.socialIdentity.deleteMany({where: {id: row.id, user_id: user.id}});

		// Give the Apple grant back too, otherwise it stays in the user's Apple ID settings
		// and the token needed to revoke it is gone with the row.
		if (row.apple_refresh_token && row.apple_client_id) {
			await revokeAppleToken(row.apple_refresh_token, row.apple_client_id);
		}

		logger.info('[SocialAuth] unlinked', {provider, userId: user.id});
		return true;
	}

	@Authorized()
	@Query(() => [SocialIdentityView])
	async mySocialIdentities(@Ctx() context: GraphQLContext): Promise<SocialIdentityView[]> {
		const {user} = context;
		if (!user.admin && !(await isSocialLoginEnabled())) return [];
		return getPrisma().socialIdentity.findMany({
			where: {user_id: user.id},
			select: {provider: true, email: true, created_at: true},
			orderBy: {created_at: 'asc'},
		});
	}
}
