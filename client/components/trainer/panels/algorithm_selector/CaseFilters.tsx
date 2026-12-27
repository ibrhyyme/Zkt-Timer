/**
 * CaseFilters: what the case table shows. The mark (all, not learned, learning, learned, slow),
 * the groups, and for one category its F2L slot and the colours the cases are drawn in. A phone puts the first in one
 * row that scrolls sideways and the groups in a menu, so the table starts on the first screen.
 */
import React from 'react';
import type {ReactNode} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {useTranslation} from 'react-i18next';
import {CaretDown, Check} from 'phosphor-react';
import block from '../../../../styles/bem';
import useExclusiveDropdown from '../../../../util/hooks/useExclusiveDropdown';
import {getAdjacentFaces, getDefaultFrontFace, isCubeShapePuzzle, isTopFaceOnlyCategory} from '../../../../util/trainer/algorithm_engine';
import {F2L_SLOTS, STATUS_FILTERS, namedGroups, statusCounts} from '../../../../util/trainer/case_rows';
import type {CaseFilter, CaseRow, F2LSlot, StatusFilter} from '../../../../util/trainer/case_rows';
import {subsetLabel} from '../../../../util/trainer/subset_label';
import FancyDropdown from '../../../timer/header_control/FancyDropdown';
import {useTrainerContext} from '../../TrainerContext';
import type {CubeFace} from '../../types';

const b = block('trainer-cases');

const FACES: CubeFace[] = ['U', 'D', 'F', 'B', 'R', 'L'];
/** More groups than this are a menu on a computer too. */
const MAX_GROUP_CHIPS = 16;

const STATUS_LABELS: Record<StatusFilter, string> = {
	all: 'trainer.f2l_slot_all',
	todo: 'trainer.cases.todo',
	learning: 'trainer.sets.flag_learning',
	learned: 'trainer.cases.learned',
	slow: 'trainer.cases.slow',
};

interface ChoiceProps {
	name: string;
	value: string;
	/** `short`: how the button shows the option. */
	options: {value: string; label: ReactNode; short?: ReactNode}[];
	onChange: (value: string) => void;
}

export function Choice({name, value, options, onChange}: ChoiceProps) {
	const picked = options.find((option) => option.value === value);
	return (
		<FancyDropdown
			noTriggerStyles
			className={b('field')}
			ariaLabel={name}
			value={value}
			onValueChange={onChange}
			options={options}
			triggerContent={
				<>
					<span className={b('field-name')}>{name}</span>
					<span className={b('field-value')}>{picked?.short ?? picked?.label}</span>
					<CaretDown className={b('field-caret')} size={12} weight="bold" />
				</>
			}
		/>
	);
}

interface GroupProps {
	name: string;
	groups: {group: string; count: number}[];
	picked: string[];
	onChange: (groups: string[]) => void;
}

const toggled = (picked: string[], group: string) =>
	picked.includes(group) ? picked.filter((other) => other !== group) : [...picked, group];

function GroupMenu({name, groups, picked, onChange}: GroupProps) {
	const {t} = useTranslation();
	const [open, setOpen] = useExclusiveDropdown();
	const all = t('trainer.f2l_slot_all');
	const option = (key: string, label: string, on: boolean, count: number | null, next: string[]) => (
		<button key={key} type="button" role="menuitemcheckbox" aria-checked={on} className={b('option', {on})} onClick={() => onChange(next)}>
			<span className={b('option-label')}>{label}</span>
			{count === null ? null : <span className={b('count')}>{count}</span>}
			<span className={b('option-check')}>{on ? <Check size={14} weight="bold" /> : null}</span>
		</button>
	);

	return (
		<Popover.Root open={open} onOpenChange={setOpen}>
			<Popover.Trigger asChild>
				<button type="button" className={b('field')}>
					<span className={b('field-name')}>{name}</span>
					<span className={b('field-value')}>
						{picked.length > 1
							? t('trainer.sets.selected_count', {count: picked.length})
							: picked.length
								? subsetLabel(t, picked[0])
								: all}
					</span>
					<CaretDown className={b('field-caret')} size={12} weight="bold" />
				</button>
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Content className={b('menu')} align="start" sideOffset={4} collisionPadding={12}>
					<div className={b('menu-list')} role="menu" aria-label={name}>
						{option('', all, !picked.length, null, [])}
						{groups.map(({group, count}) =>
							option(group, subsetLabel(t, group), picked.includes(group), count, toggled(picked, group))
						)}
					</div>
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	);
}

interface Props {
	/** Every case of the category or the set. */
	rows: CaseRow[];
	/** What a group is: "Subset", or "Category" on a set. */
	groupName: string;
	/** With the F2L slot to pick from. */
	slots?: boolean;
	/** The category whose colours can be picked. */
	coloursOf?: string;
	filter: CaseFilter;
	onFilter: (change: Partial<CaseFilter>) => void;
	phone: boolean;
	/** The page's buttons; a phone has them in the header. */
	actions?: ReactNode;
}

export default function CaseFilters({rows, groupName, slots = false, coloursOf, filter, onFilter, phone, actions}: Props) {
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();
	const {options} = state;
	const counts = statusCounts(rows);
	const groups = namedGroups(rows);
	const groupMenu = phone || groups.length > MAX_GROUP_CHIPS;
	const cube = !!coloursOf && isCubeShapePuzzle(coloursOf);
	const faceOptions = (faces: CubeFace[]) =>
		faces.map((face) => {
			const name = t(`trainer.face_${face.toLowerCase()}`);
			const colored = (text: string) => (
				<span className={b('face')}>
					<span className={b('face-color', {[face.toLowerCase()]: true})} />
					{text}
				</span>
			);
			// "White (U)"; the button has room for the colour only.
			return {value: face, label: colored(name), short: colored(name.replace(/\s*[(（].*$/, ''))};
		});

	const pickTop = (topFace: string) => {
		const top = topFace as CubeFace;
		const front = getAdjacentFaces(top).includes(options.frontFace) ? options.frontFace : getDefaultFrontFace(top);
		dispatch({type: 'SET_OPTIONS', payload: {topFace: top, frontFace: front}});
	};

	return (
		<div className={b('filters')}>
			<div className={b('statuses')} role="group" aria-label={t('trainer.cases.status')}>
				{STATUS_FILTERS.map((status) => (
					<button
						key={status}
						type="button"
						aria-pressed={filter.status === status}
						className={b('status', {on: filter.status === status})}
						onClick={() => onFilter({status})}
					>
						{t(STATUS_LABELS[status])}
						<span className={b('count')}>{counts[status]}</span>
					</button>
				))}
			</div>

			<div className={b('fields')}>
				{groups.length && groupMenu ? (
					<GroupMenu name={groupName} groups={groups} picked={filter.groups} onChange={(picked) => onFilter({groups: picked})} />
				) : null}
				{cube ? (
					<Choice name={t('trainer.top_layer')} value={options.topFace} options={faceOptions(FACES)} onChange={pickTop} />
				) : null}
				{slots && rows.some((row) => row.slot) ? (
					<Choice
						name={t('trainer.f2l_slot')}
						value={filter.slot ?? ''}
						options={[
							{value: '', label: t('trainer.f2l_slot_all')},
							...F2L_SLOTS.map((slot) => ({value: slot, label: t(`trainer.f2l_slot_${slot}`)})),
						]}
						onChange={(slot) => onFilter({slot: (slot || null) as F2LSlot | null})}
					/>
				) : null}
				{cube && !isTopFaceOnlyCategory(coloursOf) ? (
					<Choice
						name={t('trainer.front_layer')}
						value={options.frontFace}
						options={faceOptions(getAdjacentFaces(options.topFace))}
						onChange={(face) => dispatch({type: 'SET_OPTIONS', payload: {frontFace: face as CubeFace}})}
					/>
				) : null}
				{phone ? null : actions}
			</div>

			{groups.length && !groupMenu ? (
				<div className={b('groups')} role="group" aria-label={groupName}>
					<span className={b('groups-label')}>{groupName}</span>
					<button
						type="button"
						aria-pressed={!filter.groups.length}
						className={b('chip', {on: !filter.groups.length})}
						onClick={() => onFilter({groups: []})}
					>
						{t('trainer.f2l_slot_all')}
					</button>
					{groups.map(({group, count}) => {
						const on = filter.groups.includes(group);
						return (
							<button
								key={group}
								type="button"
								aria-pressed={on}
								className={b('chip', {on})}
								onClick={() => onFilter({groups: toggled(filter.groups, group)})}
							>
								{subsetLabel(t, group)}
								<span className={b('count')}>{count}</span>
							</button>
						);
					})}
				</div>
			) : null}
		</div>
	);
}
