jest.mock('../socket', () => ({getSocketIO: jest.fn()}));
jest.mock('../redis', () => ({}));
jest.mock('../../util/auth', () => ({}));

import {countOnline} from '../socket_util';
import {isVisitorId} from '../../../shared/visitor_id';

const A = '0b6f7c1e-3d2a-4c5b-9e8f-1a2b3c4d5e6f';
const B = '7d9e0f1a-2b3c-4d5e-8f60-718293a4b5c6';

describe('countOnline', () => {
	it('counts the anonymous tabs of one device once', () => {
		const c = countOnline([{visitorId: A}, {visitorId: A}, {visitorId: B}]);
		expect(c.anonymous).toBe(2);
		expect(c.totalSockets).toBe(3);
	});

	it('counts members by account, never as anonymous', () => {
		const c = countOnline([{userId: 'u1', visitorId: A}, {userId: 'u1', visitorId: A}, {visitorId: A}]);
		expect(c.uniqueUsers).toBe(1);
		// A signed-out tab on the same device is still an anonymous visit.
		expect(c.anonymous).toBe(1);
	});

	it('counts each socket from an older bundle without a visitor id', () => {
		expect(countOnline([{}, {}, {visitorId: A}]).anonymous).toBe(3);
	});
});

describe('isVisitorId', () => {
	it('accepts a v4 uuid', () => {
		expect(isVisitorId(A)).toBe(true);
	});

	it('rejects anything else', () => {
		expect(isVisitorId('x'.repeat(36))).toBe(false);
		expect(isVisitorId(A.toUpperCase())).toBe(false);
		expect(isVisitorId(`${A} `)).toBe(false);
		expect(isVisitorId(42)).toBe(false);
		expect(isVisitorId(undefined)).toBe(false);
	});
});
