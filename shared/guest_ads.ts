/** Whether the ad is shown in this language. Vietnamese is left out at first. */
export function hasGuestAds(language: string | null | undefined): boolean {
	return !!language && language !== 'vi';
}
