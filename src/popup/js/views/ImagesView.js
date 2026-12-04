import View from './View';
import { getState, setState } from '../model';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgIcon(paths, viewBox = '0 0 24 24', className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);

  for (const [tag, attrs] of paths) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    svg.appendChild(el);
  }
  return svg;
}

class ImagesView extends View {
  constructor(selector) {
    super(selector);
    const doc = typeof document !== 'undefined' ? document : null;
    this._dimensionFilter = doc ? doc.getElementById('dimensionFilter') : null;
    this._selectedDimensions = [];
    this._dimensionFilterHandler = null;
    this._rangeSelectionHandler = null;
    this._lastClickedIndex = null;

    // Performance optimization: debounce dropdown updates
    this._dropdownUpdatePending = false;
    this._dropdownUpdateTimeout = null;
    this._pendingDimensions = new Set();
    this._lastKnownDimensions = new Set();

    this._blobUrls = new Set();

    if (typeof IntersectionObserver === 'function') {
      this._observer = new IntersectionObserver(
        (entries, observer) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const img = entry.target;
            if (img.dataset.src && !img.getAttribute('src')) {
              observer.unobserve(img);
              this._loadLazyImage(img);
            }
          });
        },
        { rootMargin: '240px' },
      );
    } else {
      this._observer = null;
    }

    // Listen for <img> load events inside the container (capture = true)
    // so we can update sizes even when images load after render.
    if (this._parent) {
      this._parent.addEventListener('load', this._onImgLoad.bind(this), true);
    }
  }

  setGridColumns(cols) {
    if (!this._parent) return;
    const normalized = Number(cols) === 2 ? 2 : 3;
    this._parent.classList.toggle('cols-2', normalized === 2);
    this._parent.classList.toggle('cols-3', normalized === 3);
  }

  async _loadLazyImage(img) {
    const url = img.dataset.src;
    if (!url) return;

    if (url.startsWith('data:')) {
      img.src = url;
      return;
    }

    const tabId = getState('currentTabId');
    if (tabId == null || typeof browser === 'undefined' || !browser.tabs?.sendMessage) {
      img.src = url;
      return;
    }

    try {
      const dataUrl = await browser.tabs.sendMessage(tabId, { method: 'getImageData', src: url });
      if (!img.isConnected) return;

      if (dataUrl && typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
        try {
          const res = await fetch(dataUrl);
          const blob = await res.blob();
          const objectUrl = URL.createObjectURL(blob);
          if (!img.isConnected) {
            URL.revokeObjectURL(objectUrl);
            return;
          }
          this._blobUrls.add(objectUrl);
          img.src = objectUrl;
        } catch {
          if (img.isConnected) img.src = dataUrl;
        }
      } else {
        img.src = url;
      }
    } catch (err) {
      console.warn('Failed to get image data via content script, falling back to direct URL:', url, err);
      if (img.isConnected) img.src = url;
    }
  }

  _setDropdownOpen(open) {
    if (!this._dimensionFilter) return;
    this._dimensionFilter.classList.toggle('open', open);
    const trigger = this._dimensionFilter.querySelector('.dimension-filter-trigger');
    if (trigger) trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  addHandlerDimensionFilter(handler) {
    if (!this._dimensionFilter) return;
    this._dimensionFilterHandler = handler;

    const trigger = this._dimensionFilter.querySelector('.dimension-filter-trigger');
    const dropdown = this._dimensionFilter.querySelector('.dimension-filter-dropdown');
    if (!trigger || !dropdown) return;

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      this._setDropdownOpen(!this._dimensionFilter.classList.contains('open'));
    });
    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this._setDropdownOpen(!this._dimensionFilter.classList.contains('open'));
      } else if (e.key === 'Escape') {
        this._setDropdownOpen(false);
      }
    });

    dropdown.addEventListener('click', (e) => {
      const option = e.target.closest('.dimension-filter-option');
      if (!option) return;
      const value = option.dataset.value;
      if (value === '') {
        this._selectedDimensions = [];
        this._syncDimensionOptionsSelection();
        this._updateDimensionFilterDisplay();
        handler([]);
      } else {
        const idx = this._selectedDimensions.indexOf(value);
        if (idx >= 0) {
          this._selectedDimensions.splice(idx, 1);
        } else {
          this._selectedDimensions.push(value);
          this._selectedDimensions.sort((a, b) => {
            const [w1, h1] = a.split('x').map(Number);
            const [w2, h2] = b.split('x').map(Number);
            if (w1 !== w2) return w1 - w2;
            return h1 - h2;
          });
        }
        this._syncDimensionOptionsSelection();
        this._updateDimensionFilterDisplay();
        handler(this._selectedDimensions.length ? this._selectedDimensions.slice() : []);
      }
    });

    document.addEventListener('click', (e) => {
      if (!this._dimensionFilter.contains(e.target)) {
        this._setDropdownOpen(false);
      }
    });
  }

  _updateDimensionFilterDisplay() {
    if (!this._dimensionFilter) return;
    const placeholder = this._dimensionFilter.querySelector('.dimension-filter-placeholder');
    const choicesEl = this._dimensionFilter.querySelector('.dimension-filter-choices');
    if (!placeholder || !choicesEl) return;

    if (this._selectedDimensions.length === 0) {
      placeholder.style.display = '';
      choicesEl.style.display = 'none';
      choicesEl.replaceChildren();
      return;
    }

    placeholder.style.display = 'none';
    choicesEl.style.display = 'flex';

    const frag = document.createDocumentFragment();
    this._selectedDimensions.forEach((dim) => {
      const [w, h] = dim.split('x');
      const choice = document.createElement('span');
      choice.className = 'dimension-filter-choice';
      choice.dataset.value = dim;
      choice.appendChild(document.createTextNode(`${w}\u00D7${h}`));

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'remove';
      removeBtn.setAttribute('aria-label', `Remove ${w} by ${h} filter`);
      removeBtn.textContent = '\u00D7';
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._selectedDimensions = this._selectedDimensions.filter((d) => d !== dim);
        this._syncDimensionOptionsSelection();
        this._updateDimensionFilterDisplay();
        if (this._dimensionFilterHandler) {
          this._dimensionFilterHandler(this._selectedDimensions.length ? this._selectedDimensions.slice() : []);
        }
      });

      choice.appendChild(removeBtn);
      frag.appendChild(choice);
    });
    choicesEl.replaceChildren(frag);
  }

  _syncDimensionOptionsSelection() {
    if (!this._dimensionFilter) return;
    const dropdown = this._dimensionFilter.querySelector('.dimension-filter-dropdown');
    if (!dropdown) return;
    dropdown.querySelectorAll('.dimension-filter-option').forEach((opt) => {
      const v = opt.dataset.value;
      const isSelected = v === '' ? this._selectedDimensions.length === 0 : this._selectedDimensions.includes(v);
      opt.classList.toggle('selected', isSelected);
      opt.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    });
  }

  /** Set selected dimensions from outside (e.g. restore from storage). Updates UI. */
  setSelectedDimensions(dims) {
    this._selectedDimensions = Array.isArray(dims) ? dims.slice() : [];
    this._syncDimensionOptionsSelection();
    this._updateDimensionFilterDisplay();
  }

  /** Update checked classes & checkboxes in-place without re-fetching thumbnails. */
  syncSelectionState(data) {
    if (!this._parent || !Array.isArray(data)) return;
    data.forEach((img, i) => {
      const card = this._parent.querySelector(`#card_${i}`);
      if (!card) return;
      const checked = !!img.checked;
      card.classList.toggle('checked', checked);
      const cb = card.querySelector('.card-checkbox');
      if (cb) cb.checked = checked;
    });
  }

  render(data) {
    if (this._blobUrls) {
      this._blobUrls.forEach((url) => URL.revokeObjectURL(url));
      this._blobUrls.clear();
    }
    this._lastClickedIndex = null;

    super.render(data);

    if (this._observer && this._parent) {
      this._parent.querySelectorAll('img.lazy-image').forEach((img) => {
        this._observer.observe(img);
      });
    }

    this._lastKnownDimensions.clear();
    this._pendingDimensions.clear();

    this._setDimensionsFromData(data || []);
    this._updateAllLoadedImageDims();
  }

  _setDimensionsFromData(data) {
    const imageDimensions = getState('imageDimensions') || {};

    data.forEach((img, i) => {
      if (img.width != null && img.height != null && Number(img.width) > 0 && Number(img.height) > 0) {
        const w = Number(img.width);
        const h = Number(img.height);
        const dimString = `${w}x${h}`;
        const card = this._parent ? this._parent.querySelector(`#card_${i}`) : null;
        if (card) {
          const dimsEl = card.querySelector('.image_dims');
          if (dimsEl) {
            dimsEl.textContent = `${w}\u00D7${h}`;
            card.dataset.dimensions = dimString;
          }

          const imgType = img.type || (img.src && img.src.startsWith('data:') ? 'data' : 'url');
          const imageKey = `${img.src}|${imgType}`;
          imageDimensions[imageKey] = dimString;

          if (!this._lastKnownDimensions.has(dimString)) {
            this._pendingDimensions.add(dimString);
          }
        }
      }
    });

    setState('imageDimensions', imageDimensions);

    if (this._pendingDimensions.size > 0) {
      this._scheduleDropdownUpdate();
    }
  }

  _buildMarkUp() {
    const frag = document.createDocumentFragment();
    const list = Array.isArray(this._data) ? this._data : [];

    list.forEach((img, i) => {
      const displayUrl = img.originalSrc || img.src || '';
      const hasDims = img.width != null && img.height != null && Number(img.width) > 0 && Number(img.height) > 0;
      const dimText = hasDims ? `${Number(img.width)}\u00D7${Number(img.height)}` : '\u2026';

      const card = document.createElement('div');
      card.dataset.id = String(i);
      card.id = `card_${i}`;
      card.className = img.checked ? 'card checked' : 'card';
      card.setAttribute('role', 'listitem');
      if (displayUrl && !displayUrl.startsWith('data:')) {
        card.title = `#${i + 1} \u2022 ${displayUrl} (Shift+Click to select range)`;
      } else {
        card.title = `Page #${i + 1} (Shift+Click to select range)`;
      }

      const imgEl = document.createElement('img');
      imgEl.dataset.src = img.src;
      imgEl.className = 'lazy-image';
      imgEl.alt = `Page ${i + 1}`;
      imgEl.loading = 'lazy';
      card.appendChild(imgEl);

      // Top-left: accessible checkbox + page index badge
      const topLeft = document.createElement('div');
      topLeft.className = 'card-top-left';

      const cbWrap = document.createElement('span');
      cbWrap.className = 'card-checkbox-wrap';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'card-checkbox';
      cb.checked = !!img.checked;
      cb.dataset.id = String(i);
      cb.setAttribute('aria-label', `Select page ${i + 1}`);
      cbWrap.appendChild(cb);

      const checkSvg = createSvgIcon([['polyline', { points: '20 6 9 17 4 12' }]], '0 0 24 24', 'card-check-mark');
      cbWrap.appendChild(checkSvg);
      topLeft.appendChild(cbWrap);

      const pageBadge = document.createElement('span');
      pageBadge.className = 'page-num';
      pageBadge.textContent = `#${i + 1}`;
      topLeft.appendChild(pageBadge);

      card.appendChild(topLeft);

      // Top-right hover actions
      const actions = document.createElement('div');
      actions.className = 'actions';

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.dataset.url = displayUrl;
      openBtn.className = 'open_image';
      openBtn.title = 'Open image in new tab';
      openBtn.setAttribute('aria-label', `Open page ${i + 1} in new tab`);
      openBtn.appendChild(
        createSvgIcon([
          ['path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }],
          ['polyline', { points: '15 3 21 3 21 9' }],
          ['line', { x1: '10', y1: '14', x2: '21', y2: '3' }],
        ]),
      );
      actions.appendChild(openBtn);

      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.dataset.url = displayUrl;
      dlBtn.className = 'download_image';
      dlBtn.title = 'Save this image';
      dlBtn.setAttribute('aria-label', `Download page ${i + 1}`);
      dlBtn.appendChild(
        createSvgIcon([
          ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
          ['polyline', { points: '7 10 12 15 17 10' }],
          ['line', { x1: '12', y1: '15', x2: '12', y2: '3' }],
        ]),
      );
      actions.appendChild(dlBtn);

      card.appendChild(actions);

      // Bottom-left dimensions pill
      const dimsContainer = document.createElement('div');
      dimsContainer.className = 'image_dims_container';
      const dimsSpan = document.createElement('span');
      dimsSpan.className = 'image_dims';
      dimsSpan.textContent = dimText;
      dimsContainer.appendChild(dimsSpan);
      card.appendChild(dimsContainer);

      frag.appendChild(card);
    });

    return frag;
  }

  _onImgLoad(e) {
    const el = e.target;
    if (!el || el.tagName !== 'IMG') return;
    this._setDimsForImg(el);
  }

  _updateAllLoadedImageDims() {
    if (!this._parent) return;
    const imgs = this._parent.querySelectorAll('img');
    imgs.forEach((imgEl) => {
      if (imgEl.complete) this._setDimsForImg(imgEl);
    });
    if (this._pendingDimensions.size > 0) {
      this._scheduleDropdownUpdate();
    }
  }

  _setDimsForImg(imgEl) {
    if (!imgEl.getAttribute('src')) return;

    const card = imgEl.closest('.card');
    if (!card) return;

    const dimsEl = card.querySelector('.image_dims');
    if (!dimsEl) return;

    let w = imgEl.naturalWidth;
    let h = imgEl.naturalHeight;

    if ((!w || !h) && imgEl.width && imgEl.height) {
      w = w || imgEl.width;
      h = h || imgEl.height;
    }

    const imageId = card.dataset.id;
    if (imageId === undefined) return;

    const imgSrc = imgEl.dataset.src || imgEl.src;
    if (!imgSrc) return;

    const imgType = imgSrc.startsWith('data:') ? 'data' : 'url';
    const imageKey = `${imgSrc}|${imgType}`;

    if (w && h) {
      const dimString = `${w}x${h}`;
      dimsEl.textContent = `${w}\u00D7${h}`;
      card.dataset.dimensions = dimString;

      const imageDimensions = getState('imageDimensions') || {};
      imageDimensions[imageKey] = dimString;
      setState('imageDimensions', imageDimensions);

      if (!this._lastKnownDimensions.has(dimString)) {
        this._pendingDimensions.add(dimString);
        this._scheduleDropdownUpdate();
      }
    } else {
      dimsEl.textContent = '?';
      card.dataset.dimensions = '';

      const imageDimensions = getState('imageDimensions') || {};
      imageDimensions[imageKey] = '';
      setState('imageDimensions', imageDimensions);
    }
  }

  _scheduleDropdownUpdate() {
    if (this._dropdownUpdateTimeout) {
      clearTimeout(this._dropdownUpdateTimeout);
    }

    if (this._dropdownUpdatePending) {
      return;
    }

    this._dropdownUpdateTimeout = setTimeout(() => {
      this._dropdownUpdatePending = true;
      requestAnimationFrame(() => {
        this._updateDimensionDropdown();
        this._dropdownUpdatePending = false;
        this._pendingDimensions.clear();
      });
    }, 50);
  }

  addHandlerRender(handler) {
    ['load'].forEach((ev) => window.addEventListener(ev, handler));
  }

  addHandlerRangeSelection(handler) {
    this._rangeSelectionHandler = handler;
  }

  addHandlerSelection(handler) {
    if (!this._parent) return;

    const applyToggle = (card, targetChecked, shiftKey) => {
      const id = Number(card.dataset.id);
      if (Number.isNaN(id)) return;

      if (shiftKey && this._lastClickedIndex != null && this._lastClickedIndex !== id && this._rangeSelectionHandler) {
        const start = Math.min(this._lastClickedIndex, id);
        const end = Math.max(this._lastClickedIndex, id);
        for (let idx = start; idx <= end; idx++) {
          const rangeCard = this._parent.querySelector(`#card_${idx}`);
          if (rangeCard) {
            rangeCard.classList.toggle('checked', targetChecked);
            const rangeCb = rangeCard.querySelector('.card-checkbox');
            if (rangeCb) rangeCb.checked = targetChecked;
          }
        }
        this._rangeSelectionHandler(start, end, targetChecked);
      } else {
        card.classList.toggle('checked', targetChecked);
        const cb = card.querySelector('.card-checkbox');
        if (cb) cb.checked = targetChecked;
        handler(id, targetChecked);
      }

      this._lastClickedIndex = id;
    };

    this._parent.addEventListener('click', (e) => {
      if (e.target.closest('.actions')) return;

      const card = e.target.closest('div.card');
      if (!card) return;

      // If user clicked the native checkbox directly, its .checked already flipped
      if (e.target.classList && e.target.classList.contains('card-checkbox')) {
        applyToggle(card, e.target.checked, e.shiftKey);
        return;
      }

      const nextChecked = !card.classList.contains('checked');
      applyToggle(card, nextChecked, e.shiftKey);
    });

    // Keyboard toggle via Space/Enter on the native checkbox
    this._parent.addEventListener('change', (e) => {
      if (!e.target.classList || !e.target.classList.contains('card-checkbox')) return;
      const card = e.target.closest('div.card');
      if (!card) return;
      const expected = card.classList.contains('checked');
      if (e.target.checked !== expected) {
        applyToggle(card, e.target.checked, false);
      }
    });

    this._addHandlerOpenSingleImage();
  }

  _addHandlerOpenSingleImage() {
    if (!this._parent) return;
    this._parent.addEventListener('click', async (e) => {
      const btn = e.target.closest('.open_image');
      if (!btn) return;
      e.stopPropagation();
      const url = btn.dataset.url;
      if (!url) return;

      try {
        let targetUrl = url;
        // Chrome, Brave, and Firefox block top-level navigation to data: URLs; convert to Blob URL
        if (url.startsWith('data:')) {
          const res = await fetch(url);
          const blob = await res.blob();
          targetUrl = URL.createObjectURL(blob);
        }
        if (typeof browser !== 'undefined' && browser.tabs?.create) {
          await browser.tabs.create({ url: targetUrl });
        } else {
          window.open(targetUrl, '_blank', 'noopener,noreferrer');
        }
        window.close();
      } catch (err) {
        console.error('Failed to open image in new tab:', err);
      }
    });
  }

  addHandlerDownloadSingleImage(handler) {
    if (!this._parent) return;
    this._parent.addEventListener('click', async (e) => {
      const btn = e.target.closest('.download_image');
      if (!btn) return;
      e.stopPropagation();
      const url = btn.dataset.url;
      if (!url) return;

      try {
        const { title, imageURL } = await handler(url);
        const link = document.createElement('a');
        link.href = imageURL;
        link.download = title || 'image.jpg';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        if (imageURL && imageURL.startsWith('blob:')) {
          setTimeout(() => URL.revokeObjectURL(imageURL), 10000);
        }
      } catch (err) {
        console.error('Failed to download single image:', err);
      }
    });
  }

  _updateDimensionDropdown() {
    if (!this._dimensionFilter) return;

    const dropdown = this._dimensionFilter.querySelector('.dimension-filter-dropdown');
    if (!dropdown) return;

    const imageDimensions = getState('imageDimensions') || {};
    const uniqueDimensions = new Set();
    Object.values(imageDimensions).forEach((dim) => {
      if (dim) uniqueDimensions.add(dim);
    });

    const existingOptions = new Set();
    dropdown.querySelectorAll('.dimension-filter-option').forEach((opt) => {
      if (opt.dataset.value !== '') existingOptions.add(opt.dataset.value);
    });

    const newDimensions = Array.from(uniqueDimensions).filter((dim) => !existingOptions.has(dim));
    if (
      newDimensions.length === 0 &&
      Array.from(uniqueDimensions).every((dim) => this._lastKnownDimensions.has(dim))
    ) {
      return;
    }

    if (newDimensions.length > 0) {
      const sortedNew = newDimensions.sort((a, b) => {
        const [w1, h1] = a.split('x').map(Number);
        const [w2, h2] = b.split('x').map(Number);
        if (w1 !== w2) return w1 - w2;
        return h1 - h2;
      });

      const existingDimOptions = Array.from(dropdown.querySelectorAll('.dimension-filter-option'))
        .filter((opt) => opt.dataset.value !== '')
        .map((opt) => ({
          el: opt,
          dim: opt.dataset.value,
          w: Number(opt.dataset.value.split('x')[0]),
          h: Number(opt.dataset.value.split('x')[1]),
        }));

      const optionsToInsert = sortedNew.map((dim) => {
        const [w, h] = dim.split('x');
        const el = document.createElement('div');
        el.className = 'dimension-filter-option';
        el.setAttribute('role', 'option');
        el.setAttribute('aria-selected', 'false');
        el.dataset.value = dim;
        el.textContent = `${w} \u00D7 ${h}`;
        return { el, dim, w: Number(w), h: Number(h) };
      });

      const allDimOptions = [
        ...existingDimOptions.map((o) => ({ el: o.el, dim: o.dim, w: o.w, h: o.h })),
        ...optionsToInsert,
      ].sort((a, b) => (a.w !== b.w ? a.w - b.w : a.h - b.h));

      existingDimOptions.forEach(({ el }) => el.remove());
      allDimOptions.forEach(({ el }) => dropdown.appendChild(el));
      newDimensions.forEach((dim) => this._lastKnownDimensions.add(dim));
    }

    this._syncDimensionOptionsSelection();
    this._updateDimensionFilterDisplay();
  }
}

export default new ImagesView('#images_container');
