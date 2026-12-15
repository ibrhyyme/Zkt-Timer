import React from 'react';
import { useTranslation } from 'react-i18next';
import { PencilSimple } from 'phosphor-react';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import ChoiceGroup from '../../common/choice_group/ChoiceGroup';
import { canShareImage, shareImage } from '../../../util/save-file';
import { PB_CARD_MAX_TEMPLATES } from '../../../lib/pb_share/card_style';
import { DEFAULT_TEMPLATE, useCardTemplates } from './useCardTemplates';

const b = block('pb-share');

type Templates = ReturnType<typeof useCardTemplates>;

/** The main view's template choice and the Customize button. */
export function CardTemplatePicker({ templates }: { templates: Templates }) {
	const { t } = useTranslation();
	return (
		<>
			<div className={b('group')}>
				<div className={b('label')}>{t('pb_share.template')}</div>
				<ChoiceGroup<string>
					label={t('pb_share.template')}
					value={templates.saved.selected || DEFAULT_TEMPLATE}
					onChange={templates.pickTemplate}
					options={[
						{ value: DEFAULT_TEMPLATE, label: t('pb_share.template_default') },
						...templates.saved.templates.map((tpl) => ({ value: tpl.id, label: tpl.name })),
					]}
				/>
			</div>

			<div>
				<Button gray iconFirst icon={<PencilSimple weight="bold" />} text={t('pb_share.customize')} onClick={templates.openEditor} />
			</div>
		</>
	);
}

/** Share (or Download on a computer) in the main view; delete, cancel and save in the editor. */
export function CardSheetFooter({ templates, busy, onShare }: { templates: Templates; busy: boolean; onShare: () => void }) {
	const { t } = useTranslation();
	const { draft, templatesFull } = templates;
	return (
		<div className={b('footer')}>
			{draft ? (
				<div className={b('editor-actions')}>
					{draft.id && <Button danger text={t('pb_share.template_delete')} onClick={templates.deleteDraft} />}
					<Button gray text={t('pb_share.template_cancel')} onClick={templates.cancelDraft} />
					<Button
						primary
						text={t(draft.id ? 'pb_share.template_save' : 'pb_share.template_save_new')}
						disabled={!draft.id && templatesFull}
						onClick={templates.saveDraft}
					/>
				</div>
			) : (
				<Button
					primary
					large
					fullWidth
					loading={busy}
					text={t(canShareImage() ? 'pb_share.share' : 'pb_share.download')}
					onClick={onShare}
				/>
			)}
			{draft && !draft.id && templatesFull && <div className={b('hint')}>{t('pb_share.template_limit', { max: PB_CARD_MAX_TEMPLATES })}</div>}
		</div>
	);
}

/** The card as a PNG to the share sheet (phone) or a download (computer). */
export async function exportCardCanvas(canvas: HTMLCanvasElement, filename: string): Promise<void> {
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
	if (!blob) throw new Error('empty card');
	await shareImage(blob, filename);
}
