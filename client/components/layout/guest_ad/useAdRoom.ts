import {useCallback, useState} from 'react';
import {AdSize, AdUnit, fitsAd, pickAdSize} from './ad_units';

/**
 * The size the ad is asked for at, and whether it still has that room. The size is settled once:
 * an ad that arrived cannot change its own.
 */
export function useAdRoom(unit: AdUnit) {
	const [size, setSize] = useState<AdSize | null>(null);
	const [fits, setFits] = useState(false);

	const report = useCallback(
		(width: number, height: number) => {
			const picked = size ?? pickAdSize(unit, width, height);
			if (!size && picked) setSize(picked);
			setFits(!!picked && fitsAd(unit, picked, width, height));
		},
		[unit, size]
	);

	return {size, fits, report};
}
