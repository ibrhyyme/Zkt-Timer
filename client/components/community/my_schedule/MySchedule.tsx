import React, {Suspense} from 'react';
import {useTranslation} from 'react-i18next';
import {useRouteMatch, useHistory} from 'react-router-dom';
import {CaretLeft} from 'phosphor-react';
import CompetitionLoader from './CompetitionLoader';
import CompetitionList from './CompetitionList';
import CompetitionDetail from './CompetitionDetail';
import CompetitorDetail from './CompetitorDetail';
import ActivityDetail from './ActivityDetail';
import PersonalBests from './PersonalBests';
import CompetitorLiveResults from './wca_live/CompetitorLiveResults';
import RecordRadar from './RecordRadar';
import JudgePage from './judge/JudgePage';
import JudgeStaffPanel from './judge/JudgeStaffPanel';
import JudgeHelpersPanel from './judge/JudgeHelpersPanel';
import JudgeApprovePage from './judge/JudgeApprovePage';

// Code splitting: WCA Live tab should load only when used
const WcaLiveTab = React.lazy(() => import('./wca_live/WcaLiveTab'));
import {b} from './shared';
import {goBackOr} from './page-history';
import FeatureGuard from '../../common/page_disabled/FeatureGuard';
import './MySchedule.scss';

function MyScheduleInner() {
	const {t} = useTranslation();
	const history = useHistory();

	const matchPersonalBests = useRouteMatch<{competitionId: string; wcaId: string}>(
		'/competitions/:competitionId/personal-bests/:wcaId'
	);
	const matchCompetitorResults = useRouteMatch<{competitionId: string; registrantId: string}>({
		path: '/competitions/:competitionId/persons/:registrantId/results',
		exact: true,
	});
	const matchPerson = useRouteMatch<{competitionId: string; registrantId: string}>({
		path: '/competitions/:competitionId/persons/:registrantId',
		exact: true,
	});
	const matchActivity = useRouteMatch<{competitionId: string; activityCode: string}>(
		'/competitions/:competitionId/activities/:activityCode'
	);
	const matchWcaLiveRound = useRouteMatch<{competitionId: string; eventId: string; roundNumber: string}>(
		'/competitions/:competitionId/wca-live/:eventId/:roundNumber'
	);
	const matchWcaLiveEvent = useRouteMatch<{competitionId: string; eventId: string}>(
		'/competitions/:competitionId/wca-live/:eventId'
	);
	const matchWcaLive = useRouteMatch<{competitionId: string}>(
		'/competitions/:competitionId/wca-live'
	);
	const matchRecords = useRouteMatch({path: '/competitions/records', exact: true});
	const matchJudge = useRouteMatch<{competitionId: string}>({
		path: '/competitions/:competitionId/judge',
		exact: true,
	});
	const matchJudgeStaff = useRouteMatch<{competitionId: string}>({
		path: '/competitions/:competitionId/judge/staff',
		exact: true,
	});
	const matchJudgeHelpers = useRouteMatch<{competitionId: string}>({
		path: '/competitions/:competitionId/judge/helpers',
		exact: true,
	});
	const matchJudgeApprove = useRouteMatch({path: '/judge/approve', exact: true});
	const matchCompetition = useRouteMatch<{competitionId: string}>(
		'/competitions/:competitionId'
	);

	// Record radar is global (not competition-scoped) — render before the
	// :competitionId branch so "records" is not resolved as a competition id.
	if (matchRecords) {
		return (
			<div className={b()}>
				<RecordRadar />
			</div>
		);
	}

	// Online score entry sits outside CompetitionLoader: a judge with a card open
	// must reach it even when the competition page itself cannot load.
	if (matchJudgeApprove) {
		return (
			<div className={b()}>
				<div className={b('content')}>
					<JudgeApprovePage />
				</div>
			</div>
		);
	}

	if (matchJudgeHelpers) {
		return (
			<div className={b()}>
				<div className={b('content')}>
					<JudgeHelpersPanel competitionId={matchJudgeHelpers.params.competitionId} />
				</div>
			</div>
		);
	}

	if (matchJudgeStaff) {
		return (
			<div className={b()}>
				<div className={b('content')}>
					<JudgeStaffPanel competitionId={matchJudgeStaff.params.competitionId} />
				</div>
			</div>
		);
	}

	if (matchJudge) {
		return (
			<div className={b()}>
				<div className={b('content')}>
					<JudgePage competitionId={matchJudge.params.competitionId} />
				</div>
			</div>
		);
	}

	// Get competitionId from any match
	const competitionId = matchPersonalBests?.params.competitionId
		|| matchCompetitorResults?.params.competitionId
		|| matchPerson?.params.competitionId
		|| matchActivity?.params.competitionId
		|| matchWcaLiveRound?.params.competitionId
		|| matchWcaLiveEvent?.params.competitionId
		|| matchWcaLive?.params.competitionId
		|| matchCompetition?.params.competitionId;

	// All competition pages are under a single CompetitionLoader
	if (competitionId) {
		let child: React.ReactNode;

		if (matchPersonalBests) {
			child = <PersonalBests wcaId={matchPersonalBests.params.wcaId} />;
		} else if (matchCompetitorResults) {
			child = <CompetitorLiveResults key={matchCompetitorResults.params.registrantId} registrantId={parseInt(matchCompetitorResults.params.registrantId, 10)} />;
		} else if (matchPerson) {
			child = <CompetitorDetail key={matchPerson.params.registrantId} registrantId={parseInt(matchPerson.params.registrantId, 10)} />;
		} else if (matchActivity) {
			child = <ActivityDetail activityCode={matchActivity.params.activityCode} />;
		} else if (matchWcaLiveRound || matchWcaLiveEvent || matchWcaLive) {
			const eventId = matchWcaLiveRound?.params.eventId || matchWcaLiveEvent?.params.eventId || null;
			const roundNumber = matchWcaLiveRound?.params.roundNumber
				? parseInt(matchWcaLiveRound.params.roundNumber, 10)
				: null;
			const isRoot = !eventId;
			child = (
				<>
					{isRoot ? (
						<button className={b('back')} onClick={() => history.push(`/competitions/${competitionId}`)}>
							<CaretLeft size={18} weight="bold" />
							{t('my_schedule.back_to_competition')}
						</button>
					) : (
						<button className={b('back')} onClick={() => goBackOr(history, `/competitions/${competitionId}/wca-live`)}>
							<CaretLeft size={18} weight="bold" />
							{t('my_schedule.back')}
						</button>
					)}
					{/* The bundle is not split, so the lazy tab resolves within the same
					    tick; a loading screen here only ever flashed for one frame. */}
					<Suspense fallback={null}>
						<WcaLiveTab eventId={eventId} roundNumber={roundNumber} />
					</Suspense>
				</>
			);
		} else {
			child = (
				<>
					<button className={b('back')} onClick={() => history.push('/competitions')}>
						<CaretLeft size={18} weight="bold" />
						{t('my_schedule.back_to_list')}
					</button>
					<CompetitionDetail />
				</>
			);
		}

		return (
			<div className={b()}>
				<div className={b('content', {wide: !!matchCompetitorResults})}>
					<CompetitionLoader key={competitionId} competitionId={competitionId}>
						{child}
					</CompetitionLoader>
				</div>
			</div>
		);
	}

	// Competition list
	return (
		<div className={b()}>
			<CompetitionList />
		</div>
	);
}

export default function MySchedule() {
	return (
		<FeatureGuard feature="community_enabled" pageNameKey="nav.community">
			<MyScheduleInner />
		</FeatureGuard>
	);
}
