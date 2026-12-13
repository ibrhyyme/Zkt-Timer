import { Arg, Authorized, Ctx, Mutation, Resolver } from 'type-graphql';
import { GraphQLContext } from '../@types/interfaces/server.interface';
import { Role } from '../middlewares/auth';
import { getPrisma } from '../database';
import { SendBulkEmailInput, BulkEmailResult } from '../schemas/BulkEmail.schema';
import { sendBulkEmailDirect } from '../services/ses';
import { checkRateLimit } from '../services/rate_limit';
import { extractIp } from '../util/request';
import { logger } from '../services/logger';
import {recordAdminAction} from '../services/admin_audit';

// Bulk email reaches every user, so it is heavily throttled even for admins:
// guards against accidental double-submit and a compromised admin account flooding the list.
const MAX_SUBJECT_LENGTH = 200;
const MAX_CONTENT_LENGTH = 50000;

@Resolver()
export class BulkEmailResolver {
	@Authorized([Role.ADMIN])
	@Mutation(() => BulkEmailResult)
	async sendBulkEmail(
		@Ctx() context: GraphQLContext,
		@Arg('input') input: SendBulkEmailInput
	): Promise<BulkEmailResult> {
		const { userIds, sendToAll, subject, content } = input;

		// Rate limit: 3 sends / 5 min per admin, plus a per-IP ceiling.
		const adminId = context.user.id;
		const userLimit = await checkRateLimit(`bulk_email:user:${adminId}`, 3, 300);
		if (!userLimit.allowed) {
			logger.warn('Bulk email rate limit (user)', { adminId, count: userLimit.count });
			throw new Error('Cok fazla toplu e-posta gonderimi. Lutfen birkac dakika bekleyin.');
		}
		const ip = extractIp(context.req);
		if (ip) {
			const ipLimit = await checkRateLimit(`bulk_email:ip:${ip}`, 5, 300);
			if (!ipLimit.allowed) {
				logger.warn('Bulk email rate limit (ip)', { ip, count: ipLimit.count });
				throw new Error('Cok fazla toplu e-posta gonderimi. Lutfen birkac dakika bekleyin.');
			}
		}

		if (!subject || !content) {
			throw new Error('Subject and content are required');
		}

		if (subject.length > MAX_SUBJECT_LENGTH) {
			throw new Error(`Subject must be at most ${MAX_SUBJECT_LENGTH} characters`);
		}

		if (content.length > MAX_CONTENT_LENGTH) {
			throw new Error(`Content must be at most ${MAX_CONTENT_LENGTH} characters`);
		}

		if (!sendToAll && (!userIds || userIds.length === 0)) {
			throw new Error('At least one recipient is required');
		}

		const recipientFilter = sendToAll
			? { banned_forever: false }
			: { id: { in: userIds }, banned_forever: false };

		// Marketing consent is binding: users who unchecked "marketing emails" in
		// account settings, or unsubscribed via the email footer link, are skipped.
		// Accounts with no preference row yet count as opted in, matching the
		// `marketing_emails` schema default.
		const candidateCount = await getPrisma().userAccount.count({ where: recipientFilter });

		const users = await getPrisma().userAccount.findMany({
			where: {
				...recipientFilter,
				OR: [
					{ notification_preferences: { is: null } },
					{ notification_preferences: { marketing_emails: true } },
				],
			},
		});

		const skippedCount = candidateCount - users.length;

		if (users.length === 0) {
			return { successCount: 0, failCount: 0, skippedCount };
		}

		const { successCount, failCount } = await sendBulkEmailDirect(
			users as any[],
			subject,
			content
		);
		await recordAdminAction({
			actorId: adminId,
			action: 'bulk_email',
			targetLabel: subject,
			details: { subject, send_to_all: sendToAll, recipients: users.length, success: successCount, failed: failCount, skipped: skippedCount },
		});

		return { successCount, failCount, skippedCount };
	}
}
