import {
	getUserByEmail,
	sanitizeUser,
	updateUserAccountPassword
} from '../models/user_account';
import { sendEmail, sendEmailWithTemplate } from '../services/ses';
import {
	claimForgotPassword,
	getOrCreateForgotPassword,
	getForgotPassword,
	registerFailedForgotPasswordAttempt,
	MAX_WRONG_CODES_PER_DAY,
	WRONG_CODE_WINDOW_SECONDS
} from '../models/forgot_password';
import GraphQLError from '../util/graphql_error';
import { getJwtString, setSessionCookie, sessionTokenForBody } from '../util/auth';
import { getEmailStrings, buildForgotEmailData } from '../util/email_translations';
import { checkRateLimit, peekRateLimit } from '../services/rate_limit';
import { extractIp } from '../util/request';
import { logger } from '../services/logger';

export const gqlMutation = `
	sendForgotPasswordCode(email: String, language: String): Void
	checkForgotPasswordCode(email: String, code: String): Boolean
	updateForgotPassword(email: String, code: String, password: String): PublicUserAccount
`;

function forgotPasswordLessThan15Min(fp) {
	const createdAt = new Date(fp.created_at);
	const FIFTEEN_MIN = 15 * 60 * 1000;

	return new Date() - createdAt < FIFTEEN_MIN;
}

export const mutateActions = {
	sendForgotPasswordCode: async (_, { email, language }, { req }) => {
		const ip = extractIp(req);
		const emailKey = (email || '').toLowerCase();

		const perEmail = await checkRateLimit(`forgot:email:${emailKey}`, 3, 3600);
		if (!perEmail.allowed) {
			logger.warn('Forgot password rate limit (email)', {email: emailKey, count: perEmail.count});
			throw new GraphQLError(400, 'Cok fazla istek. Lutfen bir sure sonra tekrar deneyin.');
		}
		if (ip) {
			const perIp = await checkRateLimit(`forgot:ip:${ip}`, 10, 3600);
			if (!perIp.allowed) {
				logger.warn('Forgot password rate limit (ip)', {ip, count: perIp.count});
				throw new GraphQLError(400, 'Cok fazla istek. Lutfen bir sure sonra tekrar deneyin.');
			}
		}

		const user = await getUserByEmail(email);

		// Unverified hesaplara forgot password kodu gondermiyoruz — silently OK donuyoruz
		// boylece email enumeration sizdirma yok
		if (user && user.email_verified) {
			const fp = await getOrCreateForgotPassword(user);
			const emailStrings = getEmailStrings(language);

			sendEmailWithTemplate(user, emailStrings.forgot_subject, 'forgot_password',
				buildForgotEmailData(user, fp.code, language)).catch(() => {});
		}
	},
	checkForgotPasswordCode: async (_, { email, code }, { req }) => {
		const ip = extractIp(req);
		const emailKey = (email || '').toLowerCase();

		// Brute force korumasi: kod deneme-yanilma ile kirilmasin (15 dak pencere)
		const perEmail = await checkRateLimit(`forgot_check:email:${emailKey}`, 10, 900);
		if (!perEmail.allowed) {
			logger.warn('Forgot code check rate limit (email)', {email: emailKey, count: perEmail.count});
			throw new GraphQLError(400, 'Cok fazla deneme. Lutfen bir sure sonra tekrar deneyin.');
		}
		if (ip) {
			const perIp = await checkRateLimit(`forgot_check:ip:${ip}`, 30, 900);
			if (!perIp.allowed) {
				logger.warn('Forgot code check rate limit (ip)', {ip, count: perIp.count});
				throw new GraphQLError(400, 'Cok fazla deneme. Lutfen bir sure sonra tekrar deneyin.');
			}
		}

		// Long-window budget spent by wrong guesses only — see MAX_WRONG_CODES_PER_DAY
		const wrongToday = await peekRateLimit(`forgot_wrong:${emailKey}`);
		if (wrongToday >= MAX_WRONG_CODES_PER_DAY) {
			logger.warn('Forgot wrong-code budget exhausted', {email: emailKey, count: wrongToday});
			return false;
		}

		const user = await getUserByEmail(email);

		if (!user) {
			return false;
		}

		const fp = (await getForgotPassword(user))[0];

		// claimed covers both "already used to reset a password" and "burned by
		// too many wrong guesses"
		if (!fp || fp.claimed || !forgotPasswordLessThan15Min(fp)) {
			return false;
		}

		if (fp.code !== code) {
			await registerFailedForgotPasswordAttempt(fp);
			await checkRateLimit(`forgot_wrong:${emailKey}`, MAX_WRONG_CODES_PER_DAY, WRONG_CODE_WINDOW_SECONDS);
			return false;
		}

		return true;
	},
	updateForgotPassword: async (_, { email, code, password }, { req, res }) => {
		const ip = extractIp(req);
		const emailKey = (email || '').toLowerCase();

		// Brute force korumasi: kod deneme-yanilma ile kirilip sifre sifirlanmasin
		const perEmail = await checkRateLimit(`forgot_update:email:${emailKey}`, 10, 900);
		if (!perEmail.allowed) {
			logger.warn('Forgot update rate limit (email)', {email: emailKey, count: perEmail.count});
			throw new GraphQLError(400, 'Cok fazla deneme. Lutfen bir sure sonra tekrar deneyin.');
		}
		if (ip) {
			const perIp = await checkRateLimit(`forgot_update:ip:${ip}`, 30, 900);
			if (!perIp.allowed) {
				logger.warn('Forgot update rate limit (ip)', {ip, count: perIp.count});
				throw new GraphQLError(400, 'Cok fazla deneme. Lutfen bir sure sonra tekrar deneyin.');
			}
		}

		const wrongToday = await peekRateLimit(`forgot_wrong:${emailKey}`);
		if (wrongToday >= MAX_WRONG_CODES_PER_DAY) {
			logger.warn('Forgot update wrong-code budget exhausted', {email: emailKey, count: wrongToday});
			throw new GraphQLError(400, 'Cok fazla hatali deneme. Lutfen daha sonra tekrar deneyin.');
		}

		const user = await getUserByEmail(email);

		if (!user) {
			return false;
		}

		// Unverified hesaplar forgot password ile auth bypass yapamasin
		if (!user.email_verified) {
			throw new GraphQLError(400, 'Bu hesap henuz dogrulanmadi. Lutfen once e-posta dogrulamasini tamamlayin.');
		}

		// Sifre minimum uzunluk kontrolu (Phase 3.7)
		if (!password || password.length < 8) {
			throw new GraphQLError(400, 'Sifre en az 8 karakter olmali');
		}

		const fp = (await getForgotPassword(user))[0];
		if (!fp || fp.claimed || !forgotPasswordLessThan15Min(fp)) {
			throw new GraphQLError(400, 'Invalid code');
		}

		if (fp.code !== code) {
			await registerFailedForgotPasswordAttempt(fp);
			await checkRateLimit(`forgot_wrong:${emailKey}`, MAX_WRONG_CODES_PER_DAY, WRONG_CODE_WINDOW_SECONDS);
			throw new GraphQLError(400, 'Invalid code');
		}

		await claimForgotPassword(fp);
		await updateUserAccountPassword(user.id, password);

		const jwt = getJwtString(user);
		setSessionCookie(req, res, jwt);

		return {...sanitizeUser(user), session_token: sessionTokenForBody(req, jwt)};
	},
};
