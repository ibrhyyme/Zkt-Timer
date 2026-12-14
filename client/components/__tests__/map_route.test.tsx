import React from 'react';
import {mapSingleRoute, pageKey, routeKey} from '../map_route';

// Stand-ins for the layouts: map_route only looks at identity and the route flags.
const App = (props: any) => props.children;
const Landing = (props: any) => props.children;
const SettingsPage = (props: any) => props.children;
const Account = (props: any) => props.children;
const Page = () => null;
const Other = () => null;

function route(path: string, grandparent: any, parent: any, child: any, groupKey?: string) {
	return {path, grandparent, parent, child, groupKey, appShell: parent === App || grandparent === App};
}

/** The element tree a matched route renders, as <Switch> would get it. */
function rendered(r: any) {
	const el = mapSingleRoute(r) as React.ReactElement<any>;
	return {key: el.key, tree: el.props.render({match: {}, location: {}, history: {}})};
}

describe('map_route keys', () => {
	it('gives every App-shell route one Route key, so the shell is not remounted', () => {
		const timer = rendered(route('/timer', null, App, Page));
		const sessions = rendered(route('/sessions', null, App, Other));
		const settings = rendered(route('/settings/timer', App, SettingsPage, Page));
		expect(timer.key).toBe('app-shell');
		expect(sessions.key).toBe('app-shell');
		expect(settings.key).toBe('app-shell');
		expect(timer.tree.type).toBe(App);
		expect(settings.tree.type).toBe(App);
	});

	it('keys the page under the shell by path, so a new page still mounts fresh', () => {
		const timer = rendered(route('/timer', null, App, Page));
		const sessions = rendered(route('/sessions', null, App, Other));
		expect(timer.tree.props.children.key).toBe('/timer');
		expect(sessions.tree.props.children.key).toBe('/sessions');
	});

	it('keeps a groupKey page mounted across its paths', () => {
		const a = rendered(route('/trainer/modes', null, App, Page, 'trainer-shell'));
		const b = rendered(route('/trainer/algorithms', null, App, Page, 'trainer-shell'));
		expect(a.tree.props.children.key).toBe('trainer-shell');
		expect(b.tree.props.children.key).toBe('trainer-shell');
	});

	it('keeps a section layout mounted across its sub-pages and remounts the sub-page', () => {
		const timer = rendered(route('/settings/timer', App, SettingsPage, Page));
		const sounds = rendered(route('/settings/sounds', App, SettingsPage, Other));
		const account = rendered(route('/account/social', App, Account, Page));
		const section = (r: any) => r.tree.props.children;
		expect(section(timer).key).toBe(section(sounds).key);
		expect(section(account).key).not.toBe(section(timer).key);
		expect(section(timer).props.children.key).toBe('/settings/timer');
		expect(section(sounds).props.children.key).toBe('/settings/sounds');
	});

	it('leaves routes with their own shell keyed by path', () => {
		expect(rendered(route('/welcome', null, Landing, Page)).key).toBe('/welcome');
		expect(routeKey({path: '/old', redirect: '/new'})).toBe('/old');
		expect(pageKey(route('/terms', null, Landing, Page))).toBe('/terms');
	});
});
