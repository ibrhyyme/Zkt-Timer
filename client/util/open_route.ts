import {matchPath} from 'react-router-dom';
import {getApiBase} from './api-base';
import {openInAppBrowser} from './external-link';
import {isNative} from './platform';

let routePaths: string[] = [];

/** Set once at start (components/App.tsx). Importing Routes here would close an import circle. */
export function setRoutePaths(paths: string[]) {
	routePaths = paths;
}

/**
 * Opens an address of ours that came from the server. The running bundle can be older than the
 * page it names, and the router draws nothing for a path it does not know: the web loads the page
 * from the server instead, the app (whose own shell is just as old) opens it in the browser.
 * `pending` is a request that leaving the page would cut off.
 */
export function openRoute(path: string, push: (path: string) => void, pending?: Promise<unknown>) {
	const pathname = path.split(/[?#]/)[0];
	if (matchPath(pathname, {path: routePaths, exact: true})) {
		push(path);
	} else if (isNative()) {
		openInAppBrowser(getApiBase() + path);
	} else {
		void Promise.resolve(pending).then(() => {
			window.location.href = path;
		});
	}
}
