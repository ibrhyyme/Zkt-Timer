import fs from 'fs';
import { acquireRedisLock, createRedisKey, RedisNamespace } from './redis';
import process from 'process';
import { PageContext, routes } from '../../client/components/layout/Routes';
import { uploadObject } from './storage';
import { logger } from './logger';
import { getPrisma } from '../database';
import { getSiteConfig } from '../models/site_config';
import { isOnlineBattleLaunched, sitemapLaunchExclusions } from '../../client/components/battle/battle_landing_modes';
import { FALLBACK_LANGUAGE, SUPPORTED_LANGUAGES } from '../../shared/i18n_language';
import { LANGUAGE_QUERY_PARAM, languageAlternates, localizedPath } from '../../shared/seo_language';
import { getTrainerLibrary } from '../util/trainer_library';
import { TRAINER_CATEGORY_ROUTE, trainerCategorySlugs } from '../../client/util/trainer/category_seo';

const SITEMAP_REDIS_KEY = createRedisKey(RedisNamespace.SITEMAP);
const SITEMAP_SCHEMAS_DIR = __dirname + '/sitemap_schemas';
const SITEMAP_S3_PATH = 'site/sitemaps';
const PROFILE_BATCH_SIZE = 5000;
const ACTIVE_DAYS_WINDOW = 30;

interface SiteMapUrl {
	location: string;
	changeFrequency?: 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly';
	priority?: number;
	lastmod?: string;
	/** hreflang links to the same page in every language, this one included. */
	alternates?: { hrefLang: string; location: string }[];
}

// TODO need some sort of worker pool cuz there are lots of sync calls

/**
 * Priorities
 * Main site pages: 0.9 - 1.0
 * Profiles: 0.7 - 0.8
 * Solves: 0.1
 */

export interface SiteMapGenerationResult {
	skipped?: string;
	env?: string;
	defaultSiteMapUrl?: string;
	profileBatchCount?: number;
	totalProfileUrls?: number;
	timeSeconds?: number;
}

export async function initSiteMapGeneration(options: { force?: boolean } = {}): Promise<SiteMapGenerationResult> {
	const isProd = process.env.ENV === 'production';
	if (!isProd && !options.force) {
		logger.warn('Not updating sitemap because environment is not prod', { env: process.env.ENV });
		return { skipped: 'not production', env: process.env.ENV || 'undefined' };
	}

	const startTime = Date.now();

	const lock = await acquireRedisLock(SITEMAP_REDIS_KEY, 60 * 60 * 3 * 1000);
	if (!lock && !options.force) {
		logger.info('Not updating sitemap because it has already been updated. Could not acquire lock.');
		return { skipped: 'redis lock active (ran within last 3h)' };
	}

	logger.info('Starting sitemap generation');
	deleteLocalSiteMapSchemasFolder();
	createLocalSiteMapSchemasFolder();

	const defaultSiteMapUrl = await uploadDefaultSiteMapUrls();

	logger.info('Finished writing default sitemap', {
		defaultSiteMapUrl,
	});

	const profileResult = await uploadProfileSiteMaps();

	logger.info('Finished writing profile sitemaps', {
		batchCount: profileResult.urls.length,
		totalProfiles: profileResult.totalProfiles,
	});

	const movedSiteMapUrl = await uploadMovedSiteMapUrls();

	const allSiteMapUrls = [defaultSiteMapUrl, movedSiteMapUrl, ...profileResult.urls].filter(Boolean) as string[];
	await writeSiteMapIndices(allSiteMapUrls);

	deleteLocalSiteMapSchemasFolder();

	const endTime = Date.now();
	const timeSeconds = (endTime - startTime) / 1000;
	logger.info('Generated sitemap', { timeToGenerateSeconds: timeSeconds });

	return {
		defaultSiteMapUrl,
		profileBatchCount: profileResult.urls.length,
		totalProfileUrls: profileResult.totalProfiles,
		timeSeconds,
	};
}

function createLocalSiteMapSchemasFolder() {
	if (!fs.existsSync(SITEMAP_SCHEMAS_DIR)) {
		fs.mkdirSync(SITEMAP_SCHEMAS_DIR);
	}
}

function deleteLocalSiteMapSchemasFolder() {
	if (fs.existsSync(SITEMAP_SCHEMAS_DIR)) {
		fs.rmSync(SITEMAP_SCHEMAS_DIR, { recursive: true, force: true });
	}
}

async function writeSiteMapIndices(siteMapUrls: string[]) {
	const siteMapList = siteMapUrls.map((loc) => `<sitemap><loc>${loc}</loc></sitemap>`).join('\n');

	const output = `
		<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
			${siteMapList}
		</sitemapindex>
	`;

	const fileName = 'sitemap.xml';
	fs.writeFileSync(getSiteMapFilePath(fileName), output);
	const finalSiteMapUrl = await uploadSiteMapToS3(fileName);

	logger.info('Wrote final sitemap to S3', {
		siteMapUrl: finalSiteMapUrl,
	});

	return finalSiteMapUrl;
}

function getSiteMapFilePath(fileName: string) {
	return `${SITEMAP_SCHEMAS_DIR}/${fileName}`;
}

// The Online Battle leaderboard joins the sitemap on its own once the flag is on (ranking-battle
// 7.4); the next scheduled generation picks it up, no deploy needed. A failed read keeps it out.
async function readOnlineBattleLaunched(): Promise<boolean> {
	try {
		return isOnlineBattleLaunched(await getSiteConfig());
	} catch (e) {
		logger.warn('Sitemap could not read the site config, Online Battle pages left out', { error: e?.message || e });
		return false;
	}
}

async function uploadDefaultSiteMapUrls() {
	const urls = getDefaultSiteMapUrls(await readOnlineBattleLaunched());
	const fileName = `sitemap_site.xml`;
	const dataToWrite = getSiteMapXmlFromSchemaUrlList(urls);
	fs.writeFileSync(getSiteMapFilePath(fileName), dataToWrite);

	return uploadSiteMapToS3(fileName);
}

/**
 * The timer's old addresses (/timer and its translations), which 301 to "/" since 2026-12-20.
 * Nothing links to them any more, so Google had no reason to come back, see the redirect and move
 * the ranking they collected. Listing redirecting addresses is only right for as long as that
 * takes: remove this file from the index by 2027-01-14.
 */
export function getMovedSiteMapUrls(): SiteMapUrl[] {
	const baseUri = process.env.BASE_URI;
	return SUPPORTED_LANGUAGES.map((lang) => ({
		// By hand: localizedPath('/timer') already gives the new address.
		location: `${baseUri}/timer${lang === FALLBACK_LANGUAGE ? '' : `?${LANGUAGE_QUERY_PARAM}=${lang}`}`,
		lastmod: '2026-12-20',
	}));
}

async function uploadMovedSiteMapUrls() {
	const fileName = 'sitemap_moved.xml';
	fs.writeFileSync(getSiteMapFilePath(fileName), getSiteMapXmlFromSchemaUrlList(getMovedSiteMapUrls()));

	return uploadSiteMapToS3(fileName);
}

async function uploadSiteMapToS3(fileName: string) {
	const fileData = fs.readFileSync(getSiteMapFilePath(fileName));

	const cdnPath = `${SITEMAP_S3_PATH}/${fileName}`;

	if (process.env.ENV === 'production') {
		await uploadObject(fileData, cdnPath, {
			ContentType: 'application/xml',
			Expires: new Date(),
		});
	}

	// Returns the public URL
	return `https://zktimer.app/public/uploads/${cdnPath}`;
}

function getChangeFrequency(path: string): SiteMapUrl['changeFrequency'] {
	const hourlyPaths = ['/competitions'];
	const dailyPaths = [
		'/',
		'/trainer',
		'/rooms',
		'/ranks',
	];
	const weeklyPaths = ['/pro', '/stats', '/battle'];
	const yearlyPaths = ['/terms', '/privacy', '/delete-account', '/credits'];

	if (hourlyPaths.includes(path)) return 'hourly';
	if (dailyPaths.includes(path)) return 'daily';
	if (weeklyPaths.includes(path)) return 'weekly';
	if (yearlyPaths.includes(path)) return 'yearly';
	return 'monthly';
}

function getPriorityForPath(path: string): number | null {
	const highPriorityPaths: Record<string, number> = {
		'/': 1.0,
		'/competitions': 0.95,
		'/trainer': 0.9,
		'/rooms': 0.85,
		'/ranks': 0.85,
		'/signup': 0.8,
		'/login': 0.7,
		'/battle': 0.7,
		'/scramble': 0.7,
		'/stats': 0.6,
		// Ranks above the legal pages: it is a real search entry point ("how to
		// connect gan cube", "csTimer import"), not boilerplate.
		'/help': 0.7,
		'/terms': 0.3,
		'/privacy': 0.3,
		'/delete-account': 0.3,
		'/credits': 0.3,
	};
	return highPriorityPaths[path] ?? null;
}

/** Category pages of the library the server serves; a visitor sees each one's cases. */
function servedTrainerCategorySlugs(): string[] {
	try {
		return trainerCategorySlugs(getTrainerLibrary().mains);
	} catch (e) {
		logger.warn('Sitemap could not read the trainer library, category pages left out', { error: e?.message || e });
		return [];
	}
}

export function getDefaultSiteMapUrls(onlineBattleLaunched = false, categorySlugs: string[] = servedTrainerCategorySlugs()) {
	const baseUri = process.env.BASE_URI;
	const urls: SiteMapUrl[] = [];

	// Paths that should not be included in the sitemap
	const excludedPaths = [
		// 301s to the timer ("/") on the web since 2026-12-14 (router.tsx).
		'/welcome',
		'/settings',
		'/sessions',
		'/force-log-out',
		'/forgot',
		'/verify-email',
		'/wca-signup',
		'/zkt-signup',
		'/social-signup',
		'/unsub-emails',
		'/account',
		'/oauth',
		'/admin',
		// Private conversations
		'/messages',
		// The device's own solve history: empty for a crawler (Soft 404), noindex in Header
		'/solves',
		// ZKT competitions are private — never expose to Google in any form
		'/zkt-competitions',
		// Trainer sets: My Sets and the study screen are per user; single set pages are
		// noindex for now (user-written names, trainer-sets.md Q4). '/trainer/sets' also covers
		// My Sets. The Community Sets list (/trainer/community) stays in.
		'/trainer/algorithms/train',
		'/trainer/sets',
		// Visitors get a full page AccountRequired here, and robots.txt keeps them closed.
		'/trainer/recognition',
		'/trainer/efficiency',
		'/trainer/oll-to-pll',
		'/trainer/endless-',
		// Square-1 CSP trace: open to visitors, but robots.txt closes /trainer/ for it too.
		'/trainer/csp-trace',
		// Judge approval tool, the native app's one-time data bridge, the link-in-bio page
		// (noindex on purpose) and the page a phone camera opens from a QR: none of them is a
		// search result.
		'/judge/approve',
		'/camera-link',
		'/native-migrate',
		'/links',
		// Gift code entry: robots.txt keeps it closed.
		'/redeem',
		// /battle/online always; /ranks and /battle/offline until Online Battle is public
		...sitemapLaunchExclusions(onlineBattleLaunched),
	];

	// A path whose canonical address is already listed is skipped (localizedPath).
	const listedPaths = new Set<string>();

	for (let i = 0; i < routes.length; i += 1) {
		const fallbackPriority = Math.floor((1 - ((1 / routes.length) * i) / 10) * 1000) / 1000;
		const route = routes[i] as PageContext;

		if ((route as any)?.redirect) {
			continue;
		}

		// The one parameterized route listed: a trainer category page per served category.
		const isCategoryRoute = route.path === TRAINER_CATEGORY_ROUTE;
		if (route.admin || route.restricted || (route.path.includes(':') && !isCategoryRoute)) {
			continue;
		}

		// Exclude paths that should not be indexed
		if (excludedPaths.some(excluded => route.path.startsWith(excluded))) {
			continue;
		}

		const paths = isCategoryRoute ? categorySlugs.map((slug) => `/trainer/algorithms/${slug}`) : [route.path];
		for (const path of paths) {
			const canonicalPath = localizedPath(path, FALLBACK_LANGUAGE);
			if (listedPaths.has(canonicalPath)) {
				continue;
			}
			listedPaths.add(canonicalPath);

			// One entry per language, each carrying the full hreflang set: Google wants every
			// translation listed as its own <url> (shared/seo_language.ts).
			const explicitPriority = getPriorityForPath(canonicalPath);
			const alternates = languageAlternates(path).map((alt) => ({
				hrefLang: alt.hrefLang,
				location: `${baseUri}${alt.path}`,
			}));
			for (const lang of SUPPORTED_LANGUAGES) {
				urls.push({
					location: `${baseUri}${localizedPath(path, lang)}`,
					priority: explicitPriority ?? fallbackPriority,
					// No lastmod: the day of the run said every page changed every day, and Google
					// stops reading a lastmod it has caught being wrong.
					changeFrequency: getChangeFrequency(canonicalPath),
					alternates,
				});
			}
		}
	}

	return urls;
}


function getSiteMapXmlFromSchemaUrlList(urls: SiteMapUrl[]): string {
	const urlListInXml = urls.map((url) => convertSchemaUrlToXml(url)).join('\n');

	return `
		<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
			${urlListInXml}
		</urlset>
	`;
}

function convertSchemaUrlToXml(url: SiteMapUrl) {
	const location = url.location ? `<loc>${url.location}</loc>` : '';
	const priority = url.priority ? `<priority>${url.priority}</priority>` : '';
	const changeFreq = url.changeFrequency ? `<changefreq>${url.changeFrequency}</changefreq>` : '';
	const lastmod = url.lastmod ? `<lastmod>${url.lastmod}</lastmod>` : '';
	const alternates = (url.alternates || [])
		.map((alt) => `<xhtml:link rel="alternate" hreflang="${alt.hrefLang}" href="${alt.location}"/>`)
		.join('');

	return `
		<url>
			${location}
			${alternates}
			${priority}
			${changeFreq}
			${lastmod}
		</url>
	`;
}

async function uploadProfileSiteMaps(): Promise<{ urls: string[]; totalProfiles: number }> {
	const baseUri = process.env.BASE_URI;
	const prisma = getPrisma();
	const activeThreshold = new Date(Date.now() - ACTIVE_DAYS_WINDOW * 24 * 60 * 60 * 1000);

	// Quality profile filter:
	// - Not banned, email verified, has username
	// - Must have WCA account linked (user preference: don't expose non-WCA profiles to Google)
	// - Additionally, at least ONE activity/quality signal (solve, pfp, bio, Pro/Premium, top solves)
	const users = await prisma.userAccount.findMany({
		where: {
			banned_forever: false,
			email_verified: true,
			username: { not: null },
			integrations: { some: {} },                         // WCA link required
			OR: [
				{ last_solve_at: { gte: activeThreshold } },   // solved in last 30 days
				{ is_pro: true },                               // Pro subscriber
				{ is_premium: true },                           // Premium subscriber
				{ profile: { bio: { not: null } } },            // has written bio
				{ profile: { pfp_image_id: { not: null } } },   // has uploaded profile picture
				{ top_solves: { some: {} } },                   // has top solve
				{ top_average: { some: {} } },                  // has top average
			],
		},
		select: {
			username: true,
			last_solve_at: true,
			created_at: true,
			is_pro: true,
			is_premium: true,
		},
	});

	if (users.length === 0) {
		logger.info('No qualifying profiles for sitemap');
		return { urls: [], totalProfiles: 0 };
	}

	const urls: SiteMapUrl[] = users.map((u) => {
		const lastActivity = u.last_solve_at || u.created_at;
		const isSubscriber = u.is_pro || u.is_premium;
		return {
			location: `${baseUri}/user/${encodeURIComponent(u.username!)}`,
			priority: isSubscriber ? 0.8 : 0.7,
			changeFrequency: 'weekly',
			lastmod: lastActivity.toISOString().split('T')[0],
		};
	});

	const uploadedUrls: string[] = [];
	for (let i = 0; i < urls.length; i += PROFILE_BATCH_SIZE) {
		const batch = urls.slice(i, i + PROFILE_BATCH_SIZE);
		const batchIndex = Math.floor(i / PROFILE_BATCH_SIZE) + 1;
		const fileName = `sitemap_profiles_${batchIndex}.xml`;
		const xml = getSiteMapXmlFromSchemaUrlList(batch);
		fs.writeFileSync(getSiteMapFilePath(fileName), xml);
		const url = await uploadSiteMapToS3(fileName);
		uploadedUrls.push(url);
	}

	logger.info('Wrote profile sitemaps', {
		totalProfiles: users.length,
		batches: uploadedUrls.length,
	});

	return { urls: uploadedUrls, totalProfiles: users.length };
}
