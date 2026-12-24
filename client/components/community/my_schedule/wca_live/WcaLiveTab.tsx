import React, {useMemo, Component, ErrorInfo, ReactNode} from 'react';
import SelectMenu from '../../../common/select_menu/SelectMenu';
import {useTranslation} from 'react-i18next';
import {useHistory} from 'react-router-dom';
import {Info, Warning, ArrowClockwise} from 'phosphor-react';
import i18n from '../../../../i18n/i18n';
import {useCompetitionData} from '../CompetitionLoader';
import {useWcaLiveOverview} from '../useLiveResults';
import {b, EventIcon, localEventName, liveRoundLabel, liveRoundPath, parseActivityCodeParts} from '../shared';
import {useIsMobile} from '../../../../util/hooks/useIsMobile';
import WcaLiveEventDetail from './WcaLiveEventDetail';
import WcaLiveSchedule from './WcaLiveSchedule';
import WcaLiveRecords from './WcaLiveRecords';
import WcaLivePodiums from './WcaLivePodiums';
import {useDelayedFlag} from '../useDelayedFlag';

interface Props {
	eventId: string | null;
	roundNumber: number | null;
}

// Error Boundary: crash isolation for the live tab
class WcaLiveErrorBoundary extends Component<
	{children: ReactNode; isZkt?: boolean},
	{hasError: boolean}
> {
	state = {hasError: false};

	static getDerivedStateFromError(): {hasError: boolean} {
		return {hasError: true};
	}

	componentDidCatch(error: Error, info: ErrorInfo) {
		// eslint-disable-next-line no-console
		console.error('[WcaLive] component error:', error, info);
	}

	render() {
		if (this.state.hasError) {
			return (
				<div className={b('info-banner')}>
					<Warning size={18} />
					<span>
						{i18n.t(
							this.props.isZkt ? 'my_schedule.zkt_live_error' : 'my_schedule.wca_live_error'
						)}
					</span>
				</div>
			);
		}
		return this.props.children;
	}
}

function WcaLiveTabInner({eventId, roundNumber}: Props) {
	const {t} = useTranslation();
	const history = useHistory();
	const {detail} = useCompetitionData();
	const isMobile = useIsMobile();

	const enabled = !!detail?.wcaLiveCompId;
	// Same components serve both federations; only the wording differs.
	const isZkt = !!detail?.competitionId?.startsWith('zkt-');
	const unavailableKey = isZkt ? 'my_schedule.zkt_live_unavailable' : 'my_schedule.wca_live_unavailable';
	const {data: overview, loading, lastUpdated, refresh, failed} = useWcaLiveOverview(detail?.competitionId || '', enabled);

	const selectedEvent = useMemo(() => {
		if (!overview || !eventId || !overview.events) return null;
		return overview.events.find((e: any) => e?.eventId === eventId) || null;
	}, [overview, eventId]);
	const showLoading = useDelayedFlag(loading && !overview);

	if (!enabled) {
		return (
			<div className={b('info-banner')}>
				<Info size={18} />
				<span>{t(unavailableKey)}</span>
			</div>
		);
	}

	if (loading && !overview) {
		return showLoading ? <div className={b('wca-live-loading')}>{t('my_schedule.loading')}</div> : null;
	}

	if (!overview) {
		// A failed request is not "this competition is not on ZKT Live". Saying so
		// on competition day, while the federation was only busy, sent people away
		// from a page that came back a minute later. The hook retries by itself.
		if (failed) {
			return (
				<div className={b('info-banner', {error: true})}>
					<Info size={18} />
					<div className={b('info-banner-body')}>
						<span>{t('my_schedule.live_unavailable_retrying')}</span>
						<button className={b('info-banner-retry')} onClick={refresh}>
							{t('my_schedule.retry')}
						</button>
					</div>
				</div>
			);
		}
		return (
			<div className={b('info-banner')}>
				<Info size={18} />
				<span>{t(unavailableKey)}</span>
			</div>
		);
	}

	if (!overview.events || overview.events.length === 0) {
		return (
			<div className={b('info-banner')}>
				<Info size={18} />
				<span>{t('my_schedule.wca_live_no_events')}</span>
			</div>
		);
	}

	const allRounds = overview.events.flatMap((ev: any) => ev?.rounds || []);
	const hasRounds = allRounds.length > 0;
	// None of the welcome blocks below has anything to draw (the schedule block
	// lists rounds only).
	const nothingToShow =
		!allRounds.some((r: any) => r.active) &&
		!overview.podiums?.length &&
		!overview.records?.length &&
		!(overview.schedule || []).some((venue: any) =>
			(venue?.rooms || []).some((room: any) =>
				(room?.activities || []).some((a: any) => a.startTime && parseActivityCodeParts(a.activityCode))
			)
		);

	function handleEventClick(eid: string) {
		history.push(`/competitions/${detail.competitionId}/wca-live/${eid}`);
	}

	return (
		<div className={b('wca-live')}>
			{/* Event selector: dropdown on mobile, wrapped chips on web */}
			{isMobile ? (
				<div className={b('wca-live-event-select-wrapper')}>
					<SelectMenu
						fullWidth
						value={eventId || ''}
						onChange={(value) => {
							if (value) handleEventClick(value);
							else history.push(`/competitions/${detail.competitionId}/wca-live`);
						}}
						ariaLabel={t('my_schedule.wca_live_select_event')}
						options={[
							{value: '', label: t('my_schedule.wca_live_select_event')},
							...overview.events.map((event) => ({
								value: event.eventId,
								label: localEventName(t, event.eventId, event.eventName),
							})),
						]}
					/>
				</div>
			) : (
				<div className={b('wca-live-event-chips')}>
					{overview.events.map((event) => {
						const isActive = event.eventId === eventId;
						const name = localEventName(t, event.eventId, event.eventName);
						return (
							<button
								key={event.eventId}
								className={b('wca-live-event-chip', {active: isActive})}
								onClick={() => handleEventClick(event.eventId)}
								title={name}
							>
								<EventIcon eventId={event.eventId} size={18} />
								<span className={b('wca-live-event-chip-label')}>{name}</span>
							</button>
						);
					})}
				</div>
			)}

			{selectedEvent ? (
				<WcaLiveEventDetail
					event={selectedEvent}
					competitionId={detail.competitionId}
					roundNumber={roundNumber}
					isMobile={isMobile}
				/>
			) : (
				<div className={b('wca-live-welcome-content')}>
					<div className={b('wca-live-welcome-header')}>
						<h2 className={b('wca-live-welcome-title')}>{overview.name}</h2>
						<button
							className={b('wca-live-refresh-btn', {spinning: loading})}
							onClick={refresh}
							title={t('my_schedule.refresh')}
							disabled={loading}
						>
							<ArrowClockwise size={18} />
						</button>
					</div>
					{/* Active Rounds */}
					{(() => {
						const activeRounds: {eventId: string; eventName: string; roundName: string; roundNumber: number; dayIndex: number | null}[] = [];
						for (const ev of overview.events || []) {
							for (const r of ev.rounds || []) {
								if (r.active) {
									activeRounds.push({
										eventId: ev.eventId,
										eventName: localEventName(t, ev.eventId, ev.eventName),
										roundName: liveRoundLabel(t, r, isZkt),
										roundNumber: r.number,
										dayIndex: r.dayIndex || null,
									});
								}
							}
						}
						if (activeRounds.length === 0) return null;
						return (
							<div className={b('wca-live-active-rounds')}>
								<h3 className={b('wca-live-section-title')}>{t('my_schedule.wca_live_active_rounds')}</h3>
								<div className={b('wca-live-active-rounds-grid')}>
									{activeRounds.map((ar) => (
										<button
											key={`${ar.eventId}-${ar.roundNumber}-${ar.dayIndex}`}
											className={b('wca-live-active-round-card')}
											onClick={() => history.push(liveRoundPath(detail.competitionId, ar.eventId, ar.roundNumber, ar.dayIndex))}
										>
											<EventIcon eventId={ar.eventId} size={22} />
											<span className={b('wca-live-active-round-name')}>{ar.roundName}</span>
											<span className={b('wca-live-status-badge', {live: true})}>
												{t('my_schedule.round_status_live')}
											</span>
										</button>
									))}
								</div>
							</div>
						);
					})()}
					<WcaLivePodiums podiums={overview.podiums || []} competitionId={detail.competitionId} />
					<WcaLiveSchedule schedule={overview.schedule} competitionId={detail.competitionId} />
					<WcaLiveRecords records={overview.records} competitionId={detail.competitionId} />
					{nothingToShow && (
						<div className={b('wca-live-empty')}>
							{t(hasRounds ? 'my_schedule.wca_live_no_results' : 'my_schedule.wca_live_no_rounds')}
						</div>
					)}
				</div>
			)}
		</div>
	);
}

export default function WcaLiveTab(props: Props) {
	const {detail} = useCompetitionData();
	const isZkt = !!detail?.competitionId?.startsWith('zkt-');
	return (
		<WcaLiveErrorBoundary isZkt={isZkt}>
			<WcaLiveTabInner {...props} />
		</WcaLiveErrorBoundary>
	);
}
