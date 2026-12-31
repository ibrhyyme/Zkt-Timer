import React, { useContext } from 'react';
import { useTranslation } from 'react-i18next';
import './ProcessData.scss';
import block from '../../../../../styles/bem';
import { useDropzone } from 'react-dropzone';
import { ImportDataContext } from '../ImportData';
import { toastError } from '../../../../../util/toast';
import ImportSection from '../import_section/ImportSection';

const b = block('process-data');

export default function ProcessData() {
	const { t } = useTranslation();
	const context = useContext(ImportDataContext);
	const timerImportData = context.timerImportData;

	const { getRootProps, getInputProps, isDragActive } = useDropzone({
		onDrop,
		accept: timerImportData.acceptedFileTypes,
		maxFiles: 1,
		disabled: context.importing,
	});

	if (timerImportData.preImportCheck && !timerImportData.preImportCheck(context)) {
		return null;
	}

	function onDrop(files: File[]) {
		if (!files || !files.length) {
			toastError('Invalid file. Please try again.');
			return;
		}

		const file = files[0];
		context.setFile(file);

		const reader = new FileReader();
		reader.addEventListener('loadend', (event) => {
			const txt = String(event.target.result);
			parseData(txt, file);
		});
		reader.readAsText(file);
	}

	function parseData(txt: string, file: File) {
		try {
			// The file is passed along: this render's context still holds the one dropped before it.
			const importData = timerImportData.getImportableData(txt, { ...context, file });
			context.setImportableData(importData);
		} catch (e) {
			// Parser sentinel'leri — i18n'e map ediliyor, yoksa dilden bagimsiz hardcoded mesaj kullaniciya gosterilirdi.
			if (e.message === 'CUBETIME_CSV_NOT_SUPPORTED') {
				toastError(t('data_settings.cubetime_csv_not_supported'));
				return;
			}
			if (e.message === 'LASTCUBEX_INVALID_FILE') {
				toastError(t('data_settings.lastcubex_invalid_file'));
				return;
			}
			toastError(e.message);
		}
	}

	return (
		<div className={b()}>
			<hr />
			<ImportSection title={t('data_settings.select_file')} />

			<div className={b('drop', { active: isDragActive })} {...getRootProps()}>
				<input {...getInputProps()} />
				<p>{t('data_settings.drag_and_drop')}</p>
			</div>
		</div>
	);
}
