import React, {useState, useMemo} from 'react';
import {useTranslation} from 'react-i18next';
import {useHistory} from 'react-router-dom';
import {CaretLeft, CalendarBlank, Users, Info, Warning} from 'phosphor-react';
import {useCompetitionData} from './CompetitionLoader';
import FollowBellButton from './FollowBellButton';
import {
	b, I18N_LOCALE_MAP, ROLE_COLORS, formatTime, formatDayHeader, getRoleLabel,
	EventIcon, countryFlag, WcaIdLink, localEventName, parseActivityCodeParts, ChanceTag, isViewer, localDayKey,
} from './shared';
import {goBackOr} from './page-history';
import {useNow} from '../../../util/hooks/useNow';

interface CompetitorDetailProps {
	registrantId: number;
}

export default function CompetitorDetail({registrantId}: CompetitorDetailProps) {
	const {t, i18n} = useTranslation();
	const history = useHistory();
	const {detail} = useCompetitionData();
	const locale = I18N_LOCALE_MAP[i18n.language] || i18n.language;

	const selected = useMemo(() => {
		return detail?.competitors?.find((c: any) => c.registrantId === registrantId) || null;
	}, [detail, registrantId]);

	const backButton = (
		<button className={b('back-sm')} onClick={() => goBackOr(history, `/competitions/${detail.competitionId}`)}>
			<CaretLeft size={16} weight="bold" />
			{t('my_schedule.back_to_competitors')}
		</button>
	);

	if (!selected) {
		return (
			<div className={b('competitor-detail')}>
				{backButton}
				<div className={b('info-banner')}>
					<Info size={20} />
					<span>{t('my_schedule.competitor_not_found')}</span>
				</div>
			</div>
		);
	}

	const wcaLiveCompId = detail.wcaLiveCompId;
	const wcaLiveCompetitors = detail.wcaLiveCompetitors || [];
	const isZkt = !!detail.competitionId?.startsWith('zkt-');
	// A ZKT competitor's records live on their federation profile, keyed by the
	// ZKT id, which the federation assigns with the first published result. Their
	// live entry carries the registration number as its id.
	const recordsKey: string | null = isZkt ? selected.zktId || null : selected.wcaId || null;
	const liveEntry = isZkt
		? wcaLiveCompetitors.find((c: any) => c.liveId === String(selected.registrantId))
		: selected.wcaId
			? wcaLiveCompetitors.find((c: any) => c.wcaId === selected.wcaId)
			: null;
	// Before the first group starts there are no results to open.
	const resultsOpen = !isZkt || competitionStarted(detail, selected);
	const isMe = isViewer(selected, detail.myWcaId, detail.myRegistrantId);

	return (
		<div className={b('competitor-detail')}>
			{backButton}

			<div className={b('competitor-profile')}>
				{selected.avatar ? (
					<img src={selected.avatar} alt="" className={b('competitor-avatar')} />
				) : (
					<div className={b('competitor-avatar-placeholder')}>
						<Users size={24} />
					</div>
				)}
				<div className={b('competitor-header')}>
					<h3 className={b('competitor-name')}>
						{selected.country && (
							<span className={b('competitor-flag')}>{countryFlag(selected.country)} </span>
						)}
						{selected.name}
					</h3>
					<div className={b('competitor-meta')}>
						{selected.wcaId && <WcaIdLink wcaId={selected.wcaId} size="md" />}
						{!selected.wcaId && selected.zktId && (
							<span className={b('competitor-country-code')}>{selected.zktId}</span>
						)}
						{selected.country && (
							<span className={b('competitor-country-code')}>{selected.country}</span>
						)}
					</div>
				</div>
				{!isMe && (
					<FollowBellButton
						competitionId={detail.competitionId}
						registrantId={selected.registrantId}
						wcaId={selected.wcaId}
						name={selected.name}
						size="lg"
						withLabel={true}
					/>
				)}
				</div>

			{selected.registeredEvents?.length > 0 && (
				<div className={b('events-badges')}>
					{selected.registeredEvents.map((eid: string) => (
						<EventIcon key={eid} eventId={eid} size={14} />
					))}
				</div>
			)}

			{/* Action buttons */}
			<div className={b('competitor-actions')}>
				{recordsKey && (
					<button
						className={b('wca-profile-btn')}
						onClick={() =>
							history.push(`/competitions/${detail.competitionId}/personal-bests/${encodeURIComponent(recordsKey)}`)
						}
					>
						{t('my_schedule.view_personal_records')}
					</button>
				)}
				{wcaLiveCompId && liveEntry && resultsOpen && (
					<button
						className={b('wca-results-btn')}
						onClick={() => history.push(`/competitions/${detail.competitionId}/persons/${registrantId}/results`)}
					>
						{t('my_schedule.view_complete_results')}
					</button>
				)}
			</div>

			{/* Disclaimer */}
			<div className={b('disclaimer')}>
				<Warning size={16} />
				<span>{t('my_schedule.times_disclaimer')}</span>
			</div>

			{selected.assignments?.length > 0 ? (
				<CompetitorDays
					assignments={selected.assignments}
					competitionId={detail.competitionId}
					locale={locale}
					t={t}
				/>
			) : (
				<div className={b('info-banner')}>
					<Info size={18} />
					<span>{t('my_schedule.no_assignments')}</span>
				</div>
			)}
		</div>
	);
}

/**
 * Has the competition started? The earliest time known from its groups and the
 * person's own assignments. With no time at all (groups not drawn yet) it has
 * not: a results button there only opened an empty page.
 */
function competitionStarted(detail: any, person: any): boolean {
	const times: string[] = [];
	for (const ev of detail?.events || []) {
		for (const r of ev.rounds || []) {
			for (const g of r.groups || []) if (g.startTime) times.push(g.startTime);
		}
	}
	for (const a of person?.assignments || []) if (a.startTime) times.push(a.startTime);
	const first = Math.min(...times.map((x) => Date.parse(x)).filter((x) => !Number.isNaN(x)));
	return Number.isFinite(first) && Date.now() >= first;
}

// --- Competitor Day Accordion ---

function CompetitorDays({assignments, competitionId, locale, t}: any) {
	const history = useHistory();
	const now = useNow(60000);
	// What the reader opened or closed; every other day follows the default. Kept
	// apart from it so a background refresh does not reopen what they closed.
	const [toggled, setToggled] = useState<Record<string, boolean>>({});

	const dayMap = useMemo(() => {
		const map = new Map<string, any[]>();
		for (const a of assignments) {
			const date = a.startTime ? localDayKey(a.startTime) : 'unknown';
			if (!map.has(date)) map.set(date, []);
			map.get(date).push(a);
		}
		return Array.from(map.entries()).sort(([a], [bk]) => a.localeCompare(bk));
	}, [assignments]);

	// Default acik gunler: bugun + tum gelecek gunler.
	// 4+ saat eski gunler otomatik kapali.
	const openByDefault = useMemo(() => {
		const FOUR_HOURS = 4 * 60 * 60 * 1000;
		const initialOpen = new Set<string>();
		for (const [date, dayAssignments] of dayMap) {
			if (date === 'unknown') {
				initialOpen.add(date);
				continue;
			}
			// Find the end time of the last activity of the day
			let lastEnd = 0;
			for (const a of dayAssignments) {
				if (a.endTime) {
					const ts = new Date(a.endTime).getTime();
					if (ts > lastEnd) lastEnd = ts;
				}
			}
			// If last activity ended less than 4 hours ago or hasn't finished yet → open
			if (lastEnd === 0 || (Date.now() - lastEnd) < FOUR_HOURS) {
				initialOpen.add(date);
			}
		}
		// Hicbiri acilmadiysa son gunu ac
		if (initialOpen.size === 0 && dayMap.length > 0) {
			initialOpen.add(dayMap[dayMap.length - 1][0]);
		}
		return initialOpen;
	}, [dayMap]);
	const isDayOpen = (date: string) => toggled[date] ?? openByDefault.has(date);

	function isCurrent(a: any): boolean {
		if (!a.startTime || !a.endTime) return false;
		const start = new Date(a.startTime).getTime();
		const end = new Date(a.endTime).getTime();
		return now >= start && now < end;
	}

	function isPast(a: any): boolean {
		if (!a.endTime) return false;
		return now >= new Date(a.endTime).getTime();
	}

	function toggleDay(date: string) {
		setToggled((prev) => ({...prev, [date]: !isDayOpen(date)}));
	}

	return (
		<div className={b('assignment-days')}>
			{dayMap.map(([date, dayAssignments]) => {
				const isOpen = isDayOpen(date);
				return (
					<div key={date} className={b('assignment-day')}>
						<button className={b('assignment-day-header', {open: isOpen})} onClick={() => toggleDay(date)}>
							<div className={b('assignment-day-left')}>
								<CalendarBlank size={16} />
								{date !== 'unknown' ? formatDayHeader(date, locale) : '-'}
							</div>
							<span className={b('assignment-day-arrow')}>{isOpen ? '\u25B2' : '\u25BC'}</span>
						</button>
						{isOpen && (
							<div className={b('assignment-table-wrapper')}>
								<table className={b('assignment-table')}>
									<thead>
										<tr>
											<th>{t('my_schedule.col_activity')}</th>
											<th>{t('my_schedule.col_time')}</th>
											<th>{t('my_schedule.col_assignment')}</th>
											<th>{t('my_schedule.col_group')}</th>
											<th>{dayAssignments.some((a: any) => a.stationNumber) ? t('my_schedule.col_station') : t('my_schedule.col_stage')}</th>
										</tr>
									</thead>
									<tbody>
										{dayAssignments.map((a: any, idx: number) => (
											<tr
												key={idx}
												className={b('assignment-row', {
													current: isCurrent(a),
													past: isPast(a) && !isCurrent(a),
												})}
												onClick={() => history.push(`/competitions/${competitionId}/activities/${a.activityCode}`)}
											>
												<td>
													{(() => {
														const eventId = parseActivityCodeParts(a.activityCode)?.eventId;
														return eventId ? localEventName(t, eventId, a.eventName) : a.eventName;
													})()}
													{a.roundNumber > 0 && ` R${a.roundNumber}`}
												</td>
												<td>{a.startTime ? formatTime(a.startTime, locale) : '-'}</td>
												<td>
													<span className={b('role', {type: ROLE_COLORS[a.assignmentCode] || 'gray'})}>
														{getRoleLabel(a.assignmentCode, t)}
													</span>
												</td>
												<td className={b('group-num')}>
													{a.groupNumber || '-'}
													<ChanceTag chance={a.chance} t={t} />
												</td>
												<td>{a.stationNumber ? a.stationNumber : (a.roomName || '-')}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}
					</div>
				);
			})}
		</div>
	);
}
