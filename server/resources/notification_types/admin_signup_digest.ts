import Notification from './notification';
import {NotificationInput} from '../../@types/interfaces/server.interface';
import {NotificationType} from '../../@types/enums';

/** How many members joined so far today, for the admins (cron_signup_digest.ts). */
export default class AdminSignupDigestNotification extends Notification {
	private body: string;

	constructor(input: NotificationInput, body: string) {
		super(input);
		this.body = body;
	}

	notificationType() {
		return NotificationType.ADMIN_SIGNUP_DIGEST;
	}

	subject() {
		return 'Yeni üyeler';
	}

	inAppMessage() {
		return this.body;
	}

	message() {
		return this.body;
	}

	icon() {
		return 'user';
	}

	link() {
		return `${process.env.BASE_URI}/admin/users`;
	}

	linkText() {
		return 'Kullanıcıları görüntüle';
	}

	categoryName() {
		return 'Admin';
	}

	customData(): object {
		return {};
	}
}
