import React, {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {gql} from '@apollo/client';
import {gqlMutate} from '../../api';
import {toastError} from '../../../util/toast';
import Input from '../../common/inputs/input/Input';
import TextArea from '../../common/inputs/textarea/TextArea';
import Button, {CommonType} from '../../common/button/Button';
import block from '../../../styles/bem';

const b = block('admin-user-list');

const SEND_BULK_EMAIL = gql`
	mutation SendBulkEmail($input: SendBulkEmailInput!) {
		sendBulkEmail(input: $input) {
			successCount
			failCount
		}
	}
`;

interface User {
	id: string;
	username: string;
	email: string;
}

interface Props {
	/** Every member the list's search and filters match, not only the page on screen. */
	users: User[];
	/** Given by the modal frame (openModal). */
	onClose?: () => void;
}

export default function SendFilteredEmailModal({users, onClose}: Props) {
	const {t} = useTranslation();
	const [subject, setSubject] = useState('');
	const [content, setContent] = useState('');
	const [sending, setSending] = useState(false);
	const [sent, setSent] = useState(false);

	async function handleSend() {
		if (!subject.trim() || !content.trim() || sending) return;

		setSending(true);
		try {
			await gqlMutate(SEND_BULK_EMAIL, {
				input: {
					userIds: users.map((u) => u.id),
					sendToAll: false,
					subject: subject.trim(),
					content: content.trim(),
				},
			});
			setSent(true);
		} catch (e) {
			toastError(e);
			setSending(false);
		}
	}

	if (sent) {
		return <p className={b('state')}>{t('admin_users.email_sent')}</p>;
	}

	return (
		<div>
			<Input legend={t('admin_users.email_subject')} value={subject} onChange={(e) => setSubject(e.target.value)} />
			<TextArea legend={t('admin_users.email_content')} value={content} onChange={(e) => setContent(e.target.value)} />
			<div className={b('modal-actions')}>
				<Button text={t('create_announcement.cancel')} onClick={() => onClose?.()} />
				<Button
					theme={CommonType.PRIMARY}
					disabled={!subject.trim() || !content.trim() || sending || users.length === 0}
					text={sending ? t('admin_users.email_sending') : t('admin_users.send_email_filtered')}
					onClick={handleSend}
				/>
			</div>
		</div>
	);
}
