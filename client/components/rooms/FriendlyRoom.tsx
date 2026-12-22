import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useHistory } from 'react-router-dom';
import { socketClient } from '../../util/socket/socketio';
import {
    FriendlyRoomData,
    FriendlyRoomClientEvent,
    FriendlyRoomServerEvent,
    FriendlyRoomSolveData,
    FriendlyRoomParticipantData,
    JoinFriendlyRoomInput,
    SessionTakeoverPayload,
    AlreadyInOtherRoomPayload,
    EditFriendlyRoomSolveInput,
    FriendlyRoomConst,
    FriendlyRoomChatMessage,
    FriendlyRoomJoinSignal,
    FriendlyRoomJoinRequestData,
    JoinRequestsPayload,
    JoinRequestResolvedPayload,
} from '../../../shared/friendly_room';
import Button from '../common/button/Button';
import { useMe } from '../../util/hooks/useMe';
import { useGeneral } from '../../util/hooks/useGeneral';
import { getDailyGoalStorage } from '../daily-goal/helpers/storage';
import { fetchRoomSolveCounts } from '../daily-goal/helpers/room-solves';
import { useSettings } from '../../util/hooks/useSettings';
import { setSetting, setSettings } from '../../db/settings/update';
import OfflineGuard from '../common/offline_guard/OfflineGuard';
import RoomParticipants from './RoomParticipants';
import RoomChat from './RoomChat';
import PasswordModal from './PasswordModal';
import SessionTakeoverModal from './SessionTakeoverModal';
import AlreadyInOtherRoomModal from './AlreadyInOtherRoomModal';
import RoomTable from './RoomTable';
import ScrambleVisual from '../modules/scramble/ScrambleVisual';
import RoomTimerOverlay from './RoomTimerOverlay';
import LeftSettingsDrawer from '../layout/nav/left_settings_drawer/LeftSettingsDrawer';
import EditRoomModal from './EditRoomModal';
import EditSolveModal from './EditSolveModal';
import EditRoomDropdown from './EditRoomDropdown';
import ManageUsersModal from './ManageUsersModal';
import { FriendlyRoomRole, getFriendlyRoomRole, canManageRoom } from '../../../shared/friendly_room/roles';
import { looksLikeRoomId, roomPath } from '../../../shared/friendly_room/slug';
import { List, PencilSimple, Users, ArrowCounterClockwise, Trash, BluetoothConnected, Bluetooth, CheckCircle, CircleNotch, Check, MusicNote, Gear } from 'phosphor-react';
import RoomMusicPlayer from './RoomMusicPlayer';
import {openProOnlyModal} from '../common/pro_only/openProOnlyModal';
import { getTimeString, convertTimeStringToSeconds } from '../../util/time';
import { toastError } from '../../util/toast';
import { resourceUri } from '../../util/storage';
import { connectGanTimer, GanTimerConnection, GanTimerState } from '../timer/time_display/gantimer/ganTimerConnection';
import { connectQiyiTimer, QiyiTimerConnection } from '../timer/time_display/qiyitimer/qiyiTimerConnection';
import TimerTypePicker from '../timer/header_control/TimerTypePicker';
import SettingsDropdown from '../quick-controls/SettingsDropdown';
import { openModal, closeModal } from '../../actions/general';
import BleScanningModal from '../timer/smart_cube/ble_scanning_modal/BleScanningModal';
import BluetoothErrorMessage from '../timer/common/BluetoothErrorMessage';
import { isNative } from '../../util/platform';
import {getSmartCubeManager} from '../../util/smart_cube/connection_manager';
import { useNormalizeTimerType } from '../timer/helpers/timer_type_support';
import { useSmartPuzzleMatch, smartPuzzleLabel } from '../timer/helpers/smart_puzzle';
import { setTimerParams } from '../timer/helpers/params';
import { applySmartCubeTimeOffset, getSmartCubeTimeOffset } from '../timer/helpers/smart_time_offset';
import { SmartTurn } from '../../util/smart_scramble';
import { SmartSolveEngine, SmartEngineEvent } from '../../util/smart_cube';
import { recordEngineEvent } from '../../util/smart_cube/telemetry';
import SmartCubeView, { SmartCubeViewHandle } from '../timer/smart_cube/cube_view/SmartCubeView';
import NotificationLog, { NotificationItem } from './NotificationLog';
import RoomStatsPanel from './RoomStatsPanel';
import JoinRequestBanner from './JoinRequestBanner';
import AbortSolveOverlay from '../timer/smart_cube/abort_solve/AbortSolveOverlay';
import ReactDOM from 'react-dom';
import { isPro } from '../../lib/pro';
import { PRO_GATED_TIMER_TYPES } from '../timer/helpers/pro_timer_types';
import ScrambleMoveList, { isGreenBaseColor } from '../timer/time_display/timer_scramble/smart_scramble/ScrambleMoveList';
import { useRoomClimate } from './climate/useRoomClimate';
import { useClimateMood } from './climate/useClimateMood';
import { climateEventText } from './climate/climate_text';
import RoomClimateControl from './climate/RoomClimateControl';
import RoomClimateEffects from './climate/RoomClimateEffects';
import RoomClimateDrama from './climate/RoomClimateDrama';
import { RoomChatSystemLine } from './RoomChat';
import { isGifSearchAvailable } from '../../lib/klipy';
import './FriendlyRoom.scss';
import { soundAllowed } from '../../lib/sounds';

interface ParamsType {
    // The /rooms/<segment> URL carries a slug ("cuma-aksami-yarisi"), or a raw id for
    // rooms created before slugs shipped and for links shared back then.
    roomId: string;
}

// Helper to get socket with any cast
const getSocket = () => socketClient() as any;

// Bluetooth connect button glassmorphism class — mobile has white text on blue bar, desktop has text-color on dark bar.
function connectButtonClass(connected: boolean, connecting: boolean): string {
    const base = 'flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-all border backdrop-blur-sm';
    if (connecting) {
        return `${base} cursor-wait bg-white/10 md:bg-text/[0.08] border-white/20 md:border-text/[0.15] text-white md:text-text`;
    }
    if (connected) {
        return `${base} bg-green-500/25 hover:bg-green-500/35 border-green-400/40 hover:border-green-400/60 text-white md:text-text`;
    }
    return `${base} bg-white/15 hover:bg-white/25 md:bg-text/[0.08] md:hover:bg-text/[0.15] border-white/20 hover:border-white/35 md:border-text/[0.15] md:hover:border-text/[0.25] text-white md:text-text`;
}

// Throttle delay for status updates (ms)
const STATUS_THROTTLE_MS = 100;

export default function FriendlyRoom() {
    return (
        <OfflineGuard>
            <FriendlyRoomContent />
        </OfflineGuard>
    );
}

function FriendlyRoomContent() {
    const { t, i18n } = useTranslation();
    const { roomId: roomKey } = useParams<ParamsType>();
    const history = useHistory();
    const me = useMe();
    const userIsPro = isPro(me);
    const dispatch = useDispatch();

    // Slug -> id resolution. Every socket event below still speaks raw ids, so the URL
    // segment is translated exactly once and the rest of the component is unchanged.
    // An id URL needs no round-trip; a slug URL waits for ROOM_KEY_RESOLVED.
    const [resolved, setResolved] = useState<{ id: string; slug: string | null } | null>(
        () => (looksLikeRoomId(roomKey) ? { id: roomKey, slug: null } : null)
    );
    // A resolution is valid for both URL forms of the same room, so the canonical-URL
    // rewrite below does not invalidate it. A different room in the URL zeroes roomId
    // and re-triggers resolution.
    const roomId = resolved && (roomKey === resolved.id || roomKey === resolved.slug) ? resolved.id : '';

    const [room, setRoom] = useState<FriendlyRoomData | null>(null);
    // Mirror of `room` for socket handlers: the listener effect only re-binds on
    // [roomId, history, me], so reading `room` from its closure would give stale data.
    const roomRef = useRef<FriendlyRoomData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [needsPassword, setNeedsPassword] = useState(false);
    const [takenOver, setTakenOver] = useState(false);
    const [alreadyInRoom, setAlreadyInRoom] = useState<{ id: string; slug: string | null; name: string } | null>(null);
    // Joining a full room asks its owner first. This is the asking side: waiting for an
    // answer, turned down, or the request lapsed unanswered.
    const [joinRequestState, setJoinRequestState] = useState<'pending' | 'rejected' | 'expired' | null>(null);
    const joinRequestStateRef = useRef(joinRequestState);
    joinRequestStateRef.current = joinRequestState;
    // Last password typed for this room. A join sent again (reconnect while waiting, retry)
    // has to carry it, since the request is only made once the password checks out.
    const joinPasswordRef = useRef<string | undefined>(undefined);
    // The answering side: who is waiting to get in. Only owners and moderators are sent this.
    const [joinRequests, setJoinRequests] = useState<FriendlyRoomJoinRequestData[]>([]);
    const [editModalOpen, setEditModalOpen] = useState(false);
    // Desktop edit popover (EditRoomDropdown) open state — shared so the cube-type chip can open the same popover
    const [editPopoverOpen, setEditPopoverOpen] = useState(false);
    const [manageUsersModalOpen, setManageUsersModalOpen] = useState(false);
    const [userStatuses, setUserStatuses] = useState<{ [userId: string]: string }>({});
    const [mobileTab, setMobileTab] = useState<'timer' | 'chat'>('timer');
    const [notifications, setNotifications] = useState<NotificationItem[]>([]);

    // Solve the user is currently correcting (their own most recent one)
    const [editingSolve, setEditingSolve] = useState<FriendlyRoomSolveData | null>(null);

    // Music player state
    const [musicPlayerOpen, setMusicPlayerOpen] = useState(false);

    // Host menu state
    const [hostMenuOpen, setHostMenuOpen] = useState(false);
    const hostMenuRef = useRef<HTMLDivElement>(null);

    // Responsive state
    const [isMobile, setIsMobile] = useState(window.innerWidth < 768); // md breakpoint
    // Gear (SettingsDropdown) vs left drawer (LeftSettingsDrawer) split has to agree with
    // the SAME threshold SettingsDropdown's CSS hides its trigger at ($bp-lg / 1024, see
    // SettingsDropdown.scss) and EdgeDrawer's own visibility check (global mobile_mode).
    // Using the 768px `isMobile` above for this decision left a 768-1024px tablet band
    // where SettingsDropdown was chosen but its trigger was CSS-hidden, and the drawer
    // was never mounted, so quick settings were unreachable. mobile_mode is kept in sync
    // at 1024 by HeaderNav (see util/is-mobile-viewport.ts), so this stays consistent.
    const mobileMode = useGeneral('mobile_mode');

    // Klima Kavgası: the room's climate, its chat lines and the name-row mood.
    const climateEffectsOn = useSettings('room_climate_effects') !== false;
    const climateSoundOn = useSettings('room_climate_sound') !== false;
    const joinedRoom = !!room && !!me && room.participants.some((p) => p.user_id === me.id);
    const climate = useRoomClimate(roomId, me?.id, joinedRoom, climateSoundOn);
    const climateMood = useClimateMood(climate.state, climate.serverNow, climateEffectsOn);
    // The GIF row in the room settings. After mount only: the key is a client build define.
    const [gifSearchOn, setGifSearchOn] = useState(false);
    useEffect(() => setGifSearchOn(isGifSearchAvailable()), []);
    const climateLines = useMemo<RoomChatSystemLine[]>(
        () =>
            climate.lines.flatMap((line) => {
                const text = climateEventText(t, i18n.language, line.event);
                return text ? [{ id: line.id, at: line.at, text }] : [];
            }),
        [climate.lines, t, i18n.language]
    );
    const climateHolderId = climate.state?.holder_id ?? null;
    const climateProKey = climate.state?.pro_user_ids.join() ?? '';
    const tableClimate = useMemo(
        () => ({ holderId: climateHolderId, proIds: climateProKey ? climateProKey.split(',') : [], mood: climateMood }),
        [climateHolderId, climateProKey, climateMood]
    );

    useEffect(() => {
        const handleResize = () => setIsMobile(window.innerWidth < 768);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // Unread chat messages, shown as a count on the mobile Chat tab. The tab bar only
    // exists on mobile in an ACTIVE room; everywhere else the chat is on screen already,
    // so nothing can be unread. `chatVisibleRef` is kept in sync by the `chatHidden`
    // effect further down — the socket handler outlives any single render and has to read
    // current visibility, not whatever was captured when it was created.
    const [unreadChat, setUnreadChat] = useState(0);
    const chatVisibleRef = useRef(true);

    function handleChatMessage(message: FriendlyRoomChatMessage) {
        // Your own message is echoed back to you by the server — never unread.
        if (chatVisibleRef.current || message.user_id === me?.id) return;
        setUnreadChat((count) => count + 1);
    }

    // Leaving the room does NOT disconnect the smart cube: the link belongs to the app, not
    // to this page, and a user stepping out of a room to check something should not have to
    // pair again. The QiYi timer is still page-owned and still released here.
    useEffect(() => {
        return () => {
            disconnectQiyiTimer();
        };
    }, []);

    // Handle click outside for host menu
    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (hostMenuRef.current && !hostMenuRef.current.contains(event.target as Node)) {
                setHostMenuOpen(false);
            }
        }
        document.addEventListener("mousedown", handleClickOutside);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
        };
    }, []);

    // Manual entry state
    const [manualTimeInput, setManualTimeInput] = useState('');
    const [manualTimeError, setManualTimeError] = useState(false);
    const [penalties, setPenalties] = useState({ AUF: false, DNF: false, inspection: false });
    const [manualInspecting, setManualInspecting] = useState(false);
    const [manualInspectionTime, setManualInspectionTime] = useState(15000); // ms
    const manualInspectionRef = useRef<NodeJS.Timeout | null>(null);
    const manualInspectionStartRef = useRef<number | null>(null);
    const manualTimeInputRef = useRef<HTMLInputElement>(null); // Manual input ref
    const prevTimerTypeRef = useRef<string | null>(null); // Track previous timer type

    // Settings
    const manualEntry = useSettings('manual_entry');
    const smartCubeMoveOrderFix = useSettings('smart_cube_move_order_fix');
    // The Magnet Timer and the Kamera Timer have no room path (the room runs RoomTimerOverlay,
    // not KeyWatcher), so they read as the touch/keyboard timer here. Read only: the user's
    // choice is kept for the timer page instead of being rewritten by the allow-list effect below.
    const storedTimerType = useSettings('timer_type');
    const timerType = storedTimerType === 'magnet' || storedTimerType === 'camera' || storedTimerType === 'watch' ? 'keyboard' : storedTimerType;
    const inspection = useSettings('inspection');
    const inspectionDelay = useSettings('inspection_delay');
    const timerDecimalPoints = useSettings('timer_decimal_points');
    const isManualMode = manualEntry && timerType !== 'smart';
    // Green-based themes: flash matched scramble moves in blue so they stay
    // distinguishable from the green scramble text.
    const useBlueMatch = isGreenBaseColor(useSettings('text_color'));

    // GAN Timer connection state
    const [ganTimerConnected, setGanTimerConnected] = useState(false);


    // Settings Persistence Note:
    // We previously forced default settings (inspection: true) here on room join.
    // This was removed to allow user preferences to persist across rooms and sessions.
    // The global default for inspection is 'false', so it will be off by default unless enabled by the user.

    // Check and enforce allowed timer types
    useEffect(() => {
        if (!room?.allowed_timer_types) return;

        // Define current effective type
        let currentTypeKey: string = timerType;
        if (manualEntry) currentTypeKey = 'manual';

        // Check if allowed
        if (room.allowed_timer_types.length > 0 && !room.allowed_timer_types.includes(currentTypeKey)) {
            // Find first allowed valid type to switch to
            // Priority: keyboard -> manual -> stackmat -> smart -> gantimer -> qiyitimer
            const allTypes = ['keyboard', 'manual', 'stackmat', 'smart', 'gantimer', 'qiyitimer'];
            // Never auto-select a Pro-gated type for a free user: the Pro effect below
            // would immediately push it back to keyboard, and the two would ping-pong.
            const selectable = userIsPro ? allTypes : allTypes.filter(t => !PRO_GATED_TIMER_TYPES.has(t));
            const targetType = selectable.find(t => room.allowed_timer_types.includes(t));
            // Room only allows types this user cannot use — leave the setting alone
            // rather than fighting the Pro guard.
            if (!targetType) return;

            // One write: both keys share the platform prefs blob, which the server
            // overwrites rather than merges, so two calls race.
            if (targetType === 'manual') {
                setSetting('manual_entry', true);
            } else {
                setSettings({manual_entry: false, timer_type: targetType as any});
            }
            // Notify user once
            // toastError(`Timer türü bu oda için "${targetType}" olarak değiştirildi.`);
        }
    }, [room?.allowed_timer_types, timerType, manualEntry, userIsPro]);

    // Enforce Pro gating at runtime, not only in the timer type picker.
    // The picker disables smart/gantimer/qiyitimer for non-Pro users inside rooms,
    // but `timer_type` is a global setting: a free user could pick "smart" on the
    // timer page (where it is not gated) and carry it into a room. Downgrade here.
    useEffect(() => {
        if (userIsPro) return;
        if (!PRO_GATED_TIMER_TYPES.has(timerType)) return;

        // Drop the live BLE connection too — switching the type alone hides the UI
        // but would leave the device paired and draining battery.
        if (timerType === 'smart') {
            disconnectSmartCube();
        } else if (timerType === 'gantimer') {
            disconnectGanTimer();
        } else if (timerType === 'qiyitimer') {
            disconnectQiyiTimer();
        }
        setSettings({manual_entry: false, timer_type: 'keyboard'});
    }, [userIsPro, timerType]);

    // When the room's puzzle changes, reset an input it cannot support. Shared with
    // the timer page so the two cannot drift; this used to be the only place in the
    // app that did it, and it only covered the smart cube — the virtual cube was
    // never handled here at all.
    useNormalizeTimerType(room?.cube_type, (room as any)?.scramble_subset ?? null, () =>
        disconnectSmartCube()
    );

    // The input pickers judge support against the room's puzzle, not the timer page's.
    const roomSubset: string | null = (room as any)?.scramble_subset ?? null;
    const roomPuzzleMatch = useSmartPuzzleMatch(room?.cube_type, roomSubset);
    const roomPuzzle = useMemo(
        () => (room?.cube_type ? {cubeType: room.cube_type, scrambleSubset: roomSubset} : undefined),
        [room?.cube_type, roomSubset]
    );

    // When timer type changes from smart cube to another type, disconnect Bluetooth
    useEffect(() => {
        // If previous type was 'smart' and now it's something else, disconnect
        if (prevTimerTypeRef.current === 'smart' && timerType !== 'smart') {
            disconnectSmartCube();
        }

        // QiYi: disconnect on type change
        if (prevTimerTypeRef.current === 'qiyitimer' && timerType !== 'qiyitimer') {
            disconnectQiyiTimer();
        }

        // GAN: same cleanup — without this the timer stayed paired after switching away.
        if (prevTimerTypeRef.current === 'gantimer' && timerType !== 'gantimer') {
            disconnectGanTimer();
        }

        // Save current timer type
        prevTimerTypeRef.current = timerType;
    }, [timerType]);

    const [ganTimerConnecting, setGanTimerConnecting] = useState(false);
    const ganTimerRef = useRef<GanTimerConnection | null>(null);

    // QiYi Timer connection state
    const [qiyiTimerConnected, setQiyiTimerConnected] = useState(false);
    const [qiyiTimerConnecting, setQiyiTimerConnecting] = useState(false);
    const qiyiTimerRef = useRef<QiyiTimerConnection | null>(null);

    const handleConnectGanTimer = async () => {
        if (ganTimerConnecting) return;
        setGanTimerConnecting(true);

        if (isNative()) {
            dispatch(openModal(
                <BleScanningModal
                    mode="gantimer"
                    onCancel={() => {
                        dispatch(closeModal());
                        setGanTimerConnecting(false);
                    }}
                />,
                {
                    position: 'bottom',
                    hideCloseButton: true,
                    disableBackdropClick: true,
                }
            ));
        }

        try {
            const conn = await connectGanTimer();
            if (isNative()) {
                dispatch(closeModal());
            }
            ganTimerRef.current = conn;
            setGanTimerConnected(true);
            // Device dropped (out of range, powered off): clear the header button too.
            conn.events$.subscribe((event) => {
                if (event.state === GanTimerState.DISCONNECT && ganTimerRef.current === conn) {
                    ganTimerRef.current = null;
                    setGanTimerConnected(false);
                }
            });
        } catch (err) {
            console.error('GAN Timer connection failed:', err);
            if (isNative()) {
                dispatch(closeModal());
            }
        } finally {
            setGanTimerConnecting(false);
        }
    };

    const disconnectGanTimer = () => {
        if (ganTimerRef.current) {
            ganTimerRef.current.disconnect();
            ganTimerRef.current = null;
        }
        setGanTimerConnected(false);
    };

    const handleConnectQiyiTimer = async () => {
        if (qiyiTimerConnecting) return;
        setQiyiTimerConnecting(true);

        if (isNative()) {
            dispatch(openModal(
                <BleScanningModal
                    mode="qiyitimer"
                    onCancel={() => {
                        dispatch(closeModal());
                        setQiyiTimerConnecting(false);
                    }}
                />,
                {
                    position: 'bottom',
                    hideCloseButton: true,
                    disableBackdropClick: true,
                }
            ));
        }

        try {
            const conn = await connectQiyiTimer();
            if (isNative()) {
                dispatch(closeModal());
            }
            qiyiTimerRef.current = conn;
            setQiyiTimerConnected(true);
        } catch (err) {
            console.error('QiYi Timer connection failed:', err);
            if (isNative()) {
                dispatch(closeModal());
            }
        } finally {
            setQiyiTimerConnecting(false);
        }
    };

    const disconnectQiyiTimer = () => {
        if (qiyiTimerRef.current) {
            qiyiTimerRef.current.disconnect();
            qiyiTimerRef.current = null;
        }
        setQiyiTimerConnected(false);
    };

    // Smart Cube connection state - read from Redux store
    const reduxSmartTurns = useSelector((state: any) => state.timer?.smartTurns || []);
    const reduxSmartCubeConnected = useSelector((state: any) => state.smartCube?.smartCubeConnected || false);
    const reduxSmartCanStart = useSelector((state: any) => state.timer?.smartCanStart || false);
    const reduxTimeStartedAt = useSelector((state: any) => state.timer?.timeStartedAt || null);
    const reduxInInspection = useSelector((state: any) => state.timer?.inInspection || false);
    const reduxSolving = useSelector((state: any) => state.timer?.solving || false);
    const reduxFinalTime = useSelector((state: any) => state.timer?.finalTime || 0);
    const reduxSmartSolvedState = useSelector((state: any) => state.smartCube?.smartSolvedState || 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB');
    const reduxSmartPhysicallySolved = useSelector((state: any) => state.smartCube?.smartPhysicallySolved || false);
    const reduxLastSmartMoveTime = useSelector((state: any) => state.timer?.lastSmartMoveTime || 0);
    const reduxSmartStateSeq = useSelector((state: any) => state.smartCube?.smartStateSeq || 0);
    const reduxSmartCubeScanError = useSelector((state: any) => state.timer?.smartCubeScanError || null);
    // The cube's own report of its physical state. Rooms ignored this for years and
    // trusted the move stream alone, which is why a single dropped BLE packet left the
    // timer running forever.
    const reduxSmartCurrentState = useSelector((state: any) => state.smartCube?.smartCurrentState || null);
    const reduxSmartBatteryLevel = useSelector((state: any) => state.smartCube?.smartCubeBatteryLevel);
    const reduxSmartGyroSupported = useSelector((state: any) => state.smartCube?.smartGyroSupported || false);

    const [smartCubeConnecting, setSmartCubeConnecting] = useState(false);
    // The Bluetooth link is app-wide: a cube paired on the timer page is already live here,
    // and leaving the room leaves it connected. See util/smart_cube/connection_manager.ts.
    const smartManager = getSmartCubeManager();
    const smartCubeSolveSubmittedRef = useRef(false);
    // Native BLE has no OS-level device chooser: adapter.requestDevice() stays pending until
    // BleScanningModal calls selectScannedDevice. Without the picker a room scan just hangs
    // until the scan timeout, which is why the cube connected on the timer page but not here.
    const smartScanModalOpenRef = useRef(false);

    // Use Redux state for connected status and timer
    const smartCubeConnected = reduxSmartCubeConnected;
    const smartTurns = reduxSmartTurns as SmartTurn[];
    const smartCanStart = reduxSmartCanStart;
    const smartCubeTimeStartedAt = reduxTimeStartedAt;
    const smartCubeInInspection = reduxInInspection;
    const smartCubeSolving = reduxSolving;
    const smartCubeFinalTime = reduxFinalTime;

    const clearSmartBleParams = () => {
        setTimerParams({
            smartCubeScanning: false,
            smartCubeConnecting: false,
            smartCubeScanError: null,
            smartCubeConnectStep: null,
            smartScanDevices: [],
        });
    };

    const closeSmartScanModal = () => {
        if (!smartScanModalOpenRef.current) return;
        smartScanModalOpenRef.current = false;
        dispatch(closeModal());
    };

    const cancelSmartScan = () => {
        smartManager.cancelScan();
        closeSmartScanModal();
        clearSmartBleParams();
        setSmartCubeConnecting(false);
    };

    const retrySmartScan = () => {
        // alertScanning resets the picker's phase; failures come back through alertScanError.
        void smartManager.connect(false, 'room');
    };

    /**
     * Rescan with the name filters off, offered from the failure screen. The filtered scan
     * can only show cubes whose advertised name is already known, so an unlisted model is
     * indistinguishable from one that is switched off.
     */
    const showAllSmartDevices = () => {
        clearSmartBleParams();
        void smartManager.connect(true, 'room');
    };

    const handleConnectSmartCube = async () => {
        if (smartCubeConnecting || smartCubeConnected) return;
        setSmartCubeConnecting(true);

        if (!isNative()) {
            const available = !!navigator.bluetooth && (await navigator.bluetooth.getAvailability());
            if (!available) {
                setSmartCubeConnecting(false);
                dispatch(openModal(<BluetoothErrorMessage />));
                return;
            }
        }

        // Opened on every platform. On web the scan runs inside Chrome's own picker and this
        // sits behind it, unseen until the picker closes — which is when a user whose cube was
        // never listed needs somewhere to go.
        // Wipe leftovers from an earlier session so the picker never opens on a stale error.
        clearSmartBleParams();
        smartScanModalOpenRef.current = true;
        dispatch(openModal(
            <BleScanningModal
                mode="smartcube"
                onCancel={cancelSmartScan}
                onRetry={retrySmartScan}
                onShowAllDevices={showAllSmartDevices}
            />,
            {
                position: 'bottom',
                hideCloseButton: true,
                disableBackdropClick: true,
            }
        ));

        // connect() swallows its own failures and reports them through the alert* callbacks
        // (which feed the picker); the result only distinguishes the one case the caller has
        // to explain, which is a different cube already holding the link.
        const result = await smartManager.connect(false, 'room');
        if (!result.ok && result.reason === 'already_connected') {
            // The scan never started, so nothing else will take the picker down.
            closeSmartScanModal();
            toastError(t('smart_cube.already_connected', {name: result.deviceName || ''}));
        }
        setSmartCubeConnecting(false);
    };

    // Explicit disconnect only: the timer type moving off "smart", a room whose puzzle the
    // cube cannot track, the gear menu's Disconnect, and a session takeover. Never on unmount.
    const disconnectSmartCube = () => {
        closeSmartScanModal();
        void smartManager.disconnect();
        setSmartOutOfSync(false);
        setSmartCubeConnecting(false);
    };

    // Connection established — alertConnected already closed the picker, so only drop our handle.
    // Dispatching closeModal() again here would pop whatever modal the user opened next.
    useEffect(() => {
        if (smartCubeConnected) {
            smartScanModalOpenRef.current = false;
        }
    }, [smartCubeConnected]);

    // Surface wrong-MAC handshake failures on web (native shows the picker's error state instead).
    // Without this the cube would silently fail after the watchdog.
    useEffect(() => {
        if (reduxSmartCubeScanError === 'wrong_mac' && !isNative()) {
            toastError(t('smart_cube.wrong_mac_desc'));
            setTimerParams({
                smartCubeScanError: null,
                smartCubeScanning: false,
                smartCubeConnecting: false,
            });
            setSmartCubeConnecting(false);
        }
    }, [reduxSmartCubeScanError]);

    // ========== SMART CUBE TIMER LOGIC ==========
    // This replicates SmartCube.tsx checkForStartAfterTurn logic for rooms

    // Local state for smart cube timing
    const [smartScrambleCompletedAt, setSmartScrambleCompletedAt] = useState<Date | null>(null);
    const [smartInspecting, setSmartInspecting] = useState(false);
    const [smartInspectionTime, setSmartInspectionTime] = useState(15);
    const [smartTiming, setSmartTiming] = useState(false);
    const [smartTimerStartedAt, setSmartTimerStartedAt] = useState<number | null>(null);
    const [smartReviewing, setSmartReviewing] = useState(false);
    const [smartFinalTime, setSmartFinalTime] = useState(0);
    const [smartStats, setSmartStats] = useState<{ turns: number; tps: number } | null>(null);
    const [smartWarning, setSmartWarning] = useState<string | undefined>(undefined);
    // AbortSolve state
    const [showAbortDialog, setShowAbortDialog] = useState(false);
    const [abortResetCount, setAbortResetCount] = useState(0);
    const [smartAbortVisible, setSmartAbortVisible] = useState(false);
    const [needsCubeReset, setNeedsCubeReset] = useState(false);
    const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const INACTIVITY_TIMEOUT_MS = 5000;
    const smartInspectionIntervalRef = useRef<NodeJS.Timeout | null>(null);
    // Correction hint produced by the engine ("do D2 to get back on track").
    const [smartUndoMoves, setSmartUndoMoves] = useState<string[] | null>(null);
    const [smartOutOfSync, setSmartOutOfSync] = useState(false);
    // Per-move scramble match from the engine. Deriving it here from the raw turn stream
    // is what let the display disagree with the matcher that decides when a scramble ends.
    const [smartMatchStatus, setSmartMatchStatus] = useState<('perfect' | 'half' | 'wrong' | 'pending')[]>([]);
    const [smartCubeMenuOpen, setSmartCubeMenuOpen] = useState(false);
    const roomCubeViewRef = useRef<SmartCubeViewHandle>(null);

    // Throttled status update
    const lastStatusRef = useRef<string>('');
    const statusTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    const handleStatusChange = useCallback((status: string) => {
        // Skip if same status
        if (status === lastStatusRef.current) return;

        // Clear any pending timeout
        if (statusTimeoutRef.current) {
            clearTimeout(statusTimeoutRef.current);
        }

        // Throttle the emit
        statusTimeoutRef.current = setTimeout(() => {
            lastStatusRef.current = status;
            getSocket().emit(FriendlyRoomClientEvent.SEND_STATUS, roomId, status);
        }, STATUS_THROTTLE_MS);
    }, [roomId]);

    // 2. Handle Inspection Setting Change
    useEffect(() => {
        if (!inspection && smartInspecting) {
            setSmartInspecting(false);
            if (smartInspectionIntervalRef.current) clearInterval(smartInspectionIntervalRef.current);
            setSmartInspectionTime(inspectionDelay ?? 15);
        }
    }, [inspection, smartInspecting]);

    // Audio ref
    const successAudioRef = useRef<HTMLAudioElement | null>(null);

    useEffect(() => {
        try {
            successAudioRef.current = new Audio(resourceUri('audio/success.mp3'));
            successAudioRef.current.load();
        } catch (e) {
            console.error('Audio init error', e);
        }
    }, []);

    // ── Smart cube engine ──
    // The same engine the timer page drives. Rooms used to carry a hand-copied snapshot
    // of the timer's rules that had drifted years behind: no facelets cross-check, no
    // safety nets, its own correction maths. Every difference between the two pages was
    // a bug users hit here and not there.
    const engineRef = useRef<SmartSolveEngine | null>(null);
    const engineEventRef = useRef<(event: SmartEngineEvent) => void>(() => { /* set below */ });

    if (!engineRef.current) {
        engineRef.current = new SmartSolveEngine(
            (event) => engineEventRef.current(event),
            { solvedState: reduxSmartSolvedState, moveOrderFix: smartCubeMoveOrderFix, puzzle: roomPuzzleMatch.cube }
        );
    }

    // The timer page does the same. Kept in sync rather than baked in at construction so
    // toggling the setting takes effect without rebuilding the engine mid-session.
    useEffect(() => {
        engineRef.current?.setMoveOrderFix(smartCubeMoveOrderFix);
    }, [smartCubeMoveOrderFix]);

    // Assigned every render so the engine, which is created once, always reaches the
    // current closure instead of the one from first mount.
    engineEventRef.current = (event: SmartEngineEvent) => {
        // Field study: batched client-side, dropped server-side unless the site flag is on.
        recordEngineEvent(event, 'room');

        switch (event.type) {
            case 'SCRAMBLE_COMPLETE': {
                setSmartScrambleCompletedAt(new Date(event.at));
                setSmartUndoMoves(null);

                if (successAudioRef.current && soundAllowed('smart_cube_scramble_sound')) {
                    successAudioRef.current.currentTime = 0;
                    successAudioRef.current.play().catch(e => console.warn('Audio play failed:', e));
                }

                if (inspection && !smartInspectionIntervalRef.current) {
                    const inspDelay = inspectionDelay ?? 15;
                    setSmartInspecting(true);
                    setSmartInspectionTime(inspDelay);
                    const inspectionStart = Date.now();
                    smartInspectionIntervalRef.current = setInterval(() => {
                        setSmartInspectionTime(inspDelay - (Date.now() - inspectionStart) / 1000);
                    }, 100);
                }
                break;
            }

            case 'UNDO_MOVES':
                setSmartUndoMoves(event.moves);
                break;

            case 'SCRAMBLE_PROGRESS':
                setSmartMatchStatus(event.matchStatus);
                break;

            case 'TIMER_START':
                if (smartInspectionIntervalRef.current) {
                    clearInterval(smartInspectionIntervalRef.current);
                    smartInspectionIntervalRef.current = null;
                }
                setSmartInspecting(false);
                setSmartScrambleCompletedAt(null);
                setSmartTiming(true);
                setSmartTimerStartedAt(event.startedAt);
                break;

            case 'SOLVE_COMPLETE': {
                const { result } = event;
                setSmartTiming(false);
                setSmartTimerStartedAt(null);
                // timeMs is already corrected for BLE lag and stamped from the cube's own
                // clock, so a late detection no longer inflates the displayed time.
                // The user's smart cube time offset goes on here, as on the timer page:
                // the review screen shows this value and the submit sends it, so the time
                // shown is the time recorded.
                setSmartFinalTime(applySmartCubeTimeOffset(result.timeMs, getSmartCubeTimeOffset()));
                // HTM, same metric the timer page shows. Raw turn count read higher here and
                // made the same solve look faster in a room than on the timer.
                // TPS stays the engine's, over the measured time, as on the timer page.
                setSmartStats({ turns: result.htmCount, tps: result.tps });
                setSmartReviewing(true);
                if (needsCubeReset) setNeedsCubeReset(false);
                break;
            }

            case 'LATE_SCRAMBLE_MOVE':
                // The turn belongs to the scramble, not the solve. Clearing the stream lets
                // the engine rebuild its tracker from the scramble.
                setTimerParams({ smartTurns: [] });
                break;

            case 'OUT_OF_SYNC':
                setSmartOutOfSync(event.out);
                break;

            case 'TRACKER_RESYNCED':
                // The 3D view is driven by moves, so after a re-anchor it is showing a state
                // that never happened. Replay it to what the cube actually reports.
                roomCubeViewRef.current?.syncToFacelets(event.facelets);
                break;
        }
    };

    // The cube under the engine changed puzzle (a 2x2 replaced a 3x3).
    useEffect(() => {
        engineRef.current?.setPuzzle(roomPuzzleMatch.cube);
    }, [roomPuzzleMatch.cube]);

    // A cube that is not this room's puzzle drives nothing: the engine is parked and fed
    // nothing. When the two agree again it takes the cube as it is and gets the round's scramble.
    const roomEngineParkedRef = useRef(false);
    useEffect(() => {
        const engine = engineRef.current;
        if (!engine) return;
        if (roomPuzzleMatch.mismatch) {
            roomEngineParkedRef.current = true;
            engine.suspend();
            return;
        }
        if (!roomEngineParkedRef.current) return;
        roomEngineParkedRef.current = false;
        engine.resume(smartTurns, reduxSmartCurrentState);
        engine.setScramble(room?.current_scramble || '');
    }, [roomPuzzleMatch.mismatch]);

    // ── Engine inputs ──
    // Each signal gets its own effect so a change in one does not replay the others.
    useEffect(() => {
        if (!roomPuzzleMatch.mismatch) engineRef.current?.setScramble(room?.current_scramble || '');

        // A new round can arrive mid-solve (the host moved on, or reset the room). The engine
        // drops the attempt in setScramble, so the page has to drop it too: leaving
        // smartTiming on with the tick interval cleared froze the overlay on 0.00 for good,
        // since the SOLVE_COMPLETE that ends it can no longer come. A finished but unsaved
        // solve goes as well (saving would file it under the new round), so say so.
        if (smartTiming || smartReviewing) {
            addRoomNotification('INFO', t('rooms.solve_cancelled_new_scramble'));
        }
        setSmartTiming(false);
        setSmartTimerStartedAt(null);
        setSmartScrambleCompletedAt(null);

        setSmartReviewing(false);
        setSmartFinalTime(0);
        setSmartStats(null);
        setSmartInspecting(false);
        setSmartInspectionTime(inspectionDelay ?? 15);
        setSmartUndoMoves(null);

        if (smartInspectionIntervalRef.current) {
            clearInterval(smartInspectionIntervalRef.current);
            smartInspectionIntervalRef.current = null;
        }
    }, [room?.current_scramble]);

    useEffect(() => {
        engineRef.current?.setConnected(smartCubeConnected);
    }, [smartCubeConnected]);

    useEffect(() => {
        if (timerType !== 'smart' || roomPuzzleMatch.mismatch) return;
        engineRef.current?.pushTurns(smartTurns);
    }, [smartTurns, timerType]);

    useEffect(() => {
        if (timerType !== 'smart' || !reduxSmartCurrentState || roomPuzzleMatch.mismatch) return;
        engineRef.current?.pushFacelets(reduxSmartCurrentState);
    }, [reduxSmartStateSeq, timerType]);

    useEffect(() => () => engineRef.current?.dispose(), []);

    // Attach while the room is on screen. Attaching is not connecting: it only tells the
    // manager a page is drawing the cube, which is what keeps the battery poll and the Redux
    // turn mirror at full rate. Detaching on unmount leaves the link up.
    useEffect(() => {
        return smartManager.attach({turnStream: true});
    }, [smartManager]);

    // Review warning: the cube has to be solved before the next scramble can be tracked.
    useEffect(() => {
        setSmartWarning(
            smartReviewing && !reduxSmartPhysicallySolved
                ? t('rooms.solve_cube_for_scramble')
                : undefined
        );
    }, [smartReviewing, reduxSmartPhysicallySolved, t]);

    // 5 seconds inactivity → show abort button
    useEffect(() => {
        if (inactivityTimerRef.current) {
            clearTimeout(inactivityTimerRef.current);
            inactivityTimerRef.current = null;
        }

        // Only when set: this runs on every scramble turn, and a state write after each one
        // made React count a backlog of turns as an endless loop (#185).
        if (!smartTiming || !smartTimerStartedAt) {
            if (smartAbortVisible) setSmartAbortVisible(false);
            if (showAbortDialog) setShowAbortDialog(false);
            return;
        }

        // Hide abort button when new move arrives
        if (smartAbortVisible) {
            setSmartAbortVisible(false);
        }

        inactivityTimerRef.current = setTimeout(() => {
            setSmartAbortVisible(true);
        }, INACTIVITY_TIMEOUT_MS);

        return () => {
            if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
        };
    }, [smartTiming, smartTimerStartedAt, smartTurns.length, abortResetCount]);

    // Broadcast Smart Cube Status
    useEffect(() => {
        if (!smartCubeConnected) return;

        if (smartTiming) {
            handleStatusChange('TIMING');
        } else if (smartInspecting) {
            handleStatusChange('INSPECTING');
        } else if (smartScrambleCompletedAt) {
            handleStatusChange('INSPECTING'); // Show as inspecting when ready
        } else if (smartReviewing) {
            handleStatusChange('SUBMITTING');
        } else {
            handleStatusChange('RESTING');
        }
    }, [smartTiming, smartInspecting, smartScrambleCompletedAt, smartReviewing, smartCubeConnected, handleStatusChange]);


    // The running smart cube time is drawn by RoomTimerOverlay from smartTimerStartedAt
    // (LiveTime). It used to tick into state here every 33 ms, re-rendering the whole room.

    // Scramble-change reset lives in the engine input effect above; keeping a second copy
    // here raced with it (both cleared the same intervals from different render passes).

    // Smart cube solve submission effects are placed after alreadySolvedThisRound is declared

    // Throttled status update


    // Translate the URL segment into a room id (slug URLs only).
    useEffect(() => {
        if (roomId) return;
        if (!roomKey) return;

        const socket = getSocket();

        const onResolved = (payload: { key: string; room_id: string | null; slug: string | null }) => {
            if (payload.key !== roomKey) return;
            if (!payload.room_id) {
                setError(t('rooms.room_not_found'));
                setLoading(false);
                return;
            }
            setResolved({ id: payload.room_id, slug: payload.slug });
        };

        socket.on(FriendlyRoomServerEvent.ROOM_KEY_RESOLVED, onResolved);
        socket.emit(FriendlyRoomClientEvent.RESOLVE_ROOM_KEY, roomKey);

        return () => {
            socket.off(FriendlyRoomServerEvent.ROOM_KEY_RESOLVED, onResolved);
        };
    }, [roomKey, roomId, t]);

    // Learn the slug from room state — an id URL never went through RESOLVE_ROOM_KEY.
    // Must land before the rewrite below, otherwise the new URL would not match the
    // resolution and roomId would flicker back to empty.
    useEffect(() => {
        if (!room) return;
        setResolved((prev) => {
            // Late ROOM_DATA for a room we already navigated away from must not drag the
            // URL back to it.
            if (!prev || prev.id !== room.id) return prev;
            return prev.slug === room.slug ? prev : { id: room.id, slug: room.slug };
        });
    }, [room?.id, room?.slug]);

    // Rewrite an id URL to the canonical slug URL. Legacy rooms have no slug and keep
    // their id in the address bar.
    useEffect(() => {
        if (!resolved?.slug) return;
        if (roomKey === resolved.slug) return;
        history.replace(`/rooms/${resolved.slug}`);
    }, [resolved, roomKey, history]);

    // Reconnect flag: socket reconnect should do full ROOM_DATA hydration
    const isReconnectingRef = useRef(false);

    useEffect(() => {
        roomRef.current = room;
    }, [room]);

    // Solve edits are announced client-side (with t()) instead of via the server's
    // NOTIFICATION event, whose messages are hard-coded Turkish.
    function getParticipantUsername(userId: string): string {
        return roomRef.current?.participants.find((p) => p.user_id === userId)?.username ?? '';
    }

    // Live state of the current round that room data does not carry: everyone's
    // solving/finished badges, this user's manual entry and inspection, a pending cube
    // reset. Cleared when a new round opens and when the room is reset.
    function clearLiveRoundState() {
        setUserStatuses({});
        setManualTimeInput('');
        setManualTimeError(false);
        setManualInspecting(false);
        if (manualInspectionRef.current) {
            clearInterval(manualInspectionRef.current);
            manualInspectionRef.current = null;
        }
        setNeedsCubeReset(false);
    }

    function addRoomNotification(type: string, message: string) {
        setNotifications((prev) => [
            ...prev,
            {
                id: Math.random().toString(36).substr(2, 9),
                type,
                message,
                timestamp: Date.now(),
            },
        ]);
    }

    // Fetch room data
    useEffect(() => {
        // Slug URL: wait for resolution — the server rejects an empty room id anyway,
        // but JOIN_ROOM would surface it as a full-screen error.
        if (!roomId) return;

        const socket = getSocket();

        // Request room data
        socket.emit(FriendlyRoomClientEvent.GET_ROOM, roomId);

        // Listen for room data
        socket.on(FriendlyRoomServerEvent.ROOM_DATA, (roomData: FriendlyRoomData) => {
            setRoom(roomData);
            setLoading(false);
            setNeedsPassword(false);
            setAlreadyInRoom(null);
            setTakenOver(false);
            // Inside the room, however that happened (accepted, or a seat opened while
            // waiting): the request is settled. GET_ROOM also sends this to people who are
            // not in the room yet, so it is only cleared once they are actually listed.
            if (me && roomData.participants.some((p) => p.user_id === me.id)) {
                setJoinRequestState(null);
            }

            // After reconnect, full hydration: reset live statuses, clear manual input/inspection
            if (isReconnectingRef.current) {
                isReconnectingRef.current = false;
                setUserStatuses({});
                setManualTimeInput('');
                setManualTimeError(false);
                setManualInspecting(false);
                if (manualInspectionRef.current) {
                    clearInterval(manualInspectionRef.current);
                    manualInspectionRef.current = null;
                }
            }
        });

        // Listen for errors
        socket.on(FriendlyRoomServerEvent.ERROR, (errorMsg: string) => {
            if (errorMsg === 'Password required') {
                setNeedsPassword(true);
                setLoading(false);
            } else {
                setJoinRequestState(null);
                setError(
                    errorMsg === FriendlyRoomJoinSignal.HARD_LIMIT
                        ? t('rooms.join_request_hard_limit', { max: FriendlyRoomConst.MAX_PLAYERS })
                        : errorMsg
                );
                setLoading(false);
            }
        });

        // The room is full: the server asked its owner instead of refusing.
        socket.on(FriendlyRoomServerEvent.JOIN_REQUEST_PENDING, (data: { room_id: string }) => {
            if (data.room_id !== roomId) return;
            setJoinRequestState('pending');
            setLoading(false);
        });

        socket.on(FriendlyRoomServerEvent.JOIN_REQUEST_RESOLVED, (data: JoinRequestResolvedPayload) => {
            if (data.room_id !== roomId) return;
            if (data.accepted) {
                // The approval is waiting on the server; joining again is what spends it. The
                // waiting screen stays up until ROOM_DATA lists us as a participant.
                const input: JoinFriendlyRoomInput = { room_id: roomId, password: joinPasswordRef.current };
                socket.emit(FriendlyRoomClientEvent.JOIN_ROOM, input);
            } else {
                setJoinRequestState('rejected');
            }
        });

        socket.on(FriendlyRoomServerEvent.JOIN_REQUESTS, (data: JoinRequestsPayload) => {
            if (data.room_id !== roomId) return;
            setJoinRequests(data.requests);
        });

        // Single active session: this device's session was taken over by another device
        socket.on(FriendlyRoomServerEvent.SESSION_TAKEOVER, (_data: SessionTakeoverPayload) => {
            // If BLE is connected, release it so the new device can connect the cube
            try { disconnectSmartCube(); } catch { /* already closed */ }
            try { disconnectGanTimer(); } catch { /* already closed */ }
            try { disconnectQiyiTimer(); } catch { /* already closed */ }
            setTakenOver(true);
            setLoading(false);
        });

        // Single active session: user is already in another room
        socket.on(FriendlyRoomServerEvent.ALREADY_IN_OTHER_ROOM, (data: AlreadyInOtherRoomPayload) => {
            setAlreadyInRoom({ id: data.current_room_id, slug: data.current_room_slug, name: data.current_room_name });
            setLoading(false);
        });

        // Listen for updates
        socket.on(FriendlyRoomServerEvent.PLAYER_JOINED, (data: { room_id: string; participant: FriendlyRoomParticipantData }) => {
            if (data.room_id === roomId) {
                // Optimistic update
                setRoom((prev) => {
                    if (!prev) return prev;
                    const exists = prev.participants.some((p) => p.user_id === data.participant.user_id);
                    if (exists) {
                        return {
                            ...prev,
                            participants: prev.participants.map((p) =>
                                p.user_id === data.participant.user_id ? data.participant : p
                            ),
                        };
                    }
                    return {
                        ...prev,
                        participants: [...prev.participants, data.participant],
                    };
                });

                // Force sync to ensure consistency
                getSocket().emit(FriendlyRoomClientEvent.GET_ROOM, roomId);
            }
        });

        socket.on(FriendlyRoomServerEvent.PLAYER_LEFT, (data: { room_id: string; user_id: string }) => {
            if (data.room_id === roomId) {
                // If I was kicked/left, redirect
                if (me && data.user_id === me.id) {
                    history.push('/rooms');
                    return;
                }

                // Optimistic update
                setRoom((prev) => {
                    if (!prev) return prev;
                    return {
                        ...prev,
                        participants: prev.participants.filter((p) => p.user_id !== data.user_id),
                    };
                });

                // Force sync
                getSocket().emit(FriendlyRoomClientEvent.GET_ROOM, roomId);
            }
        });

        socket.on(FriendlyRoomServerEvent.SCRAMBLE_UPDATED, (data: { room_id: string; scramble: string; scramble_index: number }) => {
            if (data.room_id === roomId) {
                setRoom((prev) => {
                    if (!prev) return prev;
                    const prevHistory = prev.scramble_history ?? [];
                    const filtered = prevHistory.filter(s => s.scramble_index !== data.scramble_index);
                    return {
                        ...prev,
                        current_scramble: data.scramble,
                        scramble_index: data.scramble_index,
                        scramble_history: [
                            ...filtered,
                            { scramble_index: data.scramble_index, scramble: data.scramble },
                        ].sort((a, b) => a.scramble_index - b.scramble_index),
                    };
                });
                clearLiveRoundState();
            }
        });

        // A manager started the room over. ROOM_DATA just before this carried the emptied
        // table and the new round 1; this clears what room data does not hold.
        socket.on(FriendlyRoomServerEvent.ROOM_RESET, (data: { room_id: string; username: string }) => {
            if (data.room_id !== roomId) return;

            clearLiveRoundState();
            addRoomNotification('INFO', t('rooms.reset_notification', { username: data.username }));

            // This user's room solves are gone too, so a goal that counts them drops back
            if (getDailyGoalStorage().count_room_solves) {
                fetchRoomSolveCounts();
            }
        });

        socket.on(FriendlyRoomServerEvent.SOLVE_SUBMITTED, (data: { room_id: string; user_id: string; solve: any }) => {
            if (data.room_id === roomId) {
                setRoom((prev) => {
                    if (!prev) return prev;
                    return {
                        ...prev,
                        participants: prev.participants.map((p) => {
                            if (p.user_id === data.user_id) {
                                return {
                                    ...p,
                                    solves: [...p.solves, data.solve],
                                };
                            }
                            return p;
                        }),
                    };
                });

                // Own solve persisted server-side: refresh the room-solve cache so daily
                // goals + activity reflect it (only when the user opted in).
                if (data.user_id === me?.id && getDailyGoalStorage().count_room_solves) {
                    fetchRoomSolveCounts();
                }
            }
        });

        socket.on(FriendlyRoomServerEvent.SOLVE_UPDATED, (data: { room_id: string; user_id: string; solve: any }) => {
            if (data.room_id !== roomId) return;

            setRoom((prev) => {
                if (!prev) return prev;
                return {
                    ...prev,
                    participants: prev.participants.map((p) => {
                        if (p.user_id !== data.user_id) return p;
                        return {
                            ...p,
                            solves: p.solves.map((s) => (s.id === data.solve.id ? { ...s, ...data.solve } : s)),
                        };
                    }),
                };
            });

            addRoomNotification('INFO', t('rooms.edit_solve.notification_edited', {
                username: getParticipantUsername(data.user_id),
            }));

            // A corrected DNF changes what counts toward daily goals + the activity heatmap.
            if (data.user_id === me?.id && getDailyGoalStorage().count_room_solves) {
                fetchRoomSolveCounts();
            }
        });

        socket.on(FriendlyRoomServerEvent.SOLVE_DELETED, (data: { room_id: string; user_id: string; solve_id: string }) => {
            if (data.room_id !== roomId) return;

            setRoom((prev) => {
                if (!prev) return prev;
                return {
                    ...prev,
                    participants: prev.participants.map((p) => {
                        if (p.user_id !== data.user_id) return p;
                        return {
                            ...p,
                            solves: p.solves.filter((s) => s.id !== data.solve_id),
                        };
                    }),
                };
            });

            addRoomNotification('INFO', t('rooms.edit_solve.notification_deleted', {
                username: getParticipantUsername(data.user_id),
            }));

            if (data.user_id === me?.id && getDailyGoalStorage().count_room_solves) {
                fetchRoomSolveCounts();
            }
        });

        socket.on(FriendlyRoomServerEvent.ROOM_STARTED, (data: { room_id: string; scramble: string; scramble_index: number }) => {
            if (data.room_id === roomId) {
                setRoom((prev) => {
                    if (!prev) return prev;
                    return {
                        ...prev,
                        status: 'ACTIVE',
                        current_scramble: data.scramble,
                        scramble_index: data.scramble_index,
                    };
                });
                // Clear statuses for new round
                setUserStatuses({});
                // Force sync
                getSocket().emit(FriendlyRoomClientEvent.GET_ROOM, roomId);
            }
        });

        socket.on(FriendlyRoomServerEvent.ROOM_DELETED, (deletedRoomId: string) => {
            if (deletedRoomId === roomId) {
                history.push('/rooms');
            }
        });

        // Handle admin change
        socket.on(FriendlyRoomServerEvent.ADMIN_CHANGED, (data: { room_id: string; new_admin_id: string }) => {
            if (data.room_id === roomId) {
                setRoom((prev) => {
                    if (!prev) return prev;
                    // Find the new admin user
                    const newAdmin = prev.participants.find((p) => p.user_id === data.new_admin_id);
                    if (!newAdmin) return prev;
                    return {
                        ...prev,
                        created_by: {
                            id: newAdmin.user_id,
                            username: newAdmin.username,
                        },
                    };
                });
            }
        });

        // Handle user status updates
        socket.on(FriendlyRoomServerEvent.USER_STATUS, (data: { room_id: string; user_id: string; status: string }) => {
            if (data.room_id === roomId) {
                setUserStatuses((prev) => ({
                    ...prev,
                    [data.user_id]: data.status,
                }));
            }
        });

        // Handle moderator promotion / demotion
        socket.on(FriendlyRoomServerEvent.MODERATOR_CHANGED, (data: { room_id: string; user_id: string; is_moderator: boolean }) => {
            if (data.room_id === roomId) {
                setRoom((prev) => {
                    if (!prev) return prev;
                    return {
                        ...prev,
                        participants: prev.participants.map((p) =>
                            p.user_id === data.user_id ? { ...p, is_moderator: data.is_moderator } : p
                        ),
                    };
                });
            }
        });

        // Handle spectator mode changes
        socket.on(FriendlyRoomServerEvent.SPECTATOR_CHANGED, (data: { room_id: string; user_id: string; is_spectator: boolean }) => {
            if (data.room_id === roomId) {
                setRoom((prev) => {
                    if (!prev) return prev;
                    return {
                        ...prev,
                        participants: prev.participants.map((p) =>
                            p.user_id === data.user_id ? { ...p, is_spectator: data.is_spectator } : p
                        ),
                    };
                });
            }
        });

        // Handle notifications
        socket.on(FriendlyRoomServerEvent.NOTIFICATION, (data: { type: string; message: string; log?: string; vars?: Record<string, string | number> }) => {
            setNotifications((prev) => [
                ...prev,
                {
                    id: Math.random().toString(36).substr(2, 9),
                    type: data.type,
                    message: data.log ? t(`rooms.log_${data.log}`, data.vars) : data.message,
                    timestamp: Date.now(),
                },
            ]);
        });

        return () => {
            socket.off(FriendlyRoomServerEvent.ROOM_DATA);
            socket.off(FriendlyRoomServerEvent.ERROR);
            socket.off(FriendlyRoomServerEvent.PLAYER_JOINED);
            socket.off(FriendlyRoomServerEvent.PLAYER_LEFT);
            socket.off(FriendlyRoomServerEvent.SCRAMBLE_UPDATED);
            socket.off(FriendlyRoomServerEvent.ROOM_RESET);
            socket.off(FriendlyRoomServerEvent.SOLVE_SUBMITTED);
            socket.off(FriendlyRoomServerEvent.SOLVE_UPDATED);
            socket.off(FriendlyRoomServerEvent.SOLVE_DELETED);
            socket.off(FriendlyRoomServerEvent.ROOM_STARTED);
            socket.off(FriendlyRoomServerEvent.ROOM_DELETED);
            socket.off(FriendlyRoomServerEvent.ADMIN_CHANGED);
            socket.off(FriendlyRoomServerEvent.USER_STATUS);
            socket.off(FriendlyRoomServerEvent.MODERATOR_CHANGED);
            socket.off(FriendlyRoomServerEvent.SPECTATOR_CHANGED);
            socket.off(FriendlyRoomServerEvent.NOTIFICATION);
            socket.off(FriendlyRoomServerEvent.SESSION_TAKEOVER);
            socket.off(FriendlyRoomServerEvent.ALREADY_IN_OTHER_ROOM);
            socket.off(FriendlyRoomServerEvent.JOIN_REQUEST_PENDING);
            socket.off(FriendlyRoomServerEvent.JOIN_REQUEST_RESOLVED);
            socket.off(FriendlyRoomServerEvent.JOIN_REQUESTS);
        };
    }, [roomId, history, me]);

    // Join room on mount (if user is logged in) and on Reconnect
    // Also handles the case where user disconnects for > 45s (server timeout) -> Redirect to /rooms instead of rejoining
    const lastDisconnectRef = useRef<number | null>(null);

    useEffect(() => {
        if (!me || !roomId) return;

        const socket = getSocket();

        const joinRoom = () => {
            // If server grace period has passed, user was removed — redirect to lobby instead of rejoin.
            // Timeout value comes from shared FriendlyRoomConst.PLAYER_DISCONNECT_GRACE_MS.
            if (lastDisconnectRef.current) {
                const elapsed = Date.now() - lastDisconnectRef.current;
                if (elapsed > FriendlyRoomConst.PLAYER_DISCONNECT_GRACE_MS) {
                    history.push('/rooms');
                    return;
                }
            }

            lastDisconnectRef.current = null; // Reset

            if (joinRequestStateRef.current === 'pending') {
                // Still waiting on the owner. The server dropped the request with the old
                // socket, so ask again from this one or the answer has nowhere to go.
                const input: JoinFriendlyRoomInput = { room_id: roomId, password: joinPasswordRef.current };
                socket.emit(FriendlyRoomClientEvent.JOIN_ROOM, input);
            } else if (!needsPassword) {
                const input: JoinFriendlyRoomInput = { room_id: roomId };
                socket.emit(FriendlyRoomClientEvent.JOIN_ROOM, input);
            }
        };

        const onDisconnect = () => {
            lastDisconnectRef.current = Date.now();
        };

        const onReconnect = () => {
            // Reconnect: request full state from server; ROOM_DATA handler will hydrate
            isReconnectingRef.current = true;
            joinRoom();
            socket.emit(FriendlyRoomClientEvent.GET_ROOM, roomId);
        };

        // Join immediately on mount
        joinRoom();

        // Listen for events
        socket.on('connect', onReconnect);
        socket.on('disconnect', onDisconnect);

        return () => {
            socket.off('connect', onReconnect);
            socket.off('disconnect', onDisconnect);
        };
    }, [me, roomId, needsPassword, history]);

    // A request nobody answers lapses on the server after JOIN_REQUEST_TTL_MS; say so here at
    // the same moment rather than leaving the spinner up forever.
    useEffect(() => {
        if (joinRequestState !== 'pending' || !roomId) return;
        const timer = setTimeout(() => {
            getSocket().emit(FriendlyRoomClientEvent.CANCEL_JOIN_REQUEST, { room_id: roomId });
            setJoinRequestState('expired');
        }, FriendlyRoomConst.JOIN_REQUEST_TTL_MS);
        return () => clearTimeout(timer);
    }, [joinRequestState, roomId]);

    // Navigating away keeps the socket open, so the disconnect cleanup would never run:
    // withdraw a request still waiting when the page goes.
    useEffect(() => {
        return () => {
            if (joinRequestStateRef.current === 'pending' && roomId) {
                getSocket().emit(FriendlyRoomClientEvent.CANCEL_JOIN_REQUEST, { room_id: roomId });
            }
        };
    }, [roomId]);

    // Handle visibility change (tab switch/minimize) logic for Grace Period
    useEffect(() => {
        if (!room || !me) return;

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                // User switched tab or minimized - Signal AWAY (starts 45s timer)
                // Note: If this eventually causes a disconnect (mobile sleep), the disconnect handler above takes over timing.
                // If socket stays alive, server sends PLAYER_LEFT after 45s, which is handled by the main event listener.
                getSocket().emit(FriendlyRoomClientEvent.SIGNAL_AWAY);
            } else if (document.visibilityState === 'visible') {
                // User returned - Signal BACK (cancels timer)
                getSocket().emit(FriendlyRoomClientEvent.SIGNAL_BACK);
            }
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            // If component unmounts (leaving room page), we don't need to manual send anything 
            // because socket disconnect or navigation LEAVE_ROOM will handle cleanup.
        };
    }, [room, me, roomId]);

    function handlePasswordSubmit(password: string) {
        joinPasswordRef.current = password;
        const input: JoinFriendlyRoomInput = { room_id: roomId, password };
        getSocket().emit(FriendlyRoomClientEvent.JOIN_ROOM, input);
    }

    function cancelJoinRequest() {
        getSocket().emit(FriendlyRoomClientEvent.CANCEL_JOIN_REQUEST, { room_id: roomId });
        setJoinRequestState(null);
        history.push('/rooms');
    }

    function retryJoinRequest() {
        // Optimistic: the server answers with PENDING again, or ROOM_DATA if a seat opened,
        // or an ERROR, and each of those replaces this.
        setJoinRequestState('pending');
        const input: JoinFriendlyRoomInput = { room_id: roomId, password: joinPasswordRef.current };
        getSocket().emit(FriendlyRoomClientEvent.JOIN_ROOM, input);
    }

    function respondToJoinRequest(userId: string, accept: boolean) {
        // Drop it at once; the server's updated list follows and also clears it for any
        // other manager looking at the same request.
        setJoinRequests((prev) => prev.filter((r) => r.user_id !== userId));
        getSocket().emit(FriendlyRoomClientEvent.RESPOND_JOIN_REQUEST, { room_id: roomId, user_id: userId, accept });
    }

    function handleLeaveRoom() {
        getSocket().emit(FriendlyRoomClientEvent.LEAVE_ROOM, roomId);
        history.push('/rooms');
    }

    function handleDeleteRoom() {
        getSocket().emit(FriendlyRoomClientEvent.DELETE_ROOM, roomId);
        history.push('/rooms');
    }

    function handleStartRoom() {
        getSocket().emit(FriendlyRoomClientEvent.START_ROOM, roomId);
    }

    function handleResetRoom() {
        setHostMenuOpen(false);
        if (!window.confirm(t('rooms.reset_room_confirm'))) return;
        getSocket().emit(FriendlyRoomClientEvent.RESET_ROOM, roomId);
    }

    function handleNextScramble() {
        getSocket().emit(FriendlyRoomClientEvent.NEXT_SCRAMBLE, roomId);
    }

    function handleSolveSubmit(time: number, plusTwo: boolean, dnf: boolean) {
        if (!room) return;

        const solveData: FriendlyRoomSolveData = {
            time: time,
            dnf,
            plus_two: plusTwo,
            scramble_index: room.scramble_index,
        };

        getSocket().emit(FriendlyRoomClientEvent.SUBMIT_SOLVE, roomId, solveData);
    }

    function handleEditSolve(solveId: string, time: number, plusTwo: boolean, dnf: boolean) {
        if (!roomId) return;

        const input: EditFriendlyRoomSolveInput = {
            solve_id: solveId,
            time,
            dnf,
            plus_two: plusTwo,
        };

        getSocket().emit(FriendlyRoomClientEvent.EDIT_SOLVE, roomId, input);
    }

    function handleDeleteSolve(solveId: string) {
        if (!roomId) return;
        getSocket().emit(FriendlyRoomClientEvent.DELETE_SOLVE, roomId, solveId);
    }

    function handleSolveRedo() {
        // User wants to redo - do nothing, timer overlay handles the reset
    }

    // Smart Cube Abort Handlers
    function handleSmartAbortClick() {
        setShowAbortDialog(true);
    }

    function handleSmartAbortDnf() {
        if (!smartTimerStartedAt || !room) return;
        // DNF olarak submit et
        const solveData: FriendlyRoomSolveData = {
            time: 0,
            dnf: true,
            plus_two: false,
            scramble_index: room.scramble_index,
        };
        getSocket().emit(FriendlyRoomClientEvent.SUBMIT_SOLVE, roomId, solveData);

        // Timer state'i sıfırla
        setSmartTiming(false);
        setSmartTimerStartedAt(null);
        setShowAbortDialog(false);
        setSmartAbortVisible(false);
        setNeedsCubeReset(true);
    }

    function handleSmartAbortDiscard() {
        // Timer'ı sıfırla, submit yapma (redo gibi)
        setSmartTiming(false);
        setSmartTimerStartedAt(null);
        setSmartFinalTime(0);
        setSmartStats(null);
        setSmartScrambleCompletedAt(null);
        // Abandon the attempt without committing; the engine rewinds to the scramble phase.
        engineRef.current?.abort();
        setSmartUndoMoves(null);
        setShowAbortDialog(false);
        setSmartAbortVisible(false);
        setNeedsCubeReset(true);
    }

    function handleSmartAbortContinue() {
        setShowAbortDialog(false);
        setSmartAbortVisible(false);
        setAbortResetCount(c => c + 1);
    }

    function handleSmartResetCubeState() {
        setNeedsCubeReset(false);
        // Re-anchor to the solved state: the user is telling us the cube is physically solved.
        engineRef.current?.markSolved();
        setSmartUndoMoves(null);
        setSmartOutOfSync(false);
    }

    // Check if user already solved this round
    const alreadySolvedThisRound = (() => {
        if (!room || !me) return false;
        const myParticipant = room.participants.find((p) => p.user_id === me.id);
        if (!myParticipant) return false;
        return myParticipant.solves.some((s) => s.scramble_index === room.scramble_index);
    })();

    // When new round starts (alreadySolvedThisRound becomes false), focus on input
    useEffect(() => {
        if (!alreadySolvedThisRound && isManualMode && room?.status === 'ACTIVE') {
            requestAnimationFrame(() => {
                manualTimeInputRef.current?.focus();
            });
        }
    }, [alreadySolvedThisRound, isManualMode]);

    // Get current user's last solve time for display
    const myCurrentSolve = (() => {
        if (!room || !me) return null;
        const myParticipant = room.participants.find((p) => p.user_id === me.id);
        if (!myParticipant) return null;
        return myParticipant.solves.find((s) => s.scramble_index === room.scramble_index);
    })();

    // The one solve the user is allowed to correct. The round auto-advances as soon as
    // everyone has solved, so this is the highest scramble_index they own — not
    // necessarily the room's current round.
    const myLastSolve = useMemo<FriendlyRoomSolveData | null>(() => {
        if (!room || !me) return null;
        const myParticipant = room.participants.find((p) => p.user_id === me.id);
        if (!myParticipant || myParticipant.solves.length === 0) return null;
        return myParticipant.solves.reduce((prev, current) =>
            prev.scramble_index > current.scramble_index ? prev : current
        );
    }, [room, me]);

    // Smart cube: isSpectator check for various logic
    const isSpectator = room?.participants.find((p) => p.user_id === me?.id)?.is_spectator;

    // NOTE: Smart cube auto-submit REMOVED - user must manually click SAVE in review screen
    // This allows user to choose DNF, +2, or CANCEL before saving

    // Smart cube: Reset submit flag on new scramble or scramble index change
    // Also reset on scramble_index to handle spectator mode changes
    useEffect(() => {
        smartCubeSolveSubmittedRef.current = false;
    }, [room?.current_scramble, room?.scramble_index]);

    // The chat pane is out of sight only on the mobile Timer tab of a running room. The
    // waiting room shows it inline on every width and has no tab bar to badge.
    // `room?.status` is read directly instead of the `isActive` local further down: this
    // hook has to run on every render, including the early returns right below, or the
    // hook count changes between renders and React tears the room down.
    const chatHidden = room?.status === 'ACTIVE' && isMobile && mobileTab !== 'chat';

    // Reaching the chat clears the badge, and so does anything that puts the chat back on
    // screen for good: crossing the breakpoint, or the room ending. The ref feeds the
    // socket handler, which outlives any single render and needs current visibility.
    useEffect(() => {
        chatVisibleRef.current = !chatHidden;
        if (!chatHidden) {
            setUnreadChat(0);
        }
    }, [chatHidden]);

    if (loading) {
        return (
            <div className="flex h-[100dvh] w-full items-center justify-center bg-background text-text">
                <div className="text-lg font-medium animate-pulse">{t('rooms.room_loading')}</div>
            </div>
        );
    }

    // Ahead of the password screen on purpose: a private full room asks for the password
    // first, and needsPassword is only cleared by ROOM_DATA, which does not arrive while the
    // request is waiting.
    if (joinRequestState) {
        return (
            <div className="flex h-[100dvh] w-full flex-col items-center justify-center gap-4 bg-background p-6 text-center text-text">
                {joinRequestState === 'pending' ? (
                    <>
                        <div className="h-12 w-12 animate-spin rounded-full border-2 border-text/20 border-t-blue-500" />
                        <div className="text-lg font-bold">{t('rooms.join_request_pending_title')}</div>
                        <div className="max-w-sm text-sm font-medium">{t('rooms.join_request_pending_desc')}</div>
                        <Button gray onClick={cancelJoinRequest}>{t('rooms.join_request_cancel')}</Button>
                    </>
                ) : (
                    <>
                        <div className="max-w-sm text-lg font-bold">
                            {joinRequestState === 'rejected'
                                ? t('rooms.join_request_rejected')
                                : t('rooms.join_request_expired')}
                        </div>
                        <div className="flex gap-3">
                            <Button gray onClick={() => history.push('/rooms')}>{t('rooms.back_to_rooms')}</Button>
                            <Button primary onClick={retryJoinRequest}>{t('rooms.join_request_retry')}</Button>
                        </div>
                    </>
                )}
            </div>
        );
    }

    if (needsPassword) {
        return (
            <div className="flex h-[100dvh] w-full flex-col items-center justify-center bg-background p-4 text-text">
                <PasswordModal
                    onSubmit={handlePasswordSubmit}
                    onCancel={() => history.push('/rooms')}
                />
            </div>
        );
    }

    if (takenOver) {
        return (
            <div className="flex h-[100dvh] w-full flex-col items-center justify-center bg-background p-4 text-text">
                <SessionTakeoverModal onConfirm={() => history.push('/rooms')} />
            </div>
        );
    }

    if (alreadyInRoom) {
        const currentRoomPath = roomPath(alreadyInRoom);
        return (
            <div className="flex h-[100dvh] w-full flex-col items-center justify-center bg-background p-4 text-text">
                <AlreadyInOtherRoomModal
                    currentRoomName={alreadyInRoom.name}
                    onGoToCurrentRoom={() => {
                        // State'i hemen temizle, navigasyondan sonra yeni JOIN tetiklenecek
                        setAlreadyInRoom(null);
                        setLoading(true);
                        history.push(currentRoomPath);
                    }}
                    onCancel={() => {
                        setAlreadyInRoom(null);
                        history.push('/rooms');
                    }}
                />
            </div>
        );
    }

    if (error || !room) {
        return (
            <div className="flex h-[100dvh] w-full flex-col items-center justify-center bg-background text-text p-4 text-center">
                <div className="text-red-400 mb-4 text-lg">
                    {error || t('rooms.room_not_found')}
                </div>
                <Button onClick={() => history.push('/rooms')}>{t('rooms.back_to_rooms')}</Button>
            </div>
        );
    }

    const myParticipant = room.participants.find((p) => p.user_id === me?.id);
    const myRole = getFriendlyRoomRole(room.created_by.id, me?.id, myParticipant?.is_moderator);
    const isHost = myRole === FriendlyRoomRole.OWNER;
    const isSiteAdmin = me?.admin === true;
    // Owner, moderators and site admins share the room controls (edit, start, next scramble,
    // manage users). Deleting the room and assigning roles leave out moderators.
    const canManage = isSiteAdmin || canManageRoom(myRole);
    const isActive = room.status === 'ACTIVE';

    // The chat header's GIF switch. Only this one field is sent, so flipping it never
    // touches the name, password or capacity; the server checks the role again.
    const setRoomGifsEnabled = (enabled: boolean) => {
        getSocket().emit(FriendlyRoomClientEvent.UPDATE_ROOM, roomId, { gifs_enabled: enabled });
    };
    // The same switch in the gear panel (computer) and the left drawer (phone): managers
    // only, and only in a build with GIF search.
    const roomGifsControl = canManage && gifSearchOn
        ? { enabled: room.gifs_enabled !== false, onChange: setRoomGifsEnabled }
        : undefined;

    // The bottom panel's singles and averages live in RoomStatsPanel (room_stats.ts does the
    // maths with the timer's own average rules).
    const mySolves = myParticipant?.solves || [];

    return (
        <div className="fixed inset-0 z-[100] md:fixed md:inset-0 md:top-[var(--nav-h)] md:h-[calc(100vh-var(--nav-h))] flex flex-col bg-background text-text overflow-hidden font-sans pt-[var(--safe-area-inset-top)] pb-[var(--safe-area-inset-bottom)]">
            {/* Klima Kavgası effects: the edges never cover the scramble, times or results; the
                round-end drama moves only copies of them, the real values stay put */}
            {isActive && climateEffectsOn && (
                <>
                    <RoomClimateEffects state={climate.state} serverNow={climate.serverNow} enabled={climateEffectsOn} />
                    <RoomClimateDrama roundIndex={room.scramble_index} participants={room.participants} mood={climateMood} />
                </>
            )}
            {/* 1. Header & Scramble (Fixed) */}
            <div className="shrink-0 flex flex-col">
                {/* Top Bar - Native App Header Style (mobile blue, desktop dark glassmorphism — distinct tone from scramble area + clear border) */}
                {/* The top bar's bottom is the climate effects' ceiling (icicles hang from it). */}
                <div data-climate-ceiling className="flex items-center justify-between bg-blue-600 md:bg-text/[0.04] md:backdrop-blur-2xl md:border-b md:border-text/[0.15] px-3 md:px-4 py-2 md:py-3 shadow-lg md:shadow-[0_6px_24px_rgba(0,0,0,0.35)] z-30 relative gap-2">
                    {/* Hamburger Menu (Host + moderators) — glassmorphism */}
                    {canManage ? (
                        <div className="relative z-50 shrink-0" ref={hostMenuRef}>
                            <button
                                className={`p-1.5 md:p-2 rounded-lg transition-all border ${
                                    hostMenuOpen
                                        ? 'bg-white/15 border-white/20 md:bg-text/15 md:border-text/20'
                                        : 'bg-white/5 border-white/10 hover:bg-white/15 hover:border-white/20 md:bg-text/5 md:border-text/10 md:hover:bg-text/15 md:hover:border-text/20'
                                } text-white md:text-text`}
                                onClick={() => setHostMenuOpen(!hostMenuOpen)}
                            >
                                <List size={20} weight="bold" />
                            </button>

                            {hostMenuOpen && (
                                <div className="zt-room-menu absolute top-full left-0 mt-1 w-60 z-50">
                                    <div className="flex flex-col">
                                        <button
                                            onClick={() => {
                                                setEditModalOpen(true);
                                                setHostMenuOpen(false);
                                            }}
                                            className="zt-room-menu__item"
                                        >
                                            <PencilSimple size={18} weight="bold" />
                                            {t('rooms.edit_room')}
                                        </button>
                                        <button
                                            onClick={() => {
                                                setManageUsersModalOpen(true);
                                                setHostMenuOpen(false);
                                            }}
                                            className="zt-room-menu__item"
                                        >
                                            <Users size={18} weight="bold" />
                                            {t('rooms.manage_users')}
                                        </button>
                                        <button
                                            onClick={handleResetRoom}
                                            className="zt-room-menu__item"
                                        >
                                            <ArrowCounterClockwise size={18} weight="bold" />
                                            {t('rooms.reset_room')}
                                        </button>
                                        {(isHost || isSiteAdmin) && (
                                            <>
                                                <div className="zt-room-menu__separator" />
                                                <button
                                                    onClick={handleDeleteRoom}
                                                    className="zt-room-menu__item zt-room-menu__item--danger"
                                                >
                                                    <Trash size={18} weight="bold" />
                                                    {t('rooms.delete_room')}
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : null}

                    <div className="flex items-center gap-2 md:gap-3 flex-1 min-w-0 overflow-hidden">
                        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
                            <h1 className="text-lg md:text-xl font-bold tracking-tight text-white md:text-text m-0 leading-none truncate block">
                                {room.name}
                            </h1>
                            {canManage && (
                                isMobile ? (
                                    <button
                                        onClick={() => setEditModalOpen(true)}
                                        className="shrink-0 p-1 text-gray-300 hover:text-white transition-colors rounded-md hover:bg-white/10 focus:outline-none"
                                        title={t('rooms.edit_room')}
                                    >
                                        <PencilSimple size={18} weight="bold" />
                                    </button>
                                ) : (
                                    <EditRoomDropdown
                                        currentName={room.name}
                                        isPrivate={room.is_private}
                                        currentAllowedTypes={room.allowed_timer_types}
                                        cubeType={room.cube_type}
                                        currentMaxPlayers={room.max_players}
                                        participantCount={room.participants.length}
                                        gifsEnabled={gifSearchOn ? room.gifs_enabled !== false : undefined}
                                        open={editPopoverOpen}
                                        onOpenChange={setEditPopoverOpen}
                                        onSubmit={(name, isPrivate, password, allowedTypes, cubeType, maxPlayers, gifsEnabled) => {
                                            getSocket().emit(FriendlyRoomClientEvent.UPDATE_ROOM, roomId, {
                                                name,
                                                is_private: isPrivate,
                                                password,
                                                allowed_timer_types: allowedTypes,
                                                cube_type: cubeType,
                                                max_players: maxPlayers,
                                                gifs_enabled: gifsEnabled,
                                            });
                                        }}
                                    />
                                )
                            )}
                        </div>
                        <span
                            onClick={() => {
                                if (!canManage) return;
                                // Desktop opens the same edit popover as the pencil; mobile uses the modal
                                if (isMobile) setEditModalOpen(true);
                                else setEditPopoverOpen(true);
                            }}
                            className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-bold tracking-wider text-white md:text-primary bg-white/20 md:bg-primary/12 border border-white/10 md:border-primary/25 backdrop-blur-sm transition-all ${canManage ? 'cursor-pointer hover:bg-white/30 md:hover:bg-primary/20' : ''}`}
                            title={canManage ? t('rooms.click_to_change_event') : undefined}
                        >
                            {room.cube_type.toUpperCase()}
                        </span>

                        {/* Spectator/Competing Mode Toggle */}
                        {isActive && myParticipant && (
                            <button
                                onClick={() => getSocket().emit(FriendlyRoomClientEvent.TOGGLE_SPECTATOR, roomId)}
                                className={`shrink-0 ml-1 md:ml-2 px-2 md:px-3 py-1 text-xs font-bold rounded-full transition-all shadow-sm ${myParticipant.is_spectator
                                    ? 'bg-red-500 hover:bg-red-600 text-white'
                                    : 'bg-green-500 hover:bg-green-600 text-white'
                                    }`}
                            >
                                <span className="hidden md:inline">{myParticipant.is_spectator ? t('rooms.spectator') : t('rooms.compete')}</span>
                                <span className="md:hidden">{myParticipant.is_spectator ? t('rooms.spectator') : t('rooms.compete')}</span>
                            </button>
                        )}
                    </div>
                    <div className="flex items-center gap-1 md:gap-2 shrink-0">
                        {/* Klima Kavgası: wall AC, temperature chip, the Pro remote */}
                        {isActive && (
                            <RoomClimateControl climate={climate} participants={room.participants} showUnit={!mobileMode} />
                        )}

                        {/* Timer Type Picker (desktop only, mobile uses modal Timer tab) */}
                        <TimerTypePicker
                            allowedTimerTypes={room.allowed_timer_types}
                            requireProForSmart
                            puzzle={roomPuzzle}
                        />

                        {/* Bluetooth Connect Button for GAN Timer — glassmorphism */}
                        {timerType === 'gantimer' && (
                            <button
                                onClick={ganTimerConnected ? disconnectGanTimer : handleConnectGanTimer}
                                disabled={ganTimerConnecting}
                                className={connectButtonClass(ganTimerConnected, ganTimerConnecting)}
                                title={ganTimerConnected ? t('rooms.disconnect') : t('rooms.connect_timer')}
                            >
                                {ganTimerConnected ? (
                                    <BluetoothConnected size={16} weight="bold" />
                                ) : (
                                    <Bluetooth size={16} weight="bold" />
                                )}
                                <span className="hidden md:inline">{ganTimerConnecting ? t('rooms.connecting') : ganTimerConnected ? t('rooms.timer_connected') : t('rooms.connect_timer')}</span>
                            </button>
                        )}

                        {/* Bluetooth Connect Button for QiYi Timer — glassmorphism */}
                        {timerType === 'qiyitimer' && (
                            <button
                                onClick={qiyiTimerConnected ? disconnectQiyiTimer : handleConnectQiyiTimer}
                                disabled={qiyiTimerConnecting}
                                className={connectButtonClass(qiyiTimerConnected, qiyiTimerConnecting)}
                                title={qiyiTimerConnected ? t('rooms.disconnect') : t('rooms.connect_qiyi_timer')}
                            >
                                {qiyiTimerConnected ? (
                                    <BluetoothConnected size={16} weight="bold" />
                                ) : (
                                    <Bluetooth size={16} weight="bold" />
                                )}
                                <span className="hidden md:inline">{qiyiTimerConnecting ? t('rooms.connecting') : qiyiTimerConnected ? t('rooms.qiyi_timer_connected') : t('rooms.connect_qiyi_timer')}</span>
                            </button>
                        )}

                        {/* Bluetooth Connect Button for Smart Cube — glassmorphism */}
                        {timerType === 'smart' && (
                            <button
                                onClick={smartCubeConnected ? disconnectSmartCube : handleConnectSmartCube}
                                disabled={smartCubeConnecting}
                                className={connectButtonClass(smartCubeConnected, smartCubeConnecting)}
                                title={smartCubeConnected ? t('rooms.disconnect') : t('rooms.connect_smart_cube')}
                            >
                                {smartCubeConnected ? (
                                    <BluetoothConnected size={16} weight="bold" />
                                ) : (
                                    <Bluetooth size={16} weight="bold" />
                                )}
                                <span className="hidden md:inline">{smartCubeConnecting ? t('rooms.connecting') : smartCubeConnected ? t('rooms.cube_connected') : t('rooms.connect_cube')}</span>
                            </button>
                        )}
                        {/* Mobile: gear button kaldirildi — sol drawer ile degistirildi (asagida mount).
                            Desktop: SettingsDropdown inline ayni kalir. Gated on mobileMode
                            (1024), not the 768px isMobile flag (see its definition above). */}
                        {!mobileMode && (
                            <SettingsDropdown
                                hideMobileModules
                                hideSmartCubeFeatures
                                hideSlamStop
                                hideGoals
                                roomGifs={roomGifsControl}
                            />
                        )}
                        <button
                            onClick={() => {
                                if (isPro(me)) {
                                    setMusicPlayerOpen(!musicPlayerOpen);
                                } else {
                                    openProOnlyModal(dispatch, t, 'room_music');
                                }
                            }}
                            className={`p-1.5 md:p-2 rounded-lg transition-all border ${
                                musicPlayerOpen
                                    ? 'bg-green-500/20 border-green-400/40 text-white md:text-text'
                                    : 'bg-white/10 border-white/15 hover:bg-white/20 hover:border-white/25 md:bg-text/[0.08] md:border-text/[0.12] md:hover:bg-text/[0.15] md:hover:border-text/[0.25] text-white md:text-text hover:text-white md:hover:text-text'
                            }`}
                            title={t('rooms.music_player')}
                        >
                            <MusicNote weight="bold" size={18} />
                        </button>

                        {canManage && isActive && (
                            <button
                                onClick={handleNextScramble}
                                className={`${isMobile ? 'h-8 px-2.5 text-[10px]' : 'px-3.5 py-1.5 text-xs'} bg-blue-500 hover:bg-blue-400 text-white font-bold rounded-md transition-all whitespace-nowrap shadow-[0_4px_14px_rgba(59,130,246,0.4)] hover:shadow-[0_6px_18px_rgba(59,130,246,0.55)] hover:-translate-y-px`}
                                title={t('rooms.next_scramble_tooltip')}
                            >
                                {isMobile ? t('rooms.scramble') : t('rooms.new_scramble')}
                            </button>
                        )}

                        <button
                            onClick={handleLeaveRoom}
                            className={`${isMobile ? 'h-8 px-2.5 text-[10px]' : 'px-3.5 py-1.5 text-xs'} bg-red-500/85 hover:bg-red-500 text-white font-bold rounded-md transition-all shadow-[0_4px_12px_rgba(239,68,68,0.35)] hover:shadow-[0_6px_18px_rgba(239,68,68,0.5)] hover:-translate-y-px border border-red-400/30`}
                        >
                            {t('rooms.exit')}
                        </button>
                    </div>
                </div>

                {/* Mobile Tabs - Only show on lg and below */}
                {isActive && isMobile && (
                    <div data-climate-text className="flex border-b border-text/[0.1] bg-background">
                        <button
                            className={`flex-1 py-3 text-sm font-medium transition-colors relative ${mobileTab === 'timer' ? 'text-blue-400' : 'text-text hover:text-text'
                                }`}
                            onClick={() => setMobileTab('timer')}
                        >
                            {t('rooms.timer_tab')}
                            {mobileTab === 'timer' && (
                                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.5)]" />
                            )}
                        </button>
                        <button
                            className={`flex-1 py-3 text-sm font-medium transition-colors relative ${mobileTab === 'chat' ? 'text-blue-400' : 'text-text hover:text-text'
                                }`}
                            onClick={() => setMobileTab('chat')}
                        >
                            {/* Anchored to the label, not the full-width button, so the
                                badge sits beside the word instead of the tab's corner. */}
                            <span className="relative inline-block">
                                {t('rooms.chat_tab')}
                                {unreadChat > 0 && (
                                    <span
                                        className="absolute -top-1.5 -right-2.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-blue-500 px-1 text-[0.62rem] font-bold tabular-nums text-white"
                                        aria-label={t('rooms.unread_messages', { count: unreadChat })}
                                    >
                                        {unreadChat > 99 ? '99+' : unreadChat}
                                    </span>
                                )}
                            </span>
                            {mobileTab === 'chat' && (
                                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.5)]" />
                            )}
                        </button>
                    </div>
                )}

                {/* Scramble Area */}
                {isActive && (
                    <div data-climate-text className="flex items-center flex-col justify-center bg-module py-4 px-4 border-b border-text/[0.05]">
                        {/* Scramble Display - colored for smart cube */}
                        <div className="text-center font-mono text-base md:text-3xl leading-relaxed font-medium select-all px-1">
                            {alreadySolvedThisRound ? (
                                <span className="text-text animate-pulse">{t('rooms.waiting_for_others')}</span>
                            ) : timerType === 'smart' && smartCubeConnected && roomPuzzleMatch.mismatch ? (
                                // A 2x2 in a 3x3 room or the reverse: connected, but it times nothing here.
                                <span className="text-orange-400 font-bold text-sm md:text-lg">
                                    {t('rooms.smart_cube_puzzle_mismatch', {
                                        cube: smartPuzzleLabel(roomPuzzleMatch.cube),
                                        session: smartPuzzleLabel(roomPuzzleMatch.session),
                                    })}
                                </span>
                            ) : needsCubeReset && timerType === 'smart' && smartCubeConnected ? (
                                <div className="flex flex-col items-center gap-3 py-2">
                                    <span className="text-orange-400 font-bold text-lg md:text-2xl">{t('smart_cube.cube_mismatch_message')}</span>
                                    <button
                                        onClick={handleSmartResetCubeState}
                                        className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white text-sm font-bold rounded-lg transition-colors"
                                    >
                                        {t('smart_cube.reset_cube_state')}
                                    </button>
                                </div>
                            ) : timerType === 'smart' && smartCubeConnected ? (
                                // Smart cube: show colored scramble with correction hints
                                (() => {
                                    // Progress and correction both come from the engine, so the
                                    // display can never disagree with the matcher that decides
                                    // when the scramble is done. The old code ran its own
                                    // positional diff here, which is why a correction hint kept
                                    // repeating after the user had already performed it.
                                    const scrambleParts = room.current_scramble.split(' ');

                                    if (smartScrambleCompletedAt) {
                                        return (
                                            <div className="flex flex-col items-center justify-center py-4 animate-pulse">
                                                <span className="text-green-500 text-4xl md:text-6xl font-black tracking-[0.2em]">{t('rooms.ready')}</span>
                                                <span className="text-green-500/50 text-xs md:text-sm font-bold tracking-widest mt-1">{t('rooms.start_solving')}</span>
                                            </div>
                                        );
                                    }

                                    if (smartOutOfSync || (smartUndoMoves?.length === 1 && smartUndoMoves[0] === 'TOO_MANY')) {
                                        return (
                                            <span className="text-red-400 font-bold animate-pulse">
                                                {t('rooms.solve_cube_to_start')}
                                            </span>
                                        );
                                    }

                                    // No "Correction:" heading: it added a second line and changed the
                                    // row's height the moment a correction appeared, jolting everything
                                    // below it. The red moves in the scramble's own slot say it on their own.
                                    if (smartUndoMoves?.length) {
                                        return (
                                            <div>
                                                {smartUndoMoves.map((move, i) => (
                                                    <span key={"fix-" + move + "-" + i} className="text-red-400 font-bold">
                                                        {move}{' '}
                                                    </span>
                                                ))}
                                            </div>
                                        );
                                    }

                                    // Shared with the timer so the two screens behave identically —
                                    // and so rooms picks up the green-theme guard it never had:
                                    // on a green-based theme a green "done" move was being painted
                                    // over green scramble text, losing the progress signal entirely.
                                    return (
                                        <ScrambleMoveList
                                            moves={scrambleParts}
                                            matchStatus={smartMatchStatus}
                                            useBlueMatch={useBlueMatch}
                                        />
                                    );
                                })()
                            ) : (
                                // Normal: show plain scramble
                                <span className="text-text">{room.current_scramble}</span>
                            )}
                        </div>

                        {/* Manual Entry Section - always visible when manual mode */}
                        {isManualMode && (
                            <div className="mt-4 flex flex-col items-center gap-2 w-full max-w-md">
                                {manualInspecting ? (
                                    // Show inspection timer inline
                                    <div
                                        className={`w-full px-4 py-3 text-4xl md:text-5xl font-mono text-center rounded-lg bg-module border-2 ${manualInspectionTime < 0 ? 'border-red-500 text-red-500' :
                                            manualInspectionTime < 3000 ? 'border-orange-500 text-orange-500' :
                                                'border-red-500 text-red-400'
                                            }`}
                                    >
                                        {manualInspectionTime < -2000 ? 'DNF' :
                                            manualInspectionTime < 0 ? '+2' :
                                                (manualInspectionTime / 1000).toFixed(timerDecimalPoints ?? 2)}
                                    </div>
                                ) : (
                                    <>
                                        {/* Show input field */}
                                        <form
                                            data-climate-protect
                                            className="w-full flex gap-2"
                                            noValidate
                                            onSubmit={(e) => {
                                                e.preventDefault();
                                                if (!manualTimeError && manualTimeInput.trim() && !alreadySolvedThisRound) {
                                                    try {
                                                        const parsed = convertTimeStringToSeconds(manualTimeInput, false);
                                                        const finalDnf = parsed.dnf || penalties.DNF;
                                                        const finalPlusTwo = parsed.plusTwo || penalties.AUF || penalties.inspection;

                                                        handleSolveSubmit(parsed.timeSeconds, finalPlusTwo, finalDnf);
                                                        setManualTimeInput('');
                                                        setManualTimeError(false);
                                                        setPenalties({ AUF: false, DNF: false, inspection: false });
                                                    } catch {
                                                        setManualTimeError(true);
                                                    }
                                                }
                                            }}
                                        >
                                            <input
                                                ref={manualTimeInputRef}
                                                type="text"
                                                inputMode="decimal"
                                                pattern="[0-9]*"
                                                className={`flex-1 min-w-0 px-4 py-3 text-2xl md:text-3xl font-mono text-center rounded-lg bg-module border-2 ${manualTimeError && manualTimeInput
                                                    ? 'border-red-500 focus:border-red-400'
                                                    : 'border-text/[0.2] focus:border-blue-500'
                                                    } text-text placeholder-text/40 outline-none transition-colors appearance-none`}
                                                placeholder={alreadySolvedThisRound ? t('rooms.saved') : "1234"}
                                                value={manualTimeInput}
                                                disabled={alreadySolvedThisRound}
                                                enterKeyHint="done"
                                                autoComplete="off"
                                                autoCorrect="off"
                                                autoCapitalize="none"
                                                spellCheck="false"
                                                onBlur={(e) => {
                                                    const target = e.target as HTMLInputElement;
                                                    if (!alreadySolvedThisRound) {
                                                        const refocus = () => {
                                                            if (!target.disabled && (document.activeElement === document.body || !document.activeElement)) {
                                                                target.focus();
                                                            }
                                                        };
                                                        requestAnimationFrame(refocus);
                                                        setTimeout(refocus, 50);
                                                    }
                                                }}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    setManualTimeInput(val);
                                                    try {
                                                        const parsed = convertTimeStringToSeconds(val, false);
                                                        setManualTimeError(parsed.timeSeconds <= 0 && !parsed.dnf);
                                                    } catch {
                                                        setManualTimeError(true);
                                                    }
                                                }}
                                                onKeyDown={(e) => {
                                                    // Space key for inspection
                                                    if (e.key === ' ' && inspection && !alreadySolvedThisRound && !manualTimeInput) {
                                                        e.preventDefault();
                                                        // Start inspection
                                                        setManualInspecting(true);
                                                        const inspDelayMs = (inspectionDelay ?? 15) * 1000;
                                                        setManualInspectionTime(inspDelayMs);
                                                        manualInspectionStartRef.current = performance.now();
                                                        manualInspectionRef.current = setInterval(() => {
                                                            if (manualInspectionStartRef.current) {
                                                                const elapsed = performance.now() - manualInspectionStartRef.current;
                                                                const remaining = inspDelayMs - elapsed;
                                                                setManualInspectionTime(remaining);
                                                                // Auto-stop at DNF
                                                                if (remaining < -2000) {
                                                                    if (manualInspectionRef.current) clearInterval(manualInspectionRef.current);
                                                                    setManualInspecting(false);
                                                                    // Auto-submit DNF
                                                                    handleSolveSubmit(0, false, true);
                                                                }
                                                            }
                                                        }, 50);
                                                    }
                                                }}
                                                onKeyUp={(e) => {
                                                    // Space release ends inspection
                                                    if (e.key === ' ' && manualInspecting) {
                                                        e.preventDefault();
                                                        if (manualInspectionRef.current) clearInterval(manualInspectionRef.current);
                                                        setManualInspecting(false);
                                                    }
                                                }}
                                            />

                                            {/* Submit Button for iOS/Touch */}
                                            <button
                                                type="submit"
                                                disabled={!manualTimeInput || alreadySolvedThisRound || manualTimeError}
                                                className="shrink-0 w-[56px] flex items-center justify-center bg-blue-600 active:bg-blue-700 disabled:bg-gray-800 disabled:text-text text-white rounded-lg transition-colors"
                                            >
                                                <Check size={28} weight="bold" />
                                            </button>
                                        </form>

                                        {/* Penalties Checkboxes */}
                                        {!alreadySolvedThisRound && (
                                            <div className="flex items-center gap-6 mt-4 justify-center">
                                                <label className="flex items-center gap-2 cursor-pointer group text-text hover:text-white transition-colors">
                                                    <div className={`w-6 h-6 rounded flex items-center justify-center border-2 transition-colors ${penalties.AUF ? 'bg-amber-500 border-amber-500' : 'border-gray-600 group-hover:border-gray-400'}`}>
                                                        {penalties.AUF && <Check size={16} weight="bold" className="text-white" />}
                                                    </div>
                                                    <span className={`font-bold text-lg select-none ${penalties.AUF ? 'text-white' : ''}`}>AUF</span>
                                                    <input type="checkbox" className="hidden" checked={penalties.AUF} onChange={() => setPenalties(p => ({ ...p, AUF: !p.AUF }))} />
                                                </label>

                                                <label className="flex items-center gap-2 cursor-pointer group text-text hover:text-white transition-colors">
                                                    <div className={`w-6 h-6 rounded flex items-center justify-center border-2 transition-colors ${penalties.DNF ? 'bg-rose-500 border-rose-500' : 'border-gray-600 group-hover:border-gray-400'}`}>
                                                        {penalties.DNF && <Check size={16} weight="bold" className="text-white" />}
                                                    </div>
                                                    <span className={`font-bold text-lg select-none ${penalties.DNF ? 'text-white' : ''}`}>DNF</span>
                                                    <input type="checkbox" className="hidden" checked={penalties.DNF} onChange={() => setPenalties(p => ({ ...p, DNF: !p.DNF }))} />
                                                </label>

                                                <label className="flex items-center gap-2 cursor-pointer group text-text hover:text-white transition-colors">
                                                    <div className={`w-6 h-6 rounded flex items-center justify-center border-2 transition-colors ${penalties.inspection ? 'bg-amber-500 border-amber-500' : 'border-gray-600 group-hover:border-gray-400'}`}>
                                                        {penalties.inspection && <Check size={16} weight="bold" className="text-white" />}
                                                    </div>
                                                    <span className={`font-bold text-lg select-none ${penalties.inspection ? 'text-white' : ''}`}>{t('rooms.inspection')}</span>
                                                    <input type="checkbox" className="hidden" checked={penalties.inspection} onChange={() => setPenalties(p => ({ ...p, inspection: !p.inspection }))} />
                                                </label>
                                            </div>
                                        )}

                                        {/* Saved this round: offer a correction instead of a dead end */}
                                        {alreadySolvedThisRound && myLastSolve && !isSpectator && (
                                            <button
                                                type="button"
                                                onClick={() => setEditingSolve(myLastSolve)}
                                                className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-module border border-text/[0.2] text-text font-bold text-sm hover:border-text/[0.4] transition-colors"
                                            >
                                                <PencilSimple size={16} weight="bold" />
                                                <span>{t('rooms.edit_solve.edit_last')}</span>
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* 2. Main Content Area (Dynamic Grid/Table) */}
            <div className={`flex-1 overflow-hidden relative w-full ${isActive && !isMobile ? 'flex flex-row' : ''}`}>
                {isActive ? (
                    <>
                        {/* Timer Layout (Table) - Left (60% on desktop) */}
                        <div className={`
                            flex-col bg-background
                            ${!isMobile
                                ? 'flex relative w-[60%] border-r border-text/[0.1]'
                                : `absolute inset-0 ${mobileTab === 'timer' ? 'flex z-10' : 'hidden'}`
                            }
                            transition-opacity duration-200
                        `}>

                            {/* Table Container - takes all remaining space */}
                            <div
                                className={`flex-1 h-full w-full overflow-hidden bg-background ${
                                    isMobile && timerType === 'keyboard' && !isManualMode ? 'timer-touch-area' : ''
                                }`}
                                style={isMobile && timerType === 'keyboard' && !isManualMode ? {
                                    WebkitUserSelect: 'none',
                                    userSelect: 'none' as any,
                                    WebkitTouchCallout: 'none',
                                } : undefined}
                            >
                                <RoomTable
                                    participants={room.participants}
                                    scrambleIndex={room.scramble_index}
                                    userStatuses={userStatuses}
                                    currentUserId={me?.id}
                                    scrambleHistory={room.scramble_history}
                                    hostId={room.created_by.id}
                                    myLastSolveId={myLastSolve?.id}
                                    onEditSolve={setEditingSolve}
                                    climate={tableClimate}
                                />
                            </div>

                            {/* Mobile Timer Touch Area - Fixed at bottom of Timer Tab */}
                            {isMobile && timerType === 'keyboard' && !isManualMode && (
                                <div data-climate-text className="timer-touch-area shrink-0 h-32 w-full bg-background border-t border-text/[0.1] flex flex-col items-center justify-center select-none touch-none cursor-pointer active:bg-module transition-colors relative z-20"
                                     style={{ WebkitTouchCallout: 'none' }}>
                                    <span className="text-6xl font-mono font-medium text-text tracking-tight">
                                        {(() => {
                                            const dpVal = timerDecimalPoints ?? 2;
                                            if (!myLastSolve) return (0).toFixed(dpVal);

                                            // Format time
                                            if (myLastSolve.dnf) return 'DNF';
                                            const time = myLastSolve.plus_two ? myLastSolve.time + 2 : myLastSolve.time;
                                            return time.toFixed(dpVal);
                                        })()}
                                    </span>
                                </div>
                            )}

                        </div>

                        {/* Chat Layout - Center (30% on desktop) */}
                        <div className={`
                            flex-col bg-background
                            ${!isMobile
                                ? 'flex relative w-[30%] border-r border-text/[0.1]'
                                : `absolute inset-0 ${mobileTab === 'chat' ? 'flex z-10' : 'hidden'}`
                            }
                            transition-opacity duration-200
                        `}>
                            <RoomChat roomId={roomId} onMessage={handleChatMessage} systemLines={climateLines} gifsEnabled={room.gifs_enabled !== false} canManageGifs={canManage} onSetGifsEnabled={setRoomGifsEnabled} />
                        </div>

                        {/* Notification Log - Right (10% on desktop) - Hidden on mobile */}
                        {!isMobile && (
                            <div className="relative w-[10%] flex flex-col h-full overflow-hidden">
                                <NotificationLog notifications={notifications} />
                            </div>
                        )}
                    </>
                ) : (
                    <div className="flex h-full w-full flex-col bg-background overflow-y-auto overflow-x-hidden">

                        {/* Waiting Room Header */}
                        <div className="shrink-0 text-center mt-6 md:mt-12 mb-6 md:mb-12 space-y-3 px-4">
                            <h2 className="text-2xl md:text-4xl font-bold text-text tracking-tight">
                                {t('rooms.waiting_for_players')}
                            </h2>
                            <p className="text-text text-sm md:text-base">
                                {canManage
                                    ? t('rooms.host_start_instruction')
                                    : t('rooms.guest_wait_instruction')}
                            </p>
                        </div>

                        {/* Content Grid */}
                        <div className="flex-1 flex flex-col md:flex-row items-center md:items-start justify-center gap-6 md:gap-8 px-4 md:px-8 max-w-7xl mx-auto w-full pb-8">

                            {/* Left: Participants */}
                            <div className="w-full max-w-md md:max-w-none md:flex-1 h-[300px] md:h-[500px] bg-background rounded-2xl border border-text/[0.1] overflow-hidden flex flex-col shadow-2xl relative group">
                                <RoomParticipants
                                    participants={room.participants}
                                    currentScrambleIndex={room.scramble_index}
                                    hostId={room.created_by.id}
                                />
                                <div className="absolute inset-0 border-2 border-transparent group-hover:border-blue-500/20 rounded-2xl pointer-events-none transition-colors" />
                            </div>

                            {/* Center: Action Button (Desktop: Center Column) */}
                            <div className="shrink-0 flex flex-col items-center justify-center gap-4 py-2 md:py-0 md:h-[500px]">
                                {canManage ? (
                                    <div className="relative group">
                                        <button
                                            onClick={(e) => {
                                                const btn = e.currentTarget;
                                                const filler = btn.querySelector('.fire-filler') as HTMLElement;
                                                if (filler) {
                                                    filler.style.width = '100%';
                                                    setTimeout(() => {
                                                        handleStartRoom();
                                                    }, 600); // Wait for animation
                                                } else {
                                                    handleStartRoom();
                                                }
                                            }}
                                            className="relative overflow-hidden w-48 md:w-56 h-12 md:h-14 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl shadow-[0_0_20px_rgba(37,99,235,0.3)] hover:shadow-[0_0_30px_rgba(37,99,235,0.5)] transition-all active:scale-95 group"
                                        >
                                            <span className="relative z-10 flex items-center justify-center gap-2">
                                                {t('rooms.start_room')}
                                            </span>
                                            {/* Fire Animation Layer */}
                                            <div
                                                className="fire-filler absolute top-0 left-0 h-full w-0 bg-gradient-to-r from-orange-500 via-red-500 to-yellow-500 transition-[width] duration-500 ease-in"
                                                style={{ willChange: 'width' }}
                                            />
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center gap-2 animate-pulse">
                                        <div className="w-12 h-12 rounded-full border-2 border-gray-700 border-t-blue-500 animate-spin" />
                                        <span className="text-text text-sm font-medium tracking-wider">{t('rooms.waiting_for_host')}</span>
                                    </div>
                                )}
                            </div>

                            {/* Right: Chat */}
                            <div className="w-full max-w-md md:max-w-none md:flex-1 h-[300px] md:h-[500px] bg-background rounded-2xl border border-text/[0.1] overflow-hidden flex flex-col shadow-2xl relative group">
                                <RoomChat roomId={roomId} onMessage={handleChatMessage} systemLines={climateLines} gifsEnabled={room.gifs_enabled !== false} canManageGifs={canManage} onSetGifsEnabled={setRoomGifsEnabled} />
                                <div className="absolute inset-0 border-2 border-transparent group-hover:border-blue-500/20 rounded-2xl pointer-events-none transition-colors" />
                            </div>

                        </div>
                    </div>
                )}
            </div>

            {/* 3. Bottom Panel (Stats & Preview) - Fixed Sticky */}
            {isActive && mobileTab === 'timer' && (
                <div data-climate-text data-climate-floor className="shrink-0 bg-module border-t border-text/[0.1] p-2 pb-safe z-20 shadow-[0_-4px_20px_rgba(0,0,0,0.3)] w-full">
                    <div className="flex items-center justify-between w-full px-2 md:px-6">
                        {/* Compact Stats */}
                        <RoomStatsPanel solves={mySolves} decimalPoints={timerDecimalPoints ?? 2} />

                        {/* Cube preview. With a smart cube connected the flat scramble drawing is
                            redundant — the physical cube is the source of truth — so the live 3D
                            view takes its place, same component the timer page uses. */}
                        <div
                            className={`w-[110px] md:w-[140px] flex flex-col items-center justify-center bg-transparent ml-4 shrink-0 ${
                                // The 3D view carries a battery/settings row under it, so a fixed
                                // height clipped it by ~8px. Let the column size itself here; the
                                // flat preview keeps the original fixed box.
                                timerType === 'smart' && smartCubeConnected
                                    ? 'min-h-[80px] md:min-h-[100px]'
                                    : 'h-[80px] md:h-[100px]'
                            }`}
                        >
                            {timerType === 'smart' && smartCubeConnected ? (
                                <>
                                    <SmartCubeView
                                        ref={roomCubeViewRef}
                                        connected={smartCubeConnected}
                                        size={isMobile ? 68 : 88}
                                    />
                                    <div className="flex items-center gap-2 -mt-0.5">
                                        {typeof reduxSmartBatteryLevel === 'number' && (
                                            <span className="text-[10px] font-bold text-green-400">{reduxSmartBatteryLevel}%</span>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => setSmartCubeMenuOpen((v) => !v)}
                                            className="text-text/70 hover:text-text transition-colors"
                                            title={t('smart_cube.settings')}
                                        >
                                            <Gear size={14} weight="bold" />
                                        </button>
                                    </div>
                                    {smartCubeMenuOpen && (
                                        <div className="zt-room-menu absolute bottom-16 right-4 z-20 flex flex-col min-w-[190px]">
                                            <button
                                                type="button"
                                                className="zt-room-menu__item"
                                                disabled={smartTiming}
                                                onClick={() => {
                                                    handleSmartResetCubeState();
                                                    setSmartCubeMenuOpen(false);
                                                }}
                                            >
                                                {t('smart_cube.mark_as_solved')}
                                            </button>
                                            {reduxSmartGyroSupported && (
                                                <button
                                                    type="button"
                                                    className="zt-room-menu__item"
                                                    onClick={() => {
                                                        roomCubeViewRef.current?.resetGyro();
                                                        setSmartCubeMenuOpen(false);
                                                    }}
                                                >
                                                    {t('smart_cube.reset_gyro')}
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                className="zt-room-menu__item"
                                                disabled={smartTiming}
                                                onClick={() => {
                                                    disconnectSmartCube();
                                                    setSmartCubeMenuOpen(false);
                                                }}
                                            >
                                                {t('smart_cube.disconnect')}
                                            </button>
                                        </div>
                                    )}
                                </>
                            ) : (
                                <ScrambleVisual
                                    scramble={room.current_scramble}
                                    cubeType={room.cube_type}
                                    width="100%"
                                    compact
                                />
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Smart Cube Abort Solve Overlay */}
            {timerType === 'smart' && smartCubeConnected && ReactDOM.createPortal(
                <AbortSolveOverlay
                    showAbortButton={smartAbortVisible && smartTiming}
                    showDialog={showAbortDialog}
                    showMismatchBanner={false}
                    onAbortClick={handleSmartAbortClick}
                    onDnf={handleSmartAbortDnf}
                    onDiscard={handleSmartAbortDiscard}
                    onContinue={handleSmartAbortContinue}
                    onResetCubeState={handleSmartResetCubeState}
                />,
                document.body
            )}

            {/* Full-screen Timer Overlay */}
            <RoomTimerOverlay
                isActive={isActive}
                scramble={room.current_scramble}
                cubeType={room.cube_type}
                scrambleSubset={(room as any).scramble_subset ?? null}
                onSubmit={(t, p2, dnf) => {
                    handleSolveSubmit(t, p2, dnf);
                    setSmartReviewing(false);
                }}
                onRedo={() => {
                    handleSolveRedo();
                    // Full smart cube state reset for re-solve
                    setSmartReviewing(false);
                    setSmartScrambleCompletedAt(null);
                    setSmartFinalTime(0);
                    setSmartStats(null);
                    setSmartTiming(false);
                    setSmartUndoMoves(null);
                    // Rewind the engine to the scramble phase so the round can be re-solved.
                    engineRef.current?.abort();
                }}
                onStatusChange={handleStatusChange}
                onOpenSettings={() => {/* no-op — gear → sol drawer'a tasindi */}}
                alreadySolvedThisRound={alreadySolvedThisRound}
                smartInspecting={smartInspecting}
                smartInspectionTime={smartInspectionTime}
                smartTiming={smartTiming}
                smartTimerStartedAt={smartTimerStartedAt}
                smartReviewing={smartReviewing}
                smartFinalTime={smartFinalTime}
                smartStats={smartStats || undefined}
                warning={smartWarning}
                isMobile={isMobile}
                ganTimerRef={ganTimerRef}
                ganTimerConnected={ganTimerConnected}
                qiyiTimerRef={qiyiTimerRef}
                qiyiTimerConnected={qiyiTimerConnected}
            />

            {/* Mobile sol drawer — oda parametreleriyle. Desktop'ta SettingsDropdown inline.
                Gated on mobileMode (1024), matching the gear button's condition above. */}
            {mobileMode && (
                <LeftSettingsDrawer
                    allowedTimerTypes={room.allowed_timer_types}
                    requireProForSmart
                    puzzle={roomPuzzle}
                    hideSmartCubeFeatures
                    hideMobileModules
                    hideSlamStop
                    roomGifs={roomGifsControl}
                />
            )}
            {canManage && <JoinRequestBanner requests={joinRequests} onRespond={respondToJoinRequest} />}
            {/* New Modals */}
            <EditRoomModal
                isOpen={editModalOpen}
                onClose={() => setEditModalOpen(false)}
                currentName={room.name}
                isPrivate={room.is_private}
                currentAllowedTypes={room.allowed_timer_types}
                cubeType={room.cube_type}
                currentMaxPlayers={room.max_players}
                participantCount={room.participants.length}
                gifsEnabled={gifSearchOn ? room.gifs_enabled !== false : undefined}
                onSubmit={(name, isPrivate, password, allowedTypes, cubeType, maxPlayers, gifsEnabled) => {
                    getSocket().emit(FriendlyRoomClientEvent.UPDATE_ROOM, roomId, {
                        name,
                        is_private: isPrivate,
                        password,
                        allowed_timer_types: allowedTypes,
                        cube_type: cubeType,
                        max_players: maxPlayers,
                        gifs_enabled: gifsEnabled,
                    });
                }}
            />
            <ManageUsersModal
                isOpen={manageUsersModalOpen}
                onClose={() => setManageUsersModalOpen(false)}
                roomId={roomId}
                participants={room.participants}
                ownerId={room.created_by.id}
                viewerId={me?.id ?? ''}
                viewerRole={myRole}
                isSiteAdmin={isSiteAdmin}
                onKick={(userId) => {
                    getSocket().emit(FriendlyRoomClientEvent.KICK_USER, roomId, userId);
                }}
                onBan={(userId) => {
                    getSocket().emit(FriendlyRoomClientEvent.BAN_USER, roomId, userId);
                }}
                onSetModerator={(userId, isModerator) => {
                    getSocket().emit(FriendlyRoomClientEvent.SET_MODERATOR, roomId, userId, isModerator);
                }}
                onTransferOwnership={(userId) => {
                    getSocket().emit(FriendlyRoomClientEvent.TRANSFER_OWNERSHIP, roomId, userId);
                }}
            />
            <RoomMusicPlayer
                isOpen={musicPlayerOpen}
                onClose={() => setMusicPlayerOpen(false)}
            />
            <EditSolveModal
                isOpen={editingSolve !== null}
                solve={editingSolve}
                scrambleHistory={room.scramble_history}
                onClose={() => setEditingSolve(null)}
                onSave={handleEditSolve}
                onDelete={handleDeleteSolve}
            />
        </div>
    );
}
