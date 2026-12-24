import React, {useMemo, useEffect} from 'react';
import {useTranslation} from 'react-i18next';
import {useHistory} from 'react-router-dom';
import {CaretLeft, ArrowLeft, ArrowRight, Info, MapPin} from 'phosphor-react';
import {useCompetitionData} from './CompetitionLoader';
import {
	b, I18N_LOCALE_MAP, formatTimeRange, formatWcaTime, formatResult, formatSeed, getRoleLabel,
	parseActivityCodeLabel, parseActivityCodeParts, formatRoundFormat, isMeanOf3, advancementLabel, ChanceTag,
} from './shared';
import {goBackOr, replacePage} from './page-history';

const ROLE_HEADER_COLORS: Record<string, string> = {
	competitor: 'rgba(34, 197, 94, 0.2)',
	'staff-scrambler': 'rgba(234, 179, 8, 0.2)',
	'staff-runner': 'rgba(249, 115, 22, 0.2)',
	'staff-judge': 'rgba(59, 130, 246, 0.2)',
	'staff-dataentry': 'rgba(107, 114, 128, 0.15)',
	'staff-announcer': 'rgba(236, 72, 153, 0.15)',
};

const ROLE_HEADER_BORDER: Record<string, string> = {
	competitor: '#22c55e',
	'staff-scrambler': '#eab308',
	'staff-runner': '#f97316',
	'staff-judge': '#3b82f6',
	'staff-dataentry': '#6b7280',
	'staff-announcer': '#ec4899',
};

interface ActivityDetailProps {
	activityCode: string;
}

export default function ActivityDetail({activityCode}: ActivityDetailProps) {
	const {t, i18n} = useTranslation();
	const history = useHistory();
	const {detail} = useCompetitionData();
	const locale = I18N_LOCALE_MAP[i18n.language] || i18n.language;

	const parsed = useMemo(() => parseActivityCodeParts(activityCode), [activityCode]);

	const roundMeta = useMemo(() => {
		if (!parsed || !detail?.events) return null;
		const event = detail.events.find((e: any) => e.eventId === parsed.eventId);
		if (!event) return null;
		return event.rounds.find((r: any) => r.roundNumber === parsed.roundNumber) || null;
	}, [detail, parsed]);

	const {prevCode, nextCode, navLabel} = useMemo(() => {
		if (!parsed || !detail?.events) return {prevCode: null, nextCode: null, navLabel: 'group' as const};

		if (parsed.groupNumber && roundMeta) {
			// Neighbours come from the list, not from number ± 1: a deleted group
			// leaves a gap in the numbers.
			const numbers: number[] = roundMeta.groups.map((g: any) => g.groupNumber);
			const codeOf = (n: number | undefined) => (n ? `${parsed.eventId}-r${parsed.roundNumber}-g${n}` : null);
			return {
				prevCode: codeOf(numbers.filter((n) => n < parsed.groupNumber).pop()),
				nextCode: codeOf(numbers.find((n) => n > parsed.groupNumber)),
				navLabel: 'group' as const,
			};
		}

		// Round level: prev/next round (within the same event)
		const event = detail.events.find((e: any) => e.eventId === parsed.eventId);
		const maxRound = event?.rounds?.length || 0;
		return {
			prevCode: parsed.roundNumber > 1
				? `${parsed.eventId}-r${parsed.roundNumber - 1}` : null,
			nextCode: parsed.roundNumber < maxRound
				? `${parsed.eventId}-r${parsed.roundNumber + 1}` : null,
			navLabel: 'round' as const,
		};
	}, [parsed, roundMeta, detail]);

	const peopleInActivity = useMemo(() => {
		if (!detail?.competitors) return [];

		// Once exact match dene, yoksa prefix ile ara (orn. "skewb-r1" → "skewb-r1-g1", "skewb-r1-g2")
		const prefix = activityCode + '-';
		const matchFn = (a: any) => a.activityCode === activityCode || a.activityCode.startsWith(prefix);

		return detail.competitors
			.filter((c: any) => c.assignments.some(matchFn))
			.map((c: any) => ({
				...c,
				assignment: c.assignments.find(matchFn),
			}));
	}, [detail, activityCode]);

	const seedMap = useMemo(() => {
		if (!parsed || !roundMeta) return new Map<number, number>();
		const map = new Map<number, number>();
		for (const group of roundMeta.groups) {
			for (const comp of group.competitors) {
				if (comp.seedResult && comp.assignmentCode === 'competitor') {
					map.set(comp.registrantId, comp.seedResult);
				}
			}
		}
		return map;
	}, [roundMeta, parsed]);

	// Sira: Yarismaci → Karistirmaci → Runner → Hakem
	const byRole = useMemo(() => {
		const map = new Map<string, any[]>();
		for (const p of peopleInActivity) {
			const code = p.assignment.assignmentCode;
			if (!map.has(code)) map.set(code, []);
			map.get(code).push(p);
		}
		const order = ['competitor', 'staff-scrambler', 'staff-runner', 'staff-judge'];
		const sorted = new Map<string, any[]>();
		for (const role of order) {
			if (map.has(role)) {
				const people = map.get(role);
				if (role === 'competitor') {
					people.sort((a: any, bx: any) => {
						const stA = a.assignment.stationNumber || Infinity;
						const stB = bx.assignment.stationNumber || Infinity;
						if (stA !== stB) return stA - stB;
						const sa = seedMap.get(a.registrantId) || Infinity;
						const sb = seedMap.get(bx.registrantId) || Infinity;
						if (sa !== sb) return sa - sb;
						return a.name.localeCompare(bx.name);
					});
				} else {
					people.sort((a: any, bx: any) => a.name.localeCompare(bx.name));
				}
				sorted.set(role, people);
				map.delete(role);
			}
		}
		for (const [role, people] of map.entries()) {
			sorted.set(role, people.sort((a: any, bx: any) => a.name.localeCompare(bx.name)));
		}
		return sorted;
	}, [peopleInActivity, seedMap]);

	const group = parsed?.groupNumber
		? roundMeta?.groups?.find((g: any) => g.groupNumber === parsed.groupNumber)
		: null;
	// A whole round (no group in the code) runs from its first group to its last;
	// one person's own group used to stand in for it.
	const timeInfo = useMemo(() => {
		const own = peopleInActivity.map((p: any) => p.assignment);
		const slots = own.length > 0 ? own : group ? [group] : [];
		if (slots.length === 0) return null;
		const starts = slots.map((s: any) => s.startTime).filter(Boolean).sort();
		const ends = slots.map((s: any) => s.endTime).filter(Boolean).sort();
		const rooms = new Set(slots.map((s: any) => s.roomName).filter(Boolean));
		return {startTime: starts[0], endTime: ends[ends.length - 1], roomName: rooms.size === 1 ? [...rooms][0] as string : null};
	}, [peopleInActivity, group]);

	// Stepping to a sibling group or round REPLACES the history entry instead of
	// pushing one. Otherwise three "Next group" presses left three entries behind,
	// and "Go back" walked back through the groups instead of
	// returning to the page the user came from. The device back button follows
	// the same history, so it is fixed by the same change.
	function goToSibling(code: string) {
		replacePage(history, `/competitions/${detail.competitionId}/activities/${code}`);
	}

	// Klavye kisayollari: Sol/Sag ok tuslari
	useEffect(() => {
		function handleKeydown(e: KeyboardEvent) {
			if (e.key === 'ArrowLeft' && prevCode) goToSibling(prevCode);
			if (e.key === 'ArrowRight' && nextCode) goToSibling(nextCode);
		}
		document.addEventListener('keydown', handleKeydown);
		return () => document.removeEventListener('keydown', handleKeydown);
	}, [prevCode, nextCode, detail?.competitionId]);
	const activityLabel = parseActivityCodeLabel(activityCode, roundMeta?.dayRoundNumber);
	// ZKT Dual Chance: which chance this group runs.
	const groupChance = group?.chance ?? null;
	const eventId = parsed?.eventId || '';
	const advancement = roundMeta
		? advancementLabel(t, roundMeta.advancementType, roundMeta.advancementLevel, eventId, isMeanOf3(roundMeta.format))
		: null;

	function goToPerson(registrantId: number) {
		history.push(`/competitions/${detail.competitionId}/persons/${registrantId}`);
	}

	return (
		<div className={b('activity-detail')}>
			<button className={b('back-sm')} onClick={() => goBackOr(history, `/competitions/${detail.competitionId}`)}>
				<CaretLeft size={16} weight="bold" />
				{t('my_schedule.back_to_competitors')}
			</button>

			{/* Prev/Next */}
			{(prevCode || nextCode) && (
				<div className={b('group-nav')}>
					<button
						className={b('group-nav-btn', {disabled: !prevCode})}
						disabled={!prevCode}
						onClick={() => prevCode && goToSibling(prevCode)}
					>
						<ArrowLeft size={14} />
						{navLabel === 'round' ? t('my_schedule.prev_round') : t('my_schedule.prev_group')}
					</button>
					<button
						className={b('group-nav-btn', {disabled: !nextCode})}
						disabled={!nextCode}
						onClick={() => nextCode && goToSibling(nextCode)}
					>
						{navLabel === 'round' ? t('my_schedule.next_round') : t('my_schedule.next_group')}
						<ArrowRight size={14} />
					</button>
				</div>
			)}

			<h2 className={b('activity-title')}>
				{activityLabel}
				<ChanceTag chance={groupChance} t={t} />
			</h2>

			{timeInfo && (
				<div className={b('activity-meta')}>
					{timeInfo.startTime && (
						<span className={b('activity-time')}>
							{formatTimeRange(timeInfo.startTime, timeInfo.endTime, locale)}
						</span>
					)}
					{timeInfo.roomName && (
						<span className={b('activity-room')}>
							<MapPin size={14} />
							{timeInfo.roomName}
						</span>
					)}
				</div>
			)}

			{roundMeta && (
				<div className={b('round-info')}>
					{roundMeta.format && (
						<span className={b('round-info-item')}>{formatRoundFormat(roundMeta.format)}</span>
					)}
					{roundMeta.dualChance && (
						<span className={b('round-info-item')}>{t('zkt_comp.dual_chance')}</span>
					)}
					{roundMeta.timeLimit && (
						<span className={b('round-info-item')}>
							{t('my_schedule.time_limit')}: {formatWcaTime(roundMeta.timeLimit)}
						</span>
					)}
					{roundMeta.cutoff && (
						<span className={b('round-info-item')}>
							{t('my_schedule.cutoff')}: {formatResult(roundMeta.cutoff, eventId)}
						</span>
					)}
					{advancement && <span className={b('round-info-item')}>{advancement}</span>}
				</div>
			)}

			{peopleInActivity.length === 0 && (
				<div className={b('info-banner')}>
					<Info size={18} />
					<span>{t('my_schedule.no_people_in_activity')}</span>
				</div>
			)}

			{peopleInActivity.length > 0 && <div className={b('competitor-count')}>
				<span>{t('my_schedule.activity_people_count', {count: peopleInActivity.length})}</span>
				{byRole.size > 1 && (
					<span className={b('role-breakdown')}>
						{Array.from(byRole.entries()).map(([role, people]) => (
							<span key={role} className={b('role-breakdown-item')}>
								{getRoleLabel(role, t)} {people.length}
							</span>
						)).reduce((prev: any, curr: any, i: number) => i === 0 ? [curr] : [...prev, <span key={`sep-${i}`} className={b('role-sep')}>&middot;</span>, curr], [])}
					</span>
				)}
			</div>}

			{/* Role sections */}
			{Array.from(byRole.entries()).map(([role, people]) => {
				const headerBg = ROLE_HEADER_COLORS[role] || 'rgba(107, 114, 128, 0.15)';
				const headerBorder = ROLE_HEADER_BORDER[role] || '#6b7280';
				const isCompetitor = role === 'competitor';
				const anyHasStation = isCompetitor && people.some((p: any) => p.assignment.stationNumber);
				const showSeedTable = isCompetitor;

				return (
					<div key={role} className={b('activity-role-group')}>
						{/* Renkli header - referans gibi */}
						<div
							className={b('activity-section-header')}
							style={{backgroundColor: headerBg, borderBottomColor: headerBorder}}
						>
							<span className={b('activity-section-title')}>{getRoleLabel(role, t)}</span>
							<span className={b('activity-section-count')}>({people.length})</span>
						</div>

						{showSeedTable ? (
							/* Yarismaci tablosu: Name | Seed Result | Station Number */
							<div className={b('activity-table-wrapper')}>
								<table className={b('activity-table')}>
									<thead>
										<tr>
											<th>{t('my_schedule.col_name')}</th>
											<th style={{textAlign: 'center'}}>{t('my_schedule.seed_result')}</th>
											{anyHasStation && <th style={{textAlign: 'center'}}>{t('my_schedule.col_station')}</th>}
										</tr>
									</thead>
									<tbody>
										{people.map((p: any) => (
											<tr
												key={p.registrantId}
												className={b('assignment-row')}
												onClick={() => goToPerson(p.registrantId)}
											>
												<td>{p.name}</td>
												<td className={b('seed-result')}>
													{seedMap.get(p.registrantId) ? formatSeed(seedMap.get(p.registrantId), eventId) : '-'}
												</td>
												{anyHasStation && <td className={b('events-cell-center')}>{p.assignment.stationNumber || '-'}</td>}
											</tr>
										))}
									</tbody>
								</table>
							</div>
						) : (
							/* Tek sutun liste, role rengine gore zebra */
							<div className={[
								b('activity-role-list'),
								role === 'competitor' ? b('activity-role-list', {competitor: true}) : '',
								role === 'staff-scrambler' ? b('activity-role-list', {scrambler: true}) : '',
								role === 'staff-runner' ? b('activity-role-list', {runner: true}) : '',
								role === 'staff-judge' ? b('activity-role-list', {judge: true}) : '',
							].filter(Boolean).join(' ')}>
								{people.map((p: any) => (
									<div
										key={p.registrantId}
										className={b('activity-role-row')}
										onClick={() => goToPerson(p.registrantId)}
									>
										{p.name}
									</div>
								))}
							</div>
						)}
					</div>
				);
			})}
		</div>
	);
}
