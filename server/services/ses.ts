import { Resend } from 'resend';
import path from 'path'
import fs from 'fs';
import Handlebars from 'handlebars';
import mjml2html from 'mjml';
import { createEmailLog } from '../models/email_log';
import { UserAccount } from '../schemas/UserAccount.schema';
import { logger } from './logger';

// Resend client initialization
const resend = new Resend(process.env.RESEND_API_KEY);

type MjmlTemplate = {
	[key: string]: string
}
const mjmlTemplates: MjmlTemplate = {};

type EmailTemplateVars = {
	[key: string]: any
}

export function initMjmlTemplates(): void {
	const directoryPath = path.join(__dirname, '/../resources/mjml_templates');

	fs.readdirSync(directoryPath).forEach((file: string) => {
		const body = fs.readFileSync(directoryPath + '/' + file);
		const fileName = file.replace('.mjml', '');

		// Pass an empty `fonts` map to disable MJML's default font registry.
		// Otherwise MJML auto-injects a <link> to fonts.googleapis.com whenever a
		// registered font (e.g. Roboto) appears in any font-family stack, which
		// deliverability checks flag as an off-domain asset. Email clients fall
		// back to the system fonts in the stack anyway, so visuals are unchanged.
		mjmlTemplates[fileName] = mjml2html(String(body), { fonts: {} }).html;
	});
}

export async function sendEmailWithTemplate(user: UserAccount, subject: string, template: string, vars: EmailTemplateVars): Promise<any> {
	let variables = vars || {};
	const source = mjmlTemplates[template];

	variables = {
		user,
		...variables
	}

	const templateBody = Handlebars.compile(source);
	const body = templateBody(variables);

	await createEmailLog(user, subject, template);

	return sendEmail(user.email, subject, body);
}

export async function sendBulkEmailDirect(
	users: UserAccount[],
	subject: string,
	content: string
): Promise<{ successCount: number; failCount: number }> {
	let successCount = 0;
	let failCount = 0;

	for (const user of users) {
		try {
			await sendEmailWithTemplate(user, subject, 'notification', {
				message: content,
				link: 'https://zktimer.app',
				linkText: "ZKT Timer'a Git"
			});
			successCount++;
		} catch (error) {
			console.error(`Error sending email to ${user.email}:`, error);
			failCount++;
		}
	}

	return { successCount, failCount };
}

async function sendEmail(email: string, subject: string, body: string) {
	let content = body;
	if (Array.isArray(body)) {
		content = body.join('<br/>');
	}

	// The Resend SDK does not throw on API errors (unverified domain, quota): it
	// returns them in `error`. Unchecked, every mail failed silently for two days.
	const {data, error} = await resend.emails.send({
		from: 'ZKT Timer <hello@zktimer.app>',
		to: [email],
		subject: subject,
		html: content,
	});

	if (error) {
		logger.error('Resend send failed', {error: {name: error.name, message: error.message}, subject});
		throw new Error(`Resend: ${error.name}: ${error.message}`);
	}

	return data;
}
