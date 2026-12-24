import React, {useMemo} from 'react';
import {useTranslation} from 'react-i18next';
import {useCompetitionData} from './CompetitionLoader';
import {useWcaLiveOverview} from './useLiveResults';
import {I18N_LOCALE_MAP, scheduleRoundTitle} from './shared';
import {useDelayedFlag} from './useDelayedFlag';
// The programme is drawn by the ZKT competition timeline, so this view pulls in
// that stylesheet too — it is not loaded by the WCA-view page otherwise.
import '../zkt_competitions/ZktCompetitions.scss';
import ZktScheduleTimeline from '../zkt_competitions/ZktScheduleTimeline';
import {ScheduleRow, collectRooms} from '../zkt_competitions/scheduleUtils';
import {b as zktB} from '../zkt_competitions/shared';

/**
 * The competition's whole programme, on the WCA-shaped competition page.
 *
 * The rounds and the organizer's own items (check-in, lunch, the ceremony) come
 * from the live overview's schedule — the same block the WCA Live welcome
 * screen reads — rather than from `detail.schedule`, which holds only the
 * viewer's own assignments.
 */
export default function CompetitionSchedule() {
	const {t, i18n} = useTranslation();
	const {detail} = useCompetitionData();
	const isZkt = !!detail?.competitionId?.startsWith('zkt-');
	const locale = I18N_LOCALE_MAP[i18n.language] || i18n.language;
	const {data: overview, loading} = useWcaLiveOverview(
		detail?.competitionId || '',
		!!detail?.wcaLiveCompId
	);

	const rows: ScheduleRow[] = useMemo(() => {
		const out: ScheduleRow[] = [];
		for (const venue of overview?.schedule || []) {
			for (const room of venue?.rooms || []) {
				for (const activity of room?.activities || []) {
					if (!activity?.startTime) continue;
					// An activity code means it is an event round; the organizer's own
					// items carry none and are drawn as plain blocks.
					const code: string = activity.activityCode || '';
					const eventId = code ? code.split('-')[0] : undefined;
					out.push({
						id: String(activity.activityId),
						title: scheduleRoundTitle(t, eventId, activity),
						start: activity.startTime,
						// An item without an end arrives with its start repeated.
						end: activity.endTime && activity.endTime !== activity.startTime ? activity.endTime : null,
						isRound: !!code,
						eventId,
						dayLabel: activity.dayLabel ?? null,
						dayName: activity.dayLabel ?? null,
						// ZKT files an item without a room under the competition's place;
						// that is no room to list in the legend.
						roomName: isZkt && room.name === venue.name ? null : room.name ?? null,
						roomColor: room.color ?? null,
					});
				}
			}
		}
		return out.sort((a, c) => String(a.start).localeCompare(String(c.start)));
	}, [overview?.schedule, isZkt, t]);

	const showLoading = useDelayedFlag(loading && rows.length === 0);
	const rooms = collectRooms(rows);
	const showRooms = rooms.length > 1;

	if (loading && rows.length === 0) {
		return showLoading ? <div className={zktB('empty')}>{t('my_schedule.loading')}</div> : null;
	}
	if (rows.length === 0) {
		return <div className={zktB('empty')}>{t('zkt_comp.no_schedule_yet')}</div>;
	}

	return (
		<div className={zktB('schedule-tab')}>
			{showRooms && (
				<div className={zktB('schedule-legend')}>
					{rooms.map((room) => (
						<span key={room.name} className={zktB('schedule-legend-item')}>
							<i
								className={zktB('schedule-legend-dot')}
								style={room.color ? {background: room.color} : undefined}
							/>
							{room.name}
						</span>
					))}
				</div>
			)}

			{/* The venue's own zone is not published on this payload, so times read in
			    the viewer's zone: correct for everyone standing at the venue. */}
			<ZktScheduleTimeline
				rows={rows}
				locale={locale}
				labels={{now: t('zkt_comp.schedule_now')}}
			/>
		</div>
	);
}
