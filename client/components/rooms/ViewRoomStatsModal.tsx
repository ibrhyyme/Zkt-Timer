import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { socketClient } from '../../util/socket/socketio';
import { FriendlyRoomClientEvent, FriendlyRoomServerEvent } from '../../../shared/friendly_room';
import RoomTable from './RoomTable';
import { FriendlyRoomParticipantData } from '../../../shared/friendly_room';
import { useBackdropClose } from '../../util/hooks/useBackdropClose';
import { CloseButton } from '../common/icon_button/IconButton';
import './RoomWindow.scss';
import block from '../../styles/bem';

const b = block('room-window');

interface ViewRoomStatsModalProps {
    isOpen: boolean;
    onClose: () => void;
    roomId: string;
    roomName: string;
}

interface AdminRoomData {
    participants: FriendlyRoomParticipantData[];
    scrambleIndex: number;
    userStatuses: { [userId: string]: string };
}

export default function ViewRoomStatsModal({ isOpen, onClose, roomId, roomName }: ViewRoomStatsModalProps) {
    const { t } = useTranslation();
    const backdropClose = useBackdropClose(onClose);
    const [roomData, setRoomData] = useState<AdminRoomData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!isOpen) {
            setRoomData(null);
            setLoading(true);
            setError(null);
            return;
        }

        const socket = socketClient() as any;

        // Request room data
        socket.emit(FriendlyRoomClientEvent.ADMIN_VIEW_ROOM, roomId);

        // Listen for room data
        const handleRoomData = (data: AdminRoomData) => {
            setRoomData(data);
            setLoading(false);
        };

        const handleError = (errorMsg: string) => {
            setError(errorMsg);
            setLoading(false);
        };

        socket.on(FriendlyRoomServerEvent.ADMIN_ROOM_DATA, handleRoomData);
        socket.on(FriendlyRoomServerEvent.ERROR, handleError);

        return () => {
            socket.off(FriendlyRoomServerEvent.ADMIN_ROOM_DATA, handleRoomData);
            socket.off(FriendlyRoomServerEvent.ERROR, handleError);
        };
    }, [isOpen, roomId]);

    if (!isOpen) return null;

    return createPortal(
        <div className={b()} {...backdropClose}>
            <div className={b('frame', { full: true })} onClick={e => e.stopPropagation()}>

                {/* Header */}
                <div className={b('header')}>
                    <h3>{roomName} - {t('rooms.statistics')}</h3>
                    <CloseButton onClick={onClose} />
                </div>

                {/* Content */}
                <div className="flex-1 overflow-hidden p-6 min-h-[400px] flex flex-col">
                    {loading && (
                        <div className="flex-1 flex items-center justify-center text-text text-sm">
                            {t('rooms.loading_stats')}
                        </div>
                    )}

                    {error && (
                        <div className={`${b('error')} flex-1 flex items-center justify-center text-sm`}>
                            {error}
                        </div>
                    )}

                    {roomData && !loading && !error && (
                        <RoomTable
                            participants={roomData.participants}
                            scrambleIndex={roomData.scrambleIndex}
                            userStatuses={roomData.userStatuses}
                        />
                    )}
                </div>
            </div>
        </div>,
        document.body
    );
}
