/**
 * What the trainer menu shows from this device: the library's categories, the statistics
 * (study_summary.ts), the study left last (last_study.ts) and the Attack records (attack_record.ts).
 *
 * Expanding the whole library and reading every case's statistics takes a phone a few hundred
 * milliseconds, so it runs after the menu's first paint. The expanded library is kept for the
 * visit, and so is the last result: coming back to the menu shows it at once while the new
 * numbers are read.
 */
import {useEffect, useState} from 'react';
import {getSavedAlgorithms, useAlgorithmData} from '../hooks/useAlgorithmData';
import {useTrainerDb} from '../../../util/hooks/useTrainerDb';
import {useMe} from '../../../util/hooks/useMe';
import {readAttackRecords} from '../../../util/trainer/attack_record';
import type {AttackRecords} from '../../../util/trainer/attack_record';
import {checkedKey} from '../../../util/trainer/set_queue';
import {readLastStudy} from '../../../util/trainer/last_study';
import type {LastStudy} from '../../../util/trainer/last_study';
import {libraryCases, studySummary} from '../../../util/trainer/study_summary';
import type {LibraryCase, StudySummary} from '../../../util/trainer/study_summary';

export interface CategoryCard {
	category: string;
	/** Main algorithm of the first case: the card's picture. */
	cover: string;
	total: number;
}

export interface MenuData {
	categories: Record<string, CategoryCard>;
	caseOf: (caseKey: string) => LibraryCase | undefined;
	summary: StudySummary;
	lastStudy: LastStudy | null;
	attack: AttackRecords;
}

type Library = ReturnType<typeof getSavedAlgorithms>;

let expanded: {
	source: string;
	cases: LibraryCase[];
	byKey: Map<string, LibraryCase>;
	categories: Record<string, CategoryCard>;
} | null = null;
let latest: {userId: string | undefined; data: MenuData} | null = null;

function expandLibrary(library: Library) {
	const source = JSON.stringify(library);
	if (expanded?.source === source) return expanded;
	const cases = libraryCases(library);
	const categories: Record<string, CategoryCard> = {};
	for (const {category, algorithm} of cases) {
		const card = (categories[category] ??= {category, cover: algorithm, total: 0});
		card.total++;
	}
	expanded = {source, cases, categories, byKey: new Map(cases.map((info) => [checkedKey(info), info]))};
	return expanded;
}

function readMenuData(userId: string | undefined): MenuData {
	const {cases, categories, byKey} = expandLibrary(getSavedAlgorithms());
	return {
		categories,
		caseOf: (caseKey) => byKey.get(caseKey),
		summary: studySummary(cases, Date.now()),
		lastStudy: readLastStudy(localStorage, userId, (caseKey) => byKey.has(caseKey)),
		attack: readAttackRecords(localStorage, userId),
	};
}

/** Any solve on this device: the menu opens on the study card, else on "where do I start". */
export function hasSolves(): boolean {
	for (let i = 0; i < localStorage.length; i++) {
		if (localStorage.key(i)?.startsWith('trainer_LastTimes-')) return true;
	}
	return false;
}

/** Null until the library and the numbers are read. */
export function useMenuData(): MenuData | null {
	const userId = useMe()?.id;
	const dbVersion = useTrainerDb();
	const {categories} = useAlgorithmData();
	const [data, setData] = useState(() => (latest && latest.userId === userId ? latest.data : null));

	useEffect(() => {
		if (categories.length === 0) return;
		const timer = setTimeout(() => {
			latest = {userId, data: readMenuData(userId)};
			setData(latest.data);
		}, 0);
		return () => clearTimeout(timer);
	}, [userId, dbVersion, categories.length]);

	return data;
}
