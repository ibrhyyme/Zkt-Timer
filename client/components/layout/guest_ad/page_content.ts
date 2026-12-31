/**
 * What a page draws while it has nothing to read: loading, a load that failed, an empty list,
 * "not found", closed, or an account is needed. There is no ad beside any of these.
 */
const NO_CONTENT = [
	'.spin:not(button .spin, a .spin)',
	// The smart cube part of a session is empty for most, over a page that is not.
	'.zt-empty:not(.zt-smart-cube-summary .zt-empty)',
	'.zt-page-disabled',
	'.zt-offline-guard',
	// AccountRequired. With `--pro` it is a locked part of a page.
	'.zt-pro-blur-overlay:not(.zt-pro-blur-overlay--pro)',
	'.zt-competition-account-gate',
	'.zt-my-schedule__wca-loading',
	'.zt-my-schedule__wca-live-loading',
	'.zt-my-schedule__wca-live-skeleton',
	'.zt-my-schedule__wca-live-empty',
	'.zt-my-schedule__info-banner--error',
	'.zt-my-schedule__empty',
	'.zt-landing-help__empty',
	'.zt-rankings__state',
	'.zt-profile--failed',
	'.zt-solves-list__no-saved',
	'.zt-alg-sets__empty',
].join(', ');

export function hasContent(page: HTMLElement): boolean {
	return !page.querySelector(NO_CONTENT);
}
