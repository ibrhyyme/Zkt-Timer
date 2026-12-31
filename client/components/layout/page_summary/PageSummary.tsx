import React from 'react';
import {useTranslation} from 'react-i18next';
import {useBattleLaunch} from '../../battle/useBattleLaunch';
import {getSiteNavItems, isNoIndexPath, resolvePageSeo} from '../header/Header';
import {FALLBACK_LANGUAGE, SupportedLanguage, matchSupportedLanguage} from '../../../../shared/i18n_language';
import {localizedPath} from '../../../../shared/seo_language';
import {useTrainerCatalog, useTrainerCategorySeo} from '../../../util/trainer/useTrainerCategorySeo';
import type {TrainerCategorySeo} from '../../../util/trainer/category_seo';
import {categoryHeading, categoryText} from '../../../util/trainer/category_page';
import {subsetLabel} from '../../../util/trainer/subset_label';
import {categoryToSlug} from '../../../util/trainer/url/category_slug';
import InfoSections from '../../common/info_sections/InfoSections';
import HomeInfoText from '../../timer/home_info/HomeInfoText';
import {hasHomeInfo} from '../../timer/home_info/home_info_language';
import {useMe} from '../../../util/hooks/useMe';
import {isNative} from '../../../util/platform';
import {isTimerPath} from '../../../util/timer_path';
import block from '../../../styles/bem';

// Styles live in LoadingCover.scss: this body only exists under that cover.

const b = block('page-summary');

interface Props {
	path: string;
}

/** Links to the pages of these trainer categories. */
function CategoryLinks({names, lang}: {names: string[]; lang: SupportedLanguage}) {
	return (
		<ul>
			{names.map((name) => (
				<li key={name}>
					<a href={localizedPath(`/trainer/algorithms/${categoryToSlug(name)}`, lang)}>{name}</a>
				</li>
			))}
		</ul>
	);
}

/** A category page's text, every case with its algorithm, and the related categories. */
function CategorySummary({category, page, lang}: TrainerCategorySeo & {lang: SupportedLanguage}) {
	const {t} = useTranslation();
	const text = categoryText(category, t);
	if (!page || !text) return null;

	return (
		<>
			{text.intro.map((paragraph) => (
				<p key={paragraph}>{paragraph}</p>
			))}
			{page.groups.map((group) => {
				const label = subsetLabel(t, group.subset);
				return (
					<section key={group.subset}>
						{label ? <h2>{label}</h2> : null}
						<ul>
							{group.cases.map((item) => (
								// One string: two expressions would put a comment node between them in the HTML.
								<li key={item.name}>{`${item.name}: ${item.algorithm}`}</li>
							))}
						</ul>
					</section>
				);
			})}
			<InfoSections sections={text.sections} />
			{page.related.length > 0 && (
				<section>
					<h2>{t('trainer.cat_page.related')}</h2>
					<CategoryLinks names={page.related} lang={lang} />
				</section>
			)}
		</>
	);
}

/**
 * Plain-text body for an app page until the app has booted.
 *
 * The App shell renders only the LoadingCover on the server (the pages need the client
 * DB), so a crawler that runs no JavaScript (GPTBot, ClaudeBot, PerplexityBot) got an
 * empty body on /timer, /trainer, /competitions and the rest. This prints the page's
 * own title and description, the same strings as its <title> and meta description
 * (resolvePageSeo), plus the site's main sections as real links. The trainer's category list
 * links every category (a visitor sees one puzzle's at a time). A trainer category page,
 * /rooms, /scramble and the timer add the text a visitor reads there; the timer's heading is the
 * one its page has (Timer.tsx).
 *
 * It sits under the opaque LoadingCover and unmounts the moment the app is ready, so
 * people never see it. Server and first client render get the same path, language and
 * launch flag, so the markup hydrates without a mismatch. Pages without copy of their
 * own, and noindex pages, render nothing.
 */
export default function PageSummary({path}: Props) {
	const {t, i18n} = useTranslation();
	const launched = useBattleLaunch()?.launched ?? null;
	const trainerCategory = useTrainerCategorySeo(path);
	const trainerCatalog = useTrainerCatalog(path);
	const me = useMe();

	if (isNoIndexPath(path, launched)) return null;

	const {title, description} = resolvePageSeo(path, t, launched, trainerCategory);
	if (!title) return null;

	const lang = matchSupportedLanguage(i18n.language) || FALLBACK_LANGUAGE;
	const links = [
		...getSiteNavItems(t, launched === true),
		{name: t('seo.nav_battle_name'), path: '/battle'},
		{name: t('seo.nav_pro_name'), path: '/pro'},
		{name: t('help.title'), path: '/help'},
	];
	const timerWithInfo = isTimerPath(path) && hasHomeInfo(i18n.language);

	let pageHeading = title;
	if (trainerCategory) {
		pageHeading = categoryHeading(trainerCategory.category, trainerCategory.caseCount, t);
	} else if (path === '/scramble') {
		pageHeading = t('scramble_page.heading');
	} else if (timerWithInfo) {
		pageHeading = t('seo.timer_title');
	}

	return (
		<div className={b()}>
			<h1 className={b('title')}>
				{pageHeading}
			</h1>
			{description && <p className={b('description')}>{description}</p>}
			{trainerCategory && <CategorySummary {...trainerCategory} lang={lang} />}
			{trainerCatalog.length > 0 && <CategoryLinks names={trainerCatalog} lang={lang} />}
			{path === '/rooms' && <InfoSections sections={t('rooms.intro_sections', {returnObjects: true})} />}
			{path === '/scramble' && (
				<>
					<p>{t('scramble_page.intro')}</p>
					<InfoSections sections={t('scramble_page.sections', {returnObjects: true})} />
				</>
			)}
			{timerWithInfo && !me && !isNative() && <HomeInfoText />}
			<nav>
				<ul className={b('links')}>
					{links.map((link) => (
						<li key={link.path}>
							<a href={localizedPath(link.path, lang)}>{link.name}</a>
						</li>
					))}
				</ul>
			</nav>
		</div>
	);
}
