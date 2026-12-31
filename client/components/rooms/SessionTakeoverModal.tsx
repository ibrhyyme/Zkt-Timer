import React from 'react';
import { useTranslation } from 'react-i18next';
import Button from '../common/button/Button';
import { DeviceMobile as DeviceMobileIcon } from 'phosphor-react';
import './RoomNotice.scss';
import block from '../../styles/bem';

const b = block('room-notice');

interface SessionTakeoverModalProps {
    onConfirm: () => void;
}

export default function SessionTakeoverModal({ onConfirm }: SessionTakeoverModalProps) {
    const { t } = useTranslation();

    return (
        <div className={b()}>
            <div className={b('card')}>
                <div className={b('icon')}>
                    <DeviceMobileIcon size={32} weight="fill" />
                </div>
                <h2>{t('rooms.session_takeover_title')}</h2>
                <p>{t('rooms.session_takeover_message')}</p>
                <div className={b('actions')}>
                    <Button large primary fullWidth onClick={onConfirm}>
                        {t('rooms.session_takeover_button')}
                    </Button>
                </div>
            </div>
        </div>
    );
}
