import React, {useMemo} from 'react';
import {useTranslation} from 'react-i18next';
import Timer from './Timer';
import {useGeneral} from '../../util/hooks/useGeneral';
import {useMe} from '../../util/hooks/useMe';
import {useSettings} from '../../util/hooks/useSettings';
import {useActiveSessionId} from '../../util/hooks/useActiveSessionId';
import {useSolveDb} from '../../util/hooks/useSolveDb';
import {buildBucketFilter} from '../../db/solves/query';
import {isNative} from '../../util/platform';
import {hasHomeInfo} from './home_info/home_info_language';

export default function DefaultTimer() {
	const cubeType = useSettings('cube_type');
	const scrambleSubset = useSettings('scramble_subset');
	const sessionId = useActiveSessionId();
	const me = useMe();
	const {i18n} = useTranslation();
	const mobileMode = useGeneral('mobile_mode');
	const manualEntry = useSettings('manual_entry');

	// The text about the app under the timer: a visitor on the web, never an account or the app.
	// Not where a phone keyboard comes up over typed times, which slides a page that can scroll,
	// nor in a browser older than `svh`, which places the text under the phone timer (HomeInfo.scss).
	const infoBelow =
		hasHomeInfo(i18n.language) &&
		!me &&
		!isNative() &&
		!(mobileMode && manualEntry) &&
		CSS.supports('height', '100svh');

	useSolveDb();

	// Keyed on what the filter is actually made of. This component re-renders on every
	// solve DB change (useSolveDb above), and a fresh object each time handed the timer
	// page a new filter identity per saved solve, re-running every memo downstream that
	// keys on it (the history module's full-history PB scan among them).
	// The same bucket every other timer query uses (buildBucketFilter), and the one a solve is
	// written to: 2x2 > WCA Standard reads wca::222, where its solves are filed.
	const timerSolveData = useMemo(() => {
		const filter: Record<string, any> = {
			...buildBucketFilter({session_id: sessionId, cube_type: cubeType, scramble_subset: scrambleSubset}),
			from_timer: true,
		};

		return filter;
	}, [sessionId, cubeType, scrambleSubset]);

	return <Timer solvesFilter={timerSolveData} infoBelow={infoBelow} guestAd />;
}
