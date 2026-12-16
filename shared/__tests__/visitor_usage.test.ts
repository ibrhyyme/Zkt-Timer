// What a device without an account reports once a day (shared/visitor_usage.ts).

import {MAX_DAILY_SOLVES, emptyVisitorUsage, isEmptyUsage, mergeUsage, parseVisitorUsage, withPage} from '../visitor_usage';

describe('visitor usage', () => {
	it('keeps page groups, never an address', () => {
		let u = withPage(emptyVisitorUsage(), '/user/someone');
		u = withPage(u, '/trainer/algorithms/oll');
		u = withPage(u, '/trainer');
		expect(u).toEqual({solves: 0, pages: ['profile', 'trainer'], signup: false});
	});

	it('flags the sign-up screen and ignores the other sign-in screens', () => {
		expect(withPage(emptyVisitorUsage(), '/signup')).toEqual({solves: 0, pages: [], signup: true});
		for (const path of ['/login', '/forgot', '/verify-email', '/oauth/zkt/login', '/social-signup']) {
			expect(isEmptyUsage(withPage(emptyVisitorUsage(), path))).toBe(true);
		}
	});

	it('adds solves and joins pages', () => {
		expect(
			mergeUsage({solves: 3, pages: ['timer'], signup: false}, {solves: 1, pages: ['rooms', 'timer'], signup: true})
		).toEqual({solves: 4, pages: ['rooms', 'timer'], signup: true});
	});

	it('drops anything a request should not carry', () => {
		expect(parseVisitorUsage(undefined)).toEqual(emptyVisitorUsage());
		expect(parseVisitorUsage({solves: -2, pages: 'timer', signup: 'yes'})).toEqual(emptyVisitorUsage());
		expect(parseVisitorUsage({solves: 1.5, pages: ['timer', 'timer', '/user/x', 7], signup: true})).toEqual({
			solves: 0,
			pages: ['timer'],
			signup: true,
		});
		expect(parseVisitorUsage({solves: 1e9}).solves).toBe(MAX_DAILY_SOLVES);
	});
});
