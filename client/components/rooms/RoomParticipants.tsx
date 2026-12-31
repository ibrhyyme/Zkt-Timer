import React from 'react';
import { useTranslation } from 'react-i18next';
import { FriendlyRoomParticipantData } from '../../../shared/friendly_room';
import { Crown, Check, Timer, ShieldCheck } from 'phosphor-react';
import { getTimeString } from '../../util/time';
import block from '../../styles/bem';

const b = block('room');

interface RoomParticipantsProps {
    participants: FriendlyRoomParticipantData[];
    currentScrambleIndex: number;
    hostId: string;
}

export default function RoomParticipants({ participants, currentScrambleIndex, hostId }: RoomParticipantsProps) {
    const { t } = useTranslation();
    // Sort participants: host first, then moderators, then by solve count
    const sortedParticipants = [...participants].sort((a, b) => {
        if (a.user_id === hostId) return -1;
        if (b.user_id === hostId) return 1;
        if (!!a.is_moderator !== !!b.is_moderator) return a.is_moderator ? -1 : 1;
        return b.solves.length - a.solves.length;
    });

    return (
        <div className="flex flex-col w-full h-full">
            <div className={`${b('line-bottom')} shrink-0 p-3 text-xs font-bold uppercase tracking-wider text-text`}>
                {t('rooms.participants')} ({participants.length})
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-2 scroll-smooth">
                {sortedParticipants.map((participant) => {
                    const isHost = participant.user_id === hostId;
                    const currentSolve = participant.solves.find(
                        (s) => s.scramble_index === currentScrambleIndex
                    );
                    const hasSolvedCurrent = !!currentSolve;

                    return (
                        <div
                            key={participant.id}
                            className="flex items-center justify-between p-3 rounded bg-text/[0.08]"
                        >
                            <div className="flex items-center gap-2">
                                {isHost && (
                                    <Crown size={16} weight="fill" className="text-orange-500" />
                                )}
                                {!isHost && participant.is_moderator && (
                                    <ShieldCheck size={16} weight="fill" className="text-info" />
                                )}
                                <span className={`font-medium ${isHost ? 'text-text' : 'text-text'}`}>
                                    {participant.username}
                                </span>
                            </div>
                            <div className="flex items-center gap-2">
                                {hasSolvedCurrent ? (
                                    <>
                                        <Check size={14} weight="bold" className={b('good')} />
                                        <span className="font-mono text-sm text-text">
                                            {currentSolve.dnf
                                                ? 'DNF'
                                                : getTimeString(
                                                    currentSolve.plus_two
                                                        ? currentSolve.time + 2
                                                        : currentSolve.time
                                                )}
                                        </span>
                                    </>
                                ) : (
                                    <Timer size={14} className="text-text animate-pulse" />
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
