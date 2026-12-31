import {getPrisma} from '../database';
import {fetchDataFromCache, createRedisKey, RedisNamespace, setKeyInRedis, deleteKeyInRedis} from '../services/redis';
import {logger} from '../services/logger';

const SITE_CONFIG_TTL = 30; // 30s
const SITE_CONFIG_CACHE_KEY = createRedisKey(RedisNamespace.PRO_DATA, 'site_config:singleton');

export interface FeatureOverrideUserData {
	id: string;
	username: string;
}

export interface FeatureOverrideEntryData {
	feature: string;
	mode: string;
	users: FeatureOverrideUserData[];
}

export interface SiteConfigData {
	id: string;
	maintenance_mode: boolean;
	trainer_enabled: boolean;
	community_enabled: boolean;
	leaderboards_enabled: boolean;
	rooms_enabled: boolean;
	battle_enabled: boolean;
	messaging_enabled: boolean;
	presence_enabled: boolean;
	pro_enabled: boolean;
	wca_backfill_enabled: boolean;
	zkt_backfill_enabled: boolean;
	smart_telemetry_enabled: boolean;
	/** Missing on a config cached before the column existed; read as false. */
	magnet_telemetry_enabled?: boolean;
	/** Missing on a config cached before the column existed; read as false. */
	online_battle_enabled?: boolean;
	/** Missing on a config cached before the column existed; read as 0. */
	method_steps_version?: number;
	/** Missing on a config cached before the column existed; read as false. */
	welcome_message_enabled?: boolean;
	/** Missing on a config cached before the column existed; read as false. */
	social_login_enabled?: boolean;
	/** Missing on a config cached before the column existed; read as false. */
	solve_video_enabled?: boolean;
	/** Missing on a config cached before the column existed; read as false. */
	guest_ads_enabled?: boolean;
	/** Internal: the admin the welcome message is sent as. Never exposed through GraphQL. */
	welcome_sender_id?: string | null;
	feature_overrides: Record<string, {mode: string; users: FeatureOverrideUserData[]}>;
	featureOverrides: FeatureOverrideEntryData[];
	updated_at: Date;
}

const DEFAULT_CONFIG: Omit<SiteConfigData, 'id' | 'updated_at' | 'featureOverrides'> = {
	maintenance_mode: false,
	trainer_enabled: true,
	community_enabled: true,
	leaderboards_enabled: true,
	rooms_enabled: true,
	battle_enabled: true,
	messaging_enabled: true,
	presence_enabled: true,
	pro_enabled: false,
	wca_backfill_enabled: true,
	zkt_backfill_enabled: true,
	smart_telemetry_enabled: false,
	magnet_telemetry_enabled: false,
	online_battle_enabled: false,
	method_steps_version: 0,
	welcome_message_enabled: false,
	social_login_enabled: false,
	solve_video_enabled: false,
	guest_ads_enabled: false,
	feature_overrides: {},
};

export async function getSiteConfig(): Promise<SiteConfigData> {
	// Emergency kill switch
	if (process.env.EMERGENCY_MAINTENANCE === 'true') {
		return {
			id: 'singleton',
			maintenance_mode: true,
			trainer_enabled: false,
			community_enabled: false,
			leaderboards_enabled: false,
			rooms_enabled: false,
			battle_enabled: false,
			messaging_enabled: false,
			presence_enabled: false,
			pro_enabled: false,
			wca_backfill_enabled: false,
			zkt_backfill_enabled: false,
			smart_telemetry_enabled: false,
			magnet_telemetry_enabled: false,
			online_battle_enabled: false,
			welcome_message_enabled: false,
			social_login_enabled: false,
			solve_video_enabled: false,
			guest_ads_enabled: false,
			feature_overrides: {},
			featureOverrides: [],
			updated_at: new Date(),
		};
	}

	const cached = await fetchDataFromCache<SiteConfigData>(
		SITE_CONFIG_CACHE_KEY,
		async () => {
			const prisma = getPrisma();
			let config = await prisma.siteConfig.findUnique({
				where: {id: 'singleton'},
			});

			// Auto-create on first run (singleton row)
			if (!config) {
				config = await prisma.siteConfig.create({
					data: {
						id: 'singleton',
						...(DEFAULT_CONFIG as any),
					},
				});
				logger.info('[SiteConfig] Singleton row created');
			}

			return config as unknown as SiteConfigData;
		},
		SITE_CONFIG_TTL
	);

	const rawOverrides = (cached.feature_overrides as Record<string, any>) || {};
	const featureOverrides: FeatureOverrideEntryData[] = Object.entries(rawOverrides).map(([feature, data]) => ({
		feature,
		mode: data?.mode ?? 'ALL',
		users: Array.isArray(data?.users) ? data.users : [],
	}));

	// JSON from Redis is a Date string — type-graphql expects a Date instance
	return {
		...cached,
		feature_overrides: rawOverrides,
		featureOverrides,
		updated_at: new Date(cached.updated_at),
	};
}

export async function updateSiteConfig(
	updates: Partial<Omit<SiteConfigData, 'id' | 'updated_at' | 'featureOverrides'>>,
	userId?: string
): Promise<SiteConfigData> {
	const prisma = getPrisma();

	// Upsert: create if row doesn't exist, update if it does — single atomic operation
	const updated = await prisma.siteConfig.upsert({
		where: {id: 'singleton'},
		update: {
			...(updates as any),
			updated_by: userId,
		},
		create: {
			id: 'singleton',
			...(DEFAULT_CONFIG as any),
			...(updates as any),
			updated_by: userId,
		},
	});

	logger.info('[SiteConfig] Updated', {updates, userId, result: updated});

	// Directly overwrite cache with new value (instead of delete then fetch)
	// This way the next request sees fresh value immediately, no race condition
	try {
		await setKeyInRedis(
			SITE_CONFIG_CACHE_KEY,
			JSON.stringify(updated),
			SITE_CONFIG_TTL
		);
	} catch (err: any) {
		logger.warn('[SiteConfig] Cache write failed, trying delete', {error: err?.message});
		// Fallback: delete it, next call will read from DB
		try {
			await deleteKeyInRedis(SITE_CONFIG_CACHE_KEY);
		} catch {}
	}

	const rawOverrides = (updated.feature_overrides as Record<string, any>) || {};
	const featureOverrides: FeatureOverrideEntryData[] = Object.entries(rawOverrides).map(([feature, data]) => ({
		feature,
		mode: data?.mode ?? 'ALL',
		users: Array.isArray(data?.users) ? data.users : [],
	}));

	return {
		...(updated as any),
		feature_overrides: rawOverrides,
		featureOverrides,
	} as SiteConfigData;
}

/**
 * The config as one viewer may see it. The per-feature access lists
 * (featureOverrides[].users) are admin data: who is a beta tester, who is let into a
 * switched-off page. Admins get them whole; everyone else only learns whether they
 * themselves are on a list, which is all FeatureGuard checks
 * (override.users.some(u => u.id === me.id)).
 */
export function siteConfigForViewer(
	full: SiteConfigData,
	viewer: {id?: string; admin?: boolean} | null | undefined
): SiteConfigData {
	if (!full || viewer?.admin) return full;
	return {
		...full,
		featureOverrides: (full.featureOverrides || []).map((entry) => ({
			...entry,
			users: viewer?.id ? (entry.users || []).filter((u) => u?.id === viewer.id) : [],
		})),
	};
}
