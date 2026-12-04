/**
 * Controller tests for auto-detect toggle: default-on, persistence, OFF => no scan + all selected,
 * Rescan runs auto-detect even when OFF, toggling updates selection.
 */

const mockState = {};
const mockGetElementById = jest.fn().mockReturnValue({ textContent: '', style: { display: '' } });
const mockQuerySelector = jest.fn().mockReturnValue({ classList: { add: jest.fn(), remove: jest.fn() }, style: { display: '' } });
if (typeof global.document === 'undefined') {
	global.document = { getElementById: mockGetElementById, querySelector: mockQuerySelector };
}
const mockAutoDetectPages = jest.fn().mockReturnValue({
	confidence: 0.8,
	selected: [],
	reason: null,
});

jest.mock('../model', () => ({
	getState: (key) => mockState[key],
	setState: (key, value) => {
		mockState[key] = value;
	},
	initState: jest.fn(),
	getAppliedFiltersForPage: jest.fn(),
	saveAppliedFiltersForPage: jest.fn(),
	buildAppliedFiltersState: jest.fn(),
}));

jest.mock('../../../utils/autoDetectPages', () => ({
	autoDetectPages: (...args) => mockAutoDetectPages(...args),
}));

jest.mock('../views/ImagesView', () => ({ render: jest.fn(), default: {} }));
jest.mock('../views/SelectAllCheckBoxView', () => ({ render: jest.fn(), default: {} }));
jest.mock('../views/DownloadView', () => ({ render: jest.fn(), default: {} }));
jest.mock('../views/SearchView', () => ({}));

import {
	runAutoDetectAndApply,
	setAllSelectedAndRender,
	matchesUrlQuery,
	invertSelectionController,
	imagesRangeSelectionController,
	autoScrollPageAndAutoDetect,
} from '../controller';

describe('auto-detect controller', () => {
	const twoImages = [
		{ src: 'https://a.com/1.jpg', type: 'url', checked: true },
		{ src: 'https://a.com/2.jpg', type: 'url', checked: false },
	];

	beforeEach(() => {
		jest.clearAllMocks();
		Object.keys(mockState).forEach((k) => delete mockState[k]);
		mockState.filteredImages = [...twoImages];
		if (global.document) {
			global.document.getElementById = mockGetElementById;
			global.document.querySelector = mockQuerySelector;
		}
	});

	it('OFF => no auto scan: runAutoDetectAndApply(false) when autoDetectEnabled is false does not call autoDetectPages', () => {
		mockState.autoDetectEnabled = false;
		runAutoDetectAndApply(false);
		expect(mockAutoDetectPages).not.toHaveBeenCalled();
	});

	it('Rescan runs auto-detect even when OFF: runAutoDetectAndApply(true) when autoDetectEnabled is false calls autoDetectPages', () => {
		jest.useFakeTimers();
		mockState.autoDetectEnabled = false;
		runAutoDetectAndApply(true);
		jest.runAllTimers();
		expect(mockAutoDetectPages).toHaveBeenCalledWith(mockState.filteredImages);
		jest.useRealTimers();
	});

	it('When auto-detect ON, runAutoDetectAndApply(false) runs autoDetectPages', () => {
		jest.useFakeTimers();
		mockState.autoDetectEnabled = true;
		runAutoDetectAndApply(false);
		jest.runAllTimers();
		expect(mockAutoDetectPages).toHaveBeenCalledWith(mockState.filteredImages);
		jest.useRealTimers();
	});

	it('setAllSelectedAndRender sets all filteredImages to checked and persists', () => {
		mockState.currentPageUrl = 'https://example.com';
		setAllSelectedAndRender();
		const updated = mockState.filteredImages;
		expect(updated).toHaveLength(2);
		expect(updated.every((img) => img.checked === true)).toBe(true);
	});

	it('runAutoDetectAndApply with no filteredImages returns false and does not call autoDetectPages', () => {
		jest.useFakeTimers();
		mockState.filteredImages = [];
		mockState.autoDetectEnabled = true;
		const ran = runAutoDetectAndApply(false);
		jest.runAllTimers();
		expect(ran).toBe(false);
		expect(mockAutoDetectPages).not.toHaveBeenCalled();
		jest.useRealTimers();
	});
});

describe('matchesUrlQuery', () => {
	it('matches substrings case-insensitively anywhere in URL', () => {
		expect(matchesUrlQuery('https://cdn.example.com/Chapter-01/page_05.webp', 'chapter-01')).toBe(true);
		expect(matchesUrlQuery('https://cdn.example.com/Chapter-01/page_05.webp', 'page_05')).toBe(true);
		expect(matchesUrlQuery('https://cdn.example.com/Chapter-01/page_05.webp', 'missing')).toBe(false);
	});

	it('supports regular expressions and handles invalid regex gracefully', () => {
		expect(matchesUrlQuery('https://cdn.example.com/page_05.webp', 'page_\\d+\\.webp$')).toBe(true);
		expect(matchesUrlQuery('https://cdn.example.com/page_05.webp', '[unclosed(')).toBe(false);
	});
});

describe('selection convenience helpers', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockState.currentPageUrl = 'https://example.com/ch1';
		mockState.filteredImages = [
			{ src: 'https://a.com/1.jpg', type: 'url', checked: true },
			{ src: 'https://a.com/2.jpg', type: 'url', checked: false },
			{ src: 'https://a.com/3.jpg', type: 'url', checked: false },
			{ src: 'https://a.com/4.jpg', type: 'url', checked: true },
		];
	});

	it('invertSelectionController flips checked state of every filtered image', () => {
		invertSelectionController();
		expect(mockState.filteredImages.map((i) => i.checked)).toEqual([false, true, true, false]);
	});

	it('imagesRangeSelectionController applies checked state across an inclusive index range', () => {
		imagesRangeSelectionController(1, 2, true);
		expect(mockState.filteredImages.map((i) => i.checked)).toEqual([true, true, true, true]);

		imagesRangeSelectionController(3, 1, false);
		expect(mockState.filteredImages.map((i) => i.checked)).toEqual([true, false, false, false]);
	});

	it('autoScrollPageAndAutoDetect injects content script, requests autoScrollFetchImages, and triggers auto-detect', async () => {
		jest.useFakeTimers();
		mockState.currentTabId = 42;
		mockState.title = 'Chapter 10';
		const mockElementWithEvents = {
			textContent: '',
			disabled: false,
			style: { display: '' },
			classList: { add: jest.fn(), remove: jest.fn(), toggle: jest.fn() },
			addEventListener: jest.fn(),
			removeEventListener: jest.fn(),
		};
		global.document.getElementById = jest.fn().mockReturnValue(mockElementWithEvents);
		const harvested = [
			{ src: 'https://cdn.test/01.webp', type: 'url', width: 800, height: 1200 },
			{ src: 'https://cdn.test/02.webp', type: 'url', width: 800, height: 1200 },
		];
		mockState.images = harvested;

		global.browser = {
			scripting: { executeScript: jest.fn().mockResolvedValue([]) },
			tabs: { sendMessage: jest.fn().mockResolvedValue({ images: harvested, stopped: false }) },
			runtime: {
				onMessage: { addListener: jest.fn(), removeListener: jest.fn() },
			},
		};

		await autoScrollPageAndAutoDetect();
		jest.runAllTimers();

		expect(global.browser.scripting.executeScript).toHaveBeenCalledWith({
			target: { tabId: 42 },
			files: ['content.bundle.js'],
		});
		expect(global.browser.tabs.sendMessage).toHaveBeenCalledWith(42, { method: 'autoScrollFetchImages' });
		expect(mockAutoDetectPages).toHaveBeenCalled();

		delete global.browser;
		jest.useRealTimers();
	});
});
