/** The smart cube practices without a stop, by address: /trainer/oll-to-pll, /trainer/endless-<category> and /trainer/endless-set. */
import React, {useState} from 'react';
import type {DrillMode} from '../types';
import CasesScreen from './CasesScreen';
import F2LScreen from './F2LScreen';
import FlowScreen from './FlowScreen';
import SetEndless from './SetEndless';
import {ENDLESS_SET} from './drill_modes';
import {readDrillChoices, writeDrillChoices} from './drill_settings';
import type {DrillChoices} from './drill_settings';

export default function DrillRoot({mode}: {mode: DrillMode}) {
	const [settings, setSettings] = useState(() => readDrillChoices());
	const onSettings = (next: DrillChoices) => {
		setSettings(next);
		writeDrillChoices(next);
	};

	if (mode === 'oll-to-pll') return <FlowScreen settings={settings} onSettings={onSettings} />;
	if (mode === 'endless-f2l') return <F2LScreen settings={settings} onSettings={onSettings} />;
	if (mode === ENDLESS_SET) return <SetEndless settings={settings} onSettings={onSettings} />;
	return <CasesScreen mode={mode} settings={settings} onSettings={onSettings} />;
}
