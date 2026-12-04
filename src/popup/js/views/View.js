export default class View {
	constructor(selector) {
		this._defaultErrorMsg = 'Something went wrong!!';
		this._parent = typeof document !== 'undefined' ? document.querySelector(selector) : null;
	}

	showLoader() {
		if (!this._parent) return;
		const el = document.createElement('div');
		el.className = 'status_message';
		el.textContent = 'Loading...';
		this._parent.replaceChildren(el);
	}

	showError(msg) {
		if (!this._parent) return;
		const el = document.createElement('div');
		el.className = 'status_message';
		el.textContent = msg ? String(msg) : this._defaultErrorMsg;
		this._parent.replaceChildren(el);
	}

	_clear() {
		if (!this._parent) return;
		this._parent.replaceChildren();
	}

	_appendContent(content) {
		if (!this._parent || content == null) return;
		if (content instanceof Node) {
			this._parent.appendChild(content);
		} else if (typeof content === 'string' && content.length > 0) {
			this._parent.textContent = content;
		}
	}

	render(data) {
		if (!this._parent) return;
		this._data = data;
		const content = this._buildMarkUp();
		this._clear();
		this._appendContent(content);
	}
}
