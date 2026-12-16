import {useMemo, useState} from 'react';
import useIsomorphicLayoutEffect from './useIsomorphicLayoutEffect';

/**
 * The address's query, read after mount and before the first paint. A page built on the
 * server is drawn without it (it can carry a name and an email, and the HTML is cached
 * publicly), and the first client frame has to match that HTML: reading it while rendering
 * threw React #418 on every WCA sign-up.
 */
export function useAddressParams(): URLSearchParams {
	const [search, setSearch] = useState('');

	useIsomorphicLayoutEffect(() => {
		setSearch(window.location.search);
	}, []);

	return useMemo(() => new URLSearchParams(search), [search]);
}
