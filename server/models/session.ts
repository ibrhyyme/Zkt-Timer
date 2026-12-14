import uniqid from 'uniqid';
import {getPrisma} from '../database';
import {UserAccount} from '../schemas/UserAccount.schema';
import {createI18nInstance} from '../i18n_server';
import {FALLBACK_LANGUAGE, matchSupportedLanguage} from '../../shared/i18n_language';

// The client's 'sessions.new_session' text, so a new account's first session carries the
// same name the app would give it.
export function getDefaultSessionName(locale?: string | null): string {
	return createI18nInstance(matchSupportedLanguage(locale) || FALLBACK_LANGUAGE).t('sessions.new_session') as string;
}

export function createDefaultSession(user: UserAccount, locale?: string | null) {
	return getPrisma().session.create({
		data: {
			id: uniqid('se-'),
			name: getDefaultSessionName(locale),
			order: 0,
			user_id: user.id,
		},
	});
}

export function countSessionsForUser(userId: string) {
	return getPrisma().session.count({
		where: {user_id: userId},
	});
}
