/**
 * Heartbeats name a device in lower case ('web'), push tokens in upper case ('WEB');
 * both read the same label. `t` is scoped to admin_users.manage_user.
 */
export function platformLabel(platform: string, t: (key: string, defaultValue: string) => string): string {
	return t(`platform_${platform.toLowerCase()}`, platform);
}

/** A list that links to a member page passes `{from}` in the location state; the page's back link returns to it. */
export interface ManageUserLocationState {
	from?: string;
}

/** The admin page of one member. */
export function manageUserPath(userId: string): string {
	return `/admin/users/${userId}`;
}

type HistoryLike = {
	push: (path: string, state?: ManageUserLocationState) => void;
	location: {pathname: string; search: string};
};

/** Open a member's admin page from a list, remembering the list (query included) for the back link. */
export function openManageUser(history: HistoryLike, userId: string) {
	history.push(manageUserPath(userId), {from: history.location.pathname + history.location.search});
}
