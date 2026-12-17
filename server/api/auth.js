import { getJwtString, setSessionCookie, clearSessionCookie, revokeJwt, sessionTokenForBody } from '../util/auth';
import jwtLib from 'jsonwebtoken';
import GraphQLError from '../util/graphql_error';
import { checkPassword } from '../util/password';
import { getUserByEmail, sanitizeUser } from '../models/user_account';
import { checkRateLimit } from '../services/rate_limit';
import { extractIp } from '../util/request';
import { logger } from '../services/logger';
import { ErrorCode } from '../constants/errors';
import { disconnectUserSockets } from '../services/socket_util';

// logOut is nullable: signing out with a session the server no longer accepts (expired,
// revoked) answers null. As non-null it answered an error, and the client stopped there.
const gqlMutation = `
	logOut: PublicUserAccount
authenticateUser(email: String!, password: String!, remember: Boolean): PublicUserAccount!
`;

const mutateActions = {
	authenticateUser: async (_, { email, password, remember }, { req, res }) => {
		const ip = extractIp(req);
		const emailKey = (email || '').toLowerCase();

		// Brute force korumasi: 10 dak / 10 deneme per email, 30 deneme per IP
		const perEmail = await checkRateLimit(`login:email:${emailKey}`, 10, 600);
		if (!perEmail.allowed) {
			logger.warn('Login rate limit (email)', {email: emailKey, count: perEmail.count});
			throw new GraphQLError(400, 'Cok fazla giris denemesi. Lutfen birkac dakika sonra tekrar deneyin.');
		}
		if (ip) {
			const perIp = await checkRateLimit(`login:ip:${ip}`, 30, 600);
			if (!perIp.allowed) {
				logger.warn('Login rate limit (ip)', {ip, count: perIp.count});
				throw new GraphQLError(400, 'Cok fazla giris denemesi. Lutfen birkac dakika sonra tekrar deneyin.');
			}
		}

		const user = await getUserByEmail(email);
		if (!user) {
			throw new GraphQLError(400, 'Geçersiz kullanıcı adı veya şifre');
		}

		if (!user.password) {
			throw new GraphQLError(400, 'Bu hesap WCA ile giriş yapıyor. Lütfen WCA ile giriş yap butonunu kullanın.');
		}

		const goodPass = await checkPassword(password, user.password);
		if (!goodPass) {
			throw new GraphQLError(400, 'Geçersiz kullanıcı adı veya şifre');
		}

		if (!user.email_verified) {
			throw new GraphQLError(
				ErrorCode.EMAIL_NOT_VERIFIED,
				'Lütfen önce e-posta adresinizi doğrulayın',
				{email: user.email}
			);
		}

		const jwt = getJwtString(user);
		setSessionCookie(req, res, jwt, {remember: !!remember});

		return {...sanitizeUser(user), session_token: sessionTokenForBody(req, jwt)};
	},
	logOut: async (_, params, { req, res, user }) => {
		// Token revocation: blacklist the jti of EVERY session credential on this
		// request. Native local-bundle clients can carry both a (possibly stale)
		// cookie AND a Bearer token — revoking only the first would leave the other
		// session alive after logout.
		const authHeader = req?.headers?.authorization || '';
		const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
		const sessions = [req?.cookies?.session, bearer].filter(Boolean);
		for (const session of sessions) {
			try {
				const decoded = jwtLib.decode(session);
				if (decoded && typeof decoded === 'object' && decoded.jti) {
					await revokeJwt(decoded.jti, decoded.exp);
				}
			} catch {
				// Decode edilemezse de cookie'yi temizle
			}
		}
		clearSessionCookie(req, res);
		if (user?.id) {
			disconnectUserSockets(user.id);
		}
		return sanitizeUser(user);
	},
};

module.exports = {
	gqlMutation,
	mutateActions,
};
