import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getSetting } from '../../../db/settings/query';
import { setSetting } from '../../../db/settings/update';
import {
	normalizePbCardTemplates,
	PB_CARD_MAX_TEMPLATES,
	PbCardStyle,
	PbCardTemplate,
	PbCardTemplates,
} from '../../../lib/pb_share/card_style';

/** A template being edited: an existing one (id) or a new one (id null). */
export interface CardTemplateDraft {
	id: string | null;
	name: string;
	style: PbCardStyle;
}

export const DEFAULT_TEMPLATE = 'default';

function newTemplateId(): string {
	return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * The share cards' saved looks (`pb_card_templates`): up to five named templates and the one
 * last picked, shared by every share card (a result, the year in review), with the draft the
 * editor works on. The built-in default sets nothing, so it follows the timer.
 */
export function useCardTemplates() {
	const { t } = useTranslation();
	const [saved, setSaved] = useState<PbCardTemplates>(() => normalizePbCardTemplates(getSetting('pb_card_templates')));
	const [draft, setDraft] = useState<CardTemplateDraft | null>(null);
	const selectedTemplate: PbCardTemplate | null = saved.templates.find((tpl) => tpl.id === saved.selected) || null;
	const style: PbCardStyle = draft ? draft.style : selectedTemplate?.style || {};
	const templatesFull = saved.templates.length >= PB_CARD_MAX_TEMPLATES;

	function update(patch: Partial<PbCardStyle>) {
		setDraft((prev) => {
			if (!prev) return prev;
			const next = { ...prev.style, ...patch };
			for (const key of Object.keys(patch) as (keyof PbCardStyle)[]) {
				if (patch[key] === undefined) delete next[key];
			}
			return { ...prev, style: next };
		});
	}

	function rename(name: string) {
		setDraft((prev) => (prev ? { ...prev, name } : prev));
	}

	// Written only on a deliberate press (pick, save, delete): the editor's colour input reports
	// every step of a drag, and each write is a server sync.
	function persist(next: PbCardTemplates) {
		setSaved(next);
		setSetting('pb_card_templates', next as unknown as Record<string, unknown>);
	}

	function pickTemplate(id: string) {
		persist({ ...saved, selected: id === DEFAULT_TEMPLATE ? null : id });
	}

	// "Template 3": the lowest number no saved template is called, so a deletion leaves no twin.
	function nextTemplateName(): string {
		const names = new Set(saved.templates.map((tpl) => tpl.name));
		let n = 1;
		while (names.has(t('pb_share.template_new_name', { n }))) n++;
		return t('pb_share.template_new_name', { n });
	}

	function openEditor() {
		if (selectedTemplate) {
			setDraft({ id: selectedTemplate.id, name: selectedTemplate.name, style: selectedTemplate.style });
		} else {
			setDraft({ id: null, name: nextTemplateName(), style: {} });
		}
	}

	function saveDraft() {
		if (!draft) return;
		const name = draft.name.trim() || nextTemplateName();
		if (draft.id) {
			persist({
				...saved,
				templates: saved.templates.map((tpl) => (tpl.id === draft.id ? { ...tpl, name, style: draft.style } : tpl)),
			});
		} else {
			if (templatesFull) return;
			const id = newTemplateId();
			persist({ templates: [...saved.templates, { id, name, style: draft.style }], selected: id });
		}
		setDraft(null);
	}

	function deleteDraft() {
		if (!draft?.id) return;
		persist({
			templates: saved.templates.filter((tpl) => tpl.id !== draft.id),
			selected: saved.selected === draft.id ? null : saved.selected,
		});
		setDraft(null);
	}

	return {
		saved,
		draft,
		style,
		templatesFull,
		update,
		rename,
		pickTemplate,
		openEditor,
		saveDraft,
		deleteDraft,
		cancelDraft: () => setDraft(null),
	};
}
