import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { Trash } from 'phosphor-react';
import Button from '../common/button/Button';
import { CloseButton } from '../common/icon_button/IconButton';
import { FriendlyRoomScrambleHistoryEntry, FriendlyRoomSolveData } from '../../../shared/friendly_room';
import { convertTimeStringToSeconds, getTimeString } from '../../util/time';
import { useBackdropClose } from '../../util/hooks/useBackdropClose';
import './RoomWindow.scss';
import block from '../../styles/bem';

const b = block('room-window');

interface EditSolveModalProps {
    isOpen: boolean;
    solve: FriendlyRoomSolveData | null;
    scrambleHistory: FriendlyRoomScrambleHistoryEntry[];
    onClose: () => void;
    onSave: (solveId: string, time: number, plusTwo: boolean, dnf: boolean) => void;
    onDelete: (solveId: string) => void;
}

// Parses what the user typed into raw seconds. Returns null when the value cannot become a
// valid solve time. A DNF is expressed through the toggle, never through the text, so a
// typed "dnf" is rejected here rather than silently sent as the -1 the parser returns.
function parseTimeInput(value: string, dnf: boolean): number | null {
    try {
        const parsed = convertTimeStringToSeconds(value, false);
        if (parsed.dnf) return null;
        if (!Number.isFinite(parsed.timeSeconds)) return null;
        // Server rejects anything outside 0-600 seconds (see submitSolve).
        if (parsed.timeSeconds < 0 || parsed.timeSeconds > 600) return null;
        // A zero time only makes sense on a DNF.
        if (parsed.timeSeconds === 0 && !dnf) return null;
        return parsed.timeSeconds;
    } catch {
        return null;
    }
}

export default function EditSolveModal({
    isOpen,
    solve,
    scrambleHistory,
    onClose,
    onSave,
    onDelete,
}: EditSolveModalProps) {
    const { t } = useTranslation();
    const backdropClose = useBackdropClose(onClose);
    const [timeInput, setTimeInput] = useState('');
    const [dnf, setDnf] = useState(false);
    const [plusTwo, setPlusTwo] = useState(false);

    const solveId = solve?.id;

    // Re-seed the form whenever a different solve is opened. The raw time is shown, not the
    // +2-adjusted one, because the penalty is applied at display time everywhere else.
    useEffect(() => {
        if (!solve) return;
        setTimeInput(getTimeString(solve.time, 2));
        setDnf(solve.dnf);
        setPlusTwo(solve.plus_two);
    }, [solveId, isOpen]);

    const parsedTime = useMemo(() => parseTimeInput(timeInput, dnf), [timeInput, dnf]);

    if (!isOpen || !solve || !solveId) return null;

    const round = solve.scramble_index;
    const scramble = scrambleHistory.find((s) => s.scramble_index === round)?.scramble ?? null;
    const isValid = parsedTime !== null;

    function handleSave() {
        if (parsedTime === null || !solveId) return;
        onSave(solveId, parsedTime, plusTwo, dnf);
        onClose();
    }

    function handleDelete() {
        if (!solveId) return;
        if (!window.confirm(t('rooms.edit_solve.delete_confirm'))) return;
        onDelete(solveId);
        onClose();
    }

    return createPortal(
        <div
            className={b()}
            {...backdropClose}
        >
            <div
                className={b('frame')}
                onClick={(e) => e.stopPropagation()}
            >
                <div className={b('header')}>
                    <h3>{t('rooms.edit_solve.title')}</h3>
                    <CloseButton onClick={onClose} />
                </div>

                <div className="p-6 overflow-y-auto flex flex-col gap-5">
                    <div className="flex flex-col gap-2">
                        <span className="text-sm font-bold text-text">
                            {t('rooms.scrambleModal.title', { round })}
                        </span>
                        {scramble ? (
                            <code className={b('code')}>
                                {scramble}
                            </code>
                        ) : (
                            <p className="text-sm font-medium text-text">{t('rooms.scrambleModal.notStored')}</p>
                        )}
                    </div>

                    <div className="flex flex-col gap-2">
                        <label htmlFor="room-edit-solve-time" className="text-sm font-bold text-text">
                            {t('rooms.edit_solve.time_label')}
                        </label>
                        <input
                            id="room-edit-solve-time"
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck="false"
                            className={`${b('input', { time: true, bad: !isValid })} appearance-none`}
                            value={timeInput}
                            onChange={(e) => setTimeInput(e.target.value)}
                        />
                        {!isValid && (
                            <span className={`${b('error')} text-sm font-bold`}>{t('rooms.edit_solve.invalid_time')}</span>
                        )}
                    </div>

                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => setPlusTwo((v) => !v)}
                            className={b('penalty', { 'plus-two': plusTwo })}
                        >
                            +2
                        </button>
                        <button
                            type="button"
                            onClick={() => setDnf((v) => !v)}
                            className={b('penalty', { dnf })}
                        >
                            DNF
                        </button>
                    </div>
                </div>

                <div className={b('footer', { split: true })}>
                    <button
                        onClick={handleDelete}
                        className={`${b('act', { bad: true })} inline-flex items-center gap-2`}
                    >
                        <Trash size={16} weight="bold" />
                        <span>{t('rooms.edit_solve.delete')}</span>
                    </button>
                    <Button onClick={handleSave} primary disabled={!isValid}>
                        {t('rooms.edit_solve.done')}
                    </Button>
                </div>
            </div>
        </div>,
        document.body
    );
}
