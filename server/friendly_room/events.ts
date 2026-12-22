import { Socket } from 'socket.io';
import { getSocketIO } from '../services/socket';
import { getDetailedClientInfo, joinRoom, leaveRoom } from '../services/socket_util';
import {
    FriendlyRoomClientEvent,
    FriendlyRoomServerEvent,
    FriendlyRoomSocketRoom,
    getFriendlyRoomSocketRoom,
    CreateFriendlyRoomInput,
    JoinFriendlyRoomInput,
    FriendlyRoomSolveData,
    EditFriendlyRoomSolveInput,
    FriendlyRoomConst,
    FriendlyRoomJoinSignal,
    FriendlyRoomData,
    FriendlyRoomGifBlocked,
    RespondJoinRequestInput,
    canManageRoom,
    getFriendlyRoomRole,
} from '../../shared/friendly_room';
import {
    createRoom,
    getAllActiveRooms,
    getRoomsForUser,
    addParticipant,
    removeParticipant,
    toggleParticipantReady,
    submitSolve,
    editRoomSolve,
    deleteRoomSolve,
    nextScramble,
    startRoom,
    getRoomForClient,
    resolveRoomKey,
    updateRoom,
    resetRoom,
    kickParticipant,
    banParticipant,
    isUserBanned,
    unbanParticipant,
    getBannedUsersForRoom,
    getSiteAdminIds,
    toggleSpectator,
    deleteRoom,
    setModerator,
    transferOwnership,
} from './room_manager';
import { roomAllowsGifs, sendChatMessage } from './chat';
import { checkGifSend } from '../services/gif_spam';
import {
    addJoinRequest,
    clearJoinApproval,
    grantJoinApproval,
    hasJoinApproval,
    listJoinRequests,
    removeJoinRequestsBySocket,
    takeJoinRequest,
    toPublicRequests,
} from './join_requests';
import { logger } from '../services/logger';
import {
    createRedisKey,
    deleteKeyInRedis,
    getValueFromRedis,
    RedisNamespace,
    setKeyInRedis,
} from '../services/redis';
import { checkRateLimit } from '../services/rate_limit';
import { isClientInRoom } from '../services/socket_util';
import { deleteClimate, listenForClimateEvents, onRoundClosed, refreshClimate } from './climate';

// Helper to get untyped socket.io server for friendly room events
const io = (): any => getSocketIO();

// Per-user socket rate limit for friendly-room events. Returns true if allowed.
// Keys by authenticated userId when known (explicit override or cached on the socket),
// falling back to the socket id for unauthenticated reads (e.g. lobby fetch).
async function socketRateLimit(
    client: Socket,
    action: string,
    max: number,
    windowSeconds: number,
    explicitUserId?: string
): Promise<boolean> {
    const id = explicitUserId || (client as any).userId || client.id;
    const { allowed } = await checkRateLimit(`friendly_room:${action}:${id}`, max, windowSeconds);
    return allowed;
}

// Grace period entries: userID -> { timer, activeSocketIds }
// activeSocketIds: user's open tabs/connections. Grace period starts when empty.
type DisconnectEntry = {
    timer: NodeJS.Timeout | null;
    activeSocketIds: Set<string>;
};
const disconnectTimers = new Map<string, DisconnectEntry>();

// Grace period: time elapsed from when user disconnects/goes away until
// automatically removed from room. Read from shared FriendlyRoomConst — client side
// (FriendlyRoom.tsx kick redirect control) uses the same value.
const GRACE_PERIOD_MS = FriendlyRoomConst.PLAYER_DISCONNECT_GRACE_MS;

// Single active session: userID -> { roomId, socketId }
// Stored in Redis — multi-instance (cluster/k8s) safe.
// Guarantees that the same user plays from one room, one socket at a time.
// When a new device joins the same room, the old socket is dropped with "takeover".
// Attempt to join a different room is rejected (ALREADY_IN_OTHER_ROOM), except for site
// admins, who can sit in several rooms. Their session records the latest one.
type ActiveSession = { roomId: string; socketId: string };

// 4-hour security TTL — auto-cleaned if leaked.
const SESSION_TTL_SECONDS = 4 * 60 * 60;

async function getActiveSession(userId: string): Promise<ActiveSession | null> {
    const key = createRedisKey(RedisNamespace.FRIENDLY_ROOM_SESSION, userId);
    const value = await getValueFromRedis(key);
    if (!value) return null;
    try {
        return JSON.parse(value) as ActiveSession;
    } catch {
        return null;
    }
}

async function setActiveSession(userId: string, roomId: string, socketId: string): Promise<void> {
    const key = createRedisKey(RedisNamespace.FRIENDLY_ROOM_SESSION, userId);
    await setKeyInRedis(key, JSON.stringify({ roomId, socketId }), SESSION_TTL_SECONDS);
}

// Only clears if the expected socket is the active session owner.
// Needed to prevent deleting the new session if the old socket sends LEAVE_ROOM after takeover.
async function clearActiveSession(userId: string, expectedSocketId?: string): Promise<void> {
    if (expectedSocketId) {
        const current = await getActiveSession(userId);
        if (!current || current.socketId !== expectedSocketId) return;
    }
    const key = createRedisKey(RedisNamespace.FRIENDLY_ROOM_SESSION, userId);
    await deleteKeyInRedis(key);
}

// -- Full-room join requests (storage in join_requests.ts) --

function isRoomManager(room: FriendlyRoomData, userId: string): boolean {
    const participant = room.participants.find((p) => p.user_id === userId);
    return canManageRoom(getFriendlyRoomRole(room.created_by.id, userId, participant?.is_moderator));
}

/**
 * Send the pending list to the room's owner and moderators, and only to them.
 *
 * Addressed through each manager's active-session socket rather than to the whole socket
 * room: the rest of the room has no say in who gets in, and no reason to see who asked.
 */
async function emitJoinRequestsToManagers(roomId: string): Promise<void> {
    const room = await getRoomForClient(roomId);
    if (!room) return;
    const requests = toPublicRequests(await listJoinRequests(roomId));

    const siteAdminIds = await getSiteAdminIds(room.participants.map((p) => p.user_id));

    for (const participant of room.participants) {
        if (!isRoomManager(room, participant.user_id) && !siteAdminIds.has(participant.user_id)) continue;
        const session = await getActiveSession(participant.user_id);
        if (session && session.roomId === roomId) {
            io().to(session.socketId).emit(FriendlyRoomServerEvent.JOIN_REQUESTS, { room_id: roomId, requests });
        }
    }
}

/** The room is at capacity: ask its managers instead of turning the user away. */
async function requestToJoin(client: Socket, roomId: string, user: { id: string; username: string }): Promise<void> {
    await addJoinRequest(roomId, {
        user_id: user.id,
        username: user.username,
        requested_at: Date.now(),
        socket_id: client.id,
    });
    // Remembered on the socket so a disconnect can withdraw the request.
    (client as any).pendingJoinRoomId = roomId;
    client.emit(FriendlyRoomServerEvent.JOIN_REQUEST_PENDING, { room_id: roomId });
    await emitJoinRequestsToManagers(roomId);
}

// A site admin can be a participant of several rooms, but one socket follows only the room
// on screen: the client's ROOM_DATA and chat handlers assume a single room per page.
function followOnlyRoom(client: Socket, socketRoom: string): void {
    for (const name of Array.from(client.rooms)) {
        if (name === socketRoom || name === FriendlyRoomSocketRoom.LOBBY) continue;
        if (name.startsWith(FriendlyRoomSocketRoom.ROOM_PREFIX)) leaveRoom(client, name);
    }
}

function getOrCreateEntry(userId: string): DisconnectEntry {
    let entry = disconnectTimers.get(userId);
    if (!entry) {
        entry = { timer: null, activeSocketIds: new Set() };
        disconnectTimers.set(userId, entry);
    }
    return entry;
}

// New socket active: cancel timer, add socket to set
function registerActiveSocket(userId: string, socketId: string): { hadTimer: boolean } {
    const entry = getOrCreateEntry(userId);
    entry.activeSocketIds.add(socketId);
    const hadTimer = entry.timer !== null;
    if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
    }
    return { hadTimer };
}

// Socket inactive (disconnect/away): remove from set, return false if other active sockets still exist
function unregisterActiveSocket(userId: string, socketId: string): boolean {
    const entry = disconnectTimers.get(userId);
    if (!entry) return true; // no record means "all sockets closed" behavior
    entry.activeSocketIds.delete(socketId);
    return entry.activeSocketIds.size === 0;
}

export function listenForFriendlyRoomEvents(client: Socket) {
    // Klima Kavgası: remote, reactions, climate reads.
    listenForClimateEvents(client);

    // Generic join/leave room for Lobby updates
    client.on('joinRoom', (roomName: string) => {
        if (roomName === FriendlyRoomSocketRoom.LOBBY) {
            joinRoom(client, roomName);
        }
    });

    client.on('leaveRoom', (roomName: string) => {
        if (roomName === FriendlyRoomSocketRoom.LOBBY) {
            leaveRoom(client, roomName);
        }
    });

    // Get all rooms
    client.on(FriendlyRoomClientEvent.GET_ROOMS, async () => {
        try {
            if (!(await socketRateLimit(client, 'get_rooms', 30, 60))) return;
            // Also join the lobby room for updates
            joinRoom(client, FriendlyRoomSocketRoom.LOBBY);

            const rooms = await getAllActiveRooms();
            client.emit(FriendlyRoomServerEvent.ROOMS_LIST, rooms);

            // Which room does this client have an active session in? For lobby badge
            try {
                const { user } = await getDetailedClientInfo(client);
                if (user) {
                    const session = await getActiveSession(user.id);
                    client.emit(FriendlyRoomServerEvent.MY_ACTIVE_ROOM, {
                        room_id: session?.roomId ?? null,
                    });
                }
            } catch (e) {
                // Anonymous user — pass silently
            }
        } catch (error) {
            logger.error('Error getting friendly rooms', { error });
            client.emit(FriendlyRoomServerEvent.ERROR, 'Could not fetch rooms');
        }
    });

    // Resolve a /rooms/<segment> URL (slug or raw id) to the room id. Every other socket
    // event keeps taking the id, so this is the only place slugs are understood.
    client.on(FriendlyRoomClientEvent.RESOLVE_ROOM_KEY, async (key: string) => {
        try {
            if (typeof key !== 'string' || !key) return;
            if (!(await socketRateLimit(client, 'resolve_key', 60, 60))) return;

            const resolved = await resolveRoomKey(key);
            client.emit(FriendlyRoomServerEvent.ROOM_KEY_RESOLVED, {
                key,
                room_id: resolved?.id ?? null,
                slug: resolved?.slug ?? null,
            });
        } catch (error) {
            logger.error('Error resolving room key', { error });
            client.emit(FriendlyRoomServerEvent.ROOM_KEY_RESOLVED, { key, room_id: null, slug: null });
        }
    });

    // Get single room
    client.on(FriendlyRoomClientEvent.GET_ROOM, async (roomId: string) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (!(await socketRateLimit(client, 'get_room', 60, 60))) return;

            const room = await getRoomForClient(roomId);
            if (!room) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Room not found');
                return;
            }

            // M1: a private room's content (scramble, participants, solves) must not be
            // readable by non-members. Non-members get the password prompt instead — the
            // client already maps 'Password required' to the join password modal.
            if (room.is_private) {
                const { user } = await getDetailedClientInfo(client);
                const isMember = !!user && room.participants.some((p) => p.user_id === user.id);
                const isSiteAdmin = user?.admin === true;
                if (!isMember && !isSiteAdmin) {
                    client.emit(FriendlyRoomServerEvent.ERROR, 'Password required');
                    return;
                }
            }

            client.emit(FriendlyRoomServerEvent.ROOM_DATA, room);
        } catch (error) {
            logger.error('Error getting friendly room', { error, roomId });
            client.emit(FriendlyRoomServerEvent.ERROR, 'Could not fetch room');
        }
    });

    // Create room
    client.on(FriendlyRoomClientEvent.CREATE_ROOM, async (input: CreateFriendlyRoomInput) => {
        try {
            const { user } = await getDetailedClientInfo(client);
            if (!user) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Must be logged in to create a room');
                return;
            }

            if (!(await socketRateLimit(client, 'create', 5, 60, user.id))) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Çok sık oda oluşturuyorsunuz. Lütfen biraz bekleyin.');
                return;
            }

            // Single active session control: if user is in another room, creation is rejected.
            const existingSession = await getActiveSession(user.id);
            if (existingSession) {
                const existingRoom = user.admin === true ? null : await getRoomForClient(existingSession.roomId);
                if (existingRoom) {
                    logger.info('Friendly room create blocked: user already in another room', {
                        userId: user.id,
                        username: user.username,
                        currentRoomId: existingRoom.id,
                    });
                    client.emit(FriendlyRoomServerEvent.ALREADY_IN_OTHER_ROOM, {
                        current_room_id: existingRoom.id,
                        current_room_slug: existingRoom.slug,
                        current_room_name: existingRoom.name,
                    });
                    return;
                }
                // Stale entry (no active room) or a site admin: clean up and continue
                await clearActiveSession(user.id);
            }

            // Multi-tab safe: register socket as active, cancel grace timer if present
            registerActiveSocket(user.id, client.id);

            // Cache user ID for disconnect handling
            (client as any).userId = user.id;

            const room = await createRoom(input, user);
            const socketRoom = getFriendlyRoomSocketRoom(room.id);

            // Join the socket room
            if (user.admin === true) followOnlyRoom(client, socketRoom);
            joinRoom(client, socketRoom);

            // Record active session
            await setActiveSession(user.id, room.id, client.id);

            // Notify creator
            client.emit(FriendlyRoomServerEvent.ROOM_CREATED, room);

            // Notify lobby
            const updatedRooms = await getAllActiveRooms();
            io().to(FriendlyRoomSocketRoom.LOBBY).emit(FriendlyRoomServerEvent.ROOMS_LIST, updatedRooms);
        } catch (error) {
            logger.error('Error creating friendly room', { error });
            client.emit(FriendlyRoomServerEvent.ERROR, 'Could not create room');
        }
    });

    // Join room
    client.on(FriendlyRoomClientEvent.JOIN_ROOM, async (input: JoinFriendlyRoomInput) => {
        try {
            const { user } = await getDetailedClientInfo(client);
            if (!user) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Must be logged in to join a room');
                return;
            }

            // Caps repeated join attempts — also throttles private-room password brute-force
            // (each attempt runs a bcrypt.compare in addParticipant).
            if (!(await socketRateLimit(client, 'join', 15, 60, user.id))) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Çok fazla katılma denemesi. Lütfen biraz bekleyin.');
                return;
            }

            // Multi-tab safe: register socket as active, cancel grace timer if present
            registerActiveSocket(user.id, client.id);

            // Cache user ID for disconnect handling
            (client as any).userId = user.id;

            // Check if user is banned from this room
            const banned = user.admin !== true && (await isUserBanned(input.room_id, user.id));
            if (banned) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Bu odadan yasaklandınız');
                return;
            }

            // Single active session control
            const existingSession = await getActiveSession(user.id);
            let didTakeover = false;
            if (existingSession) {
                if (existingSession.roomId !== input.room_id) {
                    // Open session in different room: block, unless a site admin
                    const existingRoom = user.admin === true ? null : await getRoomForClient(existingSession.roomId);
                    if (existingRoom) {
                        logger.info('Friendly room join blocked: user already in another room', {
                            userId: user.id,
                            username: user.username,
                            attemptedRoomId: input.room_id,
                            currentRoomId: existingRoom.id,
                        });
                        client.emit(FriendlyRoomServerEvent.ALREADY_IN_OTHER_ROOM, {
                            current_room_id: existingRoom.id,
                            current_room_slug: existingRoom.slug,
                            current_room_name: existingRoom.name,
                        });
                        return;
                    }
                    // Stale entry or a site admin: clean up and proceed with normal flow
                    await clearActiveSession(user.id);
                } else if (existingSession.socketId !== client.id) {
                    // Same room, different device/tab: takeover
                    const oldSocketId = existingSession.socketId;
                    const targetRoom = await getRoomForClient(input.room_id);
                    const roomName = targetRoom?.name ?? '';

                    logger.info('Friendly room session takeover', {
                        userId: user.id,
                        username: user.username,
                        roomId: input.room_id,
                        oldSocketId,
                        newSocketId: client.id,
                    });

                    // Notify old socket of takeover (silently fails if not alive)
                    io().to(oldSocketId).emit(FriendlyRoomServerEvent.SESSION_TAKEOVER, {
                        room_id: input.room_id,
                        room_name: roomName,
                    });

                    // Drop old socket from room (no longer receive events)
                    try {
                        const socketRoom = getFriendlyRoomSocketRoom(input.room_id);
                        io().in(oldSocketId).socketsLeave(socketRoom);
                    } catch (e) {
                        // Old socket may already be gone, no problem
                    }

                    didTakeover = true;
                }
            }

            // A manager accepted this user's request to join the full room: let them past the
            // room's own capacity. Checked, not consumed, until the join has gone through.
            const approved = await hasJoinApproval(input.room_id, user.id);

            let result: Awaited<ReturnType<typeof addParticipant>>;
            try {
                result = await addParticipant(input.room_id, user, input.password, { approved, siteAdmin: user.admin === true });
            } catch (joinError) {
                if ((joinError as Error).message === FriendlyRoomJoinSignal.REQUEST_REQUIRED) {
                    await requestToJoin(client, input.room_id, user);
                    return;
                }
                throw joinError;
            }
            if (!result.room) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Could not join room');
                return;
            }

            if (approved) await clearJoinApproval(input.room_id, user.id);
            // In the room now, however they got here (approved, or a seat opened up while
            // they waited): a request left behind would keep asking the owner about them.
            if (result.isNew && (await takeJoinRequest(result.room.id, user.id))) {
                await emitJoinRequestsToManagers(result.room.id);
            }
            (client as any).pendingJoinRoomId = undefined;

            const socketRoom = getFriendlyRoomSocketRoom(result.room.id);

            // Join the socket room
            if (user.admin === true) followOnlyRoom(client, socketRoom);
            joinRoom(client, socketRoom);

            // Mark active session with new socket (map overwrites after takeover)
            await setActiveSession(user.id, result.room.id, client.id);

            // If takeover occurred, brief info note to room occupants (device change)
            if (didTakeover) {
                io().to(socketRoom).emit(FriendlyRoomServerEvent.NOTIFICATION, {
                    type: 'INFO',
                    message: `${user.username} cihaz değiştirdi`,
                    log: 'device_changed',
                    vars: { username: user.username },
                });
            }

            // Send room data to joining user
            client.emit(FriendlyRoomServerEvent.ROOM_DATA, result.room);

            // Climate for everyone: the joiner gets the state, the room an updated Pro list.
            void refreshClimate(result.room.id);

            // An owner, moderator or site admin arriving (or coming back) sees who is already waiting.
            if (isRoomManager(result.room, user.id) || user.admin === true) {
                const requests = toPublicRequests(await listJoinRequests(result.room.id));
                client.emit(FriendlyRoomServerEvent.JOIN_REQUESTS, { room_id: result.room.id, requests });
            }

            // Sticky Admin: Notify everyone if admin changed
            if (result.newAdminId) {
                io().to(socketRoom).emit(FriendlyRoomServerEvent.ADMIN_CHANGED, {
                    room_id: result.room.id,
                    new_admin_id: result.newAdminId,
                });
            }

            // Only notify other participants if this is a new participant
            if (result.isNew) {
                const participant = result.room.participants.find((p) => p.user_id === user.id);
                // Emit to others in the room (not the joining user)
                client.to(socketRoom).emit(FriendlyRoomServerEvent.PLAYER_JOINED, {
                    room_id: result.room.id,
                    participant,
                });

                // NOTIFICATION: User Joined
                io().to(socketRoom).emit(FriendlyRoomServerEvent.NOTIFICATION, {
                    type: 'JOIN',
                    message: `${user.username} katıldı`,
                    log: 'joined',
                    vars: { username: user.username },
                });

                // Update lobby
                const updatedRooms = await getAllActiveRooms();
                io().to(FriendlyRoomSocketRoom.LOBBY).emit(FriendlyRoomServerEvent.ROOMS_LIST, updatedRooms);
            } else {
                // User is reconnecting (rejoining) - Clear DISCONNECTED status
                const socketRoom = getFriendlyRoomSocketRoom(result.room.id);
                io().to(socketRoom).emit(FriendlyRoomServerEvent.USER_STATUS, {
                    room_id: result.room.id,
                    user_id: user.id,
                    status: 'IDLE',
                });
            }
        } catch (error) {
            logger.error('Error joining friendly room', { error });
            client.emit(FriendlyRoomServerEvent.ERROR, (error as Error).message || 'Could not join room');
        }
    });

    // Leave room
    client.on(FriendlyRoomClientEvent.LEAVE_ROOM, async (roomId: string) => {
        try {
            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            const result = await removeParticipant(roomId, user.id);
            const socketRoom = getFriendlyRoomSocketRoom(roomId);

            // Leave the socket room
            leaveRoom(client, socketRoom);

            // Only clean up active session if this socket is the active owner.
            // If old socket comes after takeover, we won't delete the new session.
            await clearActiveSession(user.id, client.id);

            if (result.deleted) {
                // Room was deleted (no more participants)
                io().to(socketRoom).emit(FriendlyRoomServerEvent.ROOM_DELETED, roomId);
                void deleteClimate(roomId);
            } else if (result.room) {
                // A leaving remote holder hands it on (or the AC goes off).
                void refreshClimate(roomId);

                // Notify remaining participants
                io().to(socketRoom).emit(FriendlyRoomServerEvent.PLAYER_LEFT, {
                    room_id: roomId,
                    user_id: user.id,
                });

                // NOTIFICATION: User Left
                io().to(socketRoom).emit(FriendlyRoomServerEvent.NOTIFICATION, {
                    type: 'LEAVE',
                    message: `${user.username} ayrıldı`,
                    log: 'left',
                    vars: { username: user.username },
                });

                // If admin changed, notify everyone
                if (result.newAdminId) {
                    io().to(socketRoom).emit(FriendlyRoomServerEvent.ADMIN_CHANGED, {
                        room_id: roomId,
                        new_admin_id: result.newAdminId,
                    });
                }
            }

            // Update lobby
            const updatedRooms = await getAllActiveRooms();
            io().to(FriendlyRoomSocketRoom.LOBBY).emit(FriendlyRoomServerEvent.ROOMS_LIST, updatedRooms);

            // Check if remaining participants have finished the round
            if (result.room) {
                await checkAllSolvedAndNextScramble(roomId, io());
            }
        } catch (error) {
            logger.error('Error leaving friendly room', { error });
        }
    });

    // Toggle ready
    client.on(FriendlyRoomClientEvent.TOGGLE_READY, async (roomId: string) => {
        try {
            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            const result = await toggleParticipantReady(roomId, user.id);
            if (result) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);
                io().to(socketRoom).emit(FriendlyRoomServerEvent.PLAYER_READY_CHANGED, {
                    room_id: roomId,
                    user_id: user.id,
                    is_ready: result.is_ready,
                });
            }
        } catch (error) {
            logger.error('Error toggling ready state', { error });
        }
    });

    // Submit solve
    client.on(FriendlyRoomClientEvent.SUBMIT_SOLVE, async (roomId: string, solveData: FriendlyRoomSolveData) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (!solveData || typeof solveData !== 'object') return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            if (!(await socketRateLimit(client, 'solve', 30, 60, user.id))) return;

            const solve = await submitSolve(roomId, user.id, solveData);
            if (solve) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);
                io().to(socketRoom).emit(FriendlyRoomServerEvent.SOLVE_SUBMITTED, {
                    room_id: roomId,
                    user_id: user.id,
                    solve,
                });

                // Check if all competing (non-spectator) participants have solved this scramble
                await checkAllSolvedAndNextScramble(roomId, io());
            }
        } catch (error) {
            logger.error('Error submitting solve', { error });
        }
    });

    // Correct your own most recent solve (time and/or penalties). Deliberately does NOT
    // call checkAllSolvedAndNextScramble: an edit is not a new completion.
    client.on(FriendlyRoomClientEvent.EDIT_SOLVE, async (roomId: string, input: EditFriendlyRoomSolveInput) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (!input || typeof input !== 'object') return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            if (!(await socketRateLimit(client, 'edit_solve', 20, 60, user.id))) return;

            const solve = await editRoomSolve(roomId, user.id, input);
            if (solve) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);
                io().to(socketRoom).emit(FriendlyRoomServerEvent.SOLVE_UPDATED, {
                    room_id: roomId,
                    user_id: user.id,
                    solve,
                });
            }
        } catch (error) {
            logger.error('Error editing room solve', { error });
        }
    });

    // Delete your own most recent solve. The round index is not rolled back.
    client.on(FriendlyRoomClientEvent.DELETE_SOLVE, async (roomId: string, solveId: string) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (typeof solveId !== 'string' || !solveId) return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            if (!(await socketRateLimit(client, 'edit_solve', 20, 60, user.id))) return;

            const deleted = await deleteRoomSolve(roomId, user.id, solveId);
            if (deleted) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);
                io().to(socketRoom).emit(FriendlyRoomServerEvent.SOLVE_DELETED, {
                    room_id: roomId,
                    user_id: user.id,
                    solve_id: deleted.solve_id,
                    scramble_index: deleted.scramble_index,
                });
            }
        } catch (error) {
            logger.error('Error deleting room solve', { error });
        }
    });

    // Send chat message
    client.on(FriendlyRoomClientEvent.SEND_CHAT, async (roomId: string, message: string) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (typeof message !== 'string') return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            if (!(await socketRateLimit(client, 'chat', 20, 10, user.id))) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Çok hızlı mesaj gönderiyorsunuz.');
                return;
            }

            const chatMessage = await sendChatMessage(roomId, user, message);
            if (chatMessage) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);
                io().to(socketRoom).emit(FriendlyRoomServerEvent.CHAT_MESSAGE, chatMessage);
            }
        } catch (error) {
            logger.error('Error sending chat message', { error });
        }
    });

    // Send a GIF. Same room check and the same rate bucket as text, so switching to
    // GIFs is not a way around the chat limit.
    client.on(FriendlyRoomClientEvent.SEND_CHAT_GIF, async (roomId: string, gif: unknown) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (!gif || typeof gif !== 'object') return;
            const { provider, id } = gif as { provider?: unknown; id?: unknown };
            if (typeof provider !== 'string' || typeof id !== 'string') return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            if (!(await socketRateLimit(client, 'chat', 20, 10, user.id))) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Çok hızlı mesaj gönderiyorsunuz.');
                return;
            }

            // The room's own switch first: a GIF refused because the room has them off
            // must not count toward the sender's cooldown.
            if (!(await roomAllowsGifs(roomId))) {
                const blocked: FriendlyRoomGifBlocked = { reason: 'disabled', retry_after: 0 };
                client.emit(FriendlyRoomServerEvent.GIF_BLOCKED, blocked);
                return;
            }

            const gate = await checkGifSend(user.id);
            if (!gate.allowed) {
                const blocked: FriendlyRoomGifBlocked = { reason: 'cooldown', retry_after: gate.retryAfter };
                client.emit(FriendlyRoomServerEvent.GIF_BLOCKED, blocked);
                return;
            }

            const chatMessage = await sendChatMessage(roomId, user, '', { provider, id });
            if (chatMessage) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);
                io().to(socketRoom).emit(FriendlyRoomServerEvent.CHAT_MESSAGE, chatMessage);
            }
        } catch (error) {
            logger.error('Error sending chat GIF', { error });
        }
    });

    // Next scramble (only room creator)
    client.on(FriendlyRoomClientEvent.NEXT_SCRAMBLE, async (roomId: string) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            const room = await nextScramble(roomId, user.id, user.admin === true);
            if (room) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);
                io().to(socketRoom).emit(FriendlyRoomServerEvent.SCRAMBLE_UPDATED, {
                    room_id: roomId,
                    scramble: room.current_scramble,
                    scramble_index: room.scramble_index,
                });

                // NOTIFICATION: New Scramble
                io().to(socketRoom).emit(FriendlyRoomServerEvent.NOTIFICATION, {
                    type: 'INFO',
                    message: `Karıştırma ${room.scramble_index}`,
                    log: 'scramble',
                    vars: { number: room.scramble_index },
                });

                // A manager moved the round on: it closes with whoever finished it.
                void onRoundClosed(room, room.scramble_index - 1);
            }
        } catch (error) {
            logger.error('Error generating next scramble', { error });
        }
    });

    // Start room (only room creator)
    client.on(FriendlyRoomClientEvent.START_ROOM, async (roomId: string) => {
        try {
            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            const room = await startRoom(roomId, user.id, user.admin === true);
            if (room) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);
                io().to(socketRoom).emit(FriendlyRoomServerEvent.ROOM_STARTED, {
                    room_id: roomId,
                    scramble: room.current_scramble,
                    scramble_index: room.scramble_index,
                });
            }
        } catch (error) {
            logger.error('Error starting room', { error });
            client.emit(FriendlyRoomServerEvent.ERROR, 'Could not start room');
        }
    });

    // Send user status (inspecting, solving, etc.) - OPTIMIZED: skip DB lookup
    client.on(FriendlyRoomClientEvent.SEND_STATUS, async (roomId: string, status: string) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (typeof status !== 'string') return;
            if (!(await socketRateLimit(client, 'status', 40, 10))) return;

            const socketRoom = getFriendlyRoomSocketRoom(roomId);
            // L1: only broadcast into a room the sender has actually joined — prevents
            // emitting status into arbitrary rooms the user is not a participant of.
            if (!isClientInRoom(client, socketRoom)) return;

            // Use cached user info from socket data if available to avoid DB hit
            const cachedUserId = (client as any).userId;
            if (cachedUserId) {
                client.to(socketRoom).emit(FriendlyRoomServerEvent.USER_STATUS, {
                    room_id: roomId,
                    user_id: cachedUserId,
                    status,
                });
                return;
            }

            // Fallback to full lookup (first time)
            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            // Cache user ID for subsequent calls
            (client as any).userId = user.id;

            // Broadcast status to all users in the room except sender
            client.to(socketRoom).emit(FriendlyRoomServerEvent.USER_STATUS, {
                room_id: roomId,
                user_id: user.id,
                status,
            });
        } catch (error) {
            logger.error('Error sending user status', { error });
        }
    });

    // Update room settings (room creator or site admin)
    client.on(FriendlyRoomClientEvent.UPDATE_ROOM, async (roomId: string, updates: { name?: string; is_private?: boolean; password?: string; allowed_timer_types?: string[], cube_type?: string, max_players?: number, gifs_enabled?: boolean }) => {
        try {
            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            const updatedRoom = await updateRoom(roomId, user.id, updates, user.admin === true);
            if (updatedRoom) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);
                // Notify everyone in the room of the new details
                io().to(socketRoom).emit(FriendlyRoomServerEvent.ROOM_DATA, updatedRoom);

                // Update lobby
                const rooms = await getAllActiveRooms();
                io().to(FriendlyRoomSocketRoom.LOBBY).emit(FriendlyRoomServerEvent.ROOMS_LIST, rooms);
            }
        } catch (error) {
            logger.error('Error updating room', { error });
            client.emit(FriendlyRoomServerEvent.NOTIFICATION, { type: 'error', message: 'Oda güncellenemedi (Veritabanı hatası olabilir).', log: 'room_update_failed' });
        }
    });

    // Reset the room: every solve and round goes, same event (owner, moderator or site admin)
    client.on(FriendlyRoomClientEvent.RESET_ROOM, async (roomId: string) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            if (!(await socketRateLimit(client, 'reset_room', 10, 60, user.id))) return;

            const room = await resetRoom(roomId, user.id, user.admin === true);
            if (!room) {
                // Not ERROR: the client turns ERROR into a full-screen "room not found"
                // page, which would throw the manager out of their own live room.
                client.emit(FriendlyRoomServerEvent.NOTIFICATION, { type: 'error', message: 'Oda sıfırlanamadı', log: 'room_reset_failed' });
                return;
            }

            const socketRoom = getFriendlyRoomSocketRoom(roomId);
            // Full state first, then the event that clears each client's live round state
            // (statuses, manual entry, inspection) and names who reset.
            io().to(socketRoom).emit(FriendlyRoomServerEvent.ROOM_DATA, room);
            io().to(socketRoom).emit(FriendlyRoomServerEvent.ROOM_RESET, {
                room_id: roomId,
                username: user.username,
            });
        } catch (error) {
            logger.error('Error resetting room', { error });
            client.emit(FriendlyRoomServerEvent.NOTIFICATION, { type: 'error', message: 'Oda sıfırlanamadı', log: 'room_reset_failed' });
        }
    });

    // Kick user (room creator or site admin)
    client.on(FriendlyRoomClientEvent.KICK_USER, async (roomId: string, targetUserId: string) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (typeof targetUserId !== 'string' || !targetUserId) return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            const success = await kickParticipant(roomId, user.id, targetUserId, user.admin === true);
            if (success) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);

                // Drop the kicked user's socket from the room so it stops receiving broadcasts
                // (scrambles/solves/chat) — DB removal alone leaves the socket subscribed.
                // Read the session before clearing it (clear removes the socketId mapping).
                const kickedSession = await getActiveSession(targetUserId);
                if (kickedSession?.socketId) {
                    try {
                        io().in(kickedSession.socketId).socketsLeave(socketRoom);
                    } catch (e) {
                        // Socket may already be gone — no problem
                    }
                }

                // Force clean the kicked user's active session (so they can join a new room immediately)
                await clearActiveSession(targetUserId);
                void refreshClimate(roomId);

                // Notify everyone (including kicked user)
                io().to(socketRoom).emit(FriendlyRoomServerEvent.PLAYER_LEFT, {
                    room_id: roomId,
                    user_id: targetUserId,
                });

                // Update lobby
                const rooms = await getAllActiveRooms();
                io().to(FriendlyRoomSocketRoom.LOBBY).emit(FriendlyRoomServerEvent.ROOMS_LIST, rooms);

                // Check if remaining participants have finished the round
                await checkAllSolvedAndNextScramble(roomId, io());
            }
        } catch (error) {
            logger.error('Error kicking user', { error });
            client.emit(FriendlyRoomServerEvent.ERROR, 'Could not kick user');
        }
    });

    // Ban user (room creator or site admin) - cannot rejoin
    client.on(FriendlyRoomClientEvent.BAN_USER, async (roomId: string, targetUserId: string) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (typeof targetUserId !== 'string' || !targetUserId) return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            const success = await banParticipant(roomId, user.id, targetUserId, user.admin === true);
            if (success) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);

                // Drop the banned user's socket from the room so it stops receiving broadcasts.
                // Without this the banned socket stays subscribed and keeps getting scrambles/solves/chat.
                // Read the session before clearing it (clear removes the socketId mapping).
                const bannedSession = await getActiveSession(targetUserId);
                if (bannedSession?.socketId) {
                    try {
                        io().in(bannedSession.socketId).socketsLeave(socketRoom);
                    } catch (e) {
                        // Socket may already be gone — no problem
                    }
                }

                // Force clean the banned user's active session
                await clearActiveSession(targetUserId);
                void refreshClimate(roomId);

                // Notify everyone (including banned user)
                io().to(socketRoom).emit(FriendlyRoomServerEvent.PLAYER_LEFT, {
                    room_id: roomId,
                    user_id: targetUserId,
                });

                // Update lobby
                const rooms = await getAllActiveRooms();
                io().to(FriendlyRoomSocketRoom.LOBBY).emit(FriendlyRoomServerEvent.ROOMS_LIST, rooms);

                // Check if remaining participants have finished the round
                await checkAllSolvedAndNextScramble(roomId, io());
            }
        } catch (error) {
            logger.error('Error banning user', { error });
            client.emit(FriendlyRoomServerEvent.ERROR, 'Could not ban user');
        }
    });

    // Get banned users for room (creator or site admin)
    client.on(FriendlyRoomClientEvent.GET_BANNED_USERS, async (roomId: string) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            const bannedUsers = await getBannedUsersForRoom(roomId, user.id, user.admin === true);
            if (bannedUsers === null) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Yetkiniz yok');
                return;
            }

            client.emit(FriendlyRoomServerEvent.BANNED_USERS_LIST, {
                room_id: roomId,
                banned_users: bannedUsers,
            });
        } catch (error) {
            logger.error('Error getting banned users', { error });
            client.emit(FriendlyRoomServerEvent.ERROR, 'Yasakli liste alinamadi');
        }
    });

    // Unban user (creator or site admin)
    client.on(FriendlyRoomClientEvent.UNBAN_USER, async (roomId: string, targetUserId: string) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (typeof targetUserId !== 'string' || !targetUserId) return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            const success = await unbanParticipant(roomId, user.id, targetUserId, user.admin === true);
            if (!success) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Yasak kaldirilamadi');
                return;
            }

            // Send requester the updated list again
            const bannedUsers = await getBannedUsersForRoom(roomId, user.id, user.admin === true);
            client.emit(FriendlyRoomServerEvent.USER_UNBANNED, {
                room_id: roomId,
                user_id: targetUserId,
            });
            if (bannedUsers !== null) {
                client.emit(FriendlyRoomServerEvent.BANNED_USERS_LIST, {
                    room_id: roomId,
                    banned_users: bannedUsers,
                });
            }
        } catch (error) {
            logger.error('Error unbanning user', { error });
            client.emit(FriendlyRoomServerEvent.ERROR, 'Yasak kaldirilirken hata olustu');
        }
    });

    // Toggle spectator mode
    client.on(FriendlyRoomClientEvent.TOGGLE_SPECTATOR, async (roomId: string) => {
        try {
            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            const result = await toggleSpectator(roomId, user.id);
            if (result) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);
                io().to(socketRoom).emit(FriendlyRoomServerEvent.SPECTATOR_CHANGED, {
                    room_id: roomId,
                    user_id: user.id,
                    is_spectator: result.is_spectator,
                });
                // A holder who starts watching hands the remote on (rule 4).
                void refreshClimate(roomId);
            }
        } catch (error) {
            logger.error('Error toggling spectator mode', { error });
        }
    });

    // Promote / demote a moderator (room owner or site admin)
    client.on(FriendlyRoomClientEvent.SET_MODERATOR, async (roomId: string, targetUserId: string, isModerator: boolean) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (typeof targetUserId !== 'string' || !targetUserId) return;
            if (typeof isModerator !== 'boolean') return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            if (!(await socketRateLimit(client, 'set_moderator', 20, 60, user.id))) return;

            const result = await setModerator(roomId, user.id, targetUserId, isModerator, user.admin === true);
            if (!result) {
                // Not ERROR: the client turns ERROR into a full-screen "room not found"
                // page, which would throw the owner out of their own live room.
                client.emit(FriendlyRoomServerEvent.NOTIFICATION, { type: 'error', message: 'Moderatör güncellenemedi', log: 'moderator_failed' });
                return;
            }

            const socketRoom = getFriendlyRoomSocketRoom(roomId);
            io().to(socketRoom).emit(FriendlyRoomServerEvent.MODERATOR_CHANGED, {
                room_id: roomId,
                user_id: result.user_id,
                is_moderator: result.is_moderator,
            });

            io().to(socketRoom).emit(FriendlyRoomServerEvent.NOTIFICATION, {
                type: 'INFO',
                message: result.is_moderator
                    ? `${result.username} moderatör oldu`
                    : `${result.username} artık moderatör değil`,
                log: result.is_moderator ? 'moderator_added' : 'moderator_removed',
                vars: { username: result.username },
            });
        } catch (error) {
            logger.error('Error changing moderator', { error });
            client.emit(FriendlyRoomServerEvent.NOTIFICATION, { type: 'error', message: 'Moderatör güncellenemedi', log: 'moderator_failed' });
        }
    });

    // Transfer room ownership (current owner or site admin)
    client.on(FriendlyRoomClientEvent.TRANSFER_OWNERSHIP, async (roomId: string, targetUserId: string) => {
        try {
            if (typeof roomId !== 'string' || !roomId) return;
            if (typeof targetUserId !== 'string' || !targetUserId) return;

            const { user } = await getDetailedClientInfo(client);
            if (!user) return;

            if (!(await socketRateLimit(client, 'transfer_ownership', 10, 60, user.id))) return;

            const result = await transferOwnership(roomId, user.id, targetUserId, user.admin === true);
            if (!result) {
                client.emit(FriendlyRoomServerEvent.NOTIFICATION, { type: 'error', message: 'Sahiplik devredilemedi', log: 'owner_failed' });
                return;
            }

            const socketRoom = getFriendlyRoomSocketRoom(roomId);
            io().to(socketRoom).emit(FriendlyRoomServerEvent.ADMIN_CHANGED, {
                room_id: roomId,
                new_admin_id: targetUserId,
            });

            // Full resync: the previous owner drops to a plain participant, so every client
            // has to recompute what its own buttons are allowed to do.
            io().to(socketRoom).emit(FriendlyRoomServerEvent.ROOM_DATA, result.room);

            io().to(socketRoom).emit(FriendlyRoomServerEvent.NOTIFICATION, {
                type: 'INFO',
                message: `Oda sahipliği ${result.new_owner_username} kullanıcısına devredildi`,
                log: 'owner_changed',
                vars: { username: result.new_owner_username },
            });
        } catch (error) {
            logger.error('Error transferring room ownership', { error });
            client.emit(FriendlyRoomServerEvent.NOTIFICATION, { type: 'error', message: 'Sahiplik devredilemedi', log: 'owner_failed' });
        }
    });

    // Delete room from inside it (room creator or site admin; unconditional, kicks all participants)
    client.on(FriendlyRoomClientEvent.DELETE_ROOM, async (roomId: string) => {
        try {
            const { user } = await getDetailedClientInfo(client);

            if (!user) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Giriş yapmalısınız');
                return;
            }

            const roomBeforeDelete = await getRoomForClient(roomId);
            if (!roomBeforeDelete) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Oda bulunamadı');
                return;
            }

            if (roomBeforeDelete.created_by.id !== user.id && user.admin !== true) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Sadece oda sahibi silebilir');
                return;
            }

            const participantIds = roomBeforeDelete.participants.map((p) => p.user_id);

            const success = await deleteRoom(roomId, user.id, user.admin === true);

            if (success) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);

                // Clean all participants' active sessions
                for (const participantId of participantIds) {
                    const session = await getActiveSession(participantId);
                    if (session && session.roomId === roomId) {
                        await clearActiveSession(participantId);
                    }
                }

                io().to(socketRoom).emit(FriendlyRoomServerEvent.ROOM_DELETED, roomId);
                void deleteClimate(roomId);

                const rooms = await getAllActiveRooms();
                io().to(FriendlyRoomSocketRoom.LOBBY).emit(FriendlyRoomServerEvent.ROOMS_LIST, rooms);
            } else {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Oda silinemedi');
            }
        } catch (error) {
            logger.error('Error deleting room (owner)', { error });
            client.emit(FriendlyRoomServerEvent.ERROR, 'Oda silinirken hata oluştu');
        }
    });

    // Admin delete room (site admins only)
    client.on(FriendlyRoomClientEvent.ADMIN_DELETE_ROOM, async (roomId: string) => {
        try {
            const { user } = await getDetailedClientInfo(client);

            logger.info('Admin delete room attempt', {
                roomId,
                userId: user?.id,
                isAdmin: user?.admin
            });

            if (!user) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Giriş yapmalısınız');
                return;
            }

            if (!user.admin) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Sadece adminler oda silebilir');
                return;
            }

            // Get participants before deleting so we can clean their active sessions
            const roomBeforeDelete = await getRoomForClient(roomId);
            const participantIds = roomBeforeDelete?.participants.map((p) => p.user_id) ?? [];

            const success = await deleteRoom(roomId, user.id, true);

            logger.info('Admin delete room result', { roomId, success });

            if (success) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);

                // Clean everyone's active sessions in this room (so they can join new rooms)
                for (const participantId of participantIds) {
                    const session = await getActiveSession(participantId);
                    if (session && session.roomId === roomId) {
                        await clearActiveSession(participantId);
                    }
                }

                // Notify everyone in the room that it was deleted
                io().to(socketRoom).emit(FriendlyRoomServerEvent.ROOM_DELETED, roomId);
                void deleteClimate(roomId);

                // Update lobby
                const rooms = await getAllActiveRooms();
                io().to(FriendlyRoomSocketRoom.LOBBY).emit(FriendlyRoomServerEvent.ROOMS_LIST, rooms);

                // Success feedback
                client.emit(FriendlyRoomServerEvent.ERROR, 'Oda başarıyla silindi');
            } else {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Oda silinemedi - oda bulunamadı');
            }
        } catch (error) {
            logger.error('Error admin deleting room', { error });
            client.emit(FriendlyRoomServerEvent.ERROR, 'Oda silinirken hata oluştu');
        }
    });

    // Admin view room stats (site admins only - read-only, no join)
    client.on(FriendlyRoomClientEvent.ADMIN_VIEW_ROOM, async (roomId: string) => {
        try {
            const { user } = await getDetailedClientInfo(client);

            if (!user) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Giriş yapmalısınız');
                return;
            }

            if (!user.admin) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Sadece adminler odaları görüntüleyebilir');
                return;
            }

            const room = await getRoomForClient(roomId);
            if (!room) {
                client.emit(FriendlyRoomServerEvent.ERROR, 'Oda bulunamadı');
                return;
            }

            // Send room data to admin (participants, scramble index, etc.)
            client.emit(FriendlyRoomServerEvent.ADMIN_ROOM_DATA, {
                participants: room.participants,
                scrambleIndex: room.scramble_index,
                userStatuses: {}, // No live statuses for admin view
            });
        } catch (error) {
            logger.error('Error admin viewing room', { error });
            client.emit(FriendlyRoomServerEvent.ERROR, 'Oda görüntülenemedi');
        }
    });

    // Owner or moderator answers a request to join the full room.
    client.on(FriendlyRoomClientEvent.RESPOND_JOIN_REQUEST, async (input: RespondJoinRequestInput) => {
        try {
            if (!input || typeof input.room_id !== 'string' || typeof input.user_id !== 'string') return;
            const { user } = await getDetailedClientInfo(client);
            if (!user) return;
            if (!(await socketRateLimit(client, 'join_respond', 60, 60, user.id))) return;

            const room = await getRoomForClient(input.room_id);
            if (!room) return;
            if (!isRoomManager(room, user.id) && user.admin !== true) return;

            const request = await takeJoinRequest(input.room_id, input.user_id);
            if (request) {
                if (input.accept) await grantJoinApproval(input.room_id, input.user_id);
                io().to(request.socket_id).emit(FriendlyRoomServerEvent.JOIN_REQUEST_RESOLVED, {
                    room_id: input.room_id,
                    accepted: !!input.accept,
                });
            }
            // Always resend, so a second manager answering the same request sees it gone.
            await emitJoinRequestsToManagers(input.room_id);
        } catch (error) {
            logger.error('Error responding to friendly room join request', { error });
        }
    });

    // The person waiting gives up.
    client.on(FriendlyRoomClientEvent.CANCEL_JOIN_REQUEST, async (input: { room_id: string }) => {
        try {
            if (!input || typeof input.room_id !== 'string') return;
            const { user } = await getDetailedClientInfo(client);
            if (!user) return;
            (client as any).pendingJoinRoomId = undefined;
            if (await takeJoinRequest(input.room_id, user.id)) {
                await emitJoinRequestsToManagers(input.room_id);
            }
        } catch (error) {
            logger.error('Error cancelling friendly room join request', { error });
        }
    });

    // Handle disconnect - automatically remove user from room when they close browser/tab
    client.on('disconnect', async () => {
        // A request this socket was waiting on can no longer be answered to anyone.
        const pendingRoomId = (client as any).pendingJoinRoomId;
        if (pendingRoomId) {
            try {
                if (await removeJoinRequestsBySocket(pendingRoomId, client.id)) {
                    await emitJoinRequestsToManagers(pendingRoomId);
                }
            } catch (error) {
                logger.error('Error clearing join request on disconnect', { error });
            }
        }

        try {
            let user: any = null;
            try {
                const info = await getDetailedClientInfo(client);
                user = info.user;
            } catch (e) {
                if ((client as any).userId) {
                    user = { id: (client as any).userId, username: 'Unknown' };
                }
            }
            if (user) {
                // Only start grace if all active sockets are closed
                const allClosed = unregisterActiveSocket(user.id, client.id);
                if (allClosed) await startGracePeriod(user);
            }
        } catch (error) {
            logger.error('Error handling disconnect in friendly room', { error });
        }
    });

    // Handle "Away" signal (Tab switch/minimize)
    client.on(FriendlyRoomClientEvent.SIGNAL_AWAY, async () => {
        try {
            const { user } = await getDetailedClientInfo(client);
            if (user) {
                const allHidden = unregisterActiveSocket(user.id, client.id);
                if (allHidden) await startGracePeriod(user);
            }
        } catch (error) {
            logger.error('Error handling away signal', { error });
        }
    });

    // Handle "Back" signal (Tab visible)
    client.on(FriendlyRoomClientEvent.SIGNAL_BACK, async () => {
        try {
            const { user } = await getDetailedClientInfo(client);
            if (user) {
                registerActiveSocket(user.id, client.id);
                await cancelGracePeriod(user);
            }
        } catch (error) {
            logger.error('Error handling back signal', { error });
        }
    });
}

// Helper: Start Grace Period (Disconnect or Away)
async function startGracePeriod(user: any) {
    if (!user) return;

    // Reduced log level to debug to avoid spamming terminal during dev (frequent tab switches/HMR)
    logger.debug('Starting friendly room grace period', { userId: user.id, username: user.username });

    // Mark user as DISCONNECTED immediately in all their rooms
    const expireTime = Date.now() + GRACE_PERIOD_MS;
    try {
        const rooms = await getRoomsForUser(user.id);
        for (const room of rooms) {
            const socketRoom = getFriendlyRoomSocketRoom(room.id);
            io().to(socketRoom).emit(FriendlyRoomServerEvent.USER_STATUS, {
                room_id: room.id,
                user_id: user.id,
                status: `DISCONNECTED|${expireTime}`,
            });
        }
    } catch (err) {
        logger.error('Error broadcasting disconnect status', { error: err });
    }

    const entry = getOrCreateEntry(user.id);

    // Cancel existing timer if any (restart it)
    if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
    }

    // Start removal timer
    entry.timer = setTimeout(async () => {
        const currentEntry = disconnectTimers.get(user.id);
        // If a new socket connected meanwhile (activeSocketIds filled up), skip timer
        if (currentEntry && currentEntry.activeSocketIds.size > 0) {
            currentEntry.timer = null;
            return;
        }
        // Cleanup entry
        disconnectTimers.delete(user.id);
        // Also clean the active session record: user didn't return during grace period, slot is free.
        await clearActiveSession(user.id);
        try {
            const rooms = await getRoomsForUser(user.id);
            for (const room of rooms) {
                const result = await removeParticipant(room.id, user.id);
                const socketRoom = getFriendlyRoomSocketRoom(room.id);

                if (result.deleted) {
                    io().to(socketRoom).emit(FriendlyRoomServerEvent.ROOM_DELETED, room.id);
                    void deleteClimate(room.id);
                } else if (result.room) {
                    void refreshClimate(room.id);
                    io().to(socketRoom).emit(FriendlyRoomServerEvent.PLAYER_LEFT, {
                        room_id: room.id,
                        user_id: user.id,
                    });

                    io().to(socketRoom).emit(FriendlyRoomServerEvent.NOTIFICATION, {
                        type: 'LEAVE',
                        message: `${user.username || 'Bir kullanıcı'} ayrıldı (bağlantı kesildi - zaman aşımı)`,
                        log: 'left_timeout',
                        vars: { username: user.username },
                    });

                    if (result.newAdminId) {
                        io().to(socketRoom).emit(FriendlyRoomServerEvent.ADMIN_CHANGED, {
                            room_id: room.id,
                            new_admin_id: result.newAdminId,
                        });
                    }
                }

                // Check if remaining participants have finished the round
                if (result.room) {
                    await checkAllSolvedAndNextScramble(room.id, io());
                }
            }

            // Lobby update in one go
            const updatedRooms = await getAllActiveRooms();
            io().to(FriendlyRoomSocketRoom.LOBBY).emit(FriendlyRoomServerEvent.ROOMS_LIST, updatedRooms);
        } catch (innerError) {
            logger.error('Error handling disconnect timeout', { error: innerError });
        }
    }, GRACE_PERIOD_MS);
}

// Helper: Cancel Grace Period (Reconnected or Back)
async function cancelGracePeriod(user: any) {
    if (!user) return;

    const entry = disconnectTimers.get(user.id);
    if (!entry || !entry.timer) return;

    clearTimeout(entry.timer);
    entry.timer = null;

    // Restore status to IDLE in all rooms
    try {
        const rooms = await getRoomsForUser(user.id);
        for (const room of rooms) {
            const socketRoom = getFriendlyRoomSocketRoom(room.id);
            io().to(socketRoom).emit(FriendlyRoomServerEvent.USER_STATUS, {
                room_id: room.id,
                user_id: user.id,
                status: 'IDLE',
            });
        }
    } catch (err) {
        logger.error('Error restoring status', { error: err });
    }
}

// Join lobby for receiving room list updates
export function joinFriendlyRoomLobby(client: Socket) {
    joinRoom(client, FriendlyRoomSocketRoom.LOBBY);
}

// Leave lobby
export function leaveFriendlyRoomLobby(client: Socket) {
    leaveRoom(client, FriendlyRoomSocketRoom.LOBBY);
}

// Helper to check if everyone solved and advance
async function checkAllSolvedAndNextScramble(roomId: string, ioServer: any) {
    const room = await getRoomForClient(roomId);
    if (room) {
        const currentScrambleIndex = room.scramble_index;
        // Only check non-spectator participants
        const competingParticipants = room.participants.filter((p) => !p.is_spectator);

        // If no one is competing, do nothing (wait for someone to join/start?)
        if (competingParticipants.length === 0) return;

        const allSolved = competingParticipants.every((p) =>
            p.solves.some((s) => s.scramble_index === currentScrambleIndex)
        );

        if (allSolved) {
            // Auto-generate next scramble using the room creator's ID for auth
            // (Functionality should ideally allow system increment, but using creator is safe enough fallback)
            const updatedRoom = await nextScramble(roomId, room.created_by.id);
            if (updatedRoom) {
                const socketRoom = getFriendlyRoomSocketRoom(roomId);
                ioServer.to(socketRoom).emit(FriendlyRoomServerEvent.SCRAMBLE_UPDATED, {
                    room_id: roomId,
                    scramble: updatedRoom.current_scramble,
                    scramble_index: updatedRoom.scramble_index,
                });

                // NOTIFICATION: Auto Scramble
                ioServer.to(socketRoom).emit(FriendlyRoomServerEvent.NOTIFICATION, {
                    type: 'INFO',
                    message: `Karıştırma ${updatedRoom.scramble_index}`,
                    log: 'scramble',
                    vars: { number: updatedRoom.scramble_index },
                });

                // Everyone finished: the round closes and the remote is decided.
                void onRoundClosed(updatedRoom, currentScrambleIndex);
            }
        }
    }
}
