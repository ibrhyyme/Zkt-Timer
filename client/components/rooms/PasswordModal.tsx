import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import Button from '../common/button/Button';
import { Lock as LockIcon } from 'phosphor-react';
import './RoomNotice.scss';
import block from '../../styles/bem';

const b = block('room-notice');

interface PasswordModalProps {
    // The last password sent was refused.
    wrong: boolean;
    onSubmit: (password: string) => void;
    onCancel: () => void;
}

export default function PasswordModal({ wrong, onSubmit, onCancel }: PasswordModalProps) {
    const { t } = useTranslation();
    const [password, setPassword] = useState('');

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (password.trim()) {
            onSubmit(password.trim());
        }
    }

    return (
        <div className={b()}>
            <div className={b('card')}>
                <div className={b('icon')}>
                    <LockIcon size={32} weight="fill" />
                </div>
                <h2>{t('rooms.protected_room')}</h2>
                <p>{t('rooms.password_required')}</p>
                <form onSubmit={handleSubmit}>
                    <div className={b('field')}>
                        <LockIcon size={20} />
                        <input
                            type="password"
                            className={b('input', { wrong })}
                            aria-invalid={wrong}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder={t('rooms.password_placeholder')}
                            autoFocus
                        />
                        {wrong && <span role="alert" className={b('error')}>{t('rooms.wrong_password')}</span>}
                    </div>
                    <div className={b('actions')}>
                        <Button large gray fullWidth type="button" onClick={onCancel}>
                            {t('rooms.cancel')}
                        </Button>
                        <Button large primary fullWidth type="submit" disabled={!password.trim()}>
                            {t('rooms.join')}
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    );
}
