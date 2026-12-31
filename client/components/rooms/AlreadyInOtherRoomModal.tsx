import React from 'react';
import { useTranslation } from 'react-i18next';
import Button from '../common/button/Button';
import { Warning as WarningIcon } from 'phosphor-react';
import './RoomNotice.scss';
import block from '../../styles/bem';

const b = block('room-notice');

interface AlreadyInOtherRoomModalProps {
    currentRoomName: string;
    onGoToCurrentRoom: () => void;
    onCancel: () => void;
}

export default function AlreadyInOtherRoomModal({
    currentRoomName,
    onGoToCurrentRoom,
    onCancel,
}: AlreadyInOtherRoomModalProps) {
    const { t } = useTranslation();

    return (
        <div className={b()}>
            <div className={b('card')}>
                <div className={b('icon', { warning: true })}>
                    <WarningIcon size={32} weight="fill" />
                </div>
                <h2>{t('rooms.already_in_other_room_title')}</h2>
                <p>{t('rooms.already_in_other_room_message', { roomName: currentRoomName })}</p>
                <div className={b('actions')}>
                    <Button large gray fullWidth type="button" onClick={onCancel}>
                        {t('rooms.cancel')}
                    </Button>
                    <Button large primary fullWidth onClick={onGoToCurrentRoom}>
                        {t('rooms.go_to_current_room')}
                    </Button>
                </div>
            </div>
        </div>
    );
}
