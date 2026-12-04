import { getBase64ImageMime } from '../popup/js/helpers';
import { fetchImageWithRetry, DEFAULT_TIMEOUT_MS, DEFAULT_MAX_ATTEMPTS } from './imageFetch.js';
import { cleanupStaleHeaderRules } from './headerRules.js';

// Clean up any leftover temporary DNR session rules on startup/install
if (typeof browser !== 'undefined') {
  if (browser.runtime?.onInstalled) {
    browser.runtime.onInstalled.addListener(() => {
      cleanupStaleHeaderRules();
    });
  }
  if (browser.runtime?.onStartup) {
    browser.runtime.onStartup.addListener(() => {
      cleanupStaleHeaderRules();
    });
  }
}

const normalizeMimeFromDataUri = (dataUri, currentMime) => {
  let mime = currentMime;
  if (!mime || mime === 'UNKNOWN') {
    const mimeMatch = typeof dataUri === 'string' ? dataUri.match(/data:image\/([^;]+)/i) : null;
    if (mimeMatch && mimeMatch[1]) {
      mime = mimeMatch[1].toLowerCase();
      if (mime === 'jpg') mime = 'jpeg';
    } else {
      mime = 'jpeg';
    }
  }
  return mime === 'jpg' ? 'jpeg' : mime;
};

const getImagesData = async (images, progressCallback, pageUrl = '') => {
  const checkedImages = images.filter((img) => img.checked);
  const total = checkedImages.length;
  let processed = 0;

  const promises = images.map(async ({ src, type, checked }) => {
    if (!checked) {
      return null;
    }

    if (type === 'url') {
      let image = null;
      try {
        image = await runWithConcurrencyLimit(() => fetchImageInBackground(src, { pageUrl }));
      } catch (err) {
        console.error(`Error fetching image ${src} in background:`, err);
        processed++;
        if (progressCallback && total > 0) {
          const progress = Math.round((processed / total) * 100);
          progressCallback(progress, `Processing image ${processed} of ${total}...`);
        }
        return null;
      }

      if (!image || !image.data) {
        console.warn('Skipping image: invalid image data');
        processed++;
        if (progressCallback && total > 0) {
          const progress = Math.round((processed / total) * 100);
          progressCallback(progress, `Processing image ${processed} of ${total}...`);
        }
        return null;
      }

      const mime = normalizeMimeFromDataUri(image.data, image.mime);
      const normalizedData = image.data.startsWith('data:image/')
        ? image.data
        : image.data.replace(/^data:[^;]+/, `data:image/${mime}`);

      processed++;
      if (progressCallback && total > 0) {
        const progress = Math.round((processed / total) * 100);
        progressCallback(progress, `Processing image ${processed} of ${total}...`);
      }

      return {
        src: normalizedData,
        mime,
        type,
        checked,
      };
    }

    const mime = normalizeMimeFromDataUri(src, getBase64ImageMime(src));
    processed++;
    if (progressCallback && total > 0) {
      const progress = Math.round((processed / total) * 100);
      progressCallback(progress, `Processing image ${processed} of ${total}...`);
    }

    return { src, mime, type, checked };
  });

  const results = await Promise.all(promises);
  return results.filter((img) => img !== null);
};

// Single fetch path: robust fetch with retry, timeout, Referer handling, and validation.
const fetchImageInBackground = async (srcUrl, opts = {}) => {
  return fetchImageWithRetry(srcUrl, {
    timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxAttempts: opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    signal: opts.signal,
    pageUrl: opts.pageUrl,
  });
};

// Concurrency cap for in-flight fetchImage requests (avoids CDN throttling / partial responses)
const MAX_CONCURRENT_FETCHES = 6;
let activeFetches = 0;
const fetchQueue = [];

function runWithConcurrencyLimit(fn) {
  return new Promise((resolve, reject) => {
    const run = async () => {
      activeFetches++;
      try {
        resolve(await fn());
      } catch (err) {
        reject(err);
      } finally {
        activeFetches--;
        if (fetchQueue.length > 0) {
          const next = fetchQueue.shift();
          next();
        }
      }
    };
    if (activeFetches < MAX_CONCURRENT_FETCHES) run();
    else fetchQueue.push(run);
  });
}

const DOWNLOAD_STATE_BY_TAB_KEY = 'downloadStateByTab';
let storageWriteQueue = Promise.resolve();

const enqueueStorageUpdate = (updater) => {
  storageWriteQueue = storageWriteQueue
    .then(async () => {
      const result = await browser.storage.local.get(DOWNLOAD_STATE_BY_TAB_KEY);
      const byTab = { ...(result[DOWNLOAD_STATE_BY_TAB_KEY] || {}) };
      const changed = updater(byTab);
      if (changed !== false) {
        await browser.storage.local.set({ [DOWNLOAD_STATE_BY_TAB_KEY]: byTab });
      }
    })
    .catch((err) => {
      console.warn('Background script: storage state update failed:', err);
    });
  return storageWriteQueue;
};

const clearDownloadStateForTab = (tabId) => {
  if (tabId == null) return Promise.resolve();
  return enqueueStorageUpdate((byTab) => {
    if (!Object.prototype.hasOwnProperty.call(byTab, tabId)) return false;
    delete byTab[tabId];
    return true;
  });
};

const updateDownloadProgressForTab = (tabId, message) => {
  if (tabId == null) return Promise.resolve();
  return enqueueStorageUpdate((byTab) => {
    const existing = byTab[tabId] || {};
    byTab[tabId] = {
      isDownloading: true,
      progress: message.progress ?? existing.progress ?? 0,
      progressText: message.text || existing.progressText || 'Download in progress...',
      downloadComplete: false,
      downloadFormat: message.downloadFormat || existing.downloadFormat || 'cbz',
    };
    return true;
  });
};

// Handle messages from content script and popup.
// Returns a Promise for handled async requests (standard for Firefox MV3 + webextension-polyfill on Chrome/Brave).
browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || typeof message !== 'object') return undefined;

  if (message.type === 'downloadProgress') {
    const senderTabId = sender?.tab?.id ?? null;
    if (senderTabId != null) {
      if (message.progress >= 100 || message.error) {
        clearDownloadStateForTab(senderTabId);
      } else {
        updateDownloadProgressForTab(senderTabId, message);
      }
    }
    // Note: Do not re-broadcast; popup already receives runtime.sendMessage directly from content script with sender.tab.id.
    return undefined;
  }

  if (message.method === 'fetchImage') {
    const url = message.src;
    const index = message.index;
    const pageUrl = message.pageUrl || sender?.tab?.url || sender?.url || '';

    return (async () => {
      try {
        if (!url || typeof url !== 'string') {
          return { error: 'Invalid image URL', errorDetail: { url, index } };
        }
        const image = await runWithConcurrencyLimit(() => fetchImageInBackground(url, { pageUrl }));
        if (!image || !image.data) {
          return { error: 'Invalid image data', errorDetail: { url, index } };
        }
        const mime = normalizeMimeFromDataUri(image.data, image.mime);
        const data = image.data.startsWith('data:image/')
          ? image.data
          : image.data.replace(/^data:[^;]+/, `data:image/${mime}`);
        return { data, mime };
      } catch (error) {
        const detail = error?.detail || {};
        const indexLabel = index != null ? `image ${index + 1}` : 'image';
        const sizeInfo = detail.byteLength != null ? ` (${detail.byteLength} bytes)` : '';
        const attemptInfo = detail.attempt != null ? ` after ${detail.attempt} attempt(s)` : '';
        const errMsg = `${indexLabel}: ${error?.message || 'Unknown error'}${sizeInfo}${attemptInfo}`;
        console.warn('Background script: Error fetching image', url, error?.message, detail);
        return {
          error: errMsg,
          errorDetail: {
            url,
            index,
            byteLength: detail.byteLength,
            attempt: detail.attempt,
            reason: detail.reason,
          },
        };
      }
    })();
  }

  return undefined;
});

browser.runtime.onConnect.addListener((port) => {
  port.onMessage.addListener(async (data) => {
    if (data?.method === 'getImagesData') {
      const progressCallback = (progress, text) => {
        try {
          port.postMessage({ type: 'progress', progress, text });
        } catch {
          // Port may already be disconnected
        }
      };

      try {
        const images = await getImagesData(data.images, progressCallback, data.pageUrl || '');
        port.postMessage({ type: 'success', data: images });
      } catch (error) {
        console.error('Error processing images:', error);
        try {
          port.postMessage({ type: 'error', error: error.message });
        } catch {
          // Port may already be disconnected
        }
      }
    }
  });
});

// Clear download state if the user refreshes/navigates or closes the tab
browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    clearDownloadStateForTab(tabId);
  }
});

browser.tabs.onRemoved.addListener((tabId) => {
  clearDownloadStateForTab(tabId);
});
