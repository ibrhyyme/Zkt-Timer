/** CategoryList: the category list page (/trainer/algorithms), the menu's "learn" section alone. */
import React from 'react';
import {useMenuData} from './menu_data';
import LearnSection from './LearnSection';

export default function CategoryList() {
	return <LearnSection data={useMenuData()} />;
}
