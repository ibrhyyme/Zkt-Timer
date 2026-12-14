import { Redirect, Route } from 'react-router-dom';
import React from 'react';
import { fillRedirectParams, mergeRedirectQuery } from '../../shared/redirect_query';

/**
 * In-app side of a `routeRedirect` row. A full page load never gets here (the server answers
 * with a 301 first, server/router.tsx), but an old address reached through in-app history or a
 * notification link does. The row has no `parent`, so rendering it like a page crashed React.
 * Query and hash survive the same way as on the server (shared/redirect_query.ts).
 */
function LegacyRedirect({ to, match, location }) {
	const target = fillRedirectParams(to, match?.params);
	const merged = mergeRedirectQuery(target, location?.search);
	return <Redirect to={location?.hash && !merged.includes('#') ? `${merged}${location.hash}` : merged} />;
}

/**
 * One React key per section layout (SettingsPage, Account, Admin, Community), so a section's
 * own rail stays mounted while its sub-pages change. Keyed by the component itself: its
 * name is minified in production. Keys never reach the markup, so the server's order of
 * assignment does not have to match the client's.
 */
const sectionKeys = new Map<any, string>();
function sectionKey(component: any): string {
	let key = sectionKeys.get(component);
	if (!key) {
		key = `section-${sectionKeys.size}`;
		sectionKeys.set(component, key);
	}
	return key;
}

/**
 * The React key of a route's <Route> element. <Switch> keeps it on the element it renders,
 * so two routes with different keys unmount everything under them on navigation. Every
 * route inside the App layout shares one key: the shell (header, nav, Wrapper, chat
 * bubbles) stays the same node across pages and only the page below it changes. Routes
 * with their own shell (Landing, Help, RootRedirect) keep one key per path.
 */
export function routeKey(route): string {
	if (route.redirect) return route.path;
	if (route.appShell) return 'app-shell';
	return route.groupKey || route.path;
}

/**
 * The key of the element directly under the App shell. A different key remounts the page,
 * the same key keeps it: routes sharing a `groupKey` (trainer, messages) and the sub-pages
 * of one section layout keep their state, any other move mounts the new page fresh, as a
 * page always did before the shell stayed mounted.
 */
export function pageKey(route): string {
	if (route.grandparent) return route.groupKey || sectionKey(route.parent);
	return route.groupKey || route.path;
}

export function mapSingleRoute(route) {
	route.exact = true;

	if (route.redirect) {
		return (
			<Route
				key={route.path}
				path={route.path}
				exact
				render={(props) => <LegacyRedirect to={route.redirect} match={props.match} location={props.location} />}
			/>
		);
	}

	return (
		<Route
			key={routeKey(route)}
			{...route}
			render={(props) => {
				const Child = route.child;
				const Parent = route.parent;

				const passProps = {
					...props,
					...route,
				};

				if (route.grandparent) {
					const GrandParent = route.grandparent;

					return (
						<GrandParent {...passProps}>
							<Parent key={pageKey(route)} {...passProps}>
								{Child ? <Child key={route.path} {...passProps} /> : null}
							</Parent>
						</GrandParent>
					);
				}

				return <Parent {...passProps}>{Child ? <Child key={pageKey(route)} {...passProps} /> : null}</Parent>;
			}}
		/>
	);
}
