/** PdfButton: the page's cases as a PDF (Pro), with one or all of their alternatives. */
import React, {useState} from 'react';
import {useDispatch} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {DownloadSimple} from 'phosphor-react';
import block from '../../../../styles/bem';
import {useMe} from '../../../../util/hooks/useMe';
import {isPro} from '../../../../lib/pro';
import {categoryInfoKey} from '../../../../util/trainer/catalog';
import {subsetLabel} from '../../../../util/trainer/subset_label';
import {anchorOf, useActionMenu} from '../../../common/action_menu/ActionMenu';
import {openProOnlyModal} from '../../../common/pro_only/openProOnlyModal';
import ProTag from '../../../common/pro_tag/ProTag';
import {fetchLibraryCategory, getCustomAlternatives} from '../../hooks/useAlgorithmData';
import type {CubeFace} from '../../types';

const b = block('trainer-cases');

interface Props {
	category: string;
	cases: {name: string; algorithm: string; subset?: string}[];
	topFace: CubeFace;
	frontFace: CubeFace;
	disabled: boolean;
}

export default function PdfButton({category, cases, topFace, frontFace, disabled}: Props) {
	const {t} = useTranslation();
	const reduxDispatch = useDispatch();
	const me = useMe();
	const menu = useActionMenu();
	const [loading, setLoading] = useState(false);
	const pro = isPro(me);

	// maxAlts: how many alternatives each card prints under its main algorithm; null prints them all.
	// Large cases carry a hundred or more, which made the full PDF unreadable.
	const exportPdf = async (maxAlts: number | null) => {
		setLoading(true);
		try {
			const library = await fetchLibraryCategory(category);
			const algorithms = cases.map(({name, algorithm, subset = ''}) => {
				const entry = library.find((group) => group.subset === subset)?.algorithms.find((item) => item.name === name);
				const all = [...(entry?.alternatives || []), ...getCustomAlternatives(category, subset, name)];
				return {
					name,
					algorithm,
					// The badge shows the group as the screen does: translated, none for the hidden Default.
					subset: subsetLabel(t, subset),
					alternatives:
						maxAlts === null ? all : all.filter((alt) => alt.trim() !== algorithm.trim()).slice(0, maxAlts),
				};
			});
			const {generateTrainerPdf} = await import('../../../../util/trainer/pdf_export');
			await generateTrainerPdf({
				category,
				categoryDescription: t(`trainer.cat_info.${categoryInfoKey(category)}.desc`, {defaultValue: ''}) || undefined,
				algorithms,
				topFace,
				frontFace,
				notationLabel: t('trainer.notation_label'),
			});
		} finally {
			setLoading(false);
		}
	};

	const open = (e: React.MouseEvent<HTMLButtonElement>) => {
		if (!pro) {
			openProOnlyModal(reduxDispatch, t, 'trainer_pdf');
			return;
		}
		menu.open({
			title: t('trainer.export_pdf'),
			items: [
				{id: 'pdf-short', label: t('trainer.pdf_alts_one'), onSelect: () => exportPdf(1)},
				{id: 'pdf-all', label: t('trainer.pdf_alts_all'), onSelect: () => exportPdf(null)},
			],
			...anchorOf(e.currentTarget),
		});
	};

	return (
		<>
			{menu.element}
			<button
				type="button"
				className={b('pdf')}
				title={t('trainer.export_pdf')}
				aria-label={t('trainer.export_pdf')}
				disabled={disabled || loading}
				onClick={open}
			>
				<DownloadSimple size={16} weight="bold" aria-hidden="true" />
				{loading ? '...' : 'PDF'}
				{pro ? null : <ProTag />}
			</button>
		</>
	);
}
