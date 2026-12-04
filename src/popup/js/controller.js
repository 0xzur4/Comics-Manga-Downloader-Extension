import ImagesView from './views/ImagesView';
import DownloadView from './views/DownloadView';
import SearchView from './views/SearchView';
import SelectAllCheckBoxView from './views/SelectAllCheckBoxView';
import {
	initState,
	getState,
	setState,
	getAppliedFiltersForPage,
	saveAppliedFiltersForPage,
	buildAppliedFiltersState,
	getPreferredGridColumns,
	savePreferredGridColumns,
} from './model';
import { sanitizeFileName, getBase64ImageMime } from './helpers';
import { mimeToExtension } from './archiveHelpers';
import { autoDetectPages } from '../../utils/autoDetectPages';

/** Persist current filters and image selection for the current page */
const persistAppliedFilters = async () => {
	const pageUrl = getState('currentPageUrl');
	if (!pageUrl) return;
	const data = buildAppliedFiltersState();
	await saveAppliedFiltersForPage(pageUrl, data);
};

/** Key for an image in the list (src|type). */
const imageKey = (img) =>
	`${img.src}|${img.type || (img.src && img.src.startsWith('data:') ? 'data' : 'url')}`;

const setAppShellInert = (isInert) => {
	const shell = typeof document !== 'undefined' ? document.querySelector('#app_shell') : null;
	if (shell) shell.inert = !!isInert;
};

const hideScanningOverlayIfIdle = () => {
	if (DownloadView.isDownloading) return;
	const overlay = document.querySelector('#downloading_overlay');
	if (overlay) {
		overlay.classList.remove('show');
		overlay.classList.remove('show-close');
		overlay.classList.remove('show-stop');
		overlay.style.display = '';
	}
	setAppShellInert(false);
};

const updateActiveFilterIndicator = () => {
	if (typeof document === 'undefined') return;
	const query = (getState('query') || '').trim();
	const dims = getState('selectedDimensionFilters') || [];
	const activeCount = (query ? 1 : 0) + dims.length;

	const dot = document.getElementById('activeFilterCount');
	if (dot && dot.classList) {
		if (activeCount > 0) {
			dot.textContent = String(activeCount);
			dot.classList.remove('hidden');
		} else {
			dot.textContent = '';
			dot.classList.add('hidden');
		}
	}

	const resetBtn = document.getElementById('resetFiltersBtn');
	if (resetBtn && resetBtn.classList) {
		resetBtn.classList.toggle('hidden', activeCount === 0);
	}
};

/**
 * Match a query string against an image URL (supports substring match and regular expressions).
 */
export const matchesUrlQuery = (url, query) => {
	if (!query) return true;
	if (!url || typeof url !== 'string') return false;
	const lowerUrl = url.toLowerCase();
	const lowerQuery = query.toLowerCase();
	if (lowerUrl.includes(lowerQuery)) return true;
	try {
		const regex = new RegExp(query, 'i');
		return regex.test(url);
	} catch {
		return false;
	}
};

/**
 * Run auto-detect on current filteredImages and apply preselection by confidence.
 * confidence >= 0.70: preselect detected pages, no hint.
 * 0.45 <= confidence < 0.70: preselect and show "Low confidence" hint.
 * confidence < 0.45: do not preselect; leave selection as-is (manual).
 * @param {boolean} force - If true, run even when auto-detect toggle is OFF (e.g. Rescan button).
 * @returns {boolean} true if auto-detect scan was scheduled, false if skipped.
 */
export const runAutoDetectAndApply = (force = false) => {
	const enabled = getState('autoDetectEnabled');
	if (!force && enabled === false) return false;

	let filteredImages = getState('filteredImages') || [];
	if (!filteredImages.length) {
		hideScanningOverlayIfIdle();
		return false;
	}

	const rescanBtn = document.getElementById('autoDetectRescan');
	const overlay = document.querySelector('#downloading_overlay');
	const overlayTitle = document.querySelector('#download_overlay_title');
	const progressBar = document.querySelector('#download_progress_bar');
	const progressPct = document.querySelector('#download_progress_pct');
	const progressStage = document.querySelector('#download_progress_stage');
	const progressText = document.querySelector('#download_progress_text');
	const errorMsg = document.querySelector('#download_error_message');

	if (rescanBtn) {
		rescanBtn.disabled = true;
	}
	if (overlay && overlayTitle && progressText) {
		overlayTitle.textContent = 'Scanning pages...';
		progressText.textContent = 'Auto-detecting comic / manga pages...';
		if (progressBar) progressBar.value = 100;
		if (progressPct) progressPct.textContent = '';
		if (progressStage) progressStage.textContent = 'Detecting';
		if (errorMsg) {
			errorMsg.textContent = '';
			errorMsg.classList.remove('show');
		}
		overlay.classList.remove('show-close');
		overlay.classList.remove('show-stop');
		overlay.classList.add('show');
		overlay.style.display = '';
		setAppShellInert(true);
	}

	setTimeout(() => {
		try {
			const result = autoDetectPages(filteredImages);
			setState('autoDetectLastResult', result);

			const selectedKeysForLog = new Set(result.selected.map(imageKey));
			console.log('--- AUTO-DETECT RESULTS FOR LOADED IMAGES ---');
			filteredImages.forEach((img) => {
				const isSelected = selectedKeysForLog.has(imageKey(img));
				console.log(`Image: ${img.src} | Dimensions: ${img.width}x${img.height} | Selected: ${isSelected}`);
			});
			console.log(
				`[autoDetectPages] best group ${result.debug?.winningGroupKey} count=${result.debug?.winningCount} confidence=${result.confidence.toFixed(2)} cohesion=${result.debug?.winningUrlCohesion} postPassRan=${result.debug?.postPassRan} spreadIncluded=${result.spreadIncludedCount}`,
			);
			console.log('---------------------------------------------');

			const conf = result.confidence;
			const shouldPreselect = conf >= 0.45;
			const showLowConfidenceHint = conf >= 0.45 && conf < 0.7;

			if (shouldPreselect && result.selected && result.selected.length > 0) {
				const selectedKeys = new Set(result.selected.map(imageKey));
				filteredImages = filteredImages.map((img) => ({
					...img,
					checked: selectedKeys.has(imageKey(img)),
				}));
				setState('filteredImages', filteredImages);
				persistAppliedFilters();
			}

			const hintEl = document.getElementById('autoDetectHint');
			if (hintEl) {
				if (showLowConfidenceHint) {
					hintEl.textContent = 'Low confidence auto-detect — please verify selected pages.';
					hintEl.hidden = false;
					hintEl.style.display = '';
				} else {
					hintEl.textContent = '';
					hintEl.hidden = true;
					hintEl.style.display = 'none';
				}
			}

			if (result.reason) console.log('[autoDetectPages]', result.reason);

			SelectAllCheckBoxView.render(filteredImages);
			ImagesView.render(filteredImages);
			DownloadView.render(filteredImages);
		} finally {
			if (rescanBtn) {
				rescanBtn.disabled = false;
			}
			hideScanningOverlayIfIdle();
		}
	}, 50);

	return true;
};

/**
 * Set all filtered images to selected (checked) and re-render. Used when auto-detect is turned OFF.
 */
export const setAllSelectedAndRender = () => {
	let filteredImages = getState('filteredImages') || [];
	if (!filteredImages.length) return;
	filteredImages = filteredImages.map((img) => ({ ...img, checked: true }));
	setState('filteredImages', filteredImages);
	persistAppliedFilters();
	const hintEl = document.getElementById('autoDetectHint');
	if (hintEl) {
		hintEl.textContent = '';
		hintEl.hidden = true;
		hintEl.style.display = 'none';
	}
	SelectAllCheckBoxView.render(filteredImages);
	if (typeof ImagesView.syncSelectionState === 'function') {
		ImagesView.syncSelectionState(filteredImages);
	} else {
		ImagesView.render(filteredImages);
	}
	DownloadView.render(filteredImages);
};

const imagesController = function () {
	const response = getState('filteredImages');

	if (!response) {
		ImagesView.showError();
	} else if (!response.length) {
		SelectAllCheckBoxView.render([]);
		ImagesView.showError('No images found on this page!');
		DownloadView.render([]);
	} else {
		SelectAllCheckBoxView.render(response);
		ImagesView.render(response);
		DownloadView.render(response);
	}
};

const imagesSelectionController = function (id, checkVal) {
	const images = getState('filteredImages');
	if (!Array.isArray(images) || !images[id]) return;

	images[id].checked = checkVal;

	setState('filteredImages', images);
	persistAppliedFilters();
	SelectAllCheckBoxView.render(images);
	DownloadView.render(images);
};

export const imagesRangeSelectionController = function (startIdx, endIdx, checkVal) {
	const images = getState('filteredImages');
	if (!Array.isArray(images) || !images.length) return;

	const start = Math.max(0, Math.min(startIdx, endIdx));
	const end = Math.min(images.length - 1, Math.max(startIdx, endIdx));
	for (let i = start; i <= end; i++) {
		images[i].checked = !!checkVal;
	}

	setState('filteredImages', images);
	persistAppliedFilters();
	SelectAllCheckBoxView.render(images);
	DownloadView.render(images);
};

export const invertSelectionController = function () {
	let images = getState('filteredImages') || [];
	if (!images.length) return;
	images = images.map((img) => ({ ...img, checked: !img.checked }));

	setState('filteredImages', images);
	persistAppliedFilters();
	SelectAllCheckBoxView.render(images);
	if (typeof ImagesView.syncSelectionState === 'function') {
		ImagesView.syncSelectionState(images);
	} else {
		ImagesView.render(images);
	}
	DownloadView.render(images);
};

export const selectAllController = function (checkVal) {
	let images = getState('filteredImages') || [];
	images = images.map((img) => {
		const { src, type, originalSrc, width, height } = img;
		const result = {
			src,
			type,
			checked: checkVal,
		};
		if (originalSrc) result.originalSrc = originalSrc;
		if (width) result.width = width;
		if (height) result.height = height;
		return result;
	});

	setState('filteredImages', images);

	persistAppliedFilters();
	SelectAllCheckBoxView.render(images);
	if (typeof ImagesView.syncSelectionState === 'function') {
		ImagesView.syncSelectionState(images);
	} else {
		ImagesView.render(images);
	}
	DownloadView.render(images);
};

const downloaderController = async function (
	baseName,
	downloadType,
	downloadFormat,
	progressCallback = () => {},
	pdfQuality = 'compact',
	pdfPageSize = 'fit',
) {
	try {
		const images = (getState('filteredImages') || []).filter((img) => img.checked);
		if (images.length === 0) {
			throw new Error('No images selected');
		}

		const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
		if (!tab) {
			throw new Error('No active browser tab found');
		}

		progressCallback(5, 'Injecting content script...');
		await browser.scripting.executeScript({
			target: { tabId: tab.id },
			files: ['content.bundle.js'],
		});

		if (downloadType === 'browser') {
			progressCallback(50, 'Opening print dialog...');
			await browser.tabs.sendMessage(tab.id, {
				method: 'generatePDF',
				fileName: baseName,
				downloadType,
				downloadFormat: 'pdf',
				images,
			});
			progressCallback(100, 'Print dialog opened!');
		} else if (downloadFormat === 'cbz' || downloadFormat === 'zip') {
			progressCallback(5, 'Preparing to build archive...');
			const response = await browser.tabs.sendMessage(tab.id, {
				method: 'generateArchive',
				fileName: baseName,
				downloadFormat,
				images,
			});
			console.log('Archive generation response:', response);
		} else {
			progressCallback(5, 'Preparing to process images...');
			const response = await browser.tabs.sendMessage(tab.id, {
				method: 'generatePDF',
				fileName: baseName,
				downloadType,
				downloadFormat: 'pdf',
				pdfQuality,
				pdfPageSize,
				images,
			});
			console.log('PDF generation response:', response);
		}
	} catch (e) {
		console.error('Download error:', e);
		throw e;
	}
};

const applyFilters = function ({ render = true } = {}) {
	const query = (getState('query') || '').trim();
	const selectedDimensions = getState('selectedDimensionFilters') || [];
	const images = getState('images') || [];
	const imageDimensions = getState('imageDimensions') || {};

	let filteredImages = images.filter((img) => {
		if (!img || !img.src) return false;
		if (!query) return true;
		const urlToMatch = img.originalSrc || img.src;
		if (img.type === 'data' && !img.originalSrc) {
			return false;
		}
		return matchesUrlQuery(urlToMatch, query);
	});

	if (selectedDimensions.length > 0) {
		filteredImages = filteredImages.filter((img) => {
			const key = `${img.src}|${img.type}`;
			const dim = imageDimensions[key];
			return dim && selectedDimensions.includes(dim);
		});
	}

	const currentFilteredImages = getState('filteredImages') || [];
	const checkedStateMap = new Map();
	currentFilteredImages.forEach((img) => {
		checkedStateMap.set(`${img.src}|${img.type}`, img.checked);
	});

	filteredImages = filteredImages.map((img) => {
		const { src, type, originalSrc, width, height } = img;
		const key = `${src}|${type}`;
		const wasChecked = checkedStateMap.has(key) ? checkedStateMap.get(key) : true;
		const result = { src, type, checked: wasChecked };
		if (originalSrc) result.originalSrc = originalSrc;
		if (width) result.width = width;
		if (height) result.height = height;
		return result;
	});

	setState('filteredImages', filteredImages);
	updateActiveFilterIndicator();

	if (render) {
		if (filteredImages.length === 0) {
			SelectAllCheckBoxView.render([]);
			ImagesView.showError(images.length === 0 ? 'No images found on this page!' : 'No images match the current filter.');
			DownloadView.render([]);
		} else {
			ImagesView.render(filteredImages);
			SelectAllCheckBoxView.render(filteredImages);
			DownloadView.render(filteredImages);
		}
	}
};

export const searchController = function (e) {
	setState('query', e.target.value);
	applyFilters();
	persistAppliedFilters();
};

export const clearSearchController = function () {
	setState('query', '');
};

export const dimensionFilterController = function (selectedDimensions) {
	setState('selectedDimensionFilters', selectedDimensions);
	applyFilters();
	persistAppliedFilters();
};

const resetAllFiltersController = function () {
	setState('query', '');
	setState('selectedDimensionFilters', []);
	const queryInput = document.querySelector('#query');
	if (queryInput) queryInput.value = '';
	ImagesView.setSelectedDimensions([]);
	applyFilters();
	persistAppliedFilters();
};

/**
 * Re-fetch images from the active tab (picks up lazy-loaded images after scrolling), then run auto-detect.
 */
const rescanPageAndAutoDetect = async () => {
	const tabId = getState('currentTabId');
	if (tabId != null && typeof browser !== 'undefined' && browser.tabs?.sendMessage) {
		try {
			await browser.scripting.executeScript({
				target: { tabId },
				files: ['content.bundle.js'],
			});
			const freshImages = await browser.tabs.sendMessage(tabId, { method: 'fetchImages' });
			if (Array.isArray(freshImages)) {
				const prevQuery = getState('query') || '';
				const prevDims = getState('selectedDimensionFilters') || [];
				const title = getState('title') || '';
				initState({ images: freshImages, title });
				setState('query', prevQuery);
				setState('selectedDimensionFilters', prevDims);
				applyFilters({ render: false });
			}
		} catch (err) {
			console.warn('Could not refresh images from page during rescan, using cached list:', err);
		}
	}

	const ran = runAutoDetectAndApply(true);
	if (!ran) {
		imagesController();
	}
};

/**
 * Scroll active tab from top to bottom to trigger lazy/virtualized images, restore scroll position,
 * then apply auto-detect and display results in the gallery.
 */
export const autoScrollPageAndAutoDetect = async () => {
	if (DownloadView.isDownloading) return;
	const tabId = getState('currentTabId');
	if (tabId == null || typeof browser === 'undefined' || !browser.tabs?.sendMessage) return;

	const autoScrollBtn = document.getElementById('autoScrollScanBtn');
	const rescanBtn = document.getElementById('autoDetectRescan');
	const overlay = document.querySelector('#downloading_overlay');
	const overlayTitle = document.querySelector('#download_overlay_title');
	const progressBar = document.querySelector('#download_progress_bar');
	const progressPct = document.querySelector('#download_progress_pct');
	const progressStage = document.querySelector('#download_progress_stage');
	const progressText = document.querySelector('#download_progress_text');
	const errorMsg = document.querySelector('#download_error_message');
	const stopBtn = document.getElementById('download_overlay_stop');

	if (autoScrollBtn) autoScrollBtn.disabled = true;
	if (rescanBtn) rescanBtn.disabled = true;
	if (stopBtn) stopBtn.disabled = false;

	if (overlay && overlayTitle && progressText) {
		overlayTitle.textContent = 'Auto-Scrolling Page...';
		progressText.textContent = 'Sweeping page to load lazy images...';
		if (progressBar) progressBar.value = 5;
		if (progressPct) progressPct.textContent = '5%';
		if (progressStage) progressStage.textContent = 'Auto-Scroll';
		if (errorMsg) {
			errorMsg.textContent = '';
			errorMsg.classList.remove('show');
		}
		overlay.classList.remove('show-close');
		overlay.classList.add('show-stop');
		overlay.classList.add('show');
		overlay.style.display = '';
		setAppShellInert(true);
	}

	const onScrollProgress = (message, sender) => {
		if (!message || message.type !== 'autoScrollProgress') return undefined;
		if (sender?.tab?.id != null && sender.tab.id !== tabId) return undefined;
		const pct = Math.max(0, Math.min(100, Math.round(Number(message.progress) || 0)));
		if (progressBar) progressBar.value = pct;
		if (progressPct) progressPct.textContent = `${pct}%`;
		if (message.text && progressText) progressText.textContent = message.text;
		return undefined;
	};

	const onStopClick = () => {
		if (stopBtn) stopBtn.disabled = true;
		if (progressText) progressText.textContent = 'Stopping & restoring scroll position...';
		browser.tabs.sendMessage(tabId, { method: 'stopAutoScroll' }).catch(() => {});
	};

	if (browser.runtime?.onMessage) {
		browser.runtime.onMessage.addListener(onScrollProgress);
	}
	if (stopBtn) {
		stopBtn.addEventListener('click', onStopClick);
	}

	let freshImages = null;
	try {
		await browser.scripting.executeScript({
			target: { tabId },
			files: ['content.bundle.js'],
		});
		const response = await browser.tabs.sendMessage(tabId, { method: 'autoScrollFetchImages' });
		if (response && Array.isArray(response.images)) {
			freshImages = response.images;
		} else if (Array.isArray(response)) {
			freshImages = response;
		}
	} catch (err) {
		console.warn('Auto-scroll scan encountered an error, falling back to cached images:', err);
	} finally {
		if (browser.runtime?.onMessage) {
			browser.runtime.onMessage.removeListener(onScrollProgress);
		}
		if (stopBtn) {
			stopBtn.removeEventListener('click', onStopClick);
			stopBtn.disabled = false;
		}
		if (overlay) {
			overlay.classList.remove('show-stop');
		}
		if (autoScrollBtn) autoScrollBtn.disabled = false;
		if (rescanBtn) rescanBtn.disabled = false;
	}

	if (Array.isArray(freshImages)) {
		const prevQuery = getState('query') || '';
		const prevDims = getState('selectedDimensionFilters') || [];
		const title = getState('title') || '';
		initState({ images: freshImages, title });
		setState('query', prevQuery);
		setState('selectedDimensionFilters', prevDims);
		applyFilters({ render: false });
	}

	const ran = runAutoDetectAndApply(true);
	if (!ran) {
		hideScanningOverlayIfIdle();
		imagesController();
	}
};

export const downloadSingleImageController = async function (url) {
	let blob;
	let mime = 'jpeg';

	if (url.startsWith('data:')) {
		mime = getBase64ImageMime(url) || 'jpeg';
		const res = await fetch(url);
		blob = await res.blob();
	} else {
		const tabId = getState('currentTabId');
		let dataUrl = null;
		if (tabId != null && typeof browser !== 'undefined' && browser.tabs?.sendMessage) {
			try {
				dataUrl = await browser.tabs.sendMessage(tabId, { method: 'getImageData', src: url });
			} catch {
				dataUrl = null;
			}
		}
		if (dataUrl && typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
			mime = getBase64ImageMime(dataUrl) || 'jpeg';
			const res = await fetch(dataUrl);
			blob = await res.blob();
		} else {
			const res = await fetch(url);
			blob = await res.blob();
			if (blob.type && blob.type.startsWith('image/')) {
				mime = blob.type.slice('image/'.length);
			}
		}
	}

	const imageURL = URL.createObjectURL(blob);
	const rawTitle = sanitizeFileName(getState('title') || 'image') || 'image';
	const ext = mimeToExtension(mime);
	const title = `${rawTitle}.${ext}`;
	return { title, imageURL };
};

export const init = async function ({ images, title, pageUrl }) {
	setState('currentPageUrl', pageUrl || '');

	initState({ images, title });

	const saved = pageUrl ? await getAppliedFiltersForPage(pageUrl) : null;
	if (saved) {
		setState('query', saved.query || '');
		setState(
			'selectedDimensionFilters',
			Array.isArray(saved.selectedDimensionFilters) ? saved.selectedDimensionFilters : [],
		);
		setState('autoDetectEnabled', saved.autoDetectEnabled !== false);
	} else {
		setState('autoDetectEnabled', true);
	}

	applyFilters({ render: false });

	let autoDetectRan = false;
	if (saved && saved.imageSelection && typeof saved.imageSelection === 'object') {
		let filteredImages = getState('filteredImages') || [];
		filteredImages = filteredImages.map((img) => {
			const key = `${img.src}|${img.type || (img.src && img.src.startsWith('data:') ? 'data' : 'url')}`;
			if (Object.prototype.hasOwnProperty.call(saved.imageSelection, key)) {
				return { ...img, checked: !!saved.imageSelection[key] };
			}
			return img;
		});
		setState('filteredImages', filteredImages);
	} else if (getState('autoDetectEnabled') !== false) {
		autoDetectRan = runAutoDetectAndApply();
	}

	// Restore download state & user preferences
	await DownloadView.restoreDownloadState(getState('currentTabId'));
	await DownloadView.restorePreferredFormat();

	// Restore preferred grid column density (2 or 3 cols)
	const gridColsToggle = document.getElementById('gridColsToggle');
	const gridColsLabel = document.getElementById('gridColsLabel');
	let currentCols = await getPreferredGridColumns();
	const applyGridCols = (cols) => {
		currentCols = Number(cols) === 2 ? 2 : 3;
		ImagesView.setGridColumns(currentCols);
		if (gridColsLabel) gridColsLabel.textContent = `${currentCols} col`;
		if (gridColsToggle) {
			gridColsToggle.setAttribute('aria-pressed', currentCols === 3 ? 'true' : 'false');
		}
	};
	applyGridCols(currentCols);
	if (gridColsToggle) {
		gridColsToggle.addEventListener('click', () => {
			const next = currentCols === 3 ? 2 : 3;
			applyGridCols(next);
			savePreferredGridColumns(next).catch(() => {});
		});
	}

	if (!autoDetectRan) {
		hideScanningOverlayIfIdle();
		imagesController();
	}

	// Sync URL filter input, dimension filter, and collapsible filter panel
	const queryInput = document.querySelector('#query');
	if (queryInput) queryInput.value = getState('query') || '';
	ImagesView.setSelectedDimensions(getState('selectedDimensionFilters') || []);
	updateActiveFilterIndicator();

	const toggleFiltersBtn = document.getElementById('toggleFiltersBtn');
	const filtersPanel = document.getElementById('filters_panel');
	const hasActiveFilters = Boolean((getState('query') || '').trim()) || (getState('selectedDimensionFilters') || []).length > 0;
	const setFiltersOpen = (open) => {
		if (!filtersPanel || !toggleFiltersBtn) return;
		filtersPanel.hidden = !open;
		toggleFiltersBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
		if (open && queryInput) {
			queryInput.focus();
		}
	};
	if (hasActiveFilters) {
		setFiltersOpen(true);
	}
	if (toggleFiltersBtn && filtersPanel) {
		toggleFiltersBtn.addEventListener('click', () => {
			setFiltersOpen(filtersPanel.hidden);
		});
	}

	const resetFiltersBtn = document.getElementById('resetFiltersBtn');
	if (resetFiltersBtn) {
		resetFiltersBtn.addEventListener('click', resetAllFiltersController);
	}

	// Sync auto-detect toggle and wire quick selection tools
	const autoDetectToggle = document.getElementById('autoDetectToggle');
	if (autoDetectToggle) {
		autoDetectToggle.checked = getState('autoDetectEnabled') !== false;
		autoDetectToggle.addEventListener('change', () => {
			const enabled = autoDetectToggle.checked;
			setState('autoDetectEnabled', enabled);
			persistAppliedFilters();
			if (enabled) {
				runAutoDetectAndApply();
			} else {
				setAllSelectedAndRender();
			}
		});
	}

	const autoScrollScanBtn = document.getElementById('autoScrollScanBtn');
	if (autoScrollScanBtn) {
		autoScrollScanBtn.addEventListener('click', () => {
			autoScrollPageAndAutoDetect();
		});
	}

	const autoDetectRescan = document.getElementById('autoDetectRescan');
	if (autoDetectRescan) {
		autoDetectRescan.addEventListener('click', () => {
			rescanPageAndAutoDetect();
		});
	}

	const invertBtn = document.getElementById('invertSelectionBtn');
	if (invertBtn) {
		invertBtn.addEventListener('click', () => {
			invertSelectionController();
		});
	}

	const clearSelBtn = document.getElementById('clearSelectionBtn');
	if (clearSelBtn) {
		clearSelBtn.addEventListener('click', () => {
			selectAllController(false);
		});
	}

	ImagesView.addHandlerRangeSelection(imagesRangeSelectionController);
	ImagesView.addHandlerSelection(imagesSelectionController);
	ImagesView.addHandlerDownloadSingleImage(downloadSingleImageController);
	ImagesView.addHandlerDimensionFilter(dimensionFilterController);
	SelectAllCheckBoxView.addHandlerSelectAll(selectAllController);
	DownloadView.addHandlerDownloader(downloaderController);
	SearchView.addHandlerSearch(searchController);
	SearchView.addHandlerClearSearch(clearSearchController);
};
