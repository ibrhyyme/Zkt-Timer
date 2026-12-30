/** A practice that waits for its cube: a case to look at and the button. */
import React from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import CaseCube from '../common/CaseCube';
import CubeConnectButton from '../hub/CubeConnectButton';
import {getEffectiveOrientation} from '../../../util/trainer/algorithm_engine';
import {useTrainerContext} from '../TrainerContext';
import './Drill.scss';

const b = block('trainer-drill');

/** `picture`: null while it is read. */
export default function ConnectCube({picture}: {picture: {category: string; algorithm: string} | null}) {
	const {t} = useTranslation();
	const {topFace, frontFace} = getEffectiveOrientation(useTrainerContext().state.options);

	return (
		<div className={b('connect')}>
			{picture ? (
				<CaseCube
					category={picture.category}
					algorithm={picture.algorithm}
					topFace={topFace}
					frontFace={frontFace}
					className={b('connect-cube')}
				/>
			) : (
				<div className={b('connect-cube')} />
			)}
			<h2 className={b('connect-title')}>{t('trainer.drill.connect_title')}</h2>
			<p className={b('connect-text')}>{t('trainer.drill.connect_text')}</p>
			<CubeConnectButton main />
		</div>
	);
}
