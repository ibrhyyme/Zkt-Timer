jest.mock('../../components/api', () => ({gqlQueryTyped: jest.fn(), gqlMutateTyped: jest.fn()}));

import {untilAnswered} from '../judge-api';

const down = {graphQLErrors: [{extensions: {code: 'JUDGE_UNAVAILABLE'}}]};
const off = {graphQLErrors: [{extensions: {code: 'DISABLED'}}]};

/** `seconds` go by, with what was waiting on a promise let through in between. */
async function pass(seconds: number) {
	for (let s = 0; s <= seconds; s++) {
		for (let i = 0; i < 5; i++) await Promise.resolve();
		if (s < seconds) jest.advanceTimersByTime(1000);
	}
}

beforeEach(() => jest.useFakeTimers({doNotFake: ['performance']} as any));
afterEach(() => jest.useRealTimers());

it('asks again until the site is back from its restart', async () => {
	const ask = jest.fn().mockRejectedValueOnce(down).mockRejectedValueOnce(down).mockResolvedValue('rounds');
	const errors: string[] = [];
	const answer = jest.fn();
	untilAnswered(ask, answer, (e) => errors.push(e.code));
	await pass(20);
	expect(errors).toEqual(['JUDGE_UNAVAILABLE', 'JUDGE_UNAVAILABLE']);
	expect(answer.mock.calls).toEqual([['rounds']]);
	await pass(120);
	expect(ask).toHaveBeenCalledTimes(3);
});

it('does not ask again after a real no', async () => {
	const ask = jest.fn().mockRejectedValue(off);
	untilAnswered(ask, jest.fn(), jest.fn());
	await pass(120);
	expect(ask).toHaveBeenCalledTimes(1);
});

it('stops with the screen, a late answer included', async () => {
	let resolve!: (v: string) => void;
	const answer = jest.fn();
	const stop = untilAnswered(() => new Promise<string>((r) => (resolve = r)), answer);
	stop();
	resolve('rounds');
	await pass(1);
	expect(answer).not.toHaveBeenCalled();
	const ask = jest.fn().mockRejectedValue(down);
	const stopRetry = untilAnswered(ask, jest.fn());
	await pass(0);
	stopRetry();
	await pass(120);
	expect(ask).toHaveBeenCalledTimes(1);
});
