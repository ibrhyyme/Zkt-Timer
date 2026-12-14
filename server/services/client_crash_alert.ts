import {getPrisma} from '../database';
import {checkRateLimit} from './rate_limit';
import {sendEmailWithTemplate} from './ses';
import {logger} from './logger';

// The owner's admin account; the address is already public as the privacy contact.
const OWNER_EMAIL = 'ibrhyyme@icloud.com';

// Resend's free plan is 100 mails a day for everything (verification codes included).
// A burst of new groups, say after a bad deploy, must not eat that: past this many a
// day the groups are only on the admin page.
const MAX_ALERTS_PER_DAY = 5;

export interface NewCrashGroup {
	id: string;
	message: string;
	fatal: boolean;
	topFrame: string | null;
	browser: string;
	os: string;
	platform: string;
	path: string | null;
}

/** Mails the owner when an error group is seen for the first time. Production only. */
export async function sendNewCrashAlert(group: NewCrashGroup): Promise<void> {
	if (process.env.NODE_ENV !== 'production') {
		logger.info('[ClientCrash] new group (mail skipped outside production)', {id: group.id, message: group.message});
		return;
	}

	const limit = await checkRateLimit('client_crash:alert_mail', MAX_ALERTS_PER_DAY, 24 * 60 * 60);
	if (!limit.allowed) return;

	const owner = await getPrisma().userAccount.findFirst({where: {email: OWNER_EMAIL, admin: true}});
	if (!owner) return;

	const title = group.fatal ? 'Yeni çöküş: sayfa kapandı' : 'Yeni istemci hatası';
	const details = [
		group.topFrame ? `Yer: ${group.topFrame}` : null,
		`Ortam: ${group.platform}, ${group.browser}, ${group.os}`,
		group.path ? `Sayfa: ${group.path}` : null,
	]
		.filter(Boolean)
		.join(' · ');

	await sendEmailWithTemplate(owner as any, `${title}: ${group.message.slice(0, 80)}`, 'client_crash_alert', {
		title,
		message: group.message.slice(0, 500),
		details,
		link: `https://zktimer.app/admin/crashes/${group.id}`,
		link_label: 'Hatayı aç',
	});
}
