import {WcaApiService} from './WcaApiService';

// --- WCIF Interfaces ---

export interface WcifActivity {
	id: number;
	name: string;
	activityCode: string;
	startTime: string;
	endTime: string;
	childActivities: WcifActivity[];
	scrambleSetId?: number;
}

export interface WcifRoom {
	id: number;
	name: string;
	color: string;
	activities: WcifActivity[];
}

export interface WcifVenue {
	id: number;
	name: string;
	latitudeMicrodegrees: number;
	longitudeMicrodegrees: number;
	timezone: string;
	rooms: WcifRoom[];
}

export interface WcifAssignment {
	activityId: number;
	assignmentCode: string;
	stationNumber?: number;
}

export interface WcifPersonalBest {
	eventId: string;
	best: number;
	type: 'single' | 'average';
	worldRanking: number;
	continentalRanking: number;
	nationalRanking: number;
}

export interface WcifPerson {
	registrantId: number;
	wcaUserId: number;
	wcaId: string;
	/**
	 * Federation identities, present only on ZKT WCIF (the WCA export has no such
	 * fields). `zktUserId` is the account and is always set for a member;
	 * `zktId` is the competitor identity and only exists once they have competed.
	 * The viewer is matched on these — the federation dropped WCA as an identity,
	 * so `wcaId` is null for everyone there.
	 */
	zktId?: string | null;
	zktUserId?: string | null;
	name: string;
	countryIso2?: string;
	roles: string[];
	registration?: {
		eventIds: string[];
		status: string;
	};
	assignments: WcifAssignment[];
	personalBests?: WcifPersonalBest[];
}

export interface WcifData {
	id: string;
	name: string;
	persons: WcifPerson[];
	events?: {
		id: string;
		rounds: {
			id: string;
			format: string;
			timeLimit?: {centiseconds: number; cumulativeRoundIds?: string[]};
			cutoff?: {numberOfAttempts: number; attemptResult: number};
			advancementCondition?: {type: string; level: number};
			results?: {
				personId: number;
				ranking: number | null;
				best: number;
				average: number;
				attempts: {result: number}[];
			}[];
		}[];
	}[];
	schedule: {
		startDate: string;
		numberOfDays: number;
		venues: WcifVenue[];
	};
}

export interface ActivityInfo {
	id: number;
	name: string;
	activityCode: string;
	startTime: string;
	endTime: string;
	roomName: string;
	roomColor: string;
	venueName: string;
}

// --- Schedule types (Tab 3) ---

export interface ScheduleAssignment {
	activityCode: string;
	eventName: string;
	roundNumber: number;
	groupNumber: number | null;
	assignmentCode: string;
	startTime: string;
	endTime: string;
	roomName: string;
	roomColor: string | null;
	venueName: string;
	stationNumber: number | null;
	/** ZKT Dual Chance round only (set by applyZktDualChance). */
	chance?: number | null;
}

export interface ScheduleDay {
	date: string;
	assignments: ScheduleAssignment[];
}

// --- Competitor types (Tab 1) ---

export interface CompetitorAssignment {
	activityCode: string;
	eventName: string;
	roundNumber: number;
	groupNumber: number | null;
	assignmentCode: string;
	startTime: string | null;
	endTime: string | null;
	stationNumber: number | null;
	roomName: string | null;
	/** ZKT Dual Chance round only (set by applyZktDualChance). */
	chance?: number | null;
}


export interface PersonalBestEntry {
	eventId: string;
	type: string;
	best: number;
	worldRanking: number;
	continentalRanking: number;
	nationalRanking: number;
}

export interface CompetitorEntry {
	name: string;
	wcaId: string | null;
	/** ZKT competitions only — the id shown where a WCA competition shows wcaId. */
	zktId?: string | null;
	country: string | null;
	avatar: string | null;
	registrantId: number;
	wcaUserId: number | null;
	registeredEvents: string[];
	assignments: CompetitorAssignment[];
	personalBests: PersonalBestEntry[];
	/**
	 * Day-split competitions (a ZKT concept WCIF has no field for, carried as a
	 * person extension): which day of the competition this person attends. Null
	 * on every WCA competition and on ordinary ZKT ones.
	 */
	dayLabel?: string | null;
}

// --- Event types (Tab 2) ---

export interface GroupCompetitor {
	name: string;
	wcaId: string | null;
	registrantId: number;
	assignmentCode: string;
	seedResult: number | null;
}

export interface GroupEntry {
	groupNumber: number;
	activityCode: string;
	competitors: GroupCompetitor[];
	startTime: string | null;
	endTime: string | null;
	/** ZKT Dual Chance round only (set by applyZktDualChance). */
	chance?: number | null;
}

export interface RoundEntry {
	roundNumber: number;
	format: string;
	timeLimit: number | null;
	cutoff: number | null;
	cutoffAttempts: number | null;
	advancementType: string | null;
	advancementLevel: number | null;
	/** ZKT Dual Chance round (set by applyZktDualChance). */
	dualChance?: boolean;
	/** Two-day ZKT events only (see dayRoundNumbers): the number to write, and the round's day. */
	dayRoundNumber?: number | null;
	dayLabel?: string | null;
	groups: GroupEntry[];
}

export interface EventDetailEntry {
	eventId: string;
	eventName: string;
	/**
	 * Day-split ZKT competitions: the day this event is pinned to, when the
	 * organizer pinned it to one. Null on every WCA competition and on a ZKT
	 * event that runs on both days. Turning up on the wrong morning means
	 * missing the event, so this belongs next to the event name.
	 */
	dayLabel?: string | null;
	rounds: RoundEntry[];
}

// --- Rankings types (Tab 4) ---

export interface RankingRow {
	name: string;
	wcaId: string | null;
	registrantId: number;
	eventId: string;
	single: number | null;
	average: number | null;
	singleWorldRank: number | null;
	averageWorldRank: number | null;
}

// --- Competition Detail (root) ---

export interface CompetitionDetail {
	competitionId: string;
	competitionName: string;
	myWcaId: string | null;
	myRegistrantId: number | null;
	myRegistrationStatus: string | null;
	myRegisteredEvents: string[];
	/**
	 * The days of a day-split ZKT competition, empty everywhere else. Non-empty
	 * changes how the whole schedule reads: each competitor attends exactly one
	 * of them.
	 */
	days: {position: number; label: string; date: string; named: boolean}[];
	/** The viewer's own day, when they are registered for such a competition. */
	myDayLabel: string | null;
	competitors: CompetitorEntry[];
	events: EventDetailEntry[];
	schedule: ScheduleDay[];
	allPersonalBests: RankingRow[];
	wcaLiveCompId: string | null;
	// `wcaId` is absent for federation members who have no WCA id. Two producers
	// spell that differently — the WCIF path uses null, the ZKT adapter omits the
	// key — so both are accepted rather than forcing one to convert.
	wcaLiveCompetitors: {wcaId?: string | null; liveId: string; name: string}[];
	wcaLiveRoundMap: {activityCode: string; liveRoundId: string}[];
	info: any;
}

// --- Helpers ---

/**
 * The day a person attends, from the ZKT registration extension. WCIF itself has
 * no field for it: a day-split competition is a federation concept, so it rides
 * along as `org.zktimer.zktRegistration.v1` and is simply absent everywhere else.
 */
function zktPersonDayLabel(person: any): string | null {
	const ext = (person?.extensions || []).find(
		(e: any) => e?.id === 'org.zktimer.zktRegistration.v1'
	);
	return (ext?.data?.dayLabel as string) || null;
}

/**
 * The day a ZKT event is pinned to, from the event extension. Empty for an
 * event that runs on both days (and for every WCA competition, which has no
 * such extension at all).
 */
function zktEventDayLabel(event: any): string | null {
	const ext = (event?.extensions || []).find((e: any) => e?.id === 'org.zktimer.zktEvent.v1');
	return (ext?.data?.fixedDayLabel as string) || null;
}

function zktRoundData(round: any): any {
	return (round?.extensions || []).find((e: any) => e?.id === 'org.zktimer.zktRound.v1')?.data;
}

/**
 * The number people know a round by, for the events a ZKT competition splits over two days.
 * Each day runs its own "1. Tur", but WCIF needs one id per round, so its codes count on from
 * day to day: the second day's first round is "333-r2". The code stays the round's address;
 * this is only what gets written. Keyed by code, empty for every other event and competition.
 */
export function dayRoundNumbers(events: any[] | null | undefined): Map<string, number> {
	const out = new Map<string, number>();
	for (const event of events || []) {
		const own = (event?.rounds || []).map((r: any) => zktRoundData(r)?.roundNumber as number | undefined);
		if (!own.some(Boolean)) continue;
		// The shared final says no number of its own: it follows the longest day.
		let last = 0;
		own.forEach((n: number | undefined, i: number) => {
			const number = n || last + 1;
			last = Math.max(last, number);
			out.set(`${event.id}-r${i + 1}`, number);
		});
	}
	return out;
}

/** The competition's days, from the ZKT competition extension. */
function zktCompetitionDays(
	wcif: any
): {position: number; label: string; date: string; named: boolean}[] {
	const ext = (wcif?.extensions || []).find(
		(e: any) => e?.id === 'org.zktimer.zktCompetition.v1'
	);
	const days = ext?.data?.days;
	return Array.isArray(days) ? days : [];
}

const ACTIVITY_CODE_REGEX = /^(\w+)-r(\d+)(?:-g(\d+))?(?:-a(\d+))?$/;

export function flattenActivities(venues: WcifVenue[]): Map<number, ActivityInfo> {
	const map = new Map<number, ActivityInfo>();

	for (const venue of venues) {
		for (const room of venue.rooms) {
			const addActivity = (activity: WcifActivity) => {
				map.set(activity.id, {
					id: activity.id,
					name: activity.name,
					activityCode: activity.activityCode,
					startTime: activity.startTime,
					endTime: activity.endTime,
					roomName: room.name,
					roomColor: room.color,
					venueName: venue.name,
				});

				for (const child of activity.childActivities || []) {
					addActivity(child);
				}
			};

			for (const activity of room.activities) {
				addActivity(activity);
			}
		}
	}

	return map;
}

export function parseActivityCode(activityCode: string): {eventId: string; roundNumber: number; groupNumber: number | null} {
	const match = activityCode.match(ACTIVITY_CODE_REGEX);
	if (!match) {
		return {eventId: activityCode, roundNumber: 0, groupNumber: null};
	}

	return {
		eventId: match[1],
		roundNumber: parseInt(match[2], 10),
		groupNumber: match[3] ? parseInt(match[3], 10) : null,
	};
}

function extractDate(isoString: string): string {
	return isoString.substring(0, 10);
}

function groupByDay(assignments: ScheduleAssignment[]): ScheduleDay[] {
	const dayMap = new Map<string, ScheduleAssignment[]>();
	for (const a of assignments) {
		const date = extractDate(a.startTime);
		if (!dayMap.has(date)) {
			dayMap.set(date, []);
		}
		dayMap.get(date).push(a);
	}

	return Array.from(dayMap.entries())
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([date, dayAssignments]) => ({
			date,
			assignments: dayAssignments.sort((a, b) => a.startTime.localeCompare(b.startTime)),
		}));
}

// --- Tab 3: Schedule ---

function buildSchedule(wcifData: WcifData): ScheduleDay[] {
	const assignments: ScheduleAssignment[] = [];

	for (const venue of wcifData.schedule?.venues || []) {
		for (const room of venue.rooms) {
			for (const activity of room.activities) {
				const parsed = parseActivityCode(activity.activityCode);

				assignments.push({
					activityCode: activity.activityCode,
					eventName: activity.name || WcaApiService.getEventName(parsed.eventId),
					roundNumber: parsed.roundNumber,
					groupNumber: null,
					assignmentCode: 'schedule',
					startTime: activity.startTime,
					endTime: activity.endTime,
					roomName: room.name,
					roomColor: room.color || null,
					venueName: venue.name,
					stationNumber: null,
				});
			}
		}
	}

	return groupByDay(assignments);
}

// --- Tab 1: Competitors ---

function buildCompetitorsList(
	persons: WcifPerson[],
	activityMap: Map<number, ActivityInfo>,
	dayNumbers: Map<string, number>
): CompetitorEntry[] {
	const accepted = persons.filter((p) => p.registration?.status === 'accepted');

	return accepted
		.map((person) => {
			const assignments: CompetitorAssignment[] = [];

			for (const assignment of person.assignments || []) {
				const activity = activityMap.get(assignment.activityId);
				const parsed = activity ? parseActivityCode(activity.activityCode) : null;

				assignments.push({
					activityCode: activity?.activityCode || '',
					eventName: parsed ? WcaApiService.getEventName(parsed.eventId) : '',
					roundNumber: parsed ? dayNumbers.get(`${parsed.eventId}-r${parsed.roundNumber}`) ?? parsed.roundNumber : 0,
					groupNumber: parsed?.groupNumber || null,
					assignmentCode: assignment.assignmentCode,
					startTime: activity?.startTime || null,
					endTime: activity?.endTime || null,
					stationNumber: assignment.stationNumber || null,
					roomName: activity?.roomName || null,
				});
			}

			// Sort by startTime
			assignments.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));

			return {
				name: person.name,
				wcaId: person.wcaId || null,
				zktId: person.zktId || null,
				country: person.countryIso2 || null,
				avatar: (person as any).avatar?.thumb_url || (person as any).avatar?.url || null,
				registrantId: person.registrantId,
				wcaUserId: person.wcaUserId || null,
				registeredEvents: person.registration?.eventIds || [],
				dayLabel: zktPersonDayLabel(person),
				assignments,
				personalBests: (person.personalBests || []).map((pb) => ({
					eventId: pb.eventId,
					type: pb.type,
					best: pb.best,
					worldRanking: pb.worldRanking,
					continentalRanking: pb.continentalRanking,
					nationalRanking: pb.nationalRanking,
				})),
			};
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}

// --- Tab 2: Events ---

function buildEventDetails(wcifData: WcifData, activityMap: Map<number, ActivityInfo>): EventDetailEntry[] {
	const persons = (wcifData.persons || []).filter((p) => p.registration?.status === 'accepted');

	// Reverse mapping: activityId → assigned persons
	const activityPersonMap = new Map<number, {name: string; wcaId: string | null; registrantId: number; assignmentCode: string}[]>();
	for (const person of persons) {
		for (const assignment of person.assignments || []) {
			if (!activityPersonMap.has(assignment.activityId)) {
				activityPersonMap.set(assignment.activityId, []);
			}
			activityPersonMap.get(assignment.activityId).push({
				name: person.name,
				wcaId: person.wcaId || null,
				registrantId: person.registrantId,
				assignmentCode: assignment.assignmentCode,
			});
		}
	}

	// Find group activities from schedule. One round can sit under several
	// top-level activities with the same code: a round run on two stages has one
	// per room, and a ZKT Dual Chance round has one per chance ("3x3x3, Şans 1" /
	// "Şans 2"). Their groups are collected together; keeping only the last one
	// dropped every group of the others, so a Dual Chance round listed only its
	// chance 2 groups.
	const groupActivities = new Map<string, {activity: ActivityInfo; children: ActivityInfo[]}>();

	for (const venue of wcifData.schedule?.venues || []) {
		for (const room of venue.rooms) {
			for (const activity of room.activities) {
				const parsed = parseActivityCode(activity.activityCode);
				if (parsed.roundNumber > 0) {
					const key = `${parsed.eventId}-r${parsed.roundNumber}`;
					const children = (activity.childActivities || []).map((child) => {
						const info = activityMap.get(child.id);
						return info;
					}).filter(Boolean);

					const existing = groupActivities.get(key);
					if (existing) {
						existing.children.push(...children);
					} else {
						groupActivities.set(key, {
							activity: activityMap.get(activity.id),
							children,
						});
					}
				}
			}
		}
	}

	const events = wcifData.events || [];
	const dayNumbers = dayRoundNumbers(events);

	// Use previous round results as seed; build result map
	const personBestMap = new Map<string, Map<number, number>>(); // eventId → registrantId → best
	for (const event of events) {
		for (const round of event.rounds) {
			if (!round.results?.length) continue;
			const key = event.id;
			if (!personBestMap.has(key)) personBestMap.set(key, new Map());
			const map = personBestMap.get(key);
			for (const r of round.results) {
				if (r.best > 0 && (!map.has(r.personId) || r.best < map.get(r.personId))) {
					map.set(r.personId, r.best);
				}
			}
		}
	}

	// For Round 1, fall back to personalBests — if round results don't exist, use person's PR as seed
	const BLD_EVENTS = new Set(['333bf', '444bf', '555bf', '333mbf']);
	for (const person of persons) {
		if (!person.personalBests?.length) continue;
		for (const event of events) {
			const key = event.id;
			if (!personBestMap.has(key)) personBestMap.set(key, new Map());
			const map = personBestMap.get(key);
			if (map.has(person.registrantId)) continue;

			const isBld = BLD_EVENTS.has(event.id);
			const avgPb = person.personalBests.find(pb => pb.eventId === event.id && pb.type === 'average');
			const singlePb = person.personalBests.find(pb => pb.eventId === event.id && pb.type === 'single');

			const seedValue = isBld
				? singlePb?.best
				: (avgPb?.best || singlePb?.best);

			if (seedValue && seedValue > 0) {
				map.set(person.registrantId, seedValue);
			}
		}
	}

	return events.map((event) => {
		const rounds: RoundEntry[] = event.rounds.map((round, idx) => {
			const roundNumber = idx + 1;
			const key = `${event.id}-r${roundNumber}`;
			const roundData = groupActivities.get(key);

			const groups: GroupEntry[] = [];

			if (roundData && roundData.children.length > 0) {
				for (const child of roundData.children) {
					const parsed = parseActivityCode(child.activityCode);
					if (parsed.groupNumber === null) continue;

					const assignedPersons = activityPersonMap.get(child.id) || [];
					const seedMap = personBestMap.get(event.id);

					const competitors: GroupCompetitor[] = assignedPersons
						.map((p) => ({
							...p,
							seedResult: seedMap?.get(p.registrantId) || null,
						}))
						.sort((a, b) => a.name.localeCompare(b.name));

					// The same group can run in two rooms at once (stations split
					// across stages); it is still one group.
					const same = groups.find((g) => g.groupNumber === parsed.groupNumber);
					if (same) {
						same.competitors.push(...competitors);
						same.competitors.sort((a, b) => a.name.localeCompare(b.name));
						if (child.startTime && (!same.startTime || child.startTime < same.startTime)) same.startTime = child.startTime;
						if (child.endTime && (!same.endTime || child.endTime > same.endTime)) same.endTime = child.endTime;
						continue;
					}

					groups.push({
						groupNumber: parsed.groupNumber,
						activityCode: child.activityCode,
						competitors,
						startTime: child.startTime || null,
						endTime: child.endTime || null,
					});
				}

				groups.sort((a, b) => a.groupNumber - b.groupNumber);
			}

			// A ZKT-only format (Ao12) has no WCIF letter, so the federation ships
			// the real one in a round extension. Without this the round shows up as
			// "Ao5" everywhere the WCIF drives the UI.
			const zktRound = zktRoundData(round);
			return {
				roundNumber,
				format: zktRound?.zktFormat || round.format || '',
				timeLimit: round.timeLimit?.centiseconds || null,
				cutoff: round.cutoff?.attemptResult || null,
				cutoffAttempts: round.cutoff?.numberOfAttempts || null,
				advancementType: round.advancementCondition?.type || null,
				advancementLevel: round.advancementCondition?.level || null,
				dayRoundNumber: dayNumbers.get(key) ?? null,
				dayLabel: zktRound?.dayLabel ?? null,
				groups,
			};
		});

		return {
			eventId: event.id,
			eventName: WcaApiService.getEventName(event.id),
			dayLabel: zktEventDayLabel(event),
			rounds,
		};
	});
}

// --- Tab 4: Rankings ---

function buildRankings(persons: WcifPerson[], competitionEventIds: Set<string>): RankingRow[] {
	const accepted = persons.filter((p) => p.registration?.status === 'accepted');
	const rows: RankingRow[] = [];

	for (const person of accepted) {
		if (!person.personalBests?.length) continue;

		// Group by eventId: single and average come as separate rows
		const eventMap = new Map<string, {single?: WcifPersonalBest; average?: WcifPersonalBest}>();

		for (const pb of person.personalBests) {
			if (!competitionEventIds.has(pb.eventId)) continue;
			if (!eventMap.has(pb.eventId)) {
				eventMap.set(pb.eventId, {});
			}
			const entry = eventMap.get(pb.eventId);
			if (pb.type === 'single') entry.single = pb;
			if (pb.type === 'average') entry.average = pb;
		}

		for (const [eventId, data] of eventMap.entries()) {
			rows.push({
				name: person.name,
				wcaId: person.wcaId || null,
				registrantId: person.registrantId,
				eventId,
				single: data.single?.best || null,
				average: data.average?.best || null,
				singleWorldRank: data.single?.worldRanking || null,
				averageWorldRank: data.average?.worldRanking || null,
			});
		}
	}

	return rows;
}

// --- Info ---

function buildInfo(wcifData: WcifData): any {
	const venues = (wcifData.schedule?.venues || []).map((v) => ({
		name: v.name,
		address: (wcifData as any).venue_address || null,
		city: (wcifData as any).city || null,
	}));

	const persons = wcifData.persons || [];
	const organizers = persons
		.filter((p) => p.roles?.includes('organizer'))
		.map((p) => ({name: p.name, wcaId: p.wcaId || null, role: 'organizer', avatar: (p as any).avatar?.thumb_url || (p as any).avatar?.url || null}));

	const delegates = persons
		.filter((p) => p.roles?.includes('delegate') || p.roles?.includes('trainee-delegate'))
		.map((p) => ({name: p.name, wcaId: p.wcaId || null, role: 'delegate', avatar: (p as any).avatar?.thumb_url || (p as any).avatar?.url || null}));

	return {
		venues,
		organizers,
		delegates,
		wcaUrl: `https://www.worldcubeassociation.org/competitions/${wcifData.id}`,
	};
}

// --- Master builder ---

/** Who is looking, in federation terms. Empty on every WCA competition. */
export interface ZktViewerIdentity {
	zktUserId?: string | null;
	zktId?: string | null;
}

/** Every identity a Zkt-Timer user can be recognised by in a WCIF. */
export interface WcifIdentity {
	wcaId?: string | null;
	wcaUserId?: string | null;
	zktUserId?: string | null;
	zktId?: string | null;
}

/**
 * Find a user among WCIF persons. The single matcher behind both the
 * competition page ("who am I here") and every per-registrant notification, so
 * the two can never disagree about who someone is.
 *
 * Order: WCA id, WCA account id, then the federation ids. ZKT competitions carry
 * no wcaId, so on those only the last two can hit. The ZKT account id is checked
 * before the competitor id because every member has one; the competitor id only
 * exists after a first result. Every comparison is between non-empty strings:
 * two nulls are not a match. Names are never used.
 */
export function findPersonInWcif<
	P extends {wcaId?: string | null; wcaUserId?: number | string | null; zktId?: string | null; zktUserId?: string | null}
>(persons: P[], identity: WcifIdentity): P | null {
	const list = persons || [];
	const {wcaId, wcaUserId, zktUserId, zktId} = identity || {};

	if (wcaId) {
		const hit = list.find((p) => p.wcaId === wcaId);
		if (hit) return hit;
	}
	if (wcaUserId) {
		const hit = list.find((p) => p.wcaUserId && String(p.wcaUserId) === String(wcaUserId));
		if (hit) return hit;
	}
	if (zktUserId) {
		const hit = list.find((p) => p.zktUserId && String(p.zktUserId) === String(zktUserId));
		if (hit) return hit;
	}
	if (zktId) {
		const hit = list.find((p) => p.zktId && String(p.zktId) === String(zktId));
		if (hit) return hit;
	}
	return null;
}

export function buildCompetitionDetail(
	wcifData: WcifData,
	myWcaId: string,
	myWcaUserId?: string,
	myZkt?: ZktViewerIdentity
): CompetitionDetail | null {
	if (!wcifData) {
		return null;
	}

	const persons = wcifData.persons || [];
	const activityMap = flattenActivities(wcifData.schedule?.venues || []);

	const myPerson = findPersonInWcif(persons, {
		wcaId: myWcaId,
		wcaUserId: myWcaUserId,
		zktUserId: myZkt?.zktUserId,
		zktId: myZkt?.zktId,
	});

	return {
		competitionId: wcifData.id,
		competitionName: wcifData.name,
		// Once the person is found, THEIR wcaId is the answer, even when it is null
		// (ZKT). Falling back to the viewer's own id here used to make the client
		// believe it had a usable match key and skip the registrantId comparison,
		// so a ZKT competitor was never recognised in their own competitor list.
		myWcaId: myPerson ? myPerson.wcaId || null : myWcaId || null,
		myRegistrantId: myPerson?.registrantId ?? null,
		myRegistrationStatus: myPerson?.registration?.status || null,
		myRegisteredEvents: myPerson?.registration?.eventIds || [],
		days: zktCompetitionDays(wcifData),
		myDayLabel: zktPersonDayLabel(myPerson),
		competitors: buildCompetitorsList(persons, activityMap, dayRoundNumbers(wcifData.events)),
		events: buildEventDetails(wcifData, activityMap),
		schedule: buildSchedule(wcifData),
		allPersonalBests: buildRankings(persons, new Set((wcifData.events || []).map((e) => e.id))),
		wcaLiveCompId: null,
		wcaLiveCompetitors: [],
		wcaLiveRoundMap: [],
		info: buildInfo(wcifData),
	};
}
