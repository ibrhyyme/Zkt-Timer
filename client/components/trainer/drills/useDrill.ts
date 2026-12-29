import {useCallback, useEffect, useRef, useState, useSyncExternalStore} from 'react';
import i18n from '../../../i18n/i18n';
import {toastError} from '../../../util/toast';
import type {Drill} from '../../../util/trainer/drills/types';
import {useTrainerContext} from '../TrainerContext';

/** The cases could not be read (no connection, and nothing kept on this device): back to the menu. */
export function useNoCases(): () => void {
	const {dispatch} = useTrainerContext();
	return useCallback(() => {
		toastError(i18n.t('trainer.sets.load_error'));
		dispatch({type: 'SET_VIEW', payload: 'landing'});
	}, [dispatch]);
}

/** The practice's engine for this visit, null until the cases are read. */
export function useDrill<D>(create: () => Promise<D>): D | null {
	const [drill, setDrill] = useState<D | null>(null);
	const noCases = useNoCases();
	const createRef = useRef(create);
	useEffect(() => {
		let alive = true;
		createRef.current().then(
			(made) => {
				if (alive) setDrill(made);
			},
			() => {
				if (alive) noCases();
			}
		);
		return () => {
			alive = false;
		};
	}, [noCases]);
	return drill;
}

export function useDrillView<View, Settings>(drill: Drill<View, Settings> | null): View | null {
	const subscribe = useCallback((listener: () => void) => (drill ? drill.subscribe(listener) : () => {}), [drill]);
	const read = () => (drill ? drill.view : null);
	return useSyncExternalStore(subscribe, read, read);
}
