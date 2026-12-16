import MembershipGrantedNotification from './membership_granted';
import {NotificationInput} from '../../@types/interfaces/server.interface';

/** "Your Pro gift is ready": a WCA competition gift landed on the account (services/wca_pro_gift.ts). */
export default class WcaProGiftNotification extends MembershipGrantedNotification {
	private competitionName: string;
	private until: Date;

	constructor(input: NotificationInput, competitionName: string, until: Date) {
		super(input, 'pro', until);
		this.competitionName = competitionName;
		this.until = until;
	}

	subject() {
		return this.t('gift_subject');
	}

	inAppMessage() {
		return this.t('gift_message', {competition: this.competitionName, date: this.formatDate(this.until)});
	}

	message() {
		return this.inAppMessage();
	}
}
