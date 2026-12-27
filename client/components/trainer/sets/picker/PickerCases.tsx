/**
 * PickerCases: the case table of the set picker, one category's cases or the search results. The
 * cases already in the set stay ticked and cannot be picked. A press on a row opens the case, where
 * another algorithm can be chosen for the set.
 */
import React, {useCallback, useMemo, useState} from 'react';
import type {RefObject} from 'react';
import {useTranslation} from 'react-i18next';
import {useIsMobile} from '../../../../util/hooks/useIsMobile';
import {useTrainerDb} from '../../../../util/hooks/useTrainerDb';
import {algToId} from '../../../../util/trainer/algorithm_engine';
import {caseRows, hasGroupHeads} from '../../../../util/trainer/case_rows';
import type {CaseRow} from '../../../../util/trainer/case_rows';
import {checkedKey, trainerAlgText} from '../../../../util/trainer/set_queue';
import type {LibraryCase} from '../../../../util/trainer/study_summary';
import CaseBrowser, {useCaseList} from '../../panels/algorithm_selector/CaseBrowser';
import type {PickerCase, PickerSelectionItem} from './picker_model';

interface Props {
	cases: PickerCase[];
	/** Search results: best first and of several categories, so without filters and group heads. */
	found?: boolean;
	/** The algorithm a case goes in with, as written. */
	variantOf: (pc: PickerCase) => string;
	inSet: Set<string>;
	selection: Map<string, PickerSelectionItem>;
	/** Selects the cases or takes them out; false when the set is full. */
	onSelect: (keys: string[], on: boolean, algorithm?: string) => boolean;
	scrollRef: RefObject<HTMLDivElement>;
}

function withAlgorithm({category, subset, name}: PickerCase, written: string): LibraryCase {
	const algorithm = trainerAlgText(written);
	return {category, subset, name, algorithm, algId: algToId(algorithm)};
}

export default function PickerCases({cases, found = false, variantOf, inSet, selection, onSelect, scrollRef}: Props) {
	const {t} = useTranslation();
	const phone = useIsMobile();
	const dbVersion = useTrainerDb();
	const [groups, setGroups] = useState<string[]>([]);

	// Expanding 1LLL's algorithms takes a while: only when one of them is another.
	const written = cases.map(variantOf).join('\n');
	const infos = useMemo(() => cases.map((pc) => withAlgorithm(pc, variantOf(pc))), [cases, written]);
	const rows = useMemo(() => caseRows(infos), [infos, dbVersion]);

	const list = useCaseList(rows, groups);
	const checkedKeys = useMemo(() => new Set(selection.keys()), [selection]);
	const notes = useMemo(
		() =>
			new Map(
				cases.flatMap((pc) => {
					const note = [found && pc.category, inSet.has(pc.key) && t('trainer.sets.in_set')].filter(Boolean).join(', ');
					return note ? [[pc.key, note] as const] : [];
				})
			),
		[cases, found, inSet, t]
	);
	const onCheck = useCallback((changed: CaseRow[], on: boolean) => void onSelect(changed.map(checkedKey), on), [onSelect]);

	return (
		<CaseBrowser
			rows={rows}
			list={list}
			grouped={!found && hasGroupHeads(rows)}
			groupName={t('trainer.cases.group')}
			groups={groups}
			onGroups={setGroups}
			slots
			bare={found}
			sheetOnly
			phone={phone}
			checkedKeys={checkedKeys}
			lockedKeys={inSet}
			notes={notes}
			onCheck={onCheck}
			setCase={(row) => {
				const key = checkedKey(row);
				return {
					onPick: inSet.has(key) ? null : async (algorithm) => onSelect([key], true, algorithm),
					selects: true,
				};
			}}
			scrollRef={scrollRef}
		/>
	);
}
