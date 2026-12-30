import React from 'react';
import {AnnouncementAuthor as Author, PublicUserAccount} from '../../@types/generated/graphql';
import {getStorageURL} from '../../util/storage';
import AvatarImage from '../common/avatar/avatar_image/AvatarImage';
import block from '../../styles/bem';
import './AnnouncementAuthor.scss';

const b = block('announcement-author');

interface Props {
	/** Announcements from before authors were kept have none; nothing is drawn then. */
	author?: Author | null;
	/** Makes it a link to the profile. Without it (a list row, the admin form) it is a smaller plain line. */
	openPath?: (path: string) => void;
}

/** Who wrote the announcement: profile picture and username. */
export default function AnnouncementAuthor({author, openPath}: Props) {
	if (!author) return null;

	const {username, avatarPath} = author;
	const path = `/user/${username}`;
	const inner = (
		<>
			<span className={b('picture')} aria-hidden>
				{/* The key: a picture that failed must not hide the next author's. */}
				<AvatarImage
					key={avatarPath}
					small={!!openPath}
					tiny={!openPath}
					image={getStorageURL(avatarPath)}
					user={{username} as PublicUserAccount}
				/>
			</span>
			<span className={b('name')}>{username}</span>
		</>
	);

	if (!openPath) return <span className={b()}>{inner}</span>;

	return (
		<a
			className={b({link: true})}
			href={path}
			onClick={(e) => {
				e.preventDefault();
				openPath(path);
			}}
		>
			{inner}
		</a>
	);
}
