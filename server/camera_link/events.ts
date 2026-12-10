/**
 * Kamera Timer phone pairing: the signaling relay between the desktop timer and a phone that
 * streams its camera to it. The server only introduces the two; the picture goes straight from
 * the phone to the desktop over WebRTC on the same Wi-Fi (no STUN, no TURN, nothing through
 * here). The desktop decides the time; the phone only films.
 *
 *   desktop  camlink:create  -> ack { token }           one live token per desktop socket, 10 min
 *   phone    camlink:join    { token } -> ack { ok }     single use, no login on the phone
 *   server   camlink:joined  -> desktop                  the phone is there: send the offer
 *   either   camlink:signal  { kind: offer|answer, sdp } relayed to the paired socket only
 *
 * The token is 128 random bits in the QR's #fragment (never in a URL the server logs). Pairs live
 * in Redis so the Socket.IO Redis adapter can relay across instances.
 */

import { Socket } from 'socket.io';
import { randomBytes } from 'crypto';
import { getSocketIO } from '../services/socket';
import { getUserFromClient } from '../services/socket_util';
import { createRedisKey, deleteKeyInRedis, getRedisPubClient, getValueFromRedis, RedisNamespace, setKeyInRedis } from '../services/redis';

export const CAMERA_LINK_TTL_S = 600;
const MAX_SDP = 20000;
const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;

const tokenKey = (token: string) => createRedisKey(RedisNamespace.CAMERA_LINK_TOKEN, token);
const peerKey = (socketId: string) => createRedisKey(RedisNamespace.CAMERA_LINK_PEER, socketId);

type Ack = (answer: Record<string, unknown>) => void;

function reply(ack: unknown, answer: Record<string, unknown>): void {
	if (typeof ack === 'function') (ack as Ack)(answer);
}

export function validSignal(data: any): data is { kind: 'offer' | 'answer'; sdp: string } {
	return (
		!!data &&
		typeof data === 'object' &&
		(data.kind === 'offer' || data.kind === 'answer') &&
		typeof data.sdp === 'string' &&
		data.sdp.length > 0 &&
		data.sdp.length <= MAX_SDP
	);
}

/** Reads and deletes in one step: a token opens one phone, never two. */
async function takeToken(token: string): Promise<string | null> {
	const { key } = tokenKey(token);
	const res = await getRedisPubClient().multi().get(key).del(key).exec();
	const value = res && res[0] ? res[0][1] : null;
	return typeof value === 'string' && value ? value : null;
}

export function listenForCameraLinkEvents(client: Socket): void {
	client.on('camlink:create', async (ack?: unknown) => {
		try {
			const user = await getUserFromClient(client);
			// Same rule as the brain endpoint (server/api/camera_timer.ts, client/lib/camera-timer-access.ts).
			if (!user?.admin) {
				reply(ack, { error: 'forbidden' });
				return;
			}
			const previous = client.data.camlinkToken;
			if (previous) await deleteKeyInRedis(tokenKey(previous));
			const token = randomBytes(16).toString('base64url');
			client.data.camlinkToken = token;
			await setKeyInRedis(tokenKey(token), client.id, CAMERA_LINK_TTL_S);
			reply(ack, { token, ttl: CAMERA_LINK_TTL_S });
		} catch (e) {
			reply(ack, { error: 'failed' });
		}
	});

	client.on('camlink:join', async (payload: any, ack?: unknown) => {
		try {
			const token = payload && typeof payload.token === 'string' ? payload.token : '';
			if (!TOKEN_RE.test(token)) {
				reply(ack, { error: 'expired' });
				return;
			}
			const desktopId = await takeToken(token);
			if (!desktopId) {
				reply(ack, { error: 'expired' });
				return;
			}
			await setKeyInRedis(peerKey(client.id), desktopId, CAMERA_LINK_TTL_S);
			await setKeyInRedis(peerKey(desktopId), client.id, CAMERA_LINK_TTL_S);
			getSocketIO().to(desktopId).emit('camlink:joined');
			reply(ack, { ok: true });
		} catch (e) {
			reply(ack, { error: 'failed' });
		}
	});

	client.on('camlink:signal', async (data: any) => {
		if (!validSignal(data)) return;
		try {
			const peer = await getValueFromRedis(peerKey(client.id));
			if (!peer) return;
			getSocketIO().to(peer).emit('camlink:signal', { kind: data.kind, sdp: data.sdp });
		} catch (e) {
			// the other side times out and offers a new QR
		}
	});

	client.on('disconnect', () => {
		const token = client.data.camlinkToken;
		if (token) void deleteKeyInRedis(tokenKey(token)).catch(() => {});
		void deleteKeyInRedis(peerKey(client.id)).catch(() => {});
	});
}
