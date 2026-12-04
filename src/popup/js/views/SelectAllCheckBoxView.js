import View from './View';

class SelectAllCheckBoxView extends View {
	_buildMarkUp() {
		const list = Array.isArray(this._data) ? this._data : [];
		const selected = list.filter((i) => i.checked === true).length;
		const total = list.length;

		if (typeof document !== 'undefined') {
			const badge = document.getElementById('selectionBadge');
			if (badge) {
				badge.textContent = `${selected} / ${total}`;
			}
			const invertBtn = document.getElementById('invertSelectionBtn');
			if (invertBtn) invertBtn.disabled = total === 0;
			const clearBtn = document.getElementById('clearSelectionBtn');
			if (clearBtn) clearBtn.disabled = selected === 0;
		}

		if (total === 0) {
			return null;
		}

		const label = document.createElement('label');
		label.className = 'select_all_checkbox';
		label.htmlFor = 'selectAllCheckBox';

		const input = document.createElement('input');
		input.type = 'checkbox';
		input.id = 'selectAllCheckBox';
		input.checked = selected === total;
		input.indeterminate = selected > 0 && selected < total;

		label.appendChild(input);
		label.appendChild(document.createTextNode('Select all'));
		return label;
	}

	addHandlerSelectAll(handler) {
		if (!this._parent) return;
		this._parent.addEventListener('change', (e) => {
			if (e.target.id === 'selectAllCheckBox') {
				handler(e.target.checked);
			}
		});
	}
}

export default new SelectAllCheckBoxView('#select_all_checkbox_container');
