
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { Lock, Check } from 'phosphor-react';
import Button from '../common/button/Button';
import ProTag from '../common/pro_tag/ProTag';
import Switch from '../common/switch/Switch';
import FancyDropdown from '../timer/header_control/FancyDropdown';
import { ALLOWED_CUBE_TYPES } from '../../../shared/friendly_room/consts';
import { getCubeTypeInfoById } from '../../util/cubes/util';
import { maxPlayerChoices } from './max_players';
import { useBackdropClose } from '../../util/hooks/useBackdropClose';
import './RoomWindow.scss';
import block from '../../styles/bem';

const b = block('room-window');

interface EditRoomModalProps {
    isOpen: boolean;
    onClose: () => void;
    currentName: string;
    isPrivate: boolean;
    currentAllowedTypes?: string[];
    cubeType?: string;
    /** `maxPlayers` and `gifsEnabled` are only passed when changed, so saving a name never
     * overwrites a GIF switch someone flipped from the chat header in the meantime. */
    onSubmit: (newName: string, isPrivate: boolean, newPassword?: string, allowedTimerTypes?: string[], cubeType?: string, maxPlayers?: number, gifsEnabled?: boolean) => void;
    currentMaxPlayers?: number;
    participantCount?: number;
    /** The room's GIF switch. Undefined hides the row (a build without GIF search). */
    gifsEnabled?: boolean;
}

export default function EditRoomModal({ isOpen, onClose, currentName, isPrivate, currentAllowedTypes, cubeType, onSubmit, currentMaxPlayers, participantCount = 0, gifsEnabled }: EditRoomModalProps) {
    const { t } = useTranslation();
    const backdropClose = useBackdropClose(onClose);
    const [name, setName] = useState(currentName);
    const [selectedCubeType, setSelectedCubeType] = useState(cubeType || '333');
    const [privateRoom, setPrivateRoom] = useState(isPrivate);
    const [password, setPassword] = useState('');
    const playerChoices = maxPlayerChoices(participantCount);
    // A room that took people in past its capacity starts from its head count.
    const initialMaxPlayers = Math.max(currentMaxPlayers ?? playerChoices[0], playerChoices[0]);
    const [maxPlayers, setMaxPlayers] = useState(initialMaxPlayers);
    const [gifs, setGifs] = useState(gifsEnabled !== false);
    // The modal stays mounted between openings, and approvals can grow the room while it is
    // closed: start each opening from the room as it is now.
    useEffect(() => {
        if (isOpen) {
            setMaxPlayers(initialMaxPlayers);
            setGifs(gifsEnabled !== false);
        }
    }, [isOpen, initialMaxPlayers, gifsEnabled]);

    // Default all allowed if undefined
    const allTypes = ['keyboard', 'stackmat', 'gantimer', 'qiyitimer', 'smart', 'manual'];
    const proTypes = ['gantimer', 'qiyitimer', 'smart'];
    const [allowedTypes, setAllowedTypes] = useState<string[]>(
        currentAllowedTypes && currentAllowedTypes.length > 0 ? currentAllowedTypes : allTypes
    );

    const toggleType = (type: string) => {
        if (allowedTypes.includes(type)) {
            // Prevent deselecting all types (must have at least one)
            if (allowedTypes.length > 1) {
                setAllowedTypes(allowedTypes.filter(t => t !== type));
            }
        } else {
            setAllowedTypes([...allowedTypes, type]);
        }
    };

    const getTypeName = (type: string) => {
        switch (type) {
            case 'keyboard': return t('rooms.keyboard');
            // The wired engine: allowing it allows StackMat and the QiYi wired timer alike.
            case 'stackmat': return t('quick_controls.wired_timer');
            case 'gantimer': return 'GAN Timer';
            case 'qiyitimer': return t('rooms.qiyi_timer');
            case 'smart': return t('rooms.smart_cube');
            case 'manual': return t('rooms.manual_entry');
            default: return type;
        }
    };

    if (!isOpen) return null;

    return createPortal(
        <div className={b()} {...backdropClose}>
            <div className={b('frame')} onClick={e => e.stopPropagation()}>

                {/* Header */}
                <div className={b('header')}>
                    <h3>{t('rooms.edit_room')}</h3>
                </div>

                {/* Content */}
                <div className="p-6 space-y-6 overflow-y-auto">
                    {/* Room Name */}
                    <div className="space-y-2">
                        <label className={b('label')}>{t('rooms.room_name')}</label>
                        <input
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className={b('input')}
                            placeholder={t('rooms.room_name_placeholder')}
                        />
                    </div>



                    {/* Cube Type Selector */}
                    <div className="space-y-2">
                        <label className={b('label')}>{t('rooms.cube_type')}</label>
                        <FancyDropdown
                            value={selectedCubeType}
                            onValueChange={setSelectedCubeType}
                            options={ALLOWED_CUBE_TYPES.map((ct) => {
                                const info = getCubeTypeInfoById(ct);
                                return { value: ct, label: info ? info.name : ct.toUpperCase() };
                            })}
                            triggerLabel={getCubeTypeInfoById(selectedCubeType)?.name || selectedCubeType.toUpperCase()}
                            ariaLabel={t('rooms.cube_type')}
                            noTriggerStyles
                            className={`${b('input')} flex items-center justify-between gap-2`}
                        />
                    </div>

                    {/* Capacity */}
                    {currentMaxPlayers !== undefined && (
                        <div className="space-y-2">
                            <label className={b('label')}>{t('create_room.max_players')}</label>
                            <FancyDropdown
                                value={String(maxPlayers)}
                                onValueChange={(v) => setMaxPlayers(parseInt(v, 10))}
                                options={playerChoices.map((n) => ({ value: String(n), label: `${n} ${t('create_room.players_suffix')}` }))}
                                triggerLabel={`${maxPlayers} ${t('create_room.players_suffix')}`}
                                ariaLabel={t('create_room.max_players')}
                                noTriggerStyles
                                className={`${b('input')} flex items-center justify-between gap-2`}
                            />
                        </div>
                    )}

                    {/* Private Toggle */}
                    <label className="flex items-center gap-3 cursor-pointer">
                        <Switch on={privateRoom} onChange={setPrivateRoom} />
                        <span className="text-sm font-medium text-text">{t('rooms.private_room_q')}</span>
                    </label>

                    {/* GIFs in this room's chat: off also hides those already sent. */}
                    {gifsEnabled !== undefined && (
                        <label className="flex items-center gap-3 cursor-pointer">
                            <Switch on={gifs} onChange={setGifs} />
                            <span className="text-sm font-medium text-text">{t('gif.room_setting')}</span>
                        </label>
                    )}

                    {/* Password Input */}
                    {privateRoom && (
                        <div className="space-y-2 animate-fadeIn">
                            <label className={b('label')}>{t('rooms.new_password')}</label>
                            <div className="relative">
                                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-text/[0.72]" size={16} />
                                <input
                                    type="password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className={b('input', { icon: true })}
                                    placeholder={t('rooms.new_password_placeholder')}
                                />
                            </div>
                        </div>
                    )}

                    {/* Allowed Timer Types */}
                    <div className={`${b('rule')} space-y-3`}>
                        <label className={b('label')}>{t('rooms.allowed_timer_types')}</label>
                        <div className="grid grid-cols-1 gap-2">
                            {allTypes.map(type => (
                                <div
                                    key={type}
                                    onClick={() => toggleType(type)}
                                    className={b('option', { on: allowedTypes.includes(type) })}
                                >
                                    <span className="text-sm font-medium flex items-center gap-2">
                                        {getTypeName(type)}
                                        {proTypes.includes(type) && <ProTag />}
                                    </span>
                                    <div className={b('tick', { on: allowedTypes.includes(type) })}>
                                        {allowedTypes.includes(type) && <Check size={12} weight="bold" />}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <div className={b('footer')}>
                    <Button gray onClick={onClose}>
                        {t('rooms.cancel')}
                    </Button>
                    <Button onClick={() => {
                        if (selectedCubeType !== cubeType) {
                            if (!window.confirm(t('rooms.cube_change_warning'))) {
                                return;
                            }
                        }
                        onSubmit(
                            name,
                            privateRoom,
                            password.trim(),
                            allowedTypes,
                            selectedCubeType,
                            maxPlayers !== initialMaxPlayers ? maxPlayers : undefined,
                            gifsEnabled !== undefined && gifs !== (gifsEnabled !== false) ? gifs : undefined
                        );
                        onClose();
                    }} primary>
                        {t('rooms.save')}
                    </Button>
                </div>
            </div>
        </div>,
        document.body
    );
}
