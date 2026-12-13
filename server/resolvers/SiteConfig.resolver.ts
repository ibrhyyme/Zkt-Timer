import {Resolver, Query, Mutation, Arg, Ctx, Authorized} from 'type-graphql';
import {SiteConfig, UpdateSiteConfigInput} from '../schemas/SiteConfig.schema';
import {GraphQLContext} from '../@types/interfaces/server.interface';
import {Role} from '../middlewares/auth';
import {getSiteConfig, siteConfigForViewer, updateSiteConfig} from '../models/site_config';
import {changedFields, recordAdminAction} from '../services/admin_audit';

@Resolver()
export class SiteConfigResolver {
	// Public — login bile gerekmez. Tum client'lar her sayfada cagrir.
	// Access lists are filtered per viewer (siteConfigForViewer); SSR seeds the same view.
	@Query(() => SiteConfig)
	async siteConfig(@Ctx() ctx?: GraphQLContext): Promise<SiteConfig> {
		return siteConfigForViewer(await getSiteConfig(), ctx?.user) as SiteConfig;
	}

	// Sadece admin
	@Authorized([Role.ADMIN])
	@Mutation(() => SiteConfig)
	async updateSiteConfig(
		@Arg('input') input: UpdateSiteConfigInput,
		@Ctx() ctx: GraphQLContext
	): Promise<SiteConfig> {
		const {featureOverrides, ...rest} = input;

		const updates: any = {...rest};
		const before = await getSiteConfig();

		// The welcome message goes out as whoever switched it on. Recorded here, from the
		// session, so no client can choose which account it speaks for.
		if (rest.welcome_message_enabled === true) {
			updates.welcome_sender_id = ctx.user.id;
		}

		if (featureOverrides !== undefined) {
			const merged: Record<string, any> = {...before.feature_overrides};
			for (const entry of featureOverrides) {
				if (entry.mode === 'ALL') {
					delete merged[entry.feature];
				} else {
					merged[entry.feature] = {
						mode: entry.mode,
						users: entry.users ?? [],
					};
				}
			}
			updates.feature_overrides = merged;
		}

		const updated = await updateSiteConfig(updates, ctx.user?.id);

		const {feature_overrides: _overrides, welcome_sender_id: _sender, ...switches} = updates;
		const changes = changedFields(before as any, switches);
		if (Object.keys(changes).length) {
			await recordAdminAction({
				actorId: ctx.user.id,
				action: 'site_config_update',
				targetLabel: Object.keys(changes).join(', '),
				details: changes,
			});
		}
		for (const entry of featureOverrides ?? []) {
			const from = (before.feature_overrides as Record<string, any>)?.[entry.feature] ?? {mode: 'ALL', users: []};
			const to = entry.mode === 'ALL' ? {mode: 'ALL', users: []} : {mode: entry.mode, users: entry.users ?? []};
			if (JSON.stringify(from) === JSON.stringify(to)) continue;
			await recordAdminAction({
				actorId: ctx.user.id,
				action: 'feature_access_update',
				targetLabel: entry.feature,
				details: {from, to},
			});
		}

		return updated as SiteConfig;
	}
}
