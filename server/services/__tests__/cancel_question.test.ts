import {getPrisma} from '../../database';
import {getSiteConfig} from '../../models/site_config';
import {insertMessage, isBlockedBetween, openAdminConversation} from '../../models/messaging';
import {deliverMessage} from '../dm_delivery';
import {createI18nInstance} from '../../i18n_server';
import {askEveryoneWhoLeft, askWhyTheyLeft} from '../cancel_question';

jest.mock('../../database');
jest.mock('../../models/site_config', () => ({getSiteConfig: jest.fn()}));
jest.mock('../../models/messaging', () => ({
	insertMessage: jest.fn(),
	isBlockedBetween: jest.fn(),
	openAdminConversation: jest.fn(),
}));
jest.mock('../dm_delivery', () => ({deliverMessage: jest.fn()}));
jest.mock('../logger', () => ({
	logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

const insert = insertMessage as jest.Mock;
const unlock = jest.fn();
let members: Record<string, any>;

/** A tiny user table, so the once-per-person claim is really exercised. */
function table(rows: Record<string, any>) {
	members = {admin1: {username: 'ibrhyyme', admin: true}, ...rows};
	(getPrisma as jest.Mock).mockReturnValue({
		userAccount: {
			// No admin has ever switched the welcome message on: the oldest admin sends.
			findFirst: jest.fn(async () => ({id: 'admin1'})),
			findUnique: jest.fn(async ({where}) => (members[where.id] ? {...members[where.id]} : null)),
			findMany: jest.fn(async () => Object.keys(rows).map((id) => ({id}))),
			updateMany: jest.fn(async ({where, data}) => {
				if (members[where.id].cancel_asked_at) return {count: 0};
				Object.assign(members[where.id], data);
				return {count: 1};
			}),
			update: jest.fn(async ({where, data}) => Object.assign(members[where.id], data)),
		},
		conversationParticipant: {updateMany: unlock},
	});
}

const leaving = (over: any = {}) => ({
	is_pro: true,
	pro_expires_at: new Date('2027-01-10'),
	is_premium: false,
	cancel_asked_at: null,
	join_country: 'DE',
	settings: {locale: 'de'},
	...over,
});

beforeEach(() => {
	jest.clearAllMocks();
	(getSiteConfig as jest.Mock).mockResolvedValue({messaging_enabled: true, welcome_sender_id: null});
	(isBlockedBetween as jest.Mock).mockResolvedValue(false);
	(openAdminConversation as jest.Mock).mockResolvedValue('conv1');
	insert.mockImplementation(async (p) => ({id: 'm1', ...p}));
});

describe('askWhyTheyLeft', () => {
	it('writes from the admin in the member language and leaves the thread open for an answer', async () => {
		table({u1: leaving()});
		expect(await askWhyTheyLeft('u1')).toBe(true);
		expect(openAdminConversation).toHaveBeenCalledWith('admin1', 'u1');
		expect(insert.mock.calls[0][0].body).toBe(
			createI18nInstance('de').t('cancel_question.body')
		);
		expect(unlock).toHaveBeenCalledWith({
			where: {conversation_id: 'conv1', user_id: 'u1', reply_locked: true},
			data: {reply_locked: false},
		});
		expect(deliverMessage).toHaveBeenCalledTimes(1);
	});

	it('asks once for life, also when two events arrive together', async () => {
		table({u1: leaving()});
		await Promise.all([askWhyTheyLeft('u1'), askWhyTheyLeft('u1')]);
		await askWhyTheyLeft('u1');
		expect(insert).toHaveBeenCalledTimes(1);
	});

	it('writes English to a member without a language', async () => {
		table({u1: leaving({settings: null})});
		await askWhyTheyLeft('u1');
		expect(insert.mock.calls[0][0].body).toContain("I'm İbrahim");
	});

	it.each([
		['moved to lifetime', {pro_expires_at: null}],
		['is Premium', {is_pro: false, is_premium: true}],
		['signed up in Turkey', {join_country: 'TR', settings: {locale: 'en'}}],
		['uses the app in Turkish', {join_country: 'NONE', settings: {locale: 'tr'}}],
	])('does not ask a member who %s', async (_, over) => {
		table({u1: leaving(over)});
		expect(await askWhyTheyLeft('u1')).toBe(false);
		expect(members.u1.cancel_asked_at).toBeNull();
	});

	it('stays silent when messaging is off or either side blocked the other', async () => {
		table({u1: leaving()});
		(getSiteConfig as jest.Mock).mockResolvedValueOnce({messaging_enabled: false, welcome_sender_id: null});
		await askWhyTheyLeft('u1');
		(isBlockedBetween as jest.Mock).mockResolvedValueOnce(true);
		await askWhyTheyLeft('u1');
		expect(insert).not.toHaveBeenCalled();
	});

	it('can be asked again when the message was never stored, not when only the delivery failed', async () => {
		table({u1: leaving(), u2: leaving()});
		insert.mockRejectedValueOnce(new Error('db'));
		expect(await askWhyTheyLeft('u1')).toBe(false);
		expect(members.u1.cancel_asked_at).toBeNull();

		(deliverMessage as jest.Mock).mockRejectedValueOnce(new Error('push'));
		await askWhyTheyLeft('u2');
		expect(members.u2.cancel_asked_at).toBeInstanceOf(Date);
	});
});

describe('askEveryoneWhoLeft', () => {
	it('counts only the members who got the message', async () => {
		table({u1: leaving(), u2: leaving({pro_expires_at: null}), u3: leaving({is_pro: false})});
		expect(await askEveryoneWhoLeft()).toBe(2);
	});
});
