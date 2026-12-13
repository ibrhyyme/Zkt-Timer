import React from 'react';
import './UserActions.scss';
import {gql} from '@apollo/client';
import {gqlMutate, gqlQuery} from '../../../api';
import {openModal} from '../../../../actions/general';
import {openDirectMessage} from '../../../../util/chat-bubbles';
import BanUser from '../ban_user/BanUser';
import SetProModal from '../set_pro/SetProModal';
import block from '../../../../styles/bem';
import Button from '../../../common/button/Button';
import {toastSuccess} from '../../../../util/toast';
import {useDispatch} from 'react-redux';
import {useHistory} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import SendPushModal from '../send_push/SendPushModal';
import fileDownload from 'js-file-download';
import {ManagedUser} from '../manage_user_query';

const b = block('manage-user-actions');

interface Props {
	user: ManagedUser;
	/** Refetch the page after a change. */
	onChanged: () => void;
}

/**
 * The actions an admin reaches for every day (write, give or take Pro, push) on the
 * first row; the rare ones (verify, competition manager, data export) on a quieter
 * second row. Ban and delete live apart, at the bottom of the page (UserDangerZone).
 */
export default function UserActions(props: Props) {
	const {user, onChanged} = props;
	const dispatch = useDispatch();
	const history = useHistory();
	const {t} = useTranslation('translation', {keyPrefix: 'admin_users.manage_user'});

	async function toggleVerifyUser() {
		const query = gql`
			mutation Mutate($userId: String, $verified: Boolean) {
				setVerifiedStatus(userId: $userId, verified: $verified) {
					id
					verified
				}
			}
		`;

		await gqlMutate(query, {
			userId: user.id,
			verified: !user.verified,
		});

		onChanged();
		toastSuccess(user.verified ? t('user_unverified') : t('user_verified'));
	}

	// Mod = competition manager only (access to the /organizer pages); no other
	// admin/moderation capability. Granting/revoking is admin-only on the server.
	async function toggleModStatus() {
		const query = gql`
			mutation Mutate($userId: String, $isMod: Boolean) {
				setModStatus(userId: $userId, isMod: $isMod) {
					id
					mod
				}
			}
		`;

		await gqlMutate(query, {
			userId: user.id,
			isMod: !user.mod,
		});

		onChanged();
		toastSuccess(user.mod ? t('mod_removed') : t('mod_granted'));
	}

	function toggleProStatus() {
		if (user.is_pro) {
			const query = gql`
				mutation Mutate($userId: String, $isPro: Boolean) {
					setProStatus(userId: $userId, isPro: $isPro) {
						id
						is_pro
						pro_expires_at
					}
				}
			`;
			gqlMutate(query, {userId: user.id, isPro: false}).then(() => {
				onChanged();
				toastSuccess(t('pro_removed', {username: user.username}));
			});
		} else {
			dispatch(openModal(<SetProModal user={user} type="pro" />, {onComplete: onChanged}));
		}
	}

	function togglePremiumStatus() {
		if (user.is_premium) {
			const query = gql`
				mutation Mutate($userId: String, $isPremium: Boolean) {
					setPremiumStatus(userId: $userId, isPremium: $isPremium) {
						id
						is_premium
						premium_expires_at
					}
				}
			`;
			gqlMutate(query, {userId: user.id, isPremium: false}).then(() => {
				onChanged();
				toastSuccess(t('premium_removed', {username: user.username}));
			});
		} else {
			dispatch(openModal(<SetProModal user={user} type="premium" />, {onComplete: onChanged}));
		}
	}

	async function exportUserData() {
		const query = gql`
			query Query($userId: String!) {
				adminExportUserData(userId: $userId)
			}
		`;

		const res = await gqlQuery<{adminExportUserData: string}>(query, {userId: user.id});
		fileDownload(res.data.adminExportUserData, `zkttimer_data_${user.username}.txt`);
		toastSuccess(t('user_data_exported'));
	}

	return (
		<div className={b()}>
			<div className={b('row')}>
				<Button text={t('send_message')} primary onClick={() => openDirectMessage(history, user)} />
				<Button
					text={user.is_pro ? t('remove_pro') : t('make_pro')}
					warning={user.is_pro}
					onClick={toggleProStatus}
				/>
				<Button
					text={user.is_premium ? t('remove_premium') : t('make_premium')}
					warning={user.is_premium}
					onClick={togglePremiumStatus}
				/>
				<Button
					text={t('send_push')}
					onClick={() =>
						dispatch(
							openModal(<SendPushModal userId={user.id} username={user.username} />, {
								title: t('send_push'),
								width: 400,
							})
						)
					}
				/>
			</div>
			<div className={b('row', {rare: true})}>
				<Button
					small
					text={user.verified ? t('unverify_user') : t('verify_user')}
					warning={user.verified}
					onClick={toggleVerifyUser}
				/>
				<Button
					small
					text={user.mod ? t('remove_mod') : t('make_mod')}
					warning={user.mod}
					onClick={toggleModStatus}
				/>
				<Button small text={t('export_user_data')} onClick={exportUserData} />
			</div>
		</div>
	);
}

interface DangerProps extends Props {
	/** The account is gone: leave the page. */
	onDeleted: () => void;
}

/** Ban and delete, apart from everything else and each behind its own confirmation. */
export function UserDangerZone(props: DangerProps) {
	const {user, onChanged, onDeleted} = props;
	const dispatch = useDispatch();
	const {t} = useTranslation('translation', {keyPrefix: 'admin_users.manage_user'});
	const banned = user.banned_forever || user.banned_until;

	async function unbanUser() {
		const query = gql`
			mutation Mutate($userId: String) {
				unbanUserAccount(userId: $userId) {
					id
				}
			}
		`;

		await gqlMutate(query, {
			userId: user.id,
		});

		onChanged();
		toastSuccess(t('user_unbanned'));
	}

	async function deleteUser() {
		const query = gql`
			mutation Mutate($userId: String!) {
				adminDeleteUserAccount(userId: $userId) {
					id
				}
			}
		`;

		await gqlMutate(query, {
			userId: user.id,
		});

		toastSuccess(t('user_deleted'));
		onDeleted();
	}

	function toggleBan() {
		if (banned) {
			unbanUser();
		} else {
			// The ban form (reason, length, delete published solves) is the confirmation.
			dispatch(openModal(<BanUser user={user} />, {onComplete: onChanged}));
		}
	}

	return (
		<section className={b('danger')}>
			<h3 className={b('danger-title')}>{t('group_danger')}</h3>
			<div className={b('row')}>
				<Button text={banned ? t('unban_user') : t('ban_user')} onClick={toggleBan} danger={!banned} />
				<Button
					text={t('delete_user')}
					danger
					confirmModalProps={{
						title: t('delete_user'),
						description: t('delete_confirm', {username: user.username}),
						triggerAction: deleteUser,
						buttonText: t('delete_user'),
					}}
				/>
			</div>
		</section>
	);
}
