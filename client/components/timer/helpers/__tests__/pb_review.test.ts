/**
 * The rating prompt on a PB waits until the person knows the app: 50 solves made here, the
 * first at least 3 days ago. The second solve ever can already be a PB, so without the gate
 * a new user was asked within their first minute.
 */

import Loki from 'lokijs';

const db = new Loki('pb_review.test.db');
const solves = db.addCollection<any>('solves', { indices: ['started_at', 'from_timer'] });
const listeners: Record<string, (payload: any) => void> = {};
const requestInAppReview = jest.fn();

jest.mock('canvas-confetti', () => jest.fn());
jest.mock('../../../../util/event_handler', () => ({
	useEventListener: (name: string, cb: (payload: any) => void) => {
		listeners[name] = cb;
	},
}));
jest.mock('../../../../db/solves/init', () => ({ getSolveDb: () => solves }));
jest.mock('../../../../db/solves/stats/solves/single/single_pb', () => ({ getSinglePB: jest.fn() }));
jest.mock('../../../../db/solves/stats/solves/average/average_pb', () => ({ getAveragePB: jest.fn() }));
jest.mock('../../../../db/settings/query', () => ({ getSetting: () => false }));
jest.mock('../../../../util/cubes/util', () => ({ getCubeTypeInfoById: () => ({ name: '3x3' }) }));
jest.mock('../../../../util/native-plugins', () => ({
	hapticNotification: jest.fn(),
	requestInAppReview: () => requestInAppReview(),
}));
jest.mock('../../../../i18n/i18n', () => ({ __esModule: true, default: { t: (k: string) => k } }));
jest.mock('../notification', () => ({ displayTimerAlert: jest.fn() }));

import { listenForPbEvents } from '../pb';

const NOW = new Date('2026-12-24T12:00:00Z').getTime();
const DAY = 24 * 60 * 60 * 1000;

function addSolves(count: number, startedAt: number, extra: Record<string, unknown> = {}) {
	for (let i = 0; i < count; i++) {
		solves.insert({ from_timer: true, started_at: startedAt + i, ...extra });
	}
}

function hitPb() {
	listenForPbEvents({ cubeType: '333' } as any);
	listeners.singlePbEvent({ cubeType: '333', scrambleSubset: null });
}

beforeEach(() => {
	solves.clear();
	requestInAppReview.mockClear();
	jest.useFakeTimers({ doNotFake: ['performance'] } as any);
	jest.setSystemTime(NOW);
});

afterEach(() => jest.useRealTimers());

describe('rating prompt on a PB', () => {
	it('asks after 50 solves when the first is 3 days old', () => {
		addSolves(1, NOW - 3 * DAY);
		addSolves(49, NOW - 1000);
		hitPb();
		expect(requestInAppReview).not.toHaveBeenCalled();
		jest.advanceTimersByTime(3000);
		expect(requestInAppReview).toHaveBeenCalledTimes(1);
	});

	it('stays quiet at 49 solves', () => {
		addSolves(49, NOW - 10 * DAY);
		hitPb();
		jest.advanceTimersByTime(3000);
		expect(requestInAppReview).not.toHaveBeenCalled();
	});

	it('stays quiet when all 50 solves are from today', () => {
		addSolves(50, NOW - 60 * 60 * 1000);
		hitPb();
		jest.advanceTimersByTime(3000);
		expect(requestInAppReview).not.toHaveBeenCalled();
	});

	it('does not count imported solves', () => {
		addSolves(50, NOW - 100 * DAY, { bulk: true });
		hitPb();
		jest.advanceTimersByTime(3000);
		expect(requestInAppReview).not.toHaveBeenCalled();
	});
});
