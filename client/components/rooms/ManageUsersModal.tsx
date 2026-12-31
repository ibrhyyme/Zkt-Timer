
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { User, Crown, ShieldCheck } from 'phosphor-react';
import {
    FriendlyRoomParticipantData,
    FriendlyRoomClientEvent,
    FriendlyRoomServerEvent,
} from '../../../shared/friendly_room';
import {
    FriendlyRoomRole,
    getFriendlyRoomRole,
    canModerateRole,
    canAssignRoles,
    canManageRoom,
} from '../../../shared/friendly_room/roles';
import { socketClient } from '../../util/socket/socketio';
import Button from '../common/button/Button';
import { useBackdropClose } from '../../util/hooks/useBackdropClose';
import './RoomWindow.scss';
import block from '../../styles/bem';

const b = block('room-window');

interface BannedUser {
    user_id: string;
    username: string;
    banned_at: string;
}

interface ManageUsersModalProps {
    isOpen: boolean;
    onClose: () => void;
    roomId: string;
    participants: FriendlyRoomParticipantData[];
    ownerId: string;
    viewerId: string;
    viewerRole: FriendlyRoomRole;
    // Site admin acting on a room from the lobby: they are not a participant, so they
    // sit outside the room hierarchy entirely (the server grants the same bypass).
    isSiteAdmin?: boolean;
    onKick: (userId: string) => void;
    onBan: (userId: string) => void;
    onSetModerator: (userId: string, isModerator: boolean) => void;
    // Omitted for site admins — handing a room to someone else is the owner's call only.
    onTransferOwnership?: (userId: string) => void;
}

const getSocket = () => socketClient() as any;

export default function ManageUsersModal({
    isOpen,
    onClose,
    roomId,
    participants,
    ownerId,
    viewerId,
    viewerRole,
    isSiteAdmin = false,
    onKick,
    onBan,
    onSetModerator,
    onTransferOwnership,
}: ManageUsersModalProps) {
    const { t } = useTranslation();
    const backdropClose = useBackdropClose(onClose);
    const [bannedUsers, setBannedUsers] = useState<BannedUser[]>([]);

    // Modal acildiginda banlilari fetch et + listener bagla; kapaninca cleanup
    useEffect(() => {
        if (!isOpen || !roomId) return;
        const socket = getSocket();

        const handleBannedList = (payload: { room_id: string; banned_users: BannedUser[] }) => {
            if (payload.room_id !== roomId) return;
            setBannedUsers(payload.banned_users || []);
        };
        const handleUserUnbanned = (payload: { room_id: string; user_id: string }) => {
            if (payload.room_id !== roomId) return;
            setBannedUsers(prev => prev.filter(b => b.user_id !== payload.user_id));
        };

        socket.on(FriendlyRoomServerEvent.BANNED_USERS_LIST, handleBannedList);
        socket.on(FriendlyRoomServerEvent.USER_UNBANNED, handleUserUnbanned);

        return () => {
            socket.off(FriendlyRoomServerEvent.BANNED_USERS_LIST, handleBannedList);
            socket.off(FriendlyRoomServerEvent.USER_UNBANNED, handleUserUnbanned);
        };
    }, [isOpen, roomId]);

    // Ask on opening and again whenever someone comes or goes: a ban reaches the client only
    // as a participant leaving. Without the role the server answers with an error.
    const participantIds = participants.map((p) => p.user_id).join();
    const canSeeBans = isSiteAdmin || canManageRoom(viewerRole);
    useEffect(() => {
        if (!isOpen || !roomId || !canSeeBans) return;
        getSocket().emit(FriendlyRoomClientEvent.GET_BANNED_USERS, roomId);
    }, [isOpen, roomId, canSeeBans, participantIds]);

    if (!isOpen) return null;

    const handleUnban = (userId: string) => {
        getSocket().emit(FriendlyRoomClientEvent.UNBAN_USER, roomId, userId);
    };

    const handleTransfer = (userId: string, username: string) => {
        // Irreversible for the current owner: afterwards the target outranks them and can
        // kick them out of their own room, so it always goes through a confirmation.
        if (!window.confirm(t('rooms.transfer_ownership_confirm', { name: username }))) return;
        onTransferOwnership?.(userId);
    };

    const canAssign = isSiteAdmin || canAssignRoles(viewerRole);
    // The lobby path passes no onTransferOwnership: the viewer is not in the room there.
    const canTransfer = (isSiteAdmin || canAssignRoles(viewerRole)) && !!onTransferOwnership;

    return createPortal(
        <div className={b()} {...backdropClose}>
            <div className={b('frame', { wide: true })} onClick={e => e.stopPropagation()}>

                {/* Header */}
                <div className={b('header')}>
                    <h3>{t('rooms.manage_users')}</h3>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-6 space-y-8">

                    {/* In Room Section */}
                    <div>
                        <h4 className={`${b('label')} mb-4`}>{t('rooms.in_room')}</h4>
                        <div className="space-y-2">
                            {participants.map(p => {
                                const targetRole = getFriendlyRoomRole(ownerId, p.user_id, p.is_moderator);
                                const isSelf = p.user_id === viewerId;
                                const canModerateThisUser = !isSelf && (isSiteAdmin || canModerateRole(viewerRole, targetRole));
                                // Only the owner assigns roles, and never to their own row.
                                const canChangeRole = canAssign && !isSelf && targetRole !== FriendlyRoomRole.OWNER;

                                return (
                                    <div key={p.id} className={b('row')}>
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className={b('avatar')}>
                                                <User weight="bold" size={20} />
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                                                <span className="font-medium text-text truncate">{p.username}</span>
                                                {isSelf && (
                                                    <span className={b('role')}>
                                                        {t('rooms.you')}
                                                    </span>
                                                )}
                                                {targetRole === FriendlyRoomRole.OWNER && (
                                                    <span className={b('role', { owner: true })}>
                                                        <Crown size={11} weight="fill" />
                                                        {t('rooms.role_owner')}
                                                    </span>
                                                )}
                                                {targetRole === FriendlyRoomRole.MODERATOR && (
                                                    <span className={b('role')}>
                                                        <ShieldCheck size={11} weight="fill" />
                                                        {t('rooms.role_moderator')}
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2">
                                            {canChangeRole && (
                                                <button
                                                    onClick={() => onSetModerator(p.user_id, targetRole !== FriendlyRoomRole.MODERATOR)}
                                                    className={b('act', { accent: true })}
                                                >
                                                    {targetRole === FriendlyRoomRole.MODERATOR
                                                        ? t('rooms.remove_moderator')
                                                        : t('rooms.make_moderator')}
                                                </button>
                                            )}
                                            {canTransfer && (!isSelf || isSiteAdmin) && targetRole !== FriendlyRoomRole.OWNER && (
                                                <button
                                                    onClick={() => handleTransfer(p.user_id, p.username)}
                                                    className={b('act', { warn: true })}
                                                >
                                                    {t('rooms.transfer_ownership')}
                                                </button>
                                            )}
                                            {canModerateThisUser && (
                                                <>
                                                    <div className="h-4 w-px bg-text/[0.15]" />
                                                    <button
                                                        onClick={() => onKick(p.user_id)}
                                                        className={b('act', { bad: true })}
                                                    >
                                                        {t('rooms.kick')}
                                                    </button>
                                                    <button
                                                        onClick={() => onBan(p.user_id)}
                                                        className={b('act')}
                                                    >
                                                        {t('rooms.ban')}
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Banned Section */}
                    <div>
                        <h4 className={`${b('label')} mb-4`}>{t('rooms.banned')}</h4>
                        {bannedUsers.length === 0 ? (
                            <div className={b('empty')}>{t('rooms.no_banned')}</div>
                        ) : (
                            <div className="space-y-2">
                                {bannedUsers.map((banned) => (
                                    <div key={banned.user_id} className={b('row')}>
                                        <div className="flex items-center gap-3">
                                            <div className={b('avatar')}>
                                                <User weight="bold" size={20} />
                                            </div>
                                            <span className="font-medium text-text">{banned.username}</span>
                                        </div>
                                        <button
                                            onClick={() => handleUnban(banned.user_id)}
                                            className={b('act', { good: true })}
                                        >
                                            {t('rooms.unban')}
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                </div>

                {/* Footer */}
                <div className={b('footer')}>
                    <Button gray onClick={onClose}>
                        {t('rooms.done')}
                    </Button>
                </div>
            </div>
        </div>,
        document.body
    );
}
