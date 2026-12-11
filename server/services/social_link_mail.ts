import {getPrisma} from '../database';
import {UserAccount} from '../schemas/UserAccount.schema';
import {SocialProvider} from '../../shared/social_auth';
import {buildSocialLinkedEmailData} from '../util/email_translations';
import {sendEmailWithTemplate} from './ses';
import {logger} from './logger';

const PROVIDER_LABELS: Record<SocialProvider, string> = {
	google: 'Google',
	apple: 'Apple',
};

const SUPPORT_LINK = 'https://zktimer.app/account/support';

/**
 * Tells the owner that Google or Apple can now sign into their account, whether the link
 * happened automatically at sign-in (same verified email) or from Linked Accounts.
 * If someone else linked it, this mail is how the owner finds out.
 *
 * Never throws: the link has already happened, a mail failure must not undo or block it.
 */
export async function sendSocialLinkedEmail(user: UserAccount, provider: SocialProvider): Promise<void> {
	try {
		if (!user?.email) return;

		const setting = await getPrisma().setting.findUnique({
			where: {user_id: user.id},
			select: {locale: true},
		});

		const data = buildSocialLinkedEmailData(user, PROVIDER_LABELS[provider], SUPPORT_LINK, setting?.locale);
		await sendEmailWithTemplate(user, data.subject, 'social_linked', data);
	} catch (err: any) {
		logger.error('[SocialLinkMail] send failed', {userId: user?.id, provider, error: err?.message});
	}
}
