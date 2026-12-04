import {
  srcType,
  getBase64ImageMime,
  normalizeImageUrl,
  detectImageType,
  isLikelyHtml,
  bytesToBase64,
  parseBestSrcsetUrl,
} from '../popup/js/helpers';
import { getPaddedEntryName } from '../popup/js/archiveHelpers';
import {
  getPdfQualityPreset,
  normalizePdfPageSize,
  calculatePdfTargetDimensions,
  calculatePdfPageLayout,
  shouldPreferJpegForPng,
  shouldRetryWithFallbackQuality,
  formatFileSize,
} from '../popup/js/pdfHelpers';
import { jsPDF } from 'jspdf';
import FileSaver from 'file-saver';
import JSZip from 'jszip';

(function () {
  if (window.__comicsMangaDownloaderLoaded) {
    return;
  }
  window.__comicsMangaDownloaderLoaded = true;

  const LAZY_SRC_ATTRS = [
    'data-src',
    'data-original',
    'data-lazy-src',
    'data-actualsrc',
    'data-url',
    'data-full-src',
    'data-raw-src',
    'data-pagespeed-lazy-src',
    'data-echo',
    'data-cfsrc',
    'data-image',
  ];
  const LAZY_SRCSET_ATTRS = ['data-srcset', 'data-lazy-srcset', 'srcset'];
  const MAX_TOTAL_CANVAS_BYTES = 25 * 1024 * 1024; // Stay well below Chrome/Brave 64MB message cap

  const isPlaceholderSrc = (url, img) => {
    if (!url) return true;
    const trimmed = url.trim();
    if (!trimmed || trimmed === 'about:blank' || trimmed.startsWith('javascript:')) return true;
    if (trimmed.startsWith('data:image/')) {
      const w = img?.naturalWidth || 0;
      const h = img?.naturalHeight || 0;
      if (trimmed.startsWith('data:image/gif') || trimmed.startsWith('data:image/svg+xml')) {
        if (w <= 4 || h <= 4) return true;
      }
      // Tiny 1x1 / 2x2 transparent PNG/WebP spacer
      if (w > 0 && h > 0 && w <= 2 && h <= 2 && trimmed.length < 400) {
        return true;
      }
    }
    // Empty src="" resolves img.src to current page URL in browsers
    if (img && typeof location !== 'undefined') {
      const rawAttr = img.getAttribute('src');
      if ((!rawAttr || !rawAttr.trim()) && trimmed === location.href) {
        return true;
      }
    }
    return false;
  };

  const getBestSrcFromPictureOrSrcset = (img) => {
    // 1. Check <picture><source> siblings for highest-res candidate
    const picture = img.parentElement && img.parentElement.tagName === 'PICTURE' ? img.parentElement : null;
    if (picture) {
      const sources = picture.querySelectorAll('source');
      for (const source of sources) {
        for (const attr of LAZY_SRCSET_ATTRS) {
          const val = source.getAttribute(attr);
          const best = parseBestSrcsetUrl(val);
          if (best && !isPlaceholderSrc(best, img)) {
            return best;
          }
        }
      }
    }
    // 2. Check img's own data-srcset / srcset
    for (const attr of LAZY_SRCSET_ATTRS) {
      const val = img.getAttribute(attr);
      const best = parseBestSrcsetUrl(val);
      if (best && !isPlaceholderSrc(best, img)) {
        return best;
      }
    }
    return null;
  };

  const getBestImgSrc = (img) => {
    // Prefer lazy full-res attributes when primary src is empty or a placeholder
    const primary = img.currentSrc || img.src || '';
    const primaryValid = !isPlaceholderSrc(primary, img);

    for (const attr of LAZY_SRC_ATTRS) {
      const candidate = img.getAttribute(attr);
      if (candidate && candidate.trim() && !isPlaceholderSrc(candidate.trim(), img)) {
        // If primary isn't loaded yet or is a placeholder, take the lazy attribute immediately
        if (!primaryValid) {
          return candidate.trim();
        }
      }
    }

    const srcsetBest = getBestSrcFromPictureOrSrcset(img);
    if (srcsetBest) {
      return srcsetBest;
    }

    if (primaryValid) {
      return primary;
    }

    for (const attr of LAZY_SRC_ATTRS) {
      const candidate = img.getAttribute(attr);
      if (candidate && candidate.trim()) {
        return candidate.trim();
      }
    }
    return primary;
  };

  const extractImgDimensions = (img) => {
    if (img.complete && (img.naturalWidth || img.width)) {
      return {
        width: img.naturalWidth || img.width || 0,
        height: img.naturalHeight || img.height || 0,
      };
    }
    // Fallback to declared layout attributes for unloaded lazy images (>= 100px avoids 1x1 spacers)
    const attrW = parseInt(img.getAttribute('data-width') || img.getAttribute('width') || '0', 10);
    const attrH = parseInt(img.getAttribute('data-height') || img.getAttribute('height') || '0', 10);
    if (attrW >= 100 && attrH >= 100) {
      return { width: attrW, height: attrH };
    }
    return { width: 0, height: 0 };
  };

  const harvestImgElementIntoMap = (img, collectedMap, baseHref) => {
    if (!img || img.tagName !== 'IMG') return;
    const rawSrc = getBestImgSrc(img);
    const normalizedUrl = normalizeImageUrl(rawSrc, baseHref);
    if (normalizedUrl == null) return;

    const { width, height } = extractImgDimensions(img);
    const existing = collectedMap.get(normalizedUrl);
    if (existing) {
      // Upgrade dimensions in-place if image finished loading later during scroll
      if ((!existing.width || !existing.height) && width > 0 && height > 0) {
        existing.width = width;
        existing.height = height;
      }
      return;
    }

    collectedMap.set(normalizedUrl, {
      src: normalizedUrl,
      type: srcType(normalizedUrl),
      width,
      height,
      originalSrc: normalizedUrl,
    });
  };

  const harvestCanvases = (targetArray) => {
    const canvases = document.querySelectorAll('canvas');
    let totalCanvasBytes = 0;

    for (const canvas of canvases) {
      if (!canvas.width || !canvas.height) continue;
      if (totalCanvasBytes >= MAX_TOTAL_CANVAS_BYTES) break;
      try {
        // Export JPEG to keep message size compact; guards against tainted canvases & Brave Shields
        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        if (!dataUrl || dataUrl === 'data:,' || !dataUrl.startsWith('data:image/')) continue;
        if (totalCanvasBytes + dataUrl.length > MAX_TOTAL_CANVAS_BYTES) continue;
        totalCanvasBytes += dataUrl.length;
        targetArray.push({
          src: dataUrl,
          type: 'data',
          width: canvas.width,
          height: canvas.height,
        });
      } catch {
        // Tainted cross-origin canvas or restricted canvas read — skip safely without crashing scan
      }
    }
  };

  const fetchImages = function () {
    const collectedMap = new Map();
    const baseHref = typeof location !== 'undefined' ? location.href : '';

    document.querySelectorAll('img').forEach((img) => {
      harvestImgElementIntoMap(img, collectedMap, baseHref);
    });

    const images = Array.from(collectedMap.values());
    harvestCanvases(images);
    return images;
  };

  // --- Adaptive Auto-Scroll & Real-Time Image Harvester ---
  let isAutoScrolling = false;
  let autoScrollAbort = false;

  const findPrimaryScrollTarget = () => {
    const docEl = document.scrollingElement || document.documentElement || document.body;
    const winH = window.innerHeight || docEl?.clientHeight || 800;
    const docScrollable = Math.max(0, (docEl?.scrollHeight || 0) - winH);

    let bestEl = null;
    let bestScrollable = docScrollable;

    // Check if the reader uses an internal scrollable pane instead of window scroll
    const candidates = document.querySelectorAll('main, article, section, div');
    for (let i = 0; i < candidates.length && i < 250; i++) {
      const el = candidates[i];
      if (el.clientHeight < 240) continue;
      const diff = el.scrollHeight - el.clientHeight;
      if (diff <= bestScrollable + 300) continue;
      const style = window.getComputedStyle(el);
      if (style && (style.overflowY === 'auto' || style.overflowY === 'scroll' || style.overflowY === 'overlay')) {
        bestEl = el;
        bestScrollable = diff;
      }
    }

    if (bestEl) {
      return {
        getScrollTop: () => bestEl.scrollTop,
        getScrollLeft: () => bestEl.scrollLeft,
        setScroll: (top, left) => {
          bestEl.scrollTo({ top, left, behavior: 'instant' });
        },
        getMaxScroll: () => Math.max(0, bestEl.scrollHeight - bestEl.clientHeight),
        getViewportHeight: () => bestEl.clientHeight || winH,
      };
    }

    return {
      getScrollTop: () => window.scrollY || docEl?.scrollTop || 0,
      getScrollLeft: () => window.scrollX || docEl?.scrollLeft || 0,
      setScroll: (top, left) => {
        window.scrollTo({ top, left, behavior: 'instant' });
      },
      getMaxScroll: () => Math.max(0, (docEl?.scrollHeight || 0) - (window.innerHeight || winH)),
      getViewportHeight: () => window.innerHeight || winH,
    };
  };

  const hasPendingViewportImages = (viewportH) => {
    const imgs = document.querySelectorAll('img');
    for (const img of imgs) {
      const rect = img.getBoundingClientRect();
      if (rect.bottom < -150 || rect.top > viewportH + 350) continue;
      if (rect.width < 40 && rect.height < 40 && img.complete) continue;
      const src = getBestImgSrc(img);
      if (!src || isPlaceholderSrc(src, img) || !img.complete) {
        return true;
      }
    }
    return false;
  };

  const sendAutoScrollProgress = (progress, text, foundCount) => {
    browser.runtime
      .sendMessage({
        type: 'autoScrollProgress',
        progress,
        text,
        foundCount,
      })
      .catch(() => {});
  };

  const autoScrollAndFetchImages = async () => {
    if (isAutoScrolling) {
      return { images: fetchImages(), stopped: false };
    }

    isAutoScrolling = true;
    autoScrollAbort = false;

    const baseHref = typeof location !== 'undefined' ? location.href : '';
    const initialRouteKey =
      typeof location !== 'undefined' ? `${location.origin}${location.pathname}${location.search}` : '';

    const target = findPrimaryScrollTarget();
    const initialTop = target.getScrollTop();
    const initialLeft = target.getScrollLeft();
    const initialMaxScroll = target.getMaxScroll();
    // Guard against runaway infinite-scroll next-chapter feeds
    const maxAllowedScroll = Math.max(initialMaxScroll * 3.5, initialMaxScroll + 45000);
    const MAX_SCROLL_STEPS = 140;

    const collectedMap = new Map();
    const harvestVisibleDom = () => {
      document.querySelectorAll('img').forEach((img) => {
        harvestImgElementIntoMap(img, collectedMap, baseHref);
      });
    };

    // Initial harvest before moving scroll
    harvestVisibleDom();

    let observer = null;
    if (typeof MutationObserver === 'function' && document.body) {
      observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'attributes' && m.target?.tagName === 'IMG') {
            harvestImgElementIntoMap(m.target, collectedMap, baseHref);
          } else if (m.addedNodes && m.addedNodes.length > 0) {
            m.addedNodes.forEach((node) => {
              if (node.nodeType !== 1) return;
              if (node.tagName === 'IMG') {
                harvestImgElementIntoMap(node, collectedMap, baseHref);
              } else if (typeof node.querySelectorAll === 'function') {
                node.querySelectorAll('img').forEach((img) => {
                  harvestImgElementIntoMap(img, collectedMap, baseHref);
                });
              }
            });
          }
        }
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src', 'srcset', 'data-src', 'data-original', 'data-lazy-src'],
      });
    }

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    try {
      let currentPos = 0;
      target.setScroll(0, initialLeft);
      await sleep(120);
      harvestVisibleDom();

      for (let step = 0; step < MAX_SCROLL_STEPS; step++) {
        if (autoScrollAbort) break;

        // Stop immediately if infinite-scroll navigated to a different chapter URL
        if (initialRouteKey && typeof location !== 'undefined') {
          const nowRouteKey = `${location.origin}${location.pathname}${location.search}`;
          if (nowRouteKey !== initialRouteKey) {
            break;
          }
        }

        const viewportH = target.getViewportHeight();
        const liveMax = Math.min(target.getMaxScroll(), maxAllowedScroll);
        if (liveMax <= 0) break;

        const pct = Math.min(98, Math.max(5, Math.round((currentPos / liveMax) * 95)));
        sendAutoScrollProgress(
          pct,
          `Auto-scrolling page... ${pct}% (${collectedMap.size} images found)`,
          collectedMap.size,
        );

        await sleep(180);
        if (autoScrollAbort) break;

        // Adaptive wait: give newly triggered viewport images up to ~300ms extra to populate
        if (hasPendingViewportImages(viewportH)) {
          for (let waitTick = 0; waitTick < 4; waitTick++) {
            if (autoScrollAbort) break;
            await sleep(75);
            if (!hasPendingViewportImages(viewportH)) break;
          }
        }

        harvestVisibleDom();

        const updatedMax = Math.min(target.getMaxScroll(), maxAllowedScroll);
        if (currentPos >= updatedMax - 4) {
          break;
        }

        const stride = Math.max(280, Math.round(viewportH * 0.85));
        currentPos = Math.min(updatedMax, currentPos + stride);
        target.setScroll(currentPos, initialLeft);
      }

      harvestVisibleDom();
    } finally {
      if (observer) {
        observer.disconnect();
      }
      // Restore reader's original scroll position smoothly/instantly
      try {
        target.setScroll(initialTop, initialLeft);
      } catch {
        // ignore scroll restore errors
      }
      isAutoScrolling = false;
    }

    const images = Array.from(collectedMap.values());
    harvestCanvases(images);
    sendAutoScrollProgress(
      100,
      `Scan finished (${images.length} images found)`,
      images.length,
    );
    return { images, stopped: autoScrollAbort };
  };

  const fetchTitle = function () {
    return document.title;
  };

  const isSameOriginUrl = (url) => {
    try {
      const parsed = new URL(url, location.href);
      return parsed.origin === location.origin;
    } catch {
      return false;
    }
  };

  // Fetch image bytes directly inside the content script (works for blob: URLs, same-origin, and CORS-enabled CDNs with page Referer/cookies)
  const fetchImageInContentScript = async (imgSrc) => {
    let response;
    try {
      response = await fetch(imgSrc, { method: 'GET', credentials: 'include', cache: 'force-cache' });
    } catch {
      response = await fetch(imgSrc, { method: 'GET', credentials: 'include', cache: 'default' });
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength === 0) {
      throw new Error('Empty image body (0 bytes)');
    }
    const bytes = new Uint8Array(arrayBuffer);
    if (isLikelyHtml(bytes)) {
      throw new Error('Response is HTML instead of an image');
    }
    let mime = detectImageType(bytes);
    if (mime === 'unknown') {
      const ct = (response.headers.get('content-type') || '').toLowerCase();
      const ctMatch = ct.match(/image\/([a-z0-9+.-]+)/);
      if (ctMatch && ctMatch[1]) {
        mime = ctMatch[1] === 'jpg' ? 'jpeg' : ctMatch[1];
      } else {
        mime = 'jpeg';
      }
    }
    const base64 = bytesToBase64(bytes);
    return { data: `data:image/${mime};base64,${base64}`, mime };
  };

  const drawImgElementToDataUrl = (imgEl) => {
    const width = imgEl.naturalWidth || imgEl.width;
    const height = imgEl.naturalHeight || imgEl.height;
    if (!width || !height) {
      throw new Error('Image has zero dimensions');
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    // Fill white background so transparent PNG/WebP images don't render with black background in JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(imgEl, 0, 0);
    return { data: canvas.toDataURL('image/jpeg', 0.88), mime: 'jpeg' };
  };

  // Fallback: extract already-loaded DOM <img> via canvas
  const imageToBase64 = (imgSrc) => {
    return new Promise((resolve, reject) => {
      if (!imgSrc) {
        reject(new Error('Empty image URL'));
        return;
      }

      const allImgs = Array.from(document.querySelectorAll('img'));
      let imgElement = allImgs.find((img) => img.currentSrc === imgSrc || img.src === imgSrc);

      if (!imgElement) {
        try {
          const targetUrl = new URL(imgSrc, location.href);
          imgElement = allImgs.find((img) => {
            const candidate = img.currentSrc || img.src;
            if (!candidate) return false;
            try {
              const imgUrl = new URL(candidate, location.href);
              return imgUrl.origin === targetUrl.origin && imgUrl.pathname === targetUrl.pathname;
            } catch {
              return false;
            }
          });
        } catch {
          // ignore invalid URL
        }
      }

      if (!imgElement) {
        imgElement = allImgs.find((img) => {
          if (img.getAttribute('src') === imgSrc) return true;
          return LAZY_SRC_ATTRS.some((attr) => img.getAttribute(attr) === imgSrc);
        });
      }

      if (!imgElement) {
        const targetNoQuery = imgSrc.split('?')[0];
        if (targetNoQuery) {
          imgElement = allImgs.find((img) => {
            const candidate = (img.currentSrc || img.src || '').split('?')[0];
            return candidate !== '' && candidate === targetNoQuery;
          });
        }
      }

      if (imgElement) {
        if (!imgElement.complete || imgElement.naturalWidth === 0) {
          let settled = false;
          const finish = (fn) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            fn();
          };
          const onLoad = () => finish(() => {
            try {
              resolve(drawImgElementToDataUrl(imgElement));
            } catch (err) {
              reject(err);
            }
          });
          const onError = () => finish(() => reject(new Error('Image failed to load')));
          imgElement.addEventListener('load', onLoad, { once: true });
          imgElement.addEventListener('error', onError, { once: true });
          const timer = setTimeout(() => {
            if (imgElement.naturalWidth > 0) onLoad();
            else onError();
          }, 5000);
          return;
        }
        try {
          resolve(drawImgElementToDataUrl(imgElement));
        } catch (err) {
          reject(err);
        }
        return;
      }

      const img = new Image();
      img.crossOrigin = 'anonymous';
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Image load timeout'));
        }
      }, 5000);
      img.addEventListener('load', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          resolve(drawImgElementToDataUrl(img));
        } catch (err) {
          reject(err);
        }
      }, { once: true });
      img.addEventListener('error', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('Failed to load image'));
      }, { once: true });
      img.src = imgSrc;
    });
  };

  const fetchImageViaBackground = async (imgSrc, index) => {
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Background script request timed out')), 35000);
    });
    const response = await Promise.race([
      browser.runtime.sendMessage({
        method: 'fetchImage',
        src: imgSrc,
        index,
        pageUrl: typeof location !== 'undefined' ? location.href : '',
      }),
      timeoutPromise,
    ]);
    if (!response) {
      throw new Error('No response from background script');
    }
    if (response.error) {
      throw new Error(response.error);
    }
    if (response.data) {
      return { data: response.data, mime: response.mime || 'jpeg' };
    }
    throw new Error('Invalid response from background script');
  };

  /**
   * 3-tier fetch pipeline for reliable cross-browser image extraction (Chrome, Firefox, Brave):
   * - blob: URLs -> content-script fetch -> DOM canvas (never sent to background)
   * - Same-origin http(s): -> content-script fetch (original bytes + cookies/Referer) -> background -> DOM canvas
   * - Cross-origin http(s): -> background fetch (bypasses CORS, preserves original bytes, avoids Brave canvas farbling)
   *                         -> content-script fetch -> DOM canvas fallback
   */
  const resolveImageData = async (imageSrc, index) => {
    const errors = [];

    if (imageSrc.startsWith('blob:')) {
      try {
        return await fetchImageInContentScript(imageSrc);
      } catch (err) {
        errors.push(`blob fetch: ${err.message}`);
      }
      try {
        return await imageToBase64(imageSrc);
      } catch (err) {
        errors.push(`canvas: ${err.message}`);
      }
      throw new Error(errors.join('; '));
    }

    const tiers = isSameOriginUrl(imageSrc)
      ? [
          ['page fetch', () => fetchImageInContentScript(imageSrc)],
          ['background fetch', () => fetchImageViaBackground(imageSrc, index)],
          ['canvas', () => imageToBase64(imageSrc)],
        ]
      : [
          ['background fetch', () => fetchImageViaBackground(imageSrc, index)],
          ['page fetch', () => fetchImageInContentScript(imageSrc)],
          ['canvas', () => imageToBase64(imageSrc)],
        ];

    for (const [label, fn] of tiers) {
      try {
        const res = await fn();
        if (res && res.data) {
          return res;
        }
      } catch (err) {
        errors.push(`${label}: ${err?.message || 'failed'}`);
      }
    }

    throw new Error(errors.join(' | '));
  };

  const FETCH_CONCURRENCY = 4;

  const processImagesInContentScript = async (images, progressCallback) => {
    const checkedImages = images.filter((img) => img && img.checked);
    const total = checkedImages.length;
    if (total === 0) {
      return { processedImages: [], failedUrls: [] };
    }

    const orderedResults = new Array(total).fill(null);
    const failedUrls = [];
    let completed = 0;
    let nextIndex = 0;

    const reportProgress = () => {
      if (progressCallback && total > 0) {
        progressCallback(
          Math.round((completed / total) * 100),
          `Fetching images (${completed} / ${total})...`,
        );
      }
    };

    const worker = async () => {
      while (true) {
        const idx = nextIndex++;
        if (idx >= total) break;

        const { src, type, checked, originalSrc } = checkedImages[idx];
        const imageSrc = originalSrc || src;

        try {
          let imageData = null;
          let mime = null;

          if (type === 'url' || (type === 'data' && originalSrc && !originalSrc.startsWith('data:'))) {
            const image = await resolveImageData(imageSrc, idx);
            imageData = image.data;
            mime = image.mime || 'jpeg';
            if (!mime || mime === 'UNKNOWN') {
              const m = imageData.match(/data:image\/([^;]+)/i);
              mime = m ? (m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase()) : 'jpeg';
            }
          } else {
            mime = getBase64ImageMime(src) || 'jpeg';
            if (mime === 'jpg') mime = 'jpeg';
            imageData = src;
          }

          if (imageData && mime) {
            orderedResults[idx] = {
              src: imageData,
              mime,
              type,
              checked,
              originalUrl: imageSrc,
            };
          } else {
            failedUrls.push({ index: idx + 1, url: imageSrc, reason: 'Empty image data' });
          }
        } catch (err) {
          failedUrls.push({
            index: idx + 1,
            url: imageSrc,
            reason: err?.message || 'Unknown error',
          });
        } finally {
          completed++;
          reportProgress();
        }
      }
    };

    const workerCount = Math.min(FETCH_CONCURRENCY, total);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    const processedImages = [];
    for (let i = 0; i < orderedResults.length; i++) {
      if (orderedResults[i]) {
        processedImages.push({
          ...orderedResults[i],
          index: processedImages.length,
        });
      }
    }

    return { processedImages, failedUrls };
  };

  const sendDownloadProgress = (progress, text, downloadFormat, error = undefined, extra = null) => {
    const payload = {
      type: 'downloadProgress',
      progress,
      text,
      downloadFormat,
    };
    if (error !== undefined) {
      payload.error = error;
    }
    if (extra && typeof extra === 'object') {
      Object.assign(payload, extra);
    }
    browser.runtime.sendMessage(payload).catch(() => {});
  };

  const downloadAsArchive = async ({ fileName, downloadFormat, images }) => {
    const progressCallback = (progress, text, extra = null) => {
      sendDownloadProgress(progress, text, downloadFormat, undefined, extra);
    };

    progressCallback(5, 'Fetching selected images...');
    const imageProgressCallback = (progress, text) => {
      progressCallback(Math.max(5, Math.round(progress * 0.5)), text);
    };

    const { processedImages, failedUrls } = await processImagesInContentScript(images, imageProgressCallback);
    if (!processedImages || processedImages.length === 0) {
      const sampleReason = failedUrls.length ? ` (${failedUrls[0].reason})` : '';
      throw new Error(`No valid images to download.${sampleReason}`);
    }

    const total = processedImages.length;
    const zip = new JSZip();
    for (let i = 0; i < processedImages.length; i++) {
      const img = processedImages[i];
      const name = getPaddedEntryName(i, total, img.mime);
      const commaIdx = img.src.indexOf(',');
      const base64Data = commaIdx >= 0 ? img.src.slice(commaIdx + 1) : img.src;
      zip.file(name, base64Data, { base64: true });
      img.src = null; // Free memory incrementally on large chapters
      progressCallback(50 + Math.round(((i + 1) / total) * 44), `Packing image ${i + 1} / ${total}...`);
    }

    progressCallback(95, 'Finalizing archive...');
    const blob = await zip.generateAsync({ type: 'blob' });
    const ext = downloadFormat === 'cbz' ? '.cbz' : '.zip';
    const mimeType = downloadFormat === 'cbz' ? 'application/vnd.comicbook+zip' : 'application/zip';
    const blobWithMime = blob.slice(0, blob.size, mimeType);
    FileSaver.saveAs(blobWithMime, fileName + ext);

    const sizeLabel = formatFileSize(blobWithMime.size);
    const skippedNote = failedUrls.length > 0 ? ` · ${failedUrls.length} skipped` : '';
    progressCallback(
      100,
      `Saved ${sizeLabel} · ${total} ${total === 1 ? 'page' : 'pages'}${skippedNote}`,
      { fileSizeBytes: blobWithMime.size, pageCount: total, failedCount: failedUrls.length },
    );
  };

  const downloadUsingBrowser = function ({ fileName, images }) {
    // Build print layout safely using DOM APIs (no innerHTML / XSS risk)
    const head = document.createElement('head');

    const metaCharset = document.createElement('meta');
    metaCharset.setAttribute('charset', 'utf-8');
    head.appendChild(metaCharset);

    const metaViewport = document.createElement('meta');
    metaViewport.setAttribute('name', 'viewport');
    metaViewport.setAttribute('content', 'width=device-width, initial-scale=1');
    head.appendChild(metaViewport);

    const titleEl = document.createElement('title');
    titleEl.textContent = fileName || document.title || 'download';
    head.appendChild(titleEl);

    const styleEl = document.createElement('style');
    styleEl.textContent = `
      @page {
        size: A4;
        margin: 0;
      }
      body {
        background: rgb(204, 204, 204);
        margin: 0;
      }
      .cmd-print-page {
        background: white;
        width: 21cm;
        height: 29.7cm;
        display: block;
        margin: 0 auto 0.5cm auto;
        box-shadow: 0 0 0.5cm rgba(0, 0, 0, 0.5);
        page-break-after: always;
        break-after: page;
      }
      .cmd-print-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      @media print {
        body {
          background: white;
          margin: 0;
        }
        .cmd-print-page {
          margin: 0;
          box-shadow: none;
        }
      }
      .cmd-print-page img {
        width: 100%;
        height: 100%;
        object-fit: contain;
        display: block;
      }
    `;
    head.appendChild(styleEl);

    const body = document.createElement('body');
    const printDiv = document.createElement('div');
    printDiv.id = 'printDiv';

    const imgElements = [];
    for (const img of images) {
      const page = document.createElement('div');
      page.className = 'cmd-print-page';
      const imgEl = document.createElement('img');
      imgEl.src = img.originalSrc || img.src;
      page.appendChild(imgEl);
      printDiv.appendChild(page);
      imgElements.push(imgEl);
    }
    body.appendChild(printDiv);

    document.documentElement.replaceChildren(head, body);

    const waitImages = imgElements
      .filter((img) => !img.complete)
      .map(
        (img) =>
          new Promise((resolve) => {
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
          }),
      );

    Promise.all(waitImages).then(() => {
      window.print();
    });

    window.addEventListener(
      'afterprint',
      () => {
        window.location.reload();
      },
      { once: true },
    );
  };

  const decodeBlobToJpegDataUrl = async (blob, preset, sourceBytes = 0) => {
    const encodeCanvasToJpeg = (canvas, quality) => {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (!url || !url.startsWith('data:image/jpeg')) {
        throw new Error('Canvas JPEG export failed');
      }
      return url;
    };

    const drawToJpeg = (source, srcWidth, srcHeight) => {
      const target = calculatePdfTargetDimensions(srcWidth, srcHeight, preset);
      const canvas = document.createElement('canvas');
      canvas.width = target.width;
      canvas.height = target.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Could not acquire 2D canvas context');
      }
      // White background prevents transparent areas from turning black in JPEG
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, target.width, target.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, target.width, target.height);

      let jpegUrl = encodeCanvasToJpeg(canvas, preset.quality);
      let jpegBytes = estimateBase64Bytes(jpegUrl);

      // Adaptive guard: if a noisy/high-detail WebP/PNG converts to an unexpectedly large JPEG,
      // run one lighter pass at fallbackQuality and keep whichever is smaller.
      if (shouldRetryWithFallbackQuality(sourceBytes, jpegBytes, preset)) {
        try {
          const fallbackUrl = encodeCanvasToJpeg(canvas, preset.fallbackQuality);
          const fallbackBytes = estimateBase64Bytes(fallbackUrl);
          if (fallbackBytes > 0 && fallbackBytes < jpegBytes) {
            jpegUrl = fallbackUrl;
            jpegBytes = fallbackBytes;
          }
        } catch {
          // Keep primary JPEG export
        }
      }

      // Release backing canvas bitmap memory eagerly
      canvas.width = 0;
      canvas.height = 0;
      return { dataUrl: jpegUrl, bytes: jpegBytes, width: target.width, height: target.height };
    };

    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(blob);
        try {
          return drawToJpeg(bitmap, bitmap.width, bitmap.height);
        } finally {
          if (typeof bitmap.close === 'function') bitmap.close();
        }
      } catch {
        // Fall through to HTMLImageElement fallback (e.g. for SVG)
      }
    }

    const objectUrl = URL.createObjectURL(blob);
    try {
      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.addEventListener('load', () => {
          try {
            const w = img.naturalWidth || img.width;
            const h = img.naturalHeight || img.height;
            resolve(drawToJpeg(img, w, h));
          } catch (err) {
            reject(err);
          }
        }, { once: true });
        img.addEventListener('error', () => reject(new Error('Image element decode failed')), { once: true });
        img.src = objectUrl;
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const estimateBase64Bytes = (dataUrl) => {
    const idx = dataUrl.indexOf(';base64,');
    if (idx < 0) return 0;
    return Math.floor((dataUrl.length - idx - 8) * 0.75);
  };

  /**
   * Ensure image is in a compact format jsPDF embeds cleanly (JPEG /DCTDecode or Flate PNG).
   * Prevents PNG/WebP bloat inside jsPDF and applies the selected PDF quality preset.
   */
  const ensureSupportedForPdf = async (img, preset) => {
    const dataUrl = img.src;
    const urlForError = img.originalUrl || '(data URI)';
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      throw new Error(`Image is not a data URL: ${urlForError}`);
    }
    const base64 =
      dataUrl.indexOf(';base64,') >= 0
        ? dataUrl.split(';base64,')[1]
        : dataUrl.replace(/^data:[^,]+,/, '');
    if (!base64) {
      throw new Error(`Image data URL has no base64 payload: ${urlForError}`);
    }
    let bytes;
    try {
      const binary = atob(base64);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    } catch {
      throw new Error(`Image base64 decode failed: ${urlForError}`);
    }
    if (bytes.length === 0) {
      throw new Error(`Image response is empty (0 bytes): ${urlForError}`);
    }
    if (isLikelyHtml(bytes)) {
      const hexSnippet = Array.from(bytes.slice(0, 32))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(' ');
      throw new Error(
        `Image response is not a valid image (detected: text/html or challenge page). URL: ${urlForError}. First bytes (hex): ${hexSnippet}`,
      );
    }
    const detectedType = detectImageType(bytes);
    if (detectedType === 'jpeg') {
      if (preset.id !== 'original' && bytes.length > preset.reencodeThresholdBytes) {
        try {
          const jpegBlob = new Blob([bytes], { type: 'image/jpeg' });
          const encoded = await decodeBlobToJpegDataUrl(jpegBlob, preset, bytes.length);
          if (encoded.bytes > 0 && encoded.bytes < bytes.length) {
            return { src: encoded.dataUrl, mime: 'jpeg', width: encoded.width, height: encoded.height };
          }
        } catch {
          // Fall back to original JPEG
        }
      }
      const normalized = dataUrl.replace(/^data:image\/[^;]+;base64,/, 'data:image/jpeg;base64,');
      return { src: normalized, mime: 'jpeg' };
    }

    if (detectedType === 'png') {
      try {
        const pngBlob = new Blob([bytes], { type: 'image/png' });
        const encoded = await decodeBlobToJpegDataUrl(pngBlob, preset, bytes.length);
        if (shouldPreferJpegForPng(bytes.length, encoded.bytes, preset)) {
          return { src: encoded.dataUrl, mime: 'jpeg', width: encoded.width, height: encoded.height };
        }
      } catch {
        // Fall back to keeping the original PNG with Flate compression
      }
      const normalized = dataUrl.replace(/^data:image\/[^;]+;base64,/, 'data:image/png;base64,');
      return { src: normalized, mime: 'png' };
    }

    // webp / gif / avif / svg / unknown: decode and convert to compact JPEG via canvas
    const mimeMatch = dataUrl.match(/^data:(image\/[^;]+);/i);
    const mimeForBlob = detectedType !== 'unknown' ? `image/${detectedType}` : (mimeMatch ? mimeMatch[1] : 'image/png');
    const blob = new Blob([bytes], { type: mimeForBlob });
    try {
      const encoded = await decodeBlobToJpegDataUrl(blob, preset, bytes.length);
      return { src: encoded.dataUrl, mime: 'jpeg', width: encoded.width, height: encoded.height };
    } catch (decodeErr) {
      const snippet = Array.from(bytes.slice(0, 16))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(' ');
      throw new Error(
        `Image response is not a valid image (detected: ${detectedType}, decode failed). URL: ${urlForError}. First bytes (hex): ${snippet}. ${decodeErr?.message || ''}`,
      );
    }
  };

  const downloadUsingJSPdf = async function ({ fileName, images, pdfQuality, pdfPageSize }) {
    const preset = getPdfQualityPreset(pdfQuality);
    const pageSizeMode = normalizePdfPageSize(pdfPageSize);

    const generatePDFFromData = async (imagesData, progressCallback = null) => {
      if (!imagesData || imagesData.length === 0) {
        throw new Error('No image data provided for PDF generation');
      }

      let doc = pageSizeMode === 'a4'
        ? new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true })
        : null;
      let probeDoc = null;
      let pagesAdded = 0;

      for (let index = 0; index < imagesData.length; index++) {
        const img = imagesData[index];
        if (progressCallback) progressCallback(index + 1, imagesData.length);
        if (!img.src) {
          console.warn(`Skipping image ${index}: no src`);
          continue;
        }
        let normalized;
        try {
          normalized = await ensureSupportedForPdf(img, preset);
        } catch (err) {
          const url = img.originalUrl || '(unknown URL)';
          console.error(`Error normalizing image ${index} for PDF:`, err, { index, url, mime: img.mime });
          if (index === 0 && imagesData.length === 1) {
            throw new Error(`Failed to add image to PDF: ${err.message}`);
          }
          img.src = null;
          continue;
        }

        // Release raw source base64 immediately once normalized to keep RAM low
        img.src = null;

        try {
          let imgW = normalized.width || 0;
          let imgH = normalized.height || 0;
          if (!imgW || !imgH) {
            const inspector = doc || (probeDoc || (probeDoc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true })));
            const imgProps = inspector.getImageProperties(normalized.src);
            imgW = imgProps?.width || 0;
            imgH = imgProps?.height || 0;
          }
          if (!imgW || !imgH) {
            console.warn(`Skipping image ${index}: invalid image dimensions`);
            continue;
          }

          const layout = calculatePdfPageLayout(imgW, imgH, pageSizeMode);

          if (!doc) {
            doc = new jsPDF({
              orientation: layout.orientation,
              unit: 'mm',
              format: [layout.pageWidth, layout.pageHeight],
              compress: true,
            });
            probeDoc = null;
          } else if (pagesAdded > 0) {
            if (pageSizeMode === 'fit') {
              doc.addPage([layout.pageWidth, layout.pageHeight], layout.orientation);
            } else {
              doc.addPage('a4', 'p');
            }
          }

          const jsPdfCompression = normalized.mime === 'png' ? 'MEDIUM' : 'FAST';
          doc.addImage(
            normalized.src,
            normalized.mime.toUpperCase(),
            layout.x,
            layout.y,
            layout.drawWidth,
            layout.drawHeight,
            undefined,
            jsPdfCompression,
          );
          pagesAdded++;

          // Periodically yield to keep page responsive during large chapter builds
          if (pagesAdded % 4 === 0) {
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
        } catch (error) {
          const url = img.originalUrl || '(unknown URL)';
          console.error(`Error adding image ${index} to PDF:`, error, { url, mime: normalized.mime });
        }
      }

      if (!doc || pagesAdded === 0) {
        throw new Error('Could not add any valid images to the PDF.');
      }

      let blob = doc.output('blob');
      const fileSizeBytes = blob.size;

      // Firefox workaround to force blob download instead of opening inline PDF viewer
      // https://github.com/parallax/jsPDF/issues/3391#issuecomment-1133782322
      if (navigator.userAgent.toLowerCase().includes('firefox')) {
        blob = blob.slice(0, blob.size, 'application/octet-stream');
      }
      FileSaver.saveAs(blob, `${fileName}.pdf`);

      return { pagesAdded, fileSizeBytes };
    };

    const progressCallback = (progress, text, extra = null) => {
      sendDownloadProgress(progress, text, 'pdf', undefined, extra);
    };

    try {
      progressCallback(5, 'Fetching selected images...');

      const imageProgressCallback = (progress, text) => {
        progressCallback(Math.max(5, Math.round(progress * 0.7)), text);
      };
      const { processedImages, failedUrls } = await processImagesInContentScript(images, imageProgressCallback);

      if (processedImages.length === 0) {
        const sampleReason = failedUrls.length ? ` (${failedUrls[0].reason})` : '';
        throw new Error(`No valid images to download.${sampleReason}`);
      }

      const pdfProgressCallback = (current, total) => {
        // Keep below 97% until the file is actually saved so popup doesn't close prematurely
        const pdfProgress = 70 + Math.round((current / total) * 26); // 70-96%
        progressCallback(pdfProgress, `Compressing & adding page ${current} / ${total}...`);
      };

      const { pagesAdded, fileSizeBytes } = await generatePDFFromData(processedImages, pdfProgressCallback);
      progressCallback(98, 'Saving PDF file...');
      await new Promise((resolve) => setTimeout(resolve, 250));

      const sizeLabel = formatFileSize(fileSizeBytes);
      const skippedCount = failedUrls.length + Math.max(0, processedImages.length - pagesAdded);
      const skippedNote = skippedCount > 0 ? ` · ${skippedCount} skipped` : '';
      progressCallback(
        100,
        `Saved ${sizeLabel} · ${pagesAdded} ${pagesAdded === 1 ? 'page' : 'pages'}${skippedNote}`,
        { fileSizeBytes, pageCount: pagesAdded, failedCount: skippedCount },
      );
    } catch (error) {
      console.error('Error in downloadUsingJSPdf:', error);
      sendDownloadProgress(0, 'Download failed', 'pdf', error?.message || 'Download failed');
      throw error;
    }
  };

  const handler = function (data) {
    if (!data || typeof data !== 'object') return undefined;

    if (data.method === 'fetchImages') {
      return Promise.resolve(fetchImages());
    }

    if (data.method === 'autoScrollFetchImages') {
      return autoScrollAndFetchImages();
    }

    if (data.method === 'stopAutoScroll') {
      autoScrollAbort = true;
      return Promise.resolve({ stopped: true });
    }

    if (data.method === 'fetchTitle') {
      return Promise.resolve(fetchTitle());
    }

    if (data.method === 'fetchMeta') {
      return Promise.resolve({
        title: document.title,
        url: location.href,
      });
    }

    if (data.method === 'generatePDF') {
      const { fileName, images, downloadType, pdfQuality, pdfPageSize } = data;

      if (downloadType === 'browser') {
        try {
          downloadUsingBrowser({ fileName, images });
          return Promise.resolve('Page created successfully!');
        } catch (error) {
          console.error('Error in browser download:', error);
          return Promise.reject(error);
        }
      }
      if (downloadType === 'jspdf') {
        return (async () => {
          await downloadUsingJSPdf({ fileName, images, pdfQuality, pdfPageSize });
          return 'Pdf downloaded successfully!';
        })();
      }
    }

    if (data.method === 'generateArchive') {
      const { fileName, downloadFormat, images } = data;
      return (async () => {
        try {
          await downloadAsArchive({ fileName, downloadFormat, images });
          return 'Archive downloaded successfully!';
        } catch (error) {
          console.error('Error in archive download:', error);
          sendDownloadProgress(0, 'Download failed', downloadFormat, error?.message || 'Archive download failed');
          throw error;
        }
      })();
    }

    if (data.method === 'getImageData') {
      return (async () => {
        try {
          const res = await resolveImageData(data.src, 0);
          return res.data;
        } catch {
          return data.src;
        }
      })();
    }

    return undefined;
  };

  browser.runtime.onMessage.addListener(handler);
})();
