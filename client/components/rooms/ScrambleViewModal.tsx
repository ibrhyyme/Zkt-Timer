import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { Copy, Check } from 'phosphor-react';
import Button from '../common/button/Button';
import { CloseButton } from '../common/icon_button/IconButton';
import { FriendlyRoomScrambleHistoryEntry } from '../../../shared/friendly_room';
import { useBackdropClose } from '../../util/hooks/useBackdropClose';
import './RoomWindow.scss';
import block from '../../styles/bem';

const b = block('room-window');

interface ScrambleViewModalProps {
    isOpen: boolean;
    onClose: () => void;
    round: number | null;
    scrambleHistory: FriendlyRoomScrambleHistoryEntry[];
}

export default function ScrambleViewModal({ isOpen, onClose, round, scrambleHistory }: ScrambleViewModalProps) {
    const { t } = useTranslation();
    const backdropClose = useBackdropClose(onClose);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!isOpen) {
            setCopied(false);
        }
    }, [isOpen]);

    if (!isOpen || round === null) return null;

    const entry = scrambleHistory.find(s => s.scramble_index === round);
    const scramble = entry?.scramble ?? null;

    const handleCopy = async () => {
        if (!scramble) return;
        try {
            await navigator.clipboard.writeText(scramble);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        } catch (e) {
            // clipboard erisimi reddedilirse sessizce gec
        }
    };

    return createPortal(
        <div className={b()} {...backdropClose}>
            <div className={b('frame')} onClick={e => e.stopPropagation()}>
                <div className={b('header')}>
                    <h3>
                        {t('rooms.scrambleModal.title', { round })}
                    </h3>
                    <CloseButton onClick={onClose} />
                </div>

                <div className="p-6 overflow-y-auto">
                    {scramble ? (
                        <code className={b('code')}>
                            {scramble}
                        </code>
                    ) : (
                        <p className="text-sm font-medium text-text">
                            {t('rooms.scrambleModal.notStored')}
                        </p>
                    )}
                </div>

                <div className={b('footer')}>
                    {scramble && (
                        <Button onClick={handleCopy} primary>
                            {copied ? <Check size={16} weight="bold" /> : <Copy size={16} />}
                            <span>{copied ? t('rooms.scrambleModal.copied') : t('rooms.scrambleModal.copy')}</span>
                        </Button>
                    )}
                    <Button gray onClick={onClose}>
                        {t('rooms.scrambleModal.close')}
                    </Button>
                </div>
            </div>
        </div>,
        document.body
    );
}
