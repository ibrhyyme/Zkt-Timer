import {gql} from '@apollo/client';
import {UserAccountForAdmin} from '../../../../server/schemas/UserAccount.schema';
import {AdminUserDetail} from '../../../../server/schemas/AdminUserDetail.schema';

export type ManagedUser = UserAccountForAdmin;
export type ManagedUserDetail = AdminUserDetail;

export const GET_USER_FOR_ADMIN = gql`
	query getUserAccountForAdmin($userId: String) {
		getUserAccountForAdmin(userId: $userId) {
			id
			username
			email
			email_verified
			first_name
			last_name
			verified
			created_at
			last_seen_at
			last_solve_at
			banned_forever
			is_pro
			pro_expires_at
			is_premium
			premium_expires_at
			banned_until
			admin
			mod
			offline_hash
			join_country
			join_ip
			iap_platform
			iap_product_id
			iap_latest_event_at
			iap_cancellation_at
			iap_billing_issue_at
			iap_paused_until
			revenuecat_user_id
			pro_gift_offered_at
			last_platform
			platforms_seen
			social_identities {
				provider
				created_at
			}
			integrations {
				id
				service_name
				wca_id
				wca_user_id
				wca_name
				wca_avatar_url
				zkt_id
				zkt_member_no
				zkt_name
				zkt_avatar_url
				created_at
			}
			profile {
				id
				bio
				three_method
				three_goal
				main_three_cube
				favorite_event
				youtube_link
				twitter_link
				reddit_link
				twitch_link
				pfp_image {
					id
					user_id
					storage_path
				}
				header_image {
					id
					user_id
					storage_path
				}
			}
			reports_for {
				id
				reason
				created_at
				resolved_at
				created_by {
					id
					username
				}
			}
			bans {
				id
				reason
				created_at
				banned_until
				forever
				active
				created_by {
					id
					username
				}
			}
			summary {
				solves
				reports_for
				reports_created
				profile_views
				bans
				timer_solves {
					count
					average
					min_time
					max_time
					sum
					cube_type
					scramble_subset
				}
			}
			notification_preferences {
				marketing_emails
			}
		}
	}
`;

export const GET_USER_DETAIL_FOR_ADMIN = gql`
	query adminUserDetail($userId: String!) {
		adminUserDetail(userId: $userId) {
			membership {
				tier
				source
				status
				expires_at
				last_event_at
				promo_code
			}
			promo_redemptions {
				code
				membership_type
				duration_minutes
				redeemed_at
			}
			push_devices {
				platform
				token_count
				updated_at
			}
		}
	}
`;
