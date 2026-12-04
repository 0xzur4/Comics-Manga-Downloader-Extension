import View from './View';
import { triggerEvent } from '../helpers';

class SearchView extends View {
	constructor(selector) {
		super(selector);
		this._clearQuery = typeof document !== 'undefined' ? document.querySelector('#clearQuery') : null;
	}

	_buildMarkUp() {
		return null;
	}

	addHandlerSearch(handler) {
		if (!this._parent) return;
		this._parent.addEventListener('input', handler);
	}

	addHandlerClearSearch(handler) {
		if (!this._clearQuery || !this._parent) return;
		this._clearQuery.addEventListener('click', () => {
			handler();
			this._parent.value = '';
			triggerEvent(this._parent, 'input');
		});
	}
}

export default new SearchView('#query');
