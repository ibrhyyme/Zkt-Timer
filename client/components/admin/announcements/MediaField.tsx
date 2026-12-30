import React, { useRef } from 'react';
import { UploadSimple } from 'phosphor-react';
import { useTranslation } from 'react-i18next';
import { CloseButton } from '../../common/icon_button/IconButton';
import { toastError } from '../../../util/toast';

interface Props {
	label: string;
	hint?: string;
	accept: string;
	maxMb: number;
	url: string;
	onUrlChange: (url: string) => void;
	file: File | null;
	onFileChange: (file: File | null) => void;
}

/** A picture or video of the announcement: a pasted address, or a file from the computer in its place. */
export default function MediaField(props: Props) {
	const { label, hint, accept, maxMb, url, onUrlChange, file, onFileChange } = props;
	const { t } = useTranslation();
	const inputRef = useRef<HTMLInputElement>(null);

	function handlePick(e: React.ChangeEvent<HTMLInputElement>) {
		const picked = e.target.files?.[0];
		// Emptied so that the same file can be picked again after it was taken out.
		e.target.value = '';
		if (!picked) return;
		if (!accept.split(',').includes(picked.type)) {
			toastError(t(accept.startsWith('video') ? 'create_announcement.invalid_video' : 'upload.invalid_file'));
		} else if (picked.size > maxMb * 1024 * 1024) {
			toastError(t('upload.file_too_large', { size: maxMb }));
		} else {
			onFileChange(picked);
		}
	}

	return (
		<div className="mb-3">
			<label className="block text-sm font-medium text-zinc-300 mb-1.5">{label}</label>
			<div className="flex items-center gap-2">
				{file ? (
					<>
						<span className="flex-1 min-w-0 truncate px-3 py-2 bg-zinc-900 border border-zinc-600 rounded text-white text-sm">
							{file.name}
						</span>
						<CloseButton label={t('create_announcement.remove_file')} onClick={() => onFileChange(null)} />
					</>
				) : (
					<>
						<input
							type="url"
							value={url}
							onChange={(e) => onUrlChange(e.target.value)}
							aria-label={label}
							className="flex-1 min-w-0 px-3 py-2 bg-zinc-900 border border-zinc-600 rounded text-white text-sm placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
							placeholder="https://..."
						/>
						<button
							type="button"
							onClick={() => inputRef.current?.click()}
							className="shrink-0 flex items-center gap-2 px-3 py-2 text-sm border border-zinc-600 rounded text-zinc-300 hover:bg-zinc-700 transition"
						>
							<UploadSimple size={16} weight="bold" />
							{t('create_announcement.choose_file')}
						</button>
					</>
				)}
				<input ref={inputRef} type="file" accept={accept} onChange={handlePick} className="hidden" />
			</div>
			{hint && <p className="text-xs text-zinc-400 mt-1">{hint}</p>}
		</div>
	);
}
