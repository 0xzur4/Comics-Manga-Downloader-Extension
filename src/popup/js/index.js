import { init } from './controller';
import { setState } from './model';
import DownloadView from './views/DownloadView';
import ImagesView from './views/ImagesView';

const RESTRICTED_PROTOCOLS = [
	'chrome://',
	'brave://',
	'edge://',
	'opera://',
	'vivaldi://',
	'about:',
	'moz-extension://',
	'chrome-extension://',
	'devtools://',
	'view-source:',
];

const hideOverlay = () => {
	const overlay = document.querySelector('#downloading_overlay');
	if (overlay) {
		overlay.classList.remove('show');
		overlay.classList.remove('show-close');
		overlay.style.display = '';
	}
	const appShell = document.querySelector('#app_shell');
	if (appShell) appShell.inert = false;
};

const showPopupStatusMessage = (message) => {
	hideOverlay();
	ImagesView.showError(message);
};

const setupHostPermissionBanner = async (onGranted) => {
	const banner = document.getElementById('permission_banner');
	const grantBtn = document.getElementById('grantPermissionBtn');
	if (!banner || !grantBtn || !browser.permissions?.contains) return;

	try {
		const hasAccess = await browser.permissions.contains({ origins: ['<all_urls>'] });
		if (hasAccess) {
			banner.classList.add('hidden');
			return;
		}
		banner.classList.remove('hidden');
		grantBtn.addEventListener('click', async () => {
			try {
				const granted = await browser.permissions.request({ origins: ['<all_urls>'] });
				if (granted) {
					banner.classList.add('hidden');
					if (typeof onGranted === 'function') onGranted();
				}
			} catch (err) {
				console.warn('Permission request failed:', err);
			}
		});
	} catch (err) {
		console.warn('Could not check host permissions:', err);
	}
};

const isRestrictedUrl = (tabUrl) => {
	const url = (tabUrl || '').toLowerCase();
	if (!url) return false;
	if (RESTRICTED_PROTOCOLS.some((proto) => url.startsWith(proto))) return true;
	if (
		url.includes('chrome.google.com/webstore') ||
		url.includes('chromewebstore.google.com') ||
		url.includes('addons.mozilla.org')
	) {
		return true;
	}
	return false;
};

const formatInjectionError = (tabUrl, err) => {
	const url = (tabUrl || '').toLowerCase();
	const msg = (err?.message || '').toLowerCase();

	if (
		RESTRICTED_PROTOCOLS.some((proto) => url.startsWith(proto) || msg.includes(proto)) ||
		msg.includes('cannot access a chrome') ||
		msg.includes('cannot access a brave')
	) {
		return 'Cannot scan browser internal pages (such as chrome://, brave://, about:, or New Tab). Open a normal website (http:// or https://) to download images.';
	}
	if (url.startsWith('file://') || msg.includes('file://')) {
		return 'Cannot access local file:// pages yet. Enable "Allow access to file URLs" in your browser extension settings.';
	}
	if (
		url.includes('chrome.google.com/webstore') ||
		url.includes('chromewebstore.google.com') ||
		url.includes('addons.mozilla.org') ||
		msg.includes('extensions gallery')
	) {
		return 'Browsers block extensions from running on extension store pages. Open a comic or manga webpage instead.';
	}
	return `Cannot scan this page: ${err?.message || 'Page is restricted by the browser.'}`;
};

(async function () {
	let activeTab = null;
	try {
		const tabs = await browser.tabs.query({ active: true, currentWindow: true });
		if (!tabs.length) {
			showPopupStatusMessage('No active tab found.');
			return;
		}
		activeTab = tabs[0];
		const tabId = activeTab.id;
		let pageUrl = activeTab.url || '';

		setState('currentTabId', tabId);
		await DownloadView.restoreDownloadState(tabId);

		// Check <all_urls> host permission (ungranted by default in Firefox MV3)
		setupHostPermissionBanner(() => {
			const rescanBtn = document.getElementById('autoDetectRescan');
			if (rescanBtn) rescanBtn.click();
		});

		// Bail out cleanly before calling scripting.executeScript on restricted browser pages
		if (isRestrictedUrl(pageUrl)) {
			if (!DownloadView.isDownloading) {
				showPopupStatusMessage(formatInjectionError(pageUrl, null));
			}
			return;
		}

		// Inject content script using Manifest V3 scripting API
		await browser.scripting.executeScript({
			target: { tabId },
			files: ['content.bundle.js'],
		});

		const images = await browser.tabs.sendMessage(tabId, { method: 'fetchImages' });
		let title = '';
		try {
			const meta = await browser.tabs.sendMessage(tabId, { method: 'fetchMeta' });
			title = meta?.title || '';
			if (!pageUrl && meta?.url) pageUrl = meta.url;
		} catch {
			title = (await browser.tabs.sendMessage(tabId, { method: 'fetchTitle' })) || '';
		}

		await init({ images: Array.isArray(images) ? images : [], title, pageUrl });
	} catch (e) {
		// Use console.warn instead of console.error so expected restricted-page errors (e.g. chrome://)
		// don't trigger a false red "Errors" badge in chrome://extensions or brave://extensions.
		console.warn('Popup could not scan active tab:', e?.message || e);
		if (!DownloadView.isDownloading) {
			showPopupStatusMessage(formatInjectionError(activeTab?.url, e));
		}
	}
})();
