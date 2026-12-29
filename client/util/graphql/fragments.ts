import { gql } from '@apollo/client';

// What every sync read brings to this device (delta sync, reconciliation, Basic restore).
// Each scalar here must also be in the server's select, SYNC_SOLVE_SCALARS in
// server/util/solve/sync_select.ts, or it arrives as null; sync_solve_select.test.ts checks it.
// step_summary is the exception: worked out from the step rows the select loads.
export const MICRO_SOLVE_FRAGMENT = gql`
	fragment MicroSolveFragment on Solve {
		id
		time
		raw_time
		cube_type
		scramble_subset
		session_id
		trainer_name
		bulk
		from_timer
		training_session_id
		dnf
		plus_two
		scramble
		is_smart_cube
		is_virtual_cube
		smart_device_id
		cube_id
		created_at
		started_at
		ended_at
		phase_splits
		notes
		# The step breakdown as one short string, not the rows (~190 bytes against ~2 KB a
		# smart solve): the rows of a large history passed the iPhone web view's memory limit.
		# Readers go through solveStepRows (client/db/solves/stats/step_rows.ts); the card
		# fetches a solve's full rows and moves from the server when it is opened.
		step_summary
	}
`;

export const MINI_SOLVE_FRAGMENT = gql`
	fragment MiniSolveFragment on Solve {
		id
		time
		raw_time
		cube_type
		scramble_subset
		session_id
		trainer_name
		bulk
		scramble
		from_timer
		training_session_id
		dnf
		plus_two
		is_smart_cube
		is_virtual_cube
		cube_id
		created_at
		started_at
		ended_at
	}
`;

export const STATS_FRAGMENT = gql`
	fragment StatsFragment on Stats {
		profile_views
		solve_views
	}
`;

export const STATS_MODULE_BLOCK_FRAGMENT = gql`
	fragment StatsModuleBlockFragment on StatsModuleBlock {
		statType
		sortBy
		session
		colorName
		averageCount
	}
`;


export const SESSION_FRAGMENT = gql`
	fragment SessionFragment on Session {
		id
		name
		created_at
		order
	}
`;

export const SOLVE_FRAGMENT = gql`
	fragment SolveFragment on Solve {
		id
		time
		raw_time
		cube_type
		scramble_subset
		user_id
		scramble
		session_id
		started_at
		ended_at
		dnf
		plus_two
		notes
		created_at
		is_smart_cube
		is_virtual_cube
		smart_turn_count
		share_code
		smart_turns
		smart_rotations
		smart_pick_up_time
		smart_put_down_time
		inspection_time
		phase_splits
		cube_id
		solve_method_steps {
			id
			turn_count
			turns
			total_time
			tps
			recognition_time
			oll_case_key
			pll_case_key
			case_key
			case_set
			skipped
			parent_name
			method_name
			step_index
			step_name
			created_at
		}
	}
`;

export const CUSTOM_CUBE_TYPE_FRAGMENT = gql`
	fragment CustomCubeTypeFragment on CustomCubeType {
		id
		user_id
		name
		created_at
		scramble
		private
	}
`;

export const SETTING_FRAGMENT = gql`
	${CUSTOM_CUBE_TYPE_FRAGMENT}

	fragment SettingsFragment on Setting {
		id
		user_id
		focus_mode
		freeze_time
		inspection
		manual_entry
		inspection_delay
		session_id
		inverse_time_list
		hide_time_when_solving
		nav_collapsed
		timer_decimal_points
		pb_confetti
		play_inspection_sound
		zero_out_time_after_solve
		confirm_delete_solve
		use_space_with_smart_cube
		use_2d_scramble_visual
		require_period_in_manual_time_entry
		cube_type
		scramble_subset
		scramble_top_color
		desktop_prefs
		mobile_prefs
		trainer_options
		custom_cube_types {
			...CustomCubeTypeFragment
		}
	}
`;

export const IMAGE_FRAGMENT = gql`
	fragment ImageFragment on Image {
		id
		user_id
		storage_path
	}
`;

// Keep the field set in step with client/graphql/fragments.graphql. `is_premium` was
// missing here, so the signed-in user's `me` (getMe) never carried it, and since a Premium
// grant clears is_pro, every client Pro gate (isPro) locked Premium members out.
export const PUBLIC_USER_FRAGMENT = gql`
	${IMAGE_FRAGMENT}

	fragment PublicUserFragment on IPublicUserAccount {
		id
		username
		verified
		created_at
		banned_forever
		is_pro
		is_premium
		banned_until
		admin
		mod
		integrations {
			id
			service_name
			wca_id
		}
		profile {
			pfp_image {
				...ImageFragment
			}
		}
	}
`;

export const SOLVE_WITH_USER_FRAGMENT = gql`
	${SOLVE_FRAGMENT}
	${PUBLIC_USER_FRAGMENT}

	fragment SolveWithUserFragment on Solve {
		...SolveFragment
		# Single solve views only: Solve.cube is resolved per solve (Cube.resolver.ts), so list
		# fragments leave it out. A user's own solves name their cube from the local cube list.
		cube {
			id
			name
			brand
			puzzle
			is_smart
		}
		user {
			...PublicUserFragment
		}
	}
`;

export const NOTIFICATION_PREFERENCE_FRAGMENT = gql`
	fragment NotificationPreferenceFragment on NotificationPreference {
		marketing_emails
		support_ticket_reply
		zkt_competition_announced
		competition_groups_published
		competition_schedule_changed
		competition_results_official
		battle_challenge
		zkt_judge_group_progress
		zkt_judge_request
	}
`;

export const NOTIFICATION_FRAGMENT = gql`
	${PUBLIC_USER_FRAGMENT}

	fragment NotificationFragment on Notification {
		id
		user_id
		notification_type
		notification_category_name
		triggering_user_id
		in_app_message
		read_at
		message
		icon
		link
		link_text
		subject
		created_at
		triggering_user {
			...PublicUserFragment
		}
	}
`;

export const TOP_SOLVE_FRAGMENT = gql`
	${SOLVE_FRAGMENT}
	${PUBLIC_USER_FRAGMENT}

	fragment TopSolveFragment on TopSolve {
		id
		time
		cube_type
		scramble_subset
		created_at
		solve {
			...SolveFragment
		}
		user {
			...PublicUserFragment
		}
	}
`;

export const TOP_AVERAGE_FRAGMENT = gql`
	${SOLVE_FRAGMENT}
	${PUBLIC_USER_FRAGMENT}

	fragment TopAverageFragment on TopAverage {
		id
		time
		cube_type
		scramble_subset
		created_at
		solve_1 {
			...SolveFragment
		}
		solve_2 {
			...SolveFragment
		}
		solve_3 {
			...SolveFragment
		}
		solve_4 {
			...SolveFragment
		}
		solve_5 {
			...SolveFragment
		}
		user {
			...PublicUserFragment
		}
	}
`;

export const PROFILE_FRAGMENT = gql`
	${PUBLIC_USER_FRAGMENT}
	${TOP_SOLVE_FRAGMENT}
	${TOP_AVERAGE_FRAGMENT}
	${IMAGE_FRAGMENT}

	fragment ProfileFragment on Profile {
		id
		bio
		three_method
		three_goal
		main_three_cube
		favorite_event
		youtube_link
		twitter_link
		user_id
		reddit_link
		twitch_link
		user {
			...PublicUserFragment
		}
		top_solves {
			...TopSolveFragment
		}
		top_averages {
			...TopAverageFragment
		}
		# Only what the server gives a visitor (FAVORITE_SOLVE_SELECT in server/models/saved_solve.ts).
		favorite_solves {
			id
			time
			raw_time
			cube_type
			scramble_subset
			scramble
			dnf
			plus_two
			started_at
			is_smart_cube
			is_virtual_cube
		}
		header_image {
			...ImageFragment
		}
		pfp_image {
			...ImageFragment
		}
	}
`;

export const REPORT_FRAGMENT = gql`
	${PUBLIC_USER_FRAGMENT}

	fragment ReportFragment on Report {
		id
		reported_user_id
		created_by_id
		reason
		resolved_at
		created_at
		created_by {
			...PublicUserFragment
		}
		reported_user {
			...PublicUserFragment
		}
		alg_set_id
		alg_set {
			id
			code
			name
			visibility
			hidden
			hidden_reason
		}
	}
`;

export const INTEGRATION_FRAGMENT = gql`
	fragment IntegrationFragment on Integration {
		id
		auth_expires_at
		service_name
		created_at
	}
`;

export const TIMER_BACKGROUND_FRAGMENT = gql`
	fragment TimerBackgroundFragment on TimerBackground {
		created_at
		hex
		storage_path
		media_type
		mobile_storage_path
		mobile_media_type
		mobile_same_as_desktop
		id
		url
	}
`;

export const USER_FOR_ME_FRAGMENT = gql`
	${PUBLIC_USER_FRAGMENT}
	${TIMER_BACKGROUND_FRAGMENT}

	fragment UserForMeFragment on UserAccount {
		email
		first_name
		last_name
		pending_email
		email_verified
		has_password
		join_country
		acquisition_source
		timer_background {
			...TimerBackgroundFragment
		}

		...PublicUserFragment
	}
`;

export const USER_ACCOUNT_SOLVES_SUMMARY_FRAGMENT = gql`
	fragment UserAccountSolvesSummaryFragment on UserAccountSolvesSummary {
		count
		average
		min_time
		max_time
		sum
		cube_type
		scramble_subset
	}
`;

export const USER_ACCOUNT_SUMMARY_FRAGMENT = gql`
	${USER_ACCOUNT_SOLVES_SUMMARY_FRAGMENT}

	fragment UserAccountSummaryFragment on UserAccountSummary {
		solves
		reports_for
		reports_created
		profile_views
		bans
		timer_solves {
			...UserAccountSolvesSummaryFragment
		}
	}
`;

export const USER_FOR_ADMIN_FRAGMENT = gql`
	${NOTIFICATION_PREFERENCE_FRAGMENT}
	${PUBLIC_USER_FRAGMENT}
	${REPORT_FRAGMENT}
	${SETTING_FRAGMENT}
	${USER_ACCOUNT_SUMMARY_FRAGMENT}

	fragment UserForAdminFragment on UserAccountForAdmin {
		...PublicUserFragment

		email
		join_country
		join_ip
		reports_for {
			...ReportFragment
		}
		settings {
			...SettingsFragment
		}
		notification_preferences {
			...NotificationPreferenceFragment
		}
		summary {
			...UserAccountSummaryFragment
		}
	}
`;

export const REPORT_SUMMARY_FRAGMENT = gql`
	${PUBLIC_USER_FRAGMENT}
	${REPORT_FRAGMENT}

	fragment ReportSummaryFragment on ReportSummary {
		last_report
		first_report
		count
		user {
			...PublicUserFragment
		}
		reports {
			...ReportFragment
		}
	}
`;
