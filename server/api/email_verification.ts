import GraphQLError from '../util/graphql_error';
import {getUserByEmail, getUserById, sanitizeUser} from '../models/user_account';
import {updateUserAccountWithParams} from '../models/user_account';
import {
	getOrCreateEmailVerification,
	getEmailVerification,
	claimEmailVerification,
	registerFailedEmailVerificationAttempt,
	MAX_WRONG_CODES_PER_DAY,
	WRONG_CODE_WINDOW_SECONDS,
} from '../models/email_verification';
import {sendEmailWithTemplate} from '../services/ses';
import {getJwtString, setSessionCookie, sessionTokenForBody} from '../util/auth';
import {checkLoggedIn} from '../util/auth';
import {ErrorCode} from '../constants/errors';
import {GraphQLContext} from '../@types/interfaces/server.interface';
import {getEmailStrings, buildVerificationEmailData} from '../util/email_translations';
import {notifyAdminsOfNewUser} from '../services/admin_notification';
import {checkRateLimit, peekRateLimit} from '../services/rate_limit';
import {extractIp} from '../util/request';
import {logger} from '../services/logger';
import {getPrisma} from '../database';

export const gqlMutation = `
	resendEmailVerificationCode(email: String!, language: String): Void
	verifyEmailCode(email: String!, code: String!, language: String): PublicUserAccount
	confirmEmailChange(code: String!): PublicUserAccount
`;

function verificationLessThan30Min(ev) {
	const createdAt = new Date(ev.created_at);
	const THIRTY_MIN = 30 * 60 * 1000;

	return new Date().getTime() - createdAt.getTime() < THIRTY_MIN;
}

export const mutateActions = {
	resendEmailVerificationCode: async (_: any, {email, language}: {email: string; language?: string}, {req}: GraphQLContext) => {
		const ip = extractIp(req);
		const emailKey = (email || '').toLowerCase();

		// Every resend re-mails the same live code, so 2 per hour (3 mails with the
		// signup one) is enough for a real user. A full inbox bounces each one, and
		// the bounces count against the sender reputation and the daily mail quota.
		const perEmail = await checkRateLimit(`resend_ev:email:${emailKey}`, 2, 3600);
		if (!perEmail.allowed) {
			logger.warn('Resend EV rate limit (email)', {email: emailKey, count: perEmail.count});
			throw new GraphQLError(ErrorCode.RATE_LIMITED, 'Cok fazla dogrulama kodu istegi. Lutfen bir sure sonra tekrar deneyin.');
		}
		if (ip) {
			const perIp = await checkRateLimit(`resend_ev:ip:${ip}`, 10, 3600);
			if (!perIp.allowed) {
				logger.warn('Resend EV rate limit (ip)', {ip, count: perIp.count});
				throw new GraphQLError(ErrorCode.RATE_LIMITED, 'Cok fazla dogrulama kodu istegi. Lutfen bir sure sonra tekrar deneyin.');
			}
		}

		const user = await getUserByEmail(email);

		if (user && !user.email_verified) {
			const ev = await getOrCreateEmailVerification(user);
			const emailStrings = getEmailStrings(language);

			sendEmailWithTemplate(user, emailStrings.verification_subject, 'email_verification',
				buildVerificationEmailData(user, ev.code, language)).catch(() => {});
		}
	},

	verifyEmailCode: async (_: any, {email, code, language}: {email: string; code: string; language?: string}, {req, res}: GraphQLContext) => {
		const ip = extractIp(req);
		const emailKey = (email || '').toLowerCase();

		// Brute force korumasi: dogrulama kodu deneme-yanilma ile kirilmasin (30 dak pencere)
		const perEmail = await checkRateLimit(`verify_ev:email:${emailKey}`, 10, 1800);
		if (!perEmail.allowed) {
			logger.warn('Verify EV rate limit (email)', {email: emailKey, count: perEmail.count});
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Cok fazla deneme. Lutfen bir sure sonra tekrar deneyin.');
		}
		if (ip) {
			const perIp = await checkRateLimit(`verify_ev:ip:${ip}`, 30, 1800);
			if (!perIp.allowed) {
				logger.warn('Verify EV rate limit (ip)', {ip, count: perIp.count});
				throw new GraphQLError(ErrorCode.BAD_INPUT, 'Cok fazla deneme. Lutfen bir sure sonra tekrar deneyin.');
			}
		}

		// Long-window budget spent by wrong guesses only — see MAX_WRONG_CODES_PER_DAY
		const wrongToday = await peekRateLimit(`verify_ev_wrong:${emailKey}`);
		if (wrongToday >= MAX_WRONG_CODES_PER_DAY) {
			logger.warn('Verify EV wrong-code budget exhausted', {email: emailKey, count: wrongToday});
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Cok fazla hatali deneme. Lutfen daha sonra tekrar deneyin.');
		}

		const user = await getUserByEmail(email);

		if (!user) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Geçersiz kod');
		}

		if (user.email_verified) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Bu hesap zaten doğrulanmış');
		}

		const ev = (await getEmailVerification(user))[0];
		if (!ev) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Geçersiz kod');
		}

		// Same message for every failure mode so the response can't be used as an
		// oracle for "the code exists but you guessed wrong".
		if (ev.claimed || !verificationLessThan30Min(ev)) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Geçersiz veya süresi dolmuş kod');
		}

		if (ev.code !== code) {
			await registerFailedEmailVerificationAttempt(ev);
			await checkRateLimit(`verify_ev_wrong:${emailKey}`, MAX_WRONG_CODES_PER_DAY, WRONG_CODE_WINDOW_SECONDS);
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Geçersiz veya süresi dolmuş kod');
		}

		await claimEmailVerification(ev);
		await updateUserAccountWithParams(user.id, {email_verified: true});

		notifyAdminsOfNewUser(user, 'local').catch(err =>
			console.error('[AdminNotification] Local signup notification failed:', err)
		);

		const jwt = getJwtString(user);
		setSessionCookie(req, res, jwt);

		return {...sanitizeUser(user), session_token: sessionTokenForBody(req, jwt)};
	},

	confirmEmailChange: async (_: any, {code}: {code: string}, {user}: GraphQLContext) => {
		checkLoggedIn(user);

		const fresh = await getUserById(user.id);
		if (!fresh) {
			throw new GraphQLError(ErrorCode.NOT_FOUND, 'Kullanici bulunamadi');
		}
		if (!fresh.pending_email) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Bekleyen e-posta degisikligi yok');
		}

		const ev = (await getEmailVerification(fresh as any))[0];
		if (!ev) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Geçersiz kod');
		}

		if (ev.claimed || !verificationLessThan30Min(ev)) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Geçersiz veya süresi dolmuş kod');
		}

		if (ev.code !== code) {
			await registerFailedEmailVerificationAttempt(ev);
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Geçersiz veya süresi dolmuş kod');
		}

		// Race koruma: ayni email'i bu sirada baska biri kullanmaya baslamis olabilir
		// (kendi satirimiz pending_email'da match yapar — getUserByEmail sadece email kolonuna bakar)
		const claimedByOther = await getUserByEmail(fresh.pending_email);
		if (claimedByOther && claimedByOther.id !== fresh.id) {
			await updateUserAccountWithParams(fresh.id, {pending_email: null});
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Bu e-posta artik kullanilmiyor. Lutfen farkli bir adres deneyin.');
		}

		const prisma = getPrisma();
		const [updated] = await prisma.$transaction([
			prisma.userAccount.update({
				where: {id: fresh.id},
				data: {
					email: fresh.pending_email,
					pending_email: null,
					email_verified: true,
				},
			}),
			prisma.emailVerification.update({
				where: {id: ev.id},
				data: {claimed: true},
			}),
		]);

		return sanitizeUser(updated as any);
	},
};
