// The link notice is how an owner learns that someone else added Google/Apple to their
// account. It must reach them in their language, escape their name and never break the link.

import fs from 'fs';
import path from 'path';
import mjml2html from 'mjml';

const setting = {findUnique: jest.fn()};
jest.mock('../../database', () => ({getPrisma: () => ({setting})}));

const sendEmailWithTemplate = jest.fn();
jest.mock('../ses', () => ({sendEmailWithTemplate: (...a: any[]) => sendEmailWithTemplate(...a)}));

const logger = {error: jest.fn(), warn: jest.fn(), info: jest.fn()};
jest.mock('../logger', () => ({logger}));

import {sendSocialLinkedEmail} from '../social_link_mail';

const user = {id: 'user-1', email: 'ada@example.com', first_name: '<b>Ada</b>'} as any;

beforeEach(() => {
	jest.clearAllMocks();
	setting.findUnique.mockResolvedValue({locale: 'tr'});
	sendEmailWithTemplate.mockResolvedValue({});
});

describe('sendSocialLinkedEmail', () => {
	it('sends the social_linked template in the user\'s language with the name escaped', async () => {
		await sendSocialLinkedEmail(user, 'google');

		const [to, subject, template, vars] = sendEmailWithTemplate.mock.calls[0];
		expect(to).toBe(user);
		expect(template).toBe('social_linked');
		expect(subject).toBe('ZKT Timer hesabına Google ile giriş eklendi');
		expect(vars.intro).toContain('&lt;b&gt;Ada&lt;/b&gt;');
		expect(vars.intro).not.toContain('<b>Ada</b>');
		expect(vars.support_link).toBe('https://zktimer.app/account/support');
	});

	it('names Apple and falls back to English for an unknown locale', async () => {
		setting.findUnique.mockResolvedValue({locale: 'de'});

		await sendSocialLinkedEmail(user, 'apple');

		expect(sendEmailWithTemplate.mock.calls[0][1]).toBe('Apple sign-in added to your ZKT Timer account');
	});

	it('never throws when the send fails', async () => {
		sendEmailWithTemplate.mockRejectedValue(new Error('Resend: 403'));

		await expect(sendSocialLinkedEmail(user, 'google')).resolves.toBeUndefined();
		expect(logger.error).toHaveBeenCalledWith(
			'[SocialLinkMail] send failed',
			expect.objectContaining({userId: 'user-1', provider: 'google'})
		);
	});

	it('does nothing for an account without an email', async () => {
		await sendSocialLinkedEmail({id: 'u2', email: null} as any, 'google');
		expect(sendEmailWithTemplate).not.toHaveBeenCalled();
	});

	it('ships a template that compiles cleanly', () => {
		const source = fs.readFileSync(path.join(__dirname, '../../resources/mjml_templates/social_linked.mjml'), 'utf8');
		const {errors, html} = mjml2html(source, {fonts: {}, validationLevel: 'strict'} as any);
		expect(errors).toEqual([]);
		expect(html).toContain('{{support_link}}');
	});
});
