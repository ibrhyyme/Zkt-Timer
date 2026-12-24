import React, {useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useHistory} from 'react-router-dom';
import {CaretLeft, ArrowClockwise, Warning, Info} from 'phosphor-react';
import {b, formatResult, formatAttempts, UpdatedAgo, countryFlag, EventIcon, RecordTag, WcaIdLink, localEventName, liveRoundLabel, isFinalOfCompetitor} from '../shared';
import {goBackOr} from '../page-history';
import {useCompetitionData} from '../CompetitionLoader';
import {useCompetitorLiveResults} from '../useLiveResults';
import {useIsMobile} from '../../../../util/hooks/useIsMobile';
import ResultModal, {ResultModalRow} from './ResultModal';
import {useDelayedFlag} from '../useDelayedFlag';

interface Props {
	registrantId: number;
}

const BLD_EVENTS = ['333bf', '444bf', '555bf', '333mbf'];

export default function CompetitorLiveResults({registrantId}: Props) {
	const {t} = useTranslation();
	const history = useHistory();
	const {detail} = useCompetitionData();
	const isMobile = useIsMobile();
	const [modalRow, setModalRow] = useState<ResultModalRow | null>(null);

	const selected = useMemo(() => {
		return detail?.competitors?.find((c: any) => c.registrantId === registrantId) || null;
	}, [detail, registrantId]);

	const liveCompetitor = useMemo(() => {
		if (!detail?.wcaLiveCompetitors) return null;
		// On a ZKT competition the live id is the registration number, and names
		// are not unique enough to be the key.
		if (detail.competitionId?.startsWith('zkt-') && selected) {
			const byRegistrant = detail.wcaLiveCompetitors.find((c: any) => c.liveId === String(selected.registrantId));
			if (byRegistrant) return byRegistrant;
		}
		if (selected?.wcaId) {
			const byWcaId = detail.wcaLiveCompetitors.find((c: any) => c.wcaId === selected.wcaId);
			if (byWcaId) return byWcaId;
		}
		// By name only for somebody one of the two lists has no id for: two ids
		// under one name are two people.
		return (
			detail.wcaLiveCompetitors.find(
				(c: any) => !!selected?.name && c.name === selected.name && !(c.wcaId && selected.wcaId)
			) || null
		);
	}, [detail, selected]);

	const competitionId: string = detail?.competitionId || '';
	const personLiveId = liveCompetitor?.liveId || null;

	const {data, loading, lastUpdated, lastError, refresh} = useCompetitorLiveResults(
		competitionId,
		personLiveId,
		!!personLiveId && !!competitionId
	);
	const showSkeleton = useDelayedFlag(loading && !data);

	// Sonuclari event ID'ye gore grupla
	const eventGroups = useMemo(() => {
		if (!data?.results) return [];
		const groups = new Map<string, {eventId: string; eventName: string; entries: any[]}>();
		for (const r of data.results) {
			if (!groups.has(r.eventId)) {
				groups.set(r.eventId, {eventId: r.eventId, eventName: localEventName(t, r.eventId, r.eventName), entries: []});
			}
			groups.get(r.eventId)!.entries.push(r);
		}
		return Array.from(groups.values());
	}, [data, t]);

	const backButton = (
		<button
			className={b('back-sm')}
			onClick={() => goBackOr(history, `/competitions/${competitionId}${selected ? `/persons/${registrantId}` : ''}`)}
		>
			<CaretLeft size={16} weight="bold" />
			{t(selected ? 'my_schedule.back_to_competitor' : 'my_schedule.back_to_competitors')}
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

	if (!liveCompetitor) {
		return (
			<div className={b('competitor-detail')}>
				{backButton}
				<div className={b('info-banner')}>
					<Info size={20} />
					<span>{t('my_schedule.no_competitor_results')}</span>
				</div>
			</div>
		);
	}

	const showStaleBanner = lastError && lastUpdated && (lastError - lastUpdated > 0) && (Date.now() - lastError < 5 * 60 * 1000);

	function showAverage(eventId: string, numAttempts: number): boolean {
		return numAttempts > 1 && !BLD_EVENTS.includes(eventId);
	}

	// A ZKT round is named in the viewer's language; a WCA one keeps WCA Live's name.
	const isZkt = competitionId.startsWith('zkt-');
	const roundLabel = (entry: any) =>
		liveRoundLabel(
			t,
			{
				number: entry.roundNumber,
				name: entry.roundName,
				isFinal: isZkt && isFinalOfCompetitor(detail?.events, entry.eventId, entry.roundNumber, selected?.dayLabel),
			},
			isZkt
		);

	function handleRowClick(entry: any) {
		const numAttempts = entry.format?.numberOfAttempts || (entry.attempts?.length || 0);
		const formattedAttempts = formatAttempts(entry.attempts || [], numAttempts, entry.eventId);
		setModalRow({
			title: `${localEventName(t, entry.eventId, entry.eventName)} · ${roundLabel(entry)}`,
			ranking: entry.ranking,
			best: entry.best,
			average: entry.average,
			attempts: formattedAttempts,
			eventId: entry.eventId,
			averageRecordTag: entry.averageRecordTag,
			singleRecordTag: entry.singleRecordTag,
			personWcaId: null, // Kendisi zaten — profile butonu gerekmez
		});
	}

	return (
		<div className={b('competitor-detail')}>
			{backButton}

			{/* Header */}
			<div className={b('competitor-results-header')}>
				<div className={b('competitor-results-title-row')}>
					<h3 className={b('competitor-results-title')}>
						{data?.personCountryIso2 && (
							<span className={b('competitor-flag')}>{countryFlag(data.personCountryIso2)} </span>
						)}
						{data?.personName || selected.name}
					</h3>
					<button
						className={b('wca-live-refresh-btn', {spinning: loading})}
						onClick={refresh}
						title={t('my_schedule.refresh')}
						disabled={loading}
					>
						<ArrowClockwise size={18} />
					</button>
				</div>
				{(data?.personWcaId || selected.wcaId) && (
					<div className={b('competitor-results-subtitle')}>
						<WcaIdLink wcaId={data?.personWcaId || selected.wcaId} />
					</div>
				)}
			</div>

			{/* Stale data banner */}
			{showStaleBanner && (
				<div className={b('wca-live-stale-banner')}>
					<Warning size={16} />
					<span>{t('my_schedule.connection_error_stale')}</span>
					<button className={b('wca-live-stale-retry')} onClick={refresh}>
						<ArrowClockwise size={14} />
					</button>
				</div>
			)}

			{/* Last updated */}
			{lastUpdated && (
				<div className={b('wca-live-last-updated')}>
					<UpdatedAgo timestamp={lastUpdated} t={t} />
				</div>
			)}

			{/* Loading skeleton */}
			{showSkeleton && (
				<div className={b('wca-live-skeleton')}>
					{Array.from({length: 6}).map((_, i) => (
						<div key={i} className={b('wca-live-skeleton-row')} />
					))}
				</div>
			)}

			{/* Empty state */}
			{!loading && !lastError && eventGroups.length === 0 && (
				<div className={b('wca-live-empty')}>{t('my_schedule.no_competitor_results')}</div>
			)}

			{/* Error state */}
			{!loading && !data && lastError && (
				<div className={b('wca-live-empty')}>{t('my_schedule.results_error')}</div>
			)}

			{/* Event-based grouped results */}
			{eventGroups.map((group) => {
				// Bu event'in maks attempt sayisi (round'lar farkli olabilir)
				const maxAttempts = group.entries.reduce((max: number, e: any) => {
					const n = e.format?.numberOfAttempts || (e.attempts?.length || 0);
					return n > max ? n : max;
				}, 0);
				const showAvgCol = showAverage(group.eventId, maxAttempts);

				return (
					<div key={group.eventId} className={b('competitor-results-event')}>
						<div className={b('competitor-results-event-header')}>
							<EventIcon eventId={group.eventId} size={22} />
							<h4 className={b('competitor-results-event-name')}>{group.eventName}</h4>
						</div>

						<div className={b('wca-live-results-wrapper')}>
							<table className={b('wca-live-results-table', {mobile: isMobile})}>
								<thead>
									<tr>
										<th className={b('wca-live-th-name')}>{t('my_schedule.col_round')}</th>
										<th className={b('wca-live-th-rank')}>#</th>
										{showAvgCol && <th>{t('my_schedule.col_average')}</th>}
										<th>{t('my_schedule.col_best')}</th>
										{!isMobile && Array.from({length: maxAttempts}).map((_, i) => (
											<th key={i} className={b('wca-live-th-attempt')}>{i + 1}</th>
										))}
									</tr>
								</thead>
								<tbody>
									{group.entries.map((entry: any) => {
										const numAttempts = entry.format?.numberOfAttempts || maxAttempts;
										const attempts = formatAttempts(entry.attempts || [], numAttempts, entry.eventId);
										return (
											<tr
												key={`${entry.eventId}-${entry.roundNumber}`}
												className={b('wca-live-result-row', {
													advancing: entry.advancing && !entry.advancingQuestionable,
													questionable: entry.advancing && entry.advancingQuestionable,
													clickable: isMobile,
												})}
												onClick={() => {
													if (isMobile) handleRowClick(entry);
												}}
											>
												<td className={b('wca-live-person')}>
													<span className={b('wca-live-person-name')}>{roundLabel(entry)}</span>
												</td>
												<td className={b('wca-live-rank')}>{entry.ranking ?? '-'}</td>
												{showAvgCol && (
													<td className={b('wca-live-time', {strong: true})}>
														<span className={b('wca-live-time-inner')}>
															{formatResult(entry.average, entry.eventId, true)}
															<RecordTag tag={entry.averageRecordTag} />
														</span>
													</td>
												)}
												<td className={b('wca-live-time')}>
													<span className={b('wca-live-time-inner')}>
														{formatResult(entry.best, entry.eventId, false)}
														<RecordTag tag={entry.singleRecordTag} />
													</span>
												</td>
												{!isMobile && Array.from({length: maxAttempts}).map((_, i) => (
													<td key={i} className={b('wca-live-attempt')}>{attempts[i] || ''}</td>
												))}
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
					</div>
				);
			})}

			{/* Mobil detay modal */}
			{modalRow && (
				<ResultModal
					row={modalRow}
					competitionId={competitionId}
					onClose={() => setModalRow(null)}
					t={t}
					showAverage={showAverage(modalRow.eventId, modalRow.attempts.length)}
					showViewProfile={false}
				/>
			)}
		</div>
	);
}
