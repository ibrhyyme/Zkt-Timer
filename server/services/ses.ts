import { Resend } from 'resend';
import path from 'path'
import fs from 'fs';
import Handlebars from 'handlebars';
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

// The HTML is compiled from resources/mjml_templates by scripts/build-email-templates.js and
// committed, so the server does not carry the MJML compiler.
export function initMjmlTemplates(): void {
	const directoryPath = path.join(__dirname, '/../resources/email_templates');

	fs.readdirSync(directoryPath).forEach((file: string) => {
		if (!file.endsWith('.html')) return;
		mjmlTemplates[file.replace('.html', '')] = fs.readFileSync(directoryPath + '/' + file, 'utf8');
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
