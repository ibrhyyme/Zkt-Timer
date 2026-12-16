import { createIntegration, getIntegration, getIntegrationByWcaId, getIntegrationByWcaUserId, getIntegrationByZktId, getIntegrationByZktUserId, updateIntegration } from '../models/integration';
import { exchangeZktLinkCode, fetchZktProfile, revokeZktGrant, syncZktProfileToIntegration } from './zkt_oauth';
import axios from 'axios';
import { InternalUserAccount, UserAccount } from '../schemas/UserAccount.schema';
import { IntegrationType, LINKED_SERVICES, LinkedServiceData, getWcaRedirectUri, getWcaLoginRedirectUri } from '../../shared/integration';
import { Integration } from '../schemas/Integration.schema';
import { updateUserProfile } from '../models/profile';
import { getUserById } from '../models/user_account';
import { claimWcaProGift } from '../services/wca_pro_gift';

// WCA /me response shape — single source of truth for sync across all OAuth paths
// Each path should use this instead of its own field-by-field updateIntegration calls.
// Idempotent: empty update object is no-op, existing wca_id is NEVER downcast to nullable.
// Parameter `any` — structural alignment between Prisma model and GraphQL Integration type is incomplete;
// this function only uses integration.id (via updateIntegration).
export async function syncWcaProfileToIntegration(
	integration: any,
	wcaData: any,
): Promise<any> {
	if (!wcaData) return integration;

	const update: any = {};

	if (wcaData.id) {
		update.wca_user_id = String(wcaData.id);
	}
	if (wcaData.wca_id) {
		update.wca_id = wcaData.wca_id;
	}
	if (wcaData.name) {
		update.wca_name = wcaData.name;
	}
	const avatarUrl = wcaData.avatar?.thumb_url || wcaData.avatar?.url || null;
	if (avatarUrl) {
		update.wca_avatar_url = avatarUrl;
	}
	if (wcaData.country_iso2) {
		update.wca_country_iso2 = wcaData.country_iso2;
	}

	if (Object.keys(update).length === 0) return integration;

	// Meaningful sync detected → clear revoked_at marker (user reconnected to WCA)
	// Idempotent: if already null, no-op (DB last-write-wins, no issue)
	update.revoked_at = null;
	// last_synced_at is set after every successful sync (schema must include this field)
	update.last_synced_at = new Date();

	const synced = await updateIntegration(integration, update);
	// Every WCA sign-in, sign-up and link passes here, so this is where a registered
	// competitor's Pro gift lands right away.
	await claimWcaProGift(synced.user_id, {wcaId: synced.wca_id, wcaUserId: synced.wca_user_id});
	return synced;
}


export async function linkOAuthAccount(intType: IntegrationType, user: InternalUserAccount, code: string) {
	// ZKT owns its own exchange: the federation compares redirect_uri byte for
	// byte and the linking callback differs from the login one, which the generic
	// `${BASE_URI}/oauth/${type}` path below cannot express.
	if (intType === 'zkt') {
		return linkZktAccountForUser(user, code);
	}

	const int = await getIntegration(user, intType);
	const service = LINKED_SERVICES[intType];

	const { accessToken, refreshToken, expiresIn, createdAt } = await getOAuthPostRequest(
		service,
		service.tokenEndpoint,
		{
			grant_type: 'authorization_code',
			code,
		}
	);

	if (int) {
		await updateIntegration(int, {
			auth_token: accessToken,
			refresh_token: refreshToken,
			auth_expires_at: createdAt + expiresIn * 1000,
		});

		if (intType === 'wca') {
			try {
				const res = await axios.get(service.meEndpoint, {
					headers: { Authorization: 'Bearer ' + accessToken },
				});
				const wcaData = res?.data?.me || res?.data;
				await syncWcaProfileToIntegration(int, wcaData);
			} catch (error) {
				console.warn('Failed to fetch WCA ID on re-link:', error.message);
			}
		}

		// Return updated integration (including wca_id)
		const updated = await getIntegration(user, intType);
		return updated || int;
	}

	// For WCA: fetch user info, then create integration
	if (intType === 'wca') {
		const res = await axios.get(service.meEndpoint, {
			headers: {Authorization: 'Bearer ' + accessToken},
		});
		const wcaData = res?.data?.me || res?.data;
		const wcaId = wcaData?.wca_id || null;
		const wcaUserId = wcaData?.id ? String(wcaData.id) : null;

		// Check for existing account linked — wca_user_id (always present, including newcomers) and wca_id (for competitors)
		let conflict: Integration | null = null;
		if (wcaUserId) {
			const byUser = await getIntegrationByWcaUserId(wcaUserId);
			if (byUser && byUser.user_id !== user.id) conflict = byUser;
		}
		if (!conflict && wcaId) {
			const byId = await getIntegrationByWcaId(wcaId);
			if (byId && byId.user_id !== user.id) conflict = byId;
		}
		if (conflict) {
			const owner = await getUserById(conflict.user_id);
			throw new Error(JSON.stringify({
				code: 'WCA_ACCOUNT_ALREADY_LINKED',
				ownerUsername: owner?.username ?? null,
			}));
		}

		let integration = await createIntegration(user, intType, accessToken, refreshToken, createdAt + expiresIn * 1000);
		integration = await syncWcaProfileToIntegration(integration, wcaData);
		return integration;
	}

	return await createIntegration(user, intType, accessToken, refreshToken, createdAt + expiresIn * 1000);
}

/**
 * Attach a Zeka Kupu Turkiye account to the signed-in Zkt-Timer user.
 *
 * Refuses when the federation identity already belongs to somebody else rather
 * than moving the link: two Zkt-Timer accounts claiming one ZKT ID would make
 * the competition surfaces show one member another member's results. The error
 * is the same JSON envelope the WCA path uses, so the callback screen can show
 * the same conflict UI.
 */
async function linkZktAccountForUser(user: InternalUserAccount, code: string) {
	const tokens = await exchangeZktLinkCode(code);
	const profile = await fetchZktProfile(tokens.accessToken);
	if (!profile.sub) {
		await revokeZktGrant(tokens.accessToken);
		throw new Error('ZKT hesabindan kimlik bilgisi alinamadi.');
	}

	let conflict = await getIntegrationByZktUserId(profile.sub);
	if (conflict && conflict.user_id === user.id) conflict = null;
	if (!conflict && profile.zktId) {
		const byZktId = await getIntegrationByZktId(profile.zktId);
		if (byZktId && byZktId.user_id !== user.id) conflict = byZktId;
	}
	if (conflict) {
		// The ZKT account belongs to somebody else here, so this link is refused and
		// the grant we just obtained has no owner on our side. Give it back rather
		// than leaving the federation showing an app that is not connected.
		await revokeZktGrant(tokens.accessToken);
		const owner = await getUserById(conflict.user_id);
		throw new Error(
			JSON.stringify({
				code: 'ZKT_ACCOUNT_ALREADY_LINKED',
				ownerUsername: owner?.username ?? null,
			})
		);
	}

	let integration = await getIntegration(user, 'zkt');
	if (!integration) {
		integration = await createIntegration(
			user,
			'zkt',
			tokens.accessToken,
			tokens.refreshToken ?? '',
			tokens.expiresAt
		);
	} else {
		integration = await updateIntegration(integration, {
			auth_token: tokens.accessToken,
			refresh_token: tokens.refreshToken ?? integration.refresh_token,
			auth_expires_at: tokens.expiresAt,
		});
	}
	return syncZktProfileToIntegration(integration, profile);
}

export async function getOAuthPostRequest(
	service: LinkedServiceData,
	serviceEndpoint: string,
	additionalData: { [key: string]: string } = {},
	overrideRedirectUri?: string
) {
	const intType = service.id;

	// Special handling for WCA
	if (intType === 'wca') {
		const clientId = process.env.WCA_CLIENT_ID || '';
		const clientSecret = process.env.WCA_CLIENT_SECRET || '';
		const redirectUri = overrideRedirectUri || getWcaRedirectUri();

		// Debug logging (secrets redacted — only existence check)
		console.log('WCA OAuth request details:', {
			clientId: clientId ? 'PRESENT' : 'MISSING',
			clientSecret: clientSecret ? 'PRESENT' : 'MISSING',
			redirectUri,
			endpoint: serviceEndpoint,
			additionalDataKeys: Object.keys(additionalData),
		});

		const body = new URLSearchParams();
		body.append('client_id', clientId);
		body.append('client_secret', clientSecret);
		body.append('redirect_uri', redirectUri);

		// Add additional data (grant_type, code, etc.)
		for (const [key, value] of Object.entries(additionalData)) {
			body.append(key, value);
		}

		try {
			const res = await axios.post(serviceEndpoint, body, {
				headers: {
					'Content-Type': 'application/x-www-form-urlencoded',
				},
			});

			console.log('WCA token exchange successful');
			return {
				accessToken: res.data.access_token,
				refreshToken: res.data.refresh_token,
				expiresIn: res.data.expires_in,
				createdAt: new Date().getTime(),
			};
		} catch (error) {
			// Log and re-throw error (request body contains secrets, not logged)
			if (error.response) {
				console.error('WCA token exchange failed:', error.response.status, error.response.data);
				throw oauthHttpError(error, 'WCA token exchange failed');
			}
			throw error;
		}
	}

	// Original logic for other services (Discord etc.)
	const secretEnvKey = `${intType.toUpperCase()}_SECRET`;
	const params = new URLSearchParams();
	params.append('client_id', service.clientId);
	params.append('client_secret', process.env[secretEnvKey]);
	params.append('redirect_uri', `${process.env.BASE_URI}/oauth/${intType}`);

	for (const [key, value] of Object.entries(additionalData)) {
		params.append(key, value);
	}

	try {
		const res = await axios.post(serviceEndpoint, params, {
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
			},
		});

		return {
			accessToken: res.data.access_token,
			refreshToken: res.data.refresh_token,
			expiresIn: res.data.expires_in,
			createdAt: new Date().getTime(),
		};
	} catch (error) {
		// Log and re-throw error with response body for debugging
		if (error.response) {
			console.error('OAuth token exchange failed:', error.response.status, error.response.data);
			throw oauthHttpError(error, 'OAuth token exchange failed');
		}
		throw error;
	}
}

/**
 * A plain Error for a provider's HTTP error answer, carrying the status and the
 * RFC 6749 error code as properties so a caller can tell a dead grant
 * (`invalid_grant`) from a misconfigured client or a provider outage. The axios
 * error itself is not passed on: its `config` holds the request body, which
 * carries the client secret.
 */
function oauthHttpError(axiosError: any, fallback: string): Error {
	const data = axiosError?.response?.data;
	const err: any = new Error(data?.error_description || data?.error || fallback);
	err.status = axiosError?.response?.status;
	err.oauthError = typeof data?.error === 'string' ? data.error : undefined;
	return err;
}

export async function exchangeWcaLoginCode(code: string) {
	const service = LINKED_SERVICES['wca'];
	const redirectUri = getWcaLoginRedirectUri();

	const { accessToken, refreshToken, expiresIn, createdAt } = await getOAuthPostRequest(
		service,
		service.tokenEndpoint,
		{ grant_type: 'authorization_code', code },
		redirectUri
	);

	let wcaData: any;
	try {
		const res = await axios.get(service.meEndpoint, {
			headers: { Authorization: 'Bearer ' + accessToken },
		});
		wcaData = res?.data?.me || res?.data;
	} catch (error) {
		console.error('Failed to fetch WCA user data:', error?.message);
		throw new Error('WCA user information could not be retrieved');
	}

	if (!wcaData) {
		throw new Error('WCA user information could not be retrieved');
	}

	return {
		email: wcaData.email,
		name: wcaData.name || '',
		wcaId: wcaData.wca_id || null,
		wcaUserId: wcaData.id ? String(wcaData.id) : null,
		wcaAvatarUrl: (wcaData.avatar?.thumb_url || wcaData.avatar?.url || null) as string | null,
		countryIso2: wcaData.country_iso2 || null,
		gender: wcaData.gender,
		accessToken,
		refreshToken,
		expiresAt: createdAt + expiresIn * 1000,
		rawWcaData: wcaData,
	};
}

/**
 * The refresh token itself is dead (revoked, expired, user deleted): RFC 6749 `invalid_grant`.
 * Only that code marks a link revoked. A bare 400/401 is not enough: a wrong client secret
 * (`invalid_client`) answers the same way for every user, and treating it as dead would cut
 * everybody's link. The previous status check never fired at all, because
 * getOAuthPostRequest hands back a plain error (oauthHttpError) with no `response`.
 */
function isDeadGrant(err: any): boolean {
	return err?.oauthError === 'invalid_grant';
}

export async function getAuthToken(intType: IntegrationType, user: UserAccount) {
	const integration = await getIntegration(user, intType);

	if (!integration) {
		throw new Error('Integration not found');
	}

	let authToken: string = integration.auth_token;
	const expiresAt = new Date(Number(integration.auth_expires_at));
	const now = new Date();

	if (expiresAt < now) {
		try {
			authToken = await getNewAuthToken(integration);
		} catch (e: any) {
			// Refresh hit permanent error — mark integration as revoked, re-throw error
			if (isDeadGrant(e)) {
				try {
					await updateIntegration(integration, {revoked_at: new Date()} as any);
				} catch (markErr: any) {
					console.warn('[oauth] Failed to mark integration revoked:', markErr?.message);
				}
			}
			throw e;
		}
	}

	return authToken;
}

// Exported for server/ops/oauth-tokens.ts, which rotates every WCA grant through
// this same refresh path after the token leak (see .feedback/reports).
export async function getNewAuthToken(integration: Integration) {
	const intType = integration.service_name;
	const service = LINKED_SERVICES[intType];

	try {
		const { accessToken, refreshToken, expiresIn, createdAt } = await getOAuthPostRequest(
			service,
			service.tokenEndpoint,
			{
				grant_type: 'refresh_token',
				refresh_token: integration.refresh_token,
			}
		);

		const int = await updateIntegration(integration, {
			auth_token: accessToken,
			auth_expires_at: createdAt + expiresIn * 1000,
			refresh_token: refreshToken,
		});

		return int.auth_token;
	} catch (e: any) {
		// Thrown as is: getAuthToken and server/ops read its `status` / `oauthError`.
		console.warn('Token refresh failed for', integration.service_name, 'status=', e?.status, ':', e?.message);
		throw e;
	}
}

export async function getIntegrationGetMe(intType: IntegrationType, user: UserAccount) {
	const authToken = await getAuthToken(intType, user);
	const service = LINKED_SERVICES[intType];

	let res;
	try {
		res = await axios.get(service.meEndpoint, {
			headers: {
				Authorization: 'Bearer ' + authToken,
			},
		});
	} catch (e: any) {
		const status = e?.response?.status;
		// 401: token revoked/invalid (sentinel behavior)
		// 404: WCA account deleted
		if (status === 401 || status === 404) {
			const integration = await getIntegration(user, intType);
			if (integration) {
				try {
					await updateIntegration(integration, {revoked_at: new Date()} as any);
				} catch (markErr: any) {
					console.warn('[oauth] Failed to mark integration revoked on /me:', markErr?.message);
				}
			}
		}
		throw e;
	}

	const me = res?.data?.me;

	if (me) {
		return me;
	} else if (!me && res?.data) {
		return res.data;
	} else {
		throw new Error('Invalid request');
	}
}

export async function revokeIntegration(intType: IntegrationType, user: UserAccount) {
	const service = LINKED_SERVICES[intType];
	const auth = await getAuthToken(intType, user);

	await getOAuthPostRequest(service, service.revokeEndpoint, {
		token: auth,
	});


}
