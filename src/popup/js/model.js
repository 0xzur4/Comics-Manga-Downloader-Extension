import {
	VALID_PDF_QUALITIES,
	DEFAULT_PDF_QUALITY,
	VALID_PDF_PAGE_SIZES,
	DEFAULT_PDF_PAGE_SIZE,
} from './pdfHelpers';

const state = {
	data: {
		title: '',
		images: [],
		filteredImages: [],
		query: '',
		imageDimensions: {}, // Store dimensions by image key (src|type): { 'url1|url': '100x200', ... }
		selectedDimensionFilters: [], // Currently selected dimension filters (array for multiple selection)
		autoDetectEnabled: true,
		currentTabId: null,
		currentPageUrl: '',
	},
};

export const setState = (key, value) => {
	state.data[key] = value;
	return value;
};

export const getState = (key) => {
	return Object.prototype.hasOwnProperty.call(state.data, key) ? state.data[key] : null;
};

export const initState = ({ images, title }) => {
	const safeImages = Array.isArray(images) ? images : [];
	setState('title', title || '');
	setState('images', safeImages);
	setState(
		'filteredImages',
		safeImages.map((img) => {
			const { src, type, originalSrc, width, height } = img;
			const result = {
				src,
				type,
				checked: true,
			};
			if (originalSrc) result.originalSrc = originalSrc;
			if (width) result.width = width;
			if (height) result.height = height;
			return result;
		}),
	);

	// Populate imageDimensions from content script data so dimension filter works on restore
	const imageDimensions = {};
	safeImages.forEach((img) => {
		const w = img.width;
		const h = img.height;
		if (w != null && h != null && Number(w) > 0 && Number(h) > 0) {
			const imgType = img.type || (img.src && img.src.startsWith('data:') ? 'data' : 'url');
			const key = `${img.src}|${imgType}`;
			imageDimensions[key] = `${Number(w)}x${Number(h)}`;
		}
	});
	setState('imageDimensions', imageDimensions);
	setState('selectedDimensionFilters', []);

	return true;
};

// Storage functions for persisting download state per tab (each tab has its own download state)
const DOWNLOAD_STATE_BY_TAB_KEY = 'downloadStateByTab';
let downloadStateWriteQueue = Promise.resolve();

// Get the storage API (browser.storage or chrome.storage)
const getStorage = () => {
	if (typeof browser !== 'undefined' && browser.storage) {
		return browser.storage.local;
	}
	if (typeof chrome !== 'undefined' && chrome.storage) {
		return chrome.storage.local;
	}
	console.error('Storage API not available');
	return null;
};

const enqueueDownloadStateWrite = (updater) => {
	downloadStateWriteQueue = downloadStateWriteQueue
		.then(async () => {
			const storage = getStorage();
			if (!storage) return;
			const result = await storage.get(DOWNLOAD_STATE_BY_TAB_KEY);
			const byTab = { ...(result[DOWNLOAD_STATE_BY_TAB_KEY] || {}) };
			updater(byTab);
			await storage.set({ [DOWNLOAD_STATE_BY_TAB_KEY]: byTab });
		})
		.catch((error) => {
			console.error('Error updating download state:', error);
		});
	return downloadStateWriteQueue;
};

export const saveDownloadState = async (tabId, tabState) => {
	if (tabId == null) return;
	await enqueueDownloadStateWrite((byTab) => {
		byTab[tabId] = tabState;
	});
};

export const getDownloadState = async (tabId) => {
	try {
		const storage = getStorage();
		if (!storage) {
			console.warn('Storage not available, cannot get download state');
			return null;
		}
		const result = await storage.get(DOWNLOAD_STATE_BY_TAB_KEY);
		const byTab = result[DOWNLOAD_STATE_BY_TAB_KEY] || {};
		return byTab[tabId] || null;
	} catch (error) {
		console.error('Error getting download state:', error);
		return null;
	}
};

export const clearDownloadState = async (tabId) => {
	if (tabId == null) return;
	await enqueueDownloadStateWrite((byTab) => {
		delete byTab[tabId];
	});
};

// Per-page applied filters and image selection (URL filter, dimension filter, checked state)
const APPLIED_FILTERS_STORAGE_KEY = 'appliedFiltersByPage';
const MAX_STORED_PAGES = 100;

export const getAppliedFiltersForPage = async (pageUrl) => {
	try {
		const storage = getStorage();
		if (!storage) return null;
		const result = await storage.get(APPLIED_FILTERS_STORAGE_KEY);
		const byPage = result[APPLIED_FILTERS_STORAGE_KEY] || {};
		return byPage[pageUrl] || null;
	} catch (error) {
		console.error('Error getting applied filters for page:', error);
		return null;
	}
};

export const saveAppliedFiltersForPage = async (pageUrl, data) => {
	try {
		const storage = getStorage();
		if (!storage) return;
		const result = await storage.get(APPLIED_FILTERS_STORAGE_KEY);
		const byPage = { ...(result[APPLIED_FILTERS_STORAGE_KEY] || {}) };
		byPage[pageUrl] = data;
		// Keep storage bounded so chrome.storage.local does not fill up with old pages
		const keys = Object.keys(byPage);
		if (keys.length > MAX_STORED_PAGES) {
			const excess = keys.length - MAX_STORED_PAGES;
			for (let i = 0; i < excess; i++) {
				if (keys[i] !== pageUrl) delete byPage[keys[i]];
			}
		}
		await storage.set({ [APPLIED_FILTERS_STORAGE_KEY]: byPage });
	} catch (error) {
		console.error('Error saving applied filters for page:', error);
	}
};

// User's preferred "Download as" format (global; cbz / pdf / zip)
const PREFERRED_DOWNLOAD_FORMAT_KEY = 'preferredDownloadFormat';
export const VALID_FORMATS = ['cbz', 'pdf', 'zip'];
export const DEFAULT_DOWNLOAD_FORMAT = 'cbz';

const PREFERRED_PDF_QUALITY_KEY = 'preferredPdfQuality';
const PREFERRED_PDF_PAGE_SIZE_KEY = 'preferredPdfPageSize';
const PREFERRED_GRID_COLUMNS_KEY = 'preferredGridColumns';
export const VALID_GRID_COLUMNS = [2, 3];
export const DEFAULT_GRID_COLUMNS = 3;
export {
	VALID_PDF_QUALITIES,
	DEFAULT_PDF_QUALITY,
	VALID_PDF_PAGE_SIZES,
	DEFAULT_PDF_PAGE_SIZE,
};

export const getPreferredDownloadFormat = async () => {
	try {
		const storage = getStorage();
		if (!storage) return DEFAULT_DOWNLOAD_FORMAT;
		const result = await storage.get(PREFERRED_DOWNLOAD_FORMAT_KEY);
		const value = result[PREFERRED_DOWNLOAD_FORMAT_KEY];
		if (value && VALID_FORMATS.includes(value)) return value;
		return DEFAULT_DOWNLOAD_FORMAT;
	} catch (error) {
		console.error('Error getting preferred download format:', error);
		return DEFAULT_DOWNLOAD_FORMAT;
	}
};

export const savePreferredDownloadFormat = async (format) => {
	if (!format || !VALID_FORMATS.includes(format)) return;
	try {
		const storage = getStorage();
		if (!storage) return;
		await storage.set({ [PREFERRED_DOWNLOAD_FORMAT_KEY]: format });
	} catch (error) {
		console.error('Error saving preferred download format:', error);
	}
};

export const getPreferredPdfQuality = async () => {
	try {
		const storage = getStorage();
		if (!storage) return DEFAULT_PDF_QUALITY;
		const result = await storage.get(PREFERRED_PDF_QUALITY_KEY);
		const value = result[PREFERRED_PDF_QUALITY_KEY];
		if (value && VALID_PDF_QUALITIES.includes(value)) return value;
		return DEFAULT_PDF_QUALITY;
	} catch (error) {
		console.error('Error getting preferred PDF quality:', error);
		return DEFAULT_PDF_QUALITY;
	}
};

export const savePreferredPdfQuality = async (quality) => {
	if (!quality || !VALID_PDF_QUALITIES.includes(quality)) return;
	try {
		const storage = getStorage();
		if (!storage) return;
		await storage.set({ [PREFERRED_PDF_QUALITY_KEY]: quality });
	} catch (error) {
		console.error('Error saving preferred PDF quality:', error);
	}
};

export const getPreferredPdfPageSize = async () => {
	try {
		const storage = getStorage();
		if (!storage) return DEFAULT_PDF_PAGE_SIZE;
		const result = await storage.get(PREFERRED_PDF_PAGE_SIZE_KEY);
		const value = result[PREFERRED_PDF_PAGE_SIZE_KEY];
		if (value && VALID_PDF_PAGE_SIZES.includes(value)) return value;
		return DEFAULT_PDF_PAGE_SIZE;
	} catch (error) {
		console.error('Error getting preferred PDF page size:', error);
		return DEFAULT_PDF_PAGE_SIZE;
	}
};

export const savePreferredPdfPageSize = async (pageSize) => {
	if (!pageSize || !VALID_PDF_PAGE_SIZES.includes(pageSize)) return;
	try {
		const storage = getStorage();
		if (!storage) return;
		await storage.set({ [PREFERRED_PDF_PAGE_SIZE_KEY]: pageSize });
	} catch (error) {
		console.error('Error saving preferred PDF page size:', error);
	}
};

export const getPreferredGridColumns = async () => {
	try {
		const storage = getStorage();
		if (!storage) return DEFAULT_GRID_COLUMNS;
		const result = await storage.get(PREFERRED_GRID_COLUMNS_KEY);
		const value = Number(result[PREFERRED_GRID_COLUMNS_KEY]);
		if (VALID_GRID_COLUMNS.includes(value)) return value;
		return DEFAULT_GRID_COLUMNS;
	} catch (error) {
		console.error('Error getting preferred grid columns:', error);
		return DEFAULT_GRID_COLUMNS;
	}
};

export const savePreferredGridColumns = async (columns) => {
	const value = Number(columns);
	if (!VALID_GRID_COLUMNS.includes(value)) return;
	try {
		const storage = getStorage();
		if (!storage) return;
		await storage.set({ [PREFERRED_GRID_COLUMNS_KEY]: value });
	} catch (error) {
		console.error('Error saving preferred grid columns:', error);
	}
};

/** Build current applied filter + image selection state for persistence */
export const buildAppliedFiltersState = () => {
	const query = getState('query') || '';
	const selectedDimensionFilters = getState('selectedDimensionFilters') || [];
	const autoDetectEnabled = getState('autoDetectEnabled');
	const filteredImages = getState('filteredImages') || [];
	const imageSelection = {};
	filteredImages.forEach((img) => {
		const key = `${img.src}|${img.type || (img.src && img.src.startsWith('data:') ? 'data' : 'url')}`;
		imageSelection[key] = !!img.checked;
	});
	return { query, selectedDimensionFilters, imageSelection, autoDetectEnabled };
};
