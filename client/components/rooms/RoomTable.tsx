import React, { useMemo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FriendlyRoomParticipantData, FriendlyRoomScrambleHistoryEntry, FriendlyRoomSolveData } from '../../../shared/friendly_room';
import { getTimeString } from '../../util/time';
import { WifiSlash, PencilSimple, Crown, DeviceMobileSpeaker } from 'phosphor-react';
import ScrambleViewModal from './ScrambleViewModal';
import './climate/RoomClimateMarks.scss';
import './RoomTable.scss';
import block from '../../styles/bem';

const b = block('room-table');

/** Klima Kavgası marks on the name row: the remote holder, Pro crowns, cold or hot names. */
export interface RoomTableClimate {
    holderId: string | null;
    proIds: string[];
    // Shiver and breath when the room is freezing, a sweat drop when it is hot. Null when
    // the room is comfortable or the viewer turned the effects off.
    mood: 'cold' | 'hot' | null;
}

interface RoomTableProps {
    participants: FriendlyRoomParticipantData[];
    scrambleIndex: number;
    userStatuses?: { [userId: string]: string };
    currentUserId?: string;
    scrambleHistory?: FriendlyRoomScrambleHistoryEntry[];
    // Owner id — used to suppress the MOD badge on the owner, who can carry a stale
    // is_moderator flag after ownership moved to them.
    hostId?: string;
    // The viewer's own most recent solve — the only cell that opens the edit modal
    // instead of the scramble modal. Absent in read-only views (e.g. admin stats).
    myLastSolveId?: string;
    onEditSolve?: (solve: FriendlyRoomSolveData) => void;
    climate?: RoomTableClimate;
}

// Timer component for dynamic countdown
const DisconnectTimer = ({ expireTime }: { expireTime: number }) => {
    const [timeLeft, setTimeLeft] = React.useState(Math.max(0, Math.ceil((expireTime - Date.now()) / 1000)));

    React.useEffect(() => {
        const interval = setInterval(() => {
            const diff = Math.ceil((expireTime - Date.now()) / 1000);
            setTimeLeft(Math.max(0, diff));
            if (diff <= 0) clearInterval(interval);
        }, 1000);
        return () => clearInterval(interval);
    }, [expireTime]);

    return <>{timeLeft}sn</>;
};

function RoomTableInner({ participants, scrambleIndex, userStatuses = {}, currentUserId, scrambleHistory = [], hostId, myLastSolveId, onEditSolve, climate }: RoomTableProps) {
    const { t } = useTranslation();
    const [selectedRound, setSelectedRound] = useState<number | null>(null);

    // Map status to display text
    const getStatusText = (status: string): string => {
        if (status.startsWith('DISCONNECTED')) return t('room_table.disconnected');
        switch (status) {
            case 'PRIMING':
                return t('room_table.ready');
            case 'INSPECTING':
            case 'INSPECTING_PRIMING':
                return t('room_table.inspecting');
            case 'TIMING':
                return t('room_table.solving');
            case 'SUBMITTING':
            case 'SUBMITTING_DOWN':
                return t('room_table.finished');
            case 'DISCONNECTED':
                return t('room_table.disconnected');
            default:
                return '';
        }
    };

    const tableRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);

    // Drag to scroll logic
    const isDragging = useRef(false);
    const startX = useRef(0);
    const scrollLeft = useRef(0);

    // Generate rows for each scramble index
    const rows = useMemo(() => {
        const rowData = [];
        const maxRound = Math.max(scrambleIndex, ...participants.map(p => p.solves.length > 0 ? Math.max(...p.solves.map(s => s.scramble_index)) : 0));

        // Show in descending order (N... 3, 2, 1) - Latest first
        for (let i = maxRound; i >= 1; i--) {
            rowData.push(i);
        }
        return rowData;
    }, [participants, scrambleIndex]);

    // Find best time for each round (for highlighting) - spectator solve'lari hesaba katma
    const bestTimes = useMemo(() => {
        const bests: { [round: number]: number } = {};
        const competing = participants.filter(p => !p.is_spectator);
        for (const round of rows) {
            const roundSolves = competing
                .map(p => p.solves.find(s => s.scramble_index === round))
                .filter(s => s && !s.dnf)
                .map(s => s!.plus_two ? s!.time + 2 : s!.time);

            if (roundSolves.length > 0) {
                bests[round] = Math.min(...roundSolves);
            }
        }
        return bests;
    }, [participants, rows]);

    // Calculate stats - spectator participant'lar mean/wins'e dahil edilmez
    const stats = useMemo(() => {
        return participants.map(p => {
            // Spectator: stats hesaplamasi bos
            if (p.is_spectator) {
                return {
                    id: p.user_id,
                    mean: null as number | null,
                    meanStr: '-',
                    wins: 0,
                };
            }

            const solves = p.solves.filter(s => !s.dnf);
            const times = solves.map(s => s.plus_two ? s.time + 2 : s.time);
            const mean = times.length > 0 ? times.reduce((a, b) => a + b, 0) / times.length : 0;

            // Calculate wins - sadece non-spectator katilimcilar arasinda
            let wins = 0;
            for (let i = 1; i <= scrambleIndex; i++) {
                const roundSolves = participants
                    .filter(part => !part.is_spectator)
                    .map(part => {
                        const s = part.solves.find(sl => sl.scramble_index === i);
                        return { id: part.user_id, solve: s };
                    })
                    .filter(item => item.solve && !item.solve.dnf);

                if (roundSolves.length > 0) {
                    roundSolves.sort((a, b) => {
                        const t1 = a.solve!.plus_two ? a.solve!.time + 2 : a.solve!.time;
                        const t2 = b.solve!.plus_two ? b.solve!.time + 2 : b.solve!.time;
                        return t1 - t2;
                    });

                    if (roundSolves[0].id === p.user_id) {
                        wins++;
                    }
                }
            }

            return {
                id: p.user_id,
                mean: mean > 0 ? mean : null,
                meanStr: mean > 0 ? getTimeString(mean) : '-',
                wins
            };
        });
    }, [participants, scrambleIndex]);

    // Find best mean for highlighting
    const bestMean = useMemo(() => {
        const means = stats.filter(s => s.mean !== null).map(s => s.mean!);
        return means.length > 0 ? Math.min(...means) : null;
    }, [stats]);


    const handleHeaderMouseDown = (e: React.MouseEvent) => {
        if (!tableRef.current) return;
        isDragging.current = true;
        startX.current = e.pageX - tableRef.current.offsetLeft;
        scrollLeft.current = tableRef.current.scrollLeft;
        document.body.style.cursor = 'grabbing';
    };

    const handleHeaderMouseLeave = () => {
        isDragging.current = false;
        document.body.style.cursor = '';
    };

    const handleHeaderMouseUp = () => {
        isDragging.current = false;
        document.body.style.cursor = '';
    };

    const handleHeaderMouseMove = (e: React.MouseEvent) => {
        if (!isDragging.current || !tableRef.current) return;
        e.preventDefault();
        const x = e.pageX - tableRef.current.offsetLeft;
        const walk = (x - startX.current) * 2; // Scroll speed
        tableRef.current.scrollLeft = scrollLeft.current - walk;
    };

    // Scroll to top on user updates logic (preserved)
    useEffect(() => {
        if (tableRef.current) {
            tableRef.current.scrollTop = 0;
        }
    }, [rows.length, scrambleIndex]);

    return (
        <div className="flex flex-col h-full w-full relative group">
            {/* Main Table Container */}
            <div
                ref={tableRef}
                className={b()}
            >
                <div ref={contentRef} className="flex flex-col min-w-full w-max" data-climate-text>

                    {/* Header (Sticky) */}
                    <div
                        className={b('head')}
                        onMouseDown={handleHeaderMouseDown}
                        onMouseLeave={handleHeaderMouseLeave}
                        onMouseUp={handleHeaderMouseUp}
                        onMouseMove={handleHeaderMouseMove}
                    >
                        <div className={`${b('pin')} py-3`}>
                            #
                        </div>
                        {participants.map(p => {
                            const isMe = p.user_id === currentUserId;
                            return (
                                <div key={p.id} className={`${b('cell', { mine: isMe })} py-3 px-2 truncate ${p.is_spectator ? 'text-text/[0.72]' : ''}`}>
                                    {climate?.proIds.includes(p.user_id) && (
                                        <Crown weight="fill" className="zt-room-climate-mark__crown" aria-label="Pro" />
                                    )}
                                    <span data-climate-name={p.user_id} className={`truncate${isMe ? ` ${b('me')}` : ''}${climate?.mood === 'cold' && !p.is_spectator ? ' zt-room-climate-mark__shiver' : ''}`}>
                                        {p.username}
                                    </span>
                                    {climate?.mood && !p.is_spectator && (
                                        <span className={`zt-room-climate-mark__mood zt-room-climate-mark__mood--${climate.mood}`} aria-hidden="true" />
                                    )}
                                    {climate?.holderId === p.user_id && (
                                        <span className="zt-room-climate-mark__remote" title={t('rooms.climate.remote_mark')}>
                                            <DeviceMobileSpeaker weight="fill" />
                                            <span className="zt-room-climate-mark__remote-label">{t('rooms.climate.remote_mark')}</span>
                                        </span>
                                    )}
                                    {p.is_moderator && p.user_id !== hostId && (
                                        <span className={b('role')}>
                                            {t('rooms.role_moderator_short')}
                                        </span>
                                    )}
                                    {p.is_spectator && (
                                        <span className={b('role', { spectator: true })}>
                                            {t('rooms.spectator')}
                                        </span>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    {/* Stats Summary Rows */}
                    <div className={b('summary')}>
                        <div className={`${b('pin')} py-2 text-[10px] font-sans uppercase`}>
                            avg
                        </div>
                        {participants.map(p => {
                            const stat = stats.find(s => s.id === p.user_id);
                            const isBest = bestMean !== null && stat?.mean === bestMean;
                            return (
                                <div key={p.id} className={`${b('cell')} py-2 ${isBest ? b('best') : ''}`}>
                                    {stat?.meanStr}
                                </div>
                            );
                        })}
                    </div>
                    <div className={b('summary', { last: true })}>
                        <div className={`${b('pin')} py-2 text-[10px] font-sans uppercase`}>
                            win
                        </div>
                        {participants.map(p => {
                            return (
                                <div key={p.id} className={`${b('cell')} py-2 ${b('good')}`}>
                                    {stats.find(s => s.id === p.user_id)?.wins}
                                </div>
                            );
                        })}
                    </div>

                    {/* Data Rows */}
                    <div className="flex flex-col w-full">
                        {rows.map((round) => {
                            const isCurrentRound = round === scrambleIndex;
                            const isEven = round % 2 === 0;

                            return (
                                <div
                                    key={round}
                                    className={b('row', { current: isCurrentRound, even: !isCurrentRound && isEven })}
                                >
                                    <button
                                        type="button"
                                        onClick={() => setSelectedRound(round)}
                                        title={t('rooms.scrambleModal.view')}
                                        className={`${b('pin')} ${b('round')}`}
                                    >
                                        {round}
                                    </button>
                                    {participants.map(p => {
                                        const solve = p.solves.find(s => s.scramble_index === round);
                                        const bestTime = bestTimes[round];
                                        const userStatus = userStatuses[p.user_id];
                                        const isBest = solve && !solve.dnf && (solve.plus_two ? solve.time + 2 : solve.time) === bestTime && participants.length > 1;

                                        let cellContent = null;

                                        if (p.is_spectator) {
                                            // Spectator: tum data cell'lerini bos goster
                                            cellContent = <span className="text-text">-</span>;
                                        } else if (!solve) {
                                            if (isCurrentRound && userStatus) {
                                                if (userStatus.startsWith('DISCONNECTED')) {
                                                    const parts = userStatus.split('|');
                                                    const expireTime = parts.length > 1 ? parseInt(parts[1]) : 0;

                                                    cellContent = (
                                                        <div className={`${b('status', { offline: true })} animate-pulse`}>
                                                            <WifiSlash size={12} weight="bold" />
                                                            <span className="flex items-center gap-1 font-bold">
                                                                {t('room_table.disconnected')}
                                                                {expireTime > 0 && (
                                                                    <span className="font-mono">
                                                                        (<DisconnectTimer expireTime={expireTime} />)
                                                                    </span>
                                                                )}
                                                            </span>
                                                        </div>
                                                    );
                                                } else {
                                                    const statusText = getStatusText(userStatus);
                                                    cellContent = (
                                                        <span className={b('status', { timing: userStatus === 'TIMING', inspecting: userStatus.includes('INSPECTING') })}>
                                                            {statusText}
                                                        </span>
                                                    );
                                                }
                                            } else {
                                                cellContent = <span className="text-text">-</span>;
                                            }
                                        } else {
                                            const solveTime = solve.plus_two ? solve.time + 2 : solve.time;

                                            cellContent = (
                                                <span data-climate-cell={`${p.user_id}:${round}`} className={`inline-flex items-center gap-1 font-mono tracking-tight ${solve.dnf ? b('dnf') :
                                                    isBest ? b('best') :
                                                        ''
                                                    }`}>
                                                    {solve.dnf ? 'DNF' : getTimeString(solveTime) + (solve.plus_two ? '+' : '')}
                                                    {solve.edited && (
                                                        <PencilSimple size={11} weight="bold" className="shrink-0 text-text/[0.72]" />
                                                    )}
                                                </span>
                                            );
                                        }

                                        // The viewer's own most recent solve opens the edit modal (which shows the
                                        // round's scramble too); every other filled cell opens the scramble modal.
                                        const isEditable = !!solve && !!onEditSolve && !!myLastSolveId && solve.id === myLastSolveId;
                                        const isClickable = !!solve;
                                        return (
                                            <div
                                                key={p.id}
                                                onClick={
                                                    isEditable
                                                        ? () => onEditSolve!(solve!)
                                                        : isClickable
                                                            ? () => setSelectedRound(round)
                                                            : undefined
                                                }
                                                title={isEditable ? t('rooms.edit_solve.edit_hint') : isClickable ? t('rooms.scrambleModal.view') : undefined}
                                                className={`${b('cell', { link: isClickable, mine: isEditable })} py-1.5`}
                                            >
                                                {cellContent}
                                                {isEditable && (
                                                    <PencilSimple size={13} weight="bold" className={b('edit')} />
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            );
                        })}

                        <div className={b('tail')} />
                    </div>
                </div>
            </div>
            <ScrambleViewModal
                isOpen={selectedRound !== null}
                onClose={() => setSelectedRound(null)}
                round={selectedRound}
                scrambleHistory={scrambleHistory}
            />
        </div>
    );
}

// participants array'inin reference'i her room state update'inde degisir, ancak icerik
// cogunlukla ayni kalir. Custom shallow comparator ile sadece anlamli alanlar degistiginde
// re-render yapilir (solve eklendi/duzenlendi/silindi, spectator toggle, isim/yapi degisikligi).
function arePropsEqual(prev: RoomTableProps, next: RoomTableProps): boolean {
    if (prev.scrambleIndex !== next.scrambleIndex) return false;
    if (prev.currentUserId !== next.currentUserId) return false;
    if (prev.hostId !== next.hostId) return false;
    if (prev.userStatuses !== next.userStatuses) return false;
    if (prev.myLastSolveId !== next.myLastSolveId) return false;
    if (prev.onEditSolve !== next.onEditSolve) return false;
    if ((prev.scrambleHistory?.length ?? 0) !== (next.scrambleHistory?.length ?? 0)) return false;
    if (prev.climate?.holderId !== next.climate?.holderId) return false;
    if (prev.climate?.mood !== next.climate?.mood) return false;
    if ((prev.climate?.proIds ?? []).join() !== (next.climate?.proIds ?? []).join()) return false;

    const a = prev.participants;
    const b = next.participants;
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        const pa = a[i];
        const pb = b[i];
        if (
            pa.id !== pb.id ||
            pa.user_id !== pb.user_id ||
            pa.username !== pb.username ||
            pa.is_spectator !== pb.is_spectator ||
            pa.is_moderator !== pb.is_moderator ||
            pa.solves.length !== pb.solves.length
        ) return false;

        // Length alone misses an in-place correction: a solve can change its time or
        // penalties without the array growing, and the table would silently keep the
        // old value.
        for (let j = 0; j < pa.solves.length; j++) {
            const sa = pa.solves[j];
            const sb = pb.solves[j];
            if (
                sa.id !== sb.id ||
                sa.time !== sb.time ||
                sa.dnf !== sb.dnf ||
                sa.plus_two !== sb.plus_two ||
                sa.edited !== sb.edited ||
                sa.scramble_index !== sb.scramble_index
            ) return false;
        }
    }
    return true;
}

const RoomTable = React.memo(RoomTableInner, arePropsEqual);
export default RoomTable;
