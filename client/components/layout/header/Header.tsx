import React, { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TFunction } from 'i18next';
import Helmet from 'react-helmet';
import { resourceUri } from '../../../util/storage';
import { useBattleLaunch } from '../../battle/useBattleLaunch';
import { battleCanonicalPath, isLaunchNoIndexPath } from '../../battle/battle_landing_modes';
import { FALLBACK_LANGUAGE, LANGUAGE_INFO, SUPPORTED_LANGUAGES, matchSupportedLanguage } from '../../../../shared/i18n_language';
import { isSingleLanguagePath, languageAlternates, localizedPath } from '../../../../shared/seo_language';
import { TrainerCategorySeo, trainerCategoryCopy } from '../../../util/trainer/category_seo';
import { useTrainerCategorySeo } from '../../../util/trainer/useTrainerCategorySeo';
import { SUPPORTED_SMART_CUBE_BRANDS } from '../../timer/smart_cube/bluetooth/supported_cubes';
// process.env variables are defined by esbuild, no need to import process

interface Props {
	path: string;
	title?: string;
	description?: string;
	featuredImage?: string;
	children?: ReactNode;
}

export const DEFAULT_TITLE = "ZKT Timer | Online Rubik's Cube Timer, WCA Competitions & Speedcubing Platform";
export const DEFAULT_DESCRIPTION =
	"The most advanced online Rubik's cube timer with live WCA competitions, live race rooms, algorithm trainer, smart cube support, and global leaderboards. All WCA events: 3x3, 2x2, 4x4, Pyraminx, Megaminx & more.";
export const DEFAULT_KEYWORDS = "rubiks cube timer, cube timer, speedcubing timer, online cube timer, WCA timer, WCA competitions, speedcubing competitions, cube competition, WCA live, 3x3 timer, 2x2 timer, 4x4 timer, 5x5 timer, rubik cube, speedcubing, cubing, puzzle timer, zeka küpü timer, rubik küp, küp zamanlayıcı, zeka küpü yarışması, WCA yarışma, кубик рубика таймер, спидкубинг, соревнования WCA, cronómetro cubo rubik, cubo rubik, competiciones WCA, rubik's cube solver, algorithm trainer, cube racing, cube records, world records";
// resourceUri's base already ends in /public — repeating it here produced
// /public/public/images/zkt-logo.png, so every page without its own featuredImage
// was serving a 404 as its Open Graph preview.
//
// A purpose-made 1200x630 card, not the logo. The logo is a 384x384 square, and it
// was being published under `og:image:width 1200` / `height 630` below, so every
// page but the landing handed Reddit, X and Facebook dimensions that did not match
// the file they described.
//
// A screenshot of the real timer, so it goes stale as the timer changes. Replace it
// under a new file name: WhatsApp and the other link previewers cache by URL, and
// an overwrite in place keeps showing the old picture for weeks.
export const DEFAULT_FEATURED_IMAGE = resourceUri('/images/og/timer-2026-11.jpg');
export const SITE_URL = 'https://zktimer.app';
export const LOGO_URL = `${SITE_URL}/public/images/zkt-logo.png?v=2`;

export const OG_LOCALE_MAP: Record<string, string> = Object.fromEntries(
	SUPPORTED_LANGUAGES.map((lang) => [lang, LANGUAGE_INFO[lang].ogLocale])
);
const LANG_CODE_MAP: Record<string, string> = Object.fromEntries(
	SUPPORTED_LANGUAGES.map((lang) => [lang, LANGUAGE_INFO[lang].locale])
);

/**
 * hreflang links tying a page to its translations (shared/seo_language.ts). Returned as
 * an array because react-helmet reads children with React.Children, which flattens
 * arrays but not fragments.
 */
export function renderLanguageAlternates(path: string) {
	return languageAlternates(path).map((alt) => (
		<link key={alt.hrefLang} rel="alternate" hrefLang={alt.hrefLang} href={`${SITE_URL}${alt.path}`} />
	));
}

/**
 * One spelling per page. Express serves `/trainer/` and `/Competitions` like the real address, and
 * each used to name itself canonical, so a mistyped link made a second copy of the page. Only the
 * fixed first segment is lowercased when a name or code follows: competition ids, set codes and
 * share codes are case sensitive, and a username keeps the spelling its owner registered.
 */
export function canonicalSpelling(path: string): string {
	const trimmed = path.length > 1 ? path.replace(/\/+$/, '') || '/' : path;
	const coded = CODED_PATH.exec(trimmed);
	return coded ? coded[1].toLowerCase() + coded[2] : trimmed.toLowerCase();
}

const CODED_PATH = /^(\/(?:user|competitions|trainer\/sets|solve|duel|rooms)\/)(.+)$/i;

export interface SiteNavItem {
	name: string;
	description: string;
	path: string;
}

/**
 * The site's main sections: the SiteNavigationElement list in JSON-LD, and the links
 * PageSummary prints in the body, so the two never disagree.
 */
export function getSiteNavItems(t: TFunction, rankingsLaunched: boolean): SiteNavItem[] {
	return [
		{ name: 'Timer', description: t('seo.nav_timer_desc'), path: '/' },
		{ name: t('seo.nav_competitions_name'), description: t('seo.nav_competitions_desc'), path: '/competitions' },
		{ name: t('seo.nav_rooms_name'), description: t('seo.nav_rooms_desc'), path: '/rooms' },
		{ name: t('seo.nav_trainer_name'), description: t('seo.nav_trainer_desc'), path: '/trainer' },
		...(rankingsLaunched
			? [{ name: t('seo.nav_leaderboards_name'), description: t('seo.nav_leaderboards_desc'), path: '/ranks' }]
			: []),
		{ name: t('seo.nav_signup_name'), description: t('seo.nav_signup_desc'), path: '/signup' },
	];
}

export function getPageKeywords(currentPath: string, t: TFunction): string {
	const fallback = t('seo.keywords');

	if (currentPath === '/' || currentPath === '' || currentPath === '/welcome') {
		return t('seo.home_keywords', fallback);
	}
	if (currentPath === '/timer') return t('seo.timer_keywords', fallback);
	if (currentPath === '/trainer' || currentPath.startsWith('/trainer')) return t('seo.trainer_keywords', fallback);
	if (currentPath.startsWith('/rooms')) return t('seo.rooms_keywords', fallback);
	if (currentPath === '/scramble') return t('seo.scramble_keywords', fallback);
	if (currentPath === '/battle' || currentPath.startsWith('/battle/')) return t('seo.battle_keywords', fallback);
	if (currentPath === '/ranks' || currentPath === '/community/leaderboards') return t('seo.leaderboards_keywords', fallback);
	if (currentPath === '/stats') return t('seo.stats_keywords', fallback);
	if (currentPath === '/solves') return t('seo.solves_keywords', fallback);
	if (currentPath === '/pro' || currentPath === '/account/pro') return t('seo.pro_keywords', fallback);
	if (currentPath.startsWith('/user/')) return t('seo.user_profile_keywords', fallback);
	if (currentPath === '/competitions/records') return t('seo.wca_records_keywords', fallback);
	if (currentPath.startsWith('/competitions/zkt-')) return t('seo.zkt_competitions_keywords', fallback);
	if (currentPath.startsWith('/competitions')) return t('seo.wca_competitions_keywords', fallback);
	if (
		currentPath === '/login' ||
		currentPath === '/signup' ||
		currentPath === '/wca-signup' ||
		currentPath === '/zkt-signup' ||
		currentPath === '/social-signup' ||
		currentPath === '/forgot'
	) {
		return t('seo.login_keywords', fallback);
	}

	return fallback;
}

// JSON-LD Schema for Google Sitelinks
// `rankingsLaunched`: the Online Battle leaderboard is public, so /ranks joins the sitelinks (ranking-battle 7.4).
export const getStructuredData = (currentPath: string, finalTitle: string, finalDesc: string, t: TFunction, lang: string, rankingsLaunched = false) => {
	const inLanguage = LANG_CODE_MAP[lang] || 'en-US';

	// WebSite schema - enables sitelinks search box
	const websiteSchema = {
		'@context': 'https://schema.org',
		'@type': 'WebSite',
		'name': 'ZKT Timer',
		// Other names of this site, not search phrases: Google reads alternateName as a
		// site-name candidate, and generic phrases ("Rubik's Cube Timer") are never one.
		'alternateName': ['Zkt Timer', 'zktimer.app'],
		'url': SITE_URL,
		'description': finalDesc,
		'inLanguage': inLanguage,
		'keywords': t('seo.keywords')
	};

	// Person schema - the creator behind the platform (E-E-A-T trust signal)
	const creatorSchema = {
		'@type': 'Person',
		'@id': `${SITE_URL}/#creator`,
		'name': 'İbrahim Yıldız',
		'alternateName': 'ibrhyyme',
		'url': `${SITE_URL}/user/ibrhyyme`,
		'sameAs': ['https://github.com/ibrhyyme', 'https://zekakuputurkiye.com/cubers/2026IBYI01/'],
		// Software development lead of Zeka Küpü Türkiye (its site and this app). The
		// @id is the one zekakuputurkiye.com gives its Organization, so both sites
		// describe the same entity.
		'memberOf': {
			'@type': 'OrganizationRole',
			'roleName': 'Software Development Lead',
			'memberOf': {
				'@type': 'SportsOrganization',
				'@id': 'https://zekakuputurkiye.com/#organization',
				'name': 'Zeka Küpü Türkiye',
				'url': 'https://zekakuputurkiye.com/'
			}
		},
		'jobTitle': 'Founder & Lead Developer',
		'knowsAbout': ['Speedcubing', "Rubik's Cube", 'Web Development', 'Smart Cube Bluetooth Integration']
	};

	// Organization schema - shows logo in search results
	const organizationSchema = {
		'@context': 'https://schema.org',
		'@type': 'Organization',
		'name': 'ZKT Timer',
		'alternateName': ['Zkt Timer'],
		'url': SITE_URL,
		'logo': LOGO_URL,
		'image': LOGO_URL,
		'description': finalDesc,
		'foundingDate': '2024',
		'founder': creatorSchema,
		// Only Zkt Timer's own listings. The Instagram and YouTube accounts belong to Zeka
		// Küpü Türkiye, a separate organization; listing them here told search engines the
		// two are one entity.
		'sameAs': [
			'https://apps.apple.com/app/zkt-timer/id6760920873',
			'https://play.google.com/store/apps/details?id=com.zktimer.app'
		],
		'contactPoint': {
			'@type': 'ContactPoint',
			'contactType': 'customer support',
			'availableLanguage': ['Turkish', 'English', 'Spanish', 'Russian', 'Chinese']
		}
	};

	// SoftwareApplication schema - helps Google understand this is a timer app
	const featureList = t('seo.feature_list', { returnObjects: true });
	const softwareSchema = {
		'@context': 'https://schema.org',
		'@type': 'WebApplication',
		'name': 'ZKT Timer',
		'alternateName': "Rubik's Cube Timer",
		'description': t('seo.app_description'),
		'url': SITE_URL,
		'applicationCategory': 'GameApplication',
		'applicationSubCategory': 'PuzzleGame',
		'operatingSystem': 'Web Browser, Android, iOS',
		'installUrl': SITE_URL,
		'offers': {
			'@type': 'Offer',
			'price': '0',
			'priceCurrency': 'USD'
		},
		'featureList': Array.isArray(featureList) ? featureList : [],
		'inLanguage': inLanguage,
		'keywords': t('seo.keywords'),
		'creator': creatorSchema,
		'author': creatorSchema,
		'publisher': {
			'@type': 'Organization',
			'name': 'ZKT Timer',
			'url': SITE_URL,
			'logo': LOGO_URL
		}
	};

	// MobileApplication - iOS App Store
	const iosAppSchema = {
		'@context': 'https://schema.org',
		'@type': 'MobileApplication',
		'name': 'ZKT Timer',
		'operatingSystem': 'iOS',
		'applicationCategory': 'GameApplication',
		'applicationSubCategory': 'PuzzleGame',
		'description': t('seo.app_description'),
		'downloadUrl': 'https://apps.apple.com/app/zkt-timer/id6760920873',
		'installUrl': 'https://apps.apple.com/app/zkt-timer/id6760920873',
		'image': LOGO_URL,
		'offers': { '@type': 'Offer', 'price': '0', 'priceCurrency': 'USD' },
		'creator': creatorSchema,
		'inLanguage': inLanguage
	};

	// MobileApplication - Android Play Store
	const androidAppSchema = {
		'@context': 'https://schema.org',
		'@type': 'MobileApplication',
		'name': 'ZKT Timer',
		'operatingSystem': 'Android',
		'applicationCategory': 'GameApplication',
		'applicationSubCategory': 'PuzzleGame',
		'description': t('seo.app_description'),
		'downloadUrl': 'https://play.google.com/store/apps/details?id=com.zktimer.app',
		'installUrl': 'https://play.google.com/store/apps/details?id=com.zktimer.app',
		'image': LOGO_URL,
		'offers': { '@type': 'Offer', 'price': '0', 'priceCurrency': 'USD' },
		'creator': creatorSchema,
		'inLanguage': inLanguage
	};

	// SiteNavigationElement - defines main navigation for sitelinks hierarchy
	const navigationSchema = {
		'@context': 'https://schema.org',
		'@type': 'ItemList',
		'itemListElement': getSiteNavItems(t, rankingsLaunched).map((item, i) => ({
			'@type': 'SiteNavigationElement',
			'position': i + 1,
			'name': item.name,
			'description': item.description,
			'url': `${SITE_URL}${item.path}`
		}))
	};

	// CollectionPage schema for competitions list page
	const collectionPageSchema = currentPath === '/competitions' ? {
		'@context': 'https://schema.org',
		'@type': 'CollectionPage',
		'name': t('seo.wca_competitions_title'),
		'description': t('seo.wca_competitions_description'),
		'url': `${SITE_URL}/competitions`,
		'about': {
			'@type': 'Thing',
			'name': 'WCA Speedcubing Competitions',
			'description': 'World Cube Association official speedcubing competitions worldwide'
		},
		'inLanguage': inLanguage,
		'isPartOf': {
			'@type': 'WebSite',
			'name': 'ZKT Timer',
			'url': SITE_URL
		}
	} : null;

	// BreadcrumbList for current page
	const breadcrumbSchema = currentPath && currentPath !== '/' ? {
		'@context': 'https://schema.org',
		'@type': 'BreadcrumbList',
		'itemListElement': [
			{
				'@type': 'ListItem',
				'position': 1,
				'name': t('seo.breadcrumb_home'),
				'item': SITE_URL
			},
			{
				'@type': 'ListItem',
				'position': 2,
				'name': finalTitle.replace(/ [-|] ZKT Timer$/, ''),
				'item': `${SITE_URL}${currentPath}`
			}
		]
	} : null;

	// FAQPage schema — emitted on /help, the only page that actually renders these
	// answers. It used to sit on the homepage, where the copy was never displayed;
	// Google requires FAQ markup to match content visible to the reader.
	const faqItems = t('seo.faq', { returnObjects: true, brands: SUPPORTED_SMART_CUBE_BRANDS.map((entry) => entry.brand).join(', ') });
	const faqSchema = currentPath === '/help' && Array.isArray(faqItems) && faqItems.length > 0 ? {
		'@context': 'https://schema.org',
		'@type': 'FAQPage',
		'mainEntity': faqItems.map((item: { q: string; a: string }) => ({
			'@type': 'Question',
			'name': item.q,
			'acceptedAnswer': {
				'@type': 'Answer',
				'text': item.a
			}
		}))
	} : null;

	return { websiteSchema, organizationSchema, softwareSchema, navigationSchema, breadcrumbSchema, faqSchema, collectionPageSchema, iosAppSchema, androidAppSchema };
};

// Pages that should not be indexed (NoIndex)
// ZKT competitions private — accessible only to registered users
const NO_INDEX_PATHS = [
	'/settings', '/sessions', '/force-log-out', '/account', '/oauth', '/admin',
	'/verify-email', '/wca-signup', '/zkt-signup', '/social-signup',
	// Private conversations — never a search result.
	'/messages',
	// Solve history lists the device's own solves, so a crawler always gets the empty
	// state: Search Console reported it as Soft 404 (2026-12-05).
	'/solves',
	// Link-in-bio page: reached from a social profile, never from search.
	'/links',
	// Carries somebody's promo code in the address.
	'/redeem',
	// Judge approval tool for competition helpers; nothing for a searcher.
	'/judge/approve',
	// Opened by a phone from the Kamera Timer's QR.
	'/camera-link',
	// One-time data bridge the native app opens in its WebView.
	'/native-migrate',
	// A signed-in user's own year in review.
	'/year/',
];
// WCA competition sub-pages — unlimited URLs, thin content risk (same strategy as WCA Live)
// Main competition page (`/competitions/:id`) and list remain indexable.
// These patterns match the REAL routes: `/competitions/...`, with no
// `/community` prefix (Routes.ts). The old prefixed patterns matched nothing,
// so every one of these pages was being served as indexable.
const NO_INDEX_PATTERNS = [
	// ZKT competitions stay private wherever they are rendered — including the
	// WCA-shaped route `/competitions/zkt-<slug>`.
	/^\/competitions\/zkt-/,
	/^\/competitions\/[^/]+\/wca-live/,
	/^\/competitions\/[^/]+\/persons/,
	/^\/competitions\/[^/]+\/activities/,
	/^\/competitions\/[^/]+\/personal-bests/,
	// Trainer sets: single set pages carry user-written names and stay out of search for
	// now (trainer-sets.md Q4, link previews still work); My Sets and the study screen are
	// per user. /trainer/algorithms and the Community Sets list stay indexable.
	/^\/trainer\/sets(\/|$)/,
	/^\/trainer\/algorithms\/train(\/|$)/,
];

/**
 * True for pages kept out of search (noindex in Header, and no PageSummary body).
 * /battle/online always; /ranks until the Online Battle leaderboard is public.
 */
export function isNoIndexPath(currentPath: string, launched: boolean | null): boolean {
	return (
		NO_INDEX_PATHS.some((p) => currentPath.startsWith(p)) ||
		NO_INDEX_PATTERNS.some((re) => re.test(currentPath)) ||
		isLaunchNoIndexPath(currentPath, launched)
	);
}

/**
 * The title and description a path gets in <head>, or none when the path has no copy of
 * its own. Shared with PageSummary, which prints the same text in the page body.
 * `trainerCategory`: the category page's seeded name and case count (useTrainerCategorySeo).
 */
export function resolvePageSeo(
	currentPath: string,
	t: TFunction,
	launched: boolean | null,
	trainerCategory: TrainerCategorySeo | null = null
): {title?: string; description?: string} {
	let title: string | undefined;
	let description: string | undefined;
	if (currentPath === '/' || currentPath === '') {
		title = t('seo.home_title');
		description = t('seo.home_description');
	} else if (currentPath === '/timer') {
		title = t('seo.timer_title');
		description = t('seo.timer_description');
	} else if (currentPath === '/login') {
		title = t('seo.login_title');
		description = t('seo.login_description');
	} else if (currentPath === '/signup') {
		title = t('seo.signup_title');
		description = t('seo.signup_description');
	} else if (currentPath === '/forgot') {
		title = t('seo.forgot_password_title');
		description = t('seo.forgot_password_description');
	} else if (currentPath.startsWith('/rooms')) {
		title = t('seo.rooms_title');
		description = t('seo.rooms_description');
	} else if (currentPath === '/scramble') {
		title = t('seo.scramble_title');
		description = t('seo.scramble_description');
	} else if (currentPath.startsWith('/settings')) {
		title = t('seo.settings_title');
		description = t('seo.settings_description');
	} else if (currentPath.startsWith('/user/')) {
		const parts = currentPath.split('/');
		// SSR meta tag XSS protection: username limited to alphanumeric + underscore
		// (already enforced in signup). Other characters from URL are stripped.
		const rawUsername = parts[2] ? decodeURIComponent(parts[2]) : '';
		const sanitizedUsername = rawUsername.replace(/[^a-zA-Z0-9_]/g, '');
		const username = sanitizedUsername || t('seo.user_fallback');
		title = t('seo.user_profile_title', { username });
		description = t('seo.user_profile_description', { username });
	} else if (currentPath === '/trainer/community') {
		title = t('seo.trainer_community_title');
		description = t('seo.trainer_community_description');
	} else if (trainerCategory) {
		// One category's page (/trainer/algorithms/oll): its own name, long name and case count.
		({title, description} = trainerCategoryCopy(trainerCategory, t));
	} else if (currentPath.startsWith('/trainer/algorithms') || currentPath.startsWith('/trainer/sets')) {
		// A set page's own title and description come from its SSR meta (trainer/sets/ssr.ts).
		title = t('seo.trainer_algorithms_title');
		description = t('seo.trainer_algorithms_description');
	} else if (currentPath.startsWith('/trainer')) {
		title = t('seo.trainer_title');
		description = t('seo.trainer_description');
	} else if (currentPath === '/stats') {
		title = t('seo.stats_title');
		description = t('seo.stats_description');
	} else if (currentPath === '/solves') {
		title = t('seo.solves_title');
		description = t('seo.solves_description');
	} else if (currentPath === '/community/leaderboards' || currentPath === '/ranks') {
		title = t('seo.leaderboards_title');
		description = t('seo.leaderboards_description');
	} else if (currentPath === '/competitions') {
		title = t('seo.wca_competitions_title');
		description = t('seo.wca_competitions_description');
	} else if (currentPath.startsWith('/competitions/zkt-')) {
		// A ZKT competition rendered through the WCA components — same route
		// prefix, different federation, so it must not read "WCA competition".
		title = t('seo.zkt_competition_detail_title');
		description = t('seo.zkt_competition_detail_description');
	} else if (currentPath === '/competitions/records') {
		title = t('seo.wca_records_title');
		description = t('seo.wca_records_description');
	} else if (/^\/competitions\/[^/]+\/wca-live/.test(currentPath)) {
		title = t('seo.wca_live_title');
		description = t('seo.wca_live_description');
	} else if (/^\/competitions\/[^/]+\/persons/.test(currentPath)) {
		title = t('seo.wca_person_title');
		description = t('seo.wca_person_description');
	} else if (/^\/competitions\/[^/]+\/activities/.test(currentPath)) {
		title = t('seo.wca_activity_title');
		description = t('seo.wca_activity_description');
	} else if (/^\/competitions\/[^/]+\/personal-bests/.test(currentPath)) {
		title = t('seo.wca_personal_bests_title');
		description = t('seo.wca_personal_bests_description');
	} else if (currentPath.startsWith('/competitions/')) {
		title = t('seo.wca_competition_detail_title');
		description = t('seo.wca_competition_detail_description');
	} else if (currentPath === '/pro' || currentPath === '/account/pro') {
		title = t('seo.pro_title');
		description = t('seo.pro_description');
	} else if (currentPath === '/battle' && launched === true) {
		title = t('seo.battle_launch_title');
		description = t('seo.battle_launch_description');
	} else if (currentPath === '/battle/online') {
		title = t('seo.battle_online_title');
		description = t('seo.battle_online_description');
	} else if (currentPath === '/battle' || currentPath === '/battle/offline') {
		title = t('seo.battle_title');
		description = t('seo.battle_description');
	} else if (currentPath === '/terms') {
		title = t('seo.terms_title');
		description = t('seo.terms_description');
	} else if (currentPath === '/privacy') {
		title = t('seo.privacy_title');
		description = t('seo.privacy_description');
	} else if (currentPath === '/delete-account') {
		title = t('seo.delete_account_title');
		description = t('seo.delete_account_description');
	} else if (currentPath === '/credits') {
		title = t('seo.credits_title');
		description = t('seo.credits_description');
	}
	return {title, description};
}

export default function Header(props: Props) {
	const { t, i18n } = useTranslation();
	const lang = matchSupportedLanguage(i18n.language) || FALLBACK_LANGUAGE;
	const currentPath = props.path || '';
	// Online Battle launch (null until known): /ranks indexing, the /battle copy, canonical.
	const launched = useBattleLaunch()?.launched ?? null;
	const trainerCategory = useTrainerCategorySeo(currentPath);
	const canonicalPath = battleCanonicalPath(canonicalSpelling(currentPath), launched);
	// Each translation is its own canonical page (?lang=tr), or Google folds it into the
	// English one and the hreflang links below are ignored. Profiles and competitions are
	// the same data in every language: one address, no hreflang.
	const singleLanguage = isSingleLanguagePath(canonicalPath);
	const fullUrl = `${SITE_URL}${localizedPath(canonicalPath, singleLanguage ? FALLBACK_LANGUAGE : lang)}`;

	// Page-specific default SEO metadata
	let pageTitle = props.title;
	let pageDesc = props.description;

	// If no custom title/desc passed to component, determine by path
	if (!pageTitle) {
		const seo = resolvePageSeo(currentPath, t, launched, trainerCategory);
		if (seo.title) {
			pageTitle = seo.title;
			pageDesc = seo.description;
		}
	}

	// Fall back to defaults (if still empty)
	const finalTitle = pageTitle || DEFAULT_TITLE;
	const finalDesc = pageDesc || DEFAULT_DESCRIPTION;
	const rawImage = props.featuredImage || DEFAULT_FEATURED_IMAGE;
	const secureImage = rawImage.startsWith('http') ? rawImage : `${SITE_URL}${rawImage}`;

	const shouldNoIndex = isNoIndexPath(currentPath, launched);

	// Structured Data
	const { websiteSchema, organizationSchema, softwareSchema, navigationSchema, breadcrumbSchema, faqSchema, collectionPageSchema, iosAppSchema, androidAppSchema } = getStructuredData(currentPath, finalTitle, finalDesc, t, lang, launched === true);
	const pageKeywords = getPageKeywords(currentPath, t);

	return (
		<Helmet>
			<title>{finalTitle}</title>
			<link rel="canonical" href={fullUrl} />
			<link rel="icon" type="image/png" href="/public/images/zkt-logo.png?v=2" />

			{shouldNoIndex && <meta name="robots" content="noindex, nofollow" />}
			{!shouldNoIndex && !singleLanguage && renderLanguageAlternates(canonicalPath)}

			<meta name="description" content={finalDesc} />
			<meta name="keywords" content={pageKeywords} />
			<meta name="author" content="ZKT Timer" />

			{/* Twitter Card */}
			<meta name="twitter:card" content="summary_large_image" />
			<meta name="twitter:title" content={finalTitle} />
			<meta name="twitter:description" content={finalDesc} />
			<meta name="twitter:url" content={fullUrl} />
			<meta name="twitter:image" content={secureImage} />

			{/* Open Graph */}
			<meta property="og:title" content={finalTitle} />
			<meta property="og:description" content={finalDesc} />
			<meta property="og:url" content={fullUrl} />
			<meta property="og:image" content={secureImage} />
			<meta property="og:image:secure_url" content={secureImage} />
			<meta property="og:image:width" content="1200" />
			<meta property="og:image:height" content="630" />
			<meta property="og:site_name" content="ZKT Timer" />
			<meta property="og:type" content="website" />
			<meta property="og:locale" content={OG_LOCALE_MAP[lang] || 'en_US'} />

			{/* JSON-LD Structured Data for Google Sitelinks */}
			<script type="application/ld+json">
				{JSON.stringify(websiteSchema)}
			</script>
			<script type="application/ld+json">
				{JSON.stringify(organizationSchema)}
			</script>
			<script type="application/ld+json">
				{JSON.stringify(softwareSchema)}
			</script>
			<script type="application/ld+json">
				{JSON.stringify(navigationSchema)}
			</script>
			<script type="application/ld+json">
				{JSON.stringify(iosAppSchema)}
			</script>
			<script type="application/ld+json">
				{JSON.stringify(androidAppSchema)}
			</script>
			{breadcrumbSchema && (
				<script type="application/ld+json">
					{JSON.stringify(breadcrumbSchema)}
				</script>
			)}
			{faqSchema && (
				<script type="application/ld+json">
					{JSON.stringify(faqSchema)}
				</script>
			)}
			{collectionPageSchema && (
				<script type="application/ld+json">
					{JSON.stringify(collectionPageSchema)}
				</script>
			)}

			{props.children}
		</Helmet>
	);
}
