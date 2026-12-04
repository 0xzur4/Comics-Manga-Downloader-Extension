/**
 * Robust image fetch with retry, timeout, Referer fallback (via MV3 DNR), and validation.
 * Only considers a fetch successful when response has non-empty bytes and valid image signature.
 */

import { buildRefererCandidates, withRequestHeadersRule, isDnrAvailable } from './headerRules.js';

export const DEFAULT_TIMEOUT_MS = 25000;
export const DEFAULT_MAX_ATTEMPTS = 3;

// Backoff delays (ms) for attempts 1, 2, 3 (first attempt has no delay)
const BACKOFF_MS = [250, 750, 1750];

const IMAGE_SIGNATURES = {
  jpeg: [0xff, 0xd8, 0xff],
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  gif: [0x47, 0x49, 0x46], // GIF
  webp: [0x52, 0x49, 0x46, 0x46], // RIFF - need to check bytes 8-11 for WEBP
};

function bytesMatch(bytes, offset, signature) {
  if (bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

function isLikelyHtmlBytes(bytes) {
  const n = Math.min(bytes.length, 512);
  let start = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
  }
  for (let i = start; i <= n - 4; i++) {
    if (bytes[i] === 0x3c) { // '<'
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];
      if (b1 === 0x21 && (b2 === 0x44 || b2 === 0x64) && (b3 === 0x4f || b3 === 0x6f)) return true; // <!DO / <!do
      if ((b1 === 0x68 || b1 === 0x48) && (b2 === 0x74 || b2 === 0x54) && (b3 === 0x6d || b3 === 0x4d)) return true; // <htm / <HTM
    }
  }
  return false;
}

/**
 * Validate arrayBuffer: non-empty, not HTML, and lightweight image signature sniff.
 * @returns {{ valid: boolean, mime: string, reason?: string }}
 */
export function validateImageBytes(arrayBuffer) {
  const byteLength = arrayBuffer.byteLength;
  if (byteLength === 0) {
    return { valid: false, mime: 'jpeg', reason: 'empty body (0 bytes)' };
  }

  const bytes = new Uint8Array(arrayBuffer);

  if (bytesMatch(bytes, 0, IMAGE_SIGNATURES.jpeg)) {
    return { valid: true, mime: 'jpeg' };
  }
  if (bytesMatch(bytes, 0, IMAGE_SIGNATURES.png)) {
    return { valid: true, mime: 'png' };
  }
  if (bytesMatch(bytes, 0, IMAGE_SIGNATURES.gif)) {
    return { valid: true, mime: 'gif' };
  }
  if (
    bytesMatch(bytes, 0, IMAGE_SIGNATURES.webp) &&
    byteLength >= 12 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return { valid: true, mime: 'webp' };
  }
  if (
    byteLength >= 12 &&
    bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === 'avif' || brand === 'avis') {
      return { valid: true, mime: 'avif' };
    }
  }

  if (isLikelyHtmlBytes(bytes)) {
    return { valid: false, mime: 'jpeg', reason: 'HTML response instead of image' };
  }

  // Unknown but non-empty: accept and default to jpeg (existing behavior)
  return { valid: true, mime: 'jpeg' };
}

/**
 * @param {number} status
 * @returns {boolean} true if we should retry (429 or 5xx)
 */
export function isRetryableStatus(status) {
  return status === 429 || (status >= 500 && status < 600);
}

/**
 * Sleep for ms with optional jitter (±20%).
 */
function sleep(ms, jitter = true) {
  const t = jitter ? ms * (0.8 + 0.4 * Math.random()) : ms;
  return new Promise((resolve) => setTimeout(resolve, Math.round(t)));
}

/**
 * Encode ArrayBuffer to base64 data URI using chunked conversion (avoids O(N^2) concat and stack overflow).
 */
export function arrayBufferToBase64DataUri(arrayBuffer, mime) {
  const bytes = new Uint8Array(arrayBuffer);
  const CHUNK_SIZE = 0x8000; // 32KB chunks
  const parts = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK_SIZE)));
  }
  const base64 = btoa(parts.join(''));
  const normalizedMime = mime === 'jpg' ? 'jpeg' : mime;
  return `data:image/${normalizedMime};base64,${base64}`;
}

/**
 * Optional decode check: createImageBitmap(blob). Rejects if image cannot be decoded.
 * Closes the bitmap immediately to avoid GPU/RAM memory leaks.
 */
async function decodeImageBlob(blob) {
  if (typeof createImageBitmap !== 'function') return;
  const bitmap = await createImageBitmap(blob);
  if (bitmap && typeof bitmap.close === 'function') {
    bitmap.close();
  }
}

async function fetchImageSingleStrategy(url, options = {}) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const signal = options.signal;
  const cacheMode = options.cache ?? 'default';

  let lastStatus = null;
  let lastByteLength = null;
  let lastReason = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timeoutId);
        const e = new Error('Image fetch cancelled');
        e.detail = { url, byteLength: lastByteLength, statusCode: lastStatus, attempt, reason: 'aborted' };
        throw e;
      }
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const fetchSignal = controller.signal;

    try {
      const startTime = Date.now();
      if (attempt > 1) {
        console.warn(`Background image fetch: retry attempt ${attempt}/${maxAttempts} for ${url}, reason: ${lastReason}`);
      }

      let response;
      try {
        response = await fetch(url, {
          method: 'GET',
          cache: cacheMode,
          credentials: 'include',
          signal: fetchSignal,
        });
      } catch (fetchErr) {
        if (fetchErr?.name !== 'AbortError') {
          response = await fetch(url, {
            method: 'GET',
            cache: cacheMode,
            credentials: 'omit',
            signal: fetchSignal,
          });
        } else {
          throw fetchErr;
        }
      }

      lastStatus = response.status;

      if (!response.ok) {
        const body = await response.arrayBuffer().catch(() => new ArrayBuffer(0));
        lastByteLength = body.byteLength;
        lastReason = `HTTP ${response.status}`;
        if (!isRetryableStatus(response.status)) {
          const err = new Error(`Image fetch failed: HTTP ${response.status}`);
          err.detail = { url, byteLength: lastByteLength, statusCode: response.status, attempt, reason: lastReason };
          throw err;
        }
        if (attempt === maxAttempts) {
          const err = new Error(`Image fetch failed after ${maxAttempts} attempts: ${lastReason}`);
          err.detail = { url, byteLength: lastByteLength, statusCode: response.status, attempt, reason: lastReason };
          throw err;
        }
        await sleep(BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]);
        continue;
      }

      const arrayBuffer = await response.arrayBuffer();
      lastByteLength = arrayBuffer.byteLength;

      const validation = validateImageBytes(arrayBuffer);
      if (!validation.valid) {
        lastReason = validation.reason || 'validation failed';
        if (attempt === maxAttempts) {
          const err = new Error(`Image fetch failed after ${maxAttempts} attempts: ${lastReason} (${lastByteLength} bytes)`);
          err.detail = { url, byteLength: lastByteLength, statusCode: lastStatus, attempt, reason: lastReason };
          throw err;
        }
        await sleep(BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]);
        continue;
      }

      // Optional decode check (catches corrupt/partial images)
      const blob = new Blob([arrayBuffer], { type: `image/${validation.mime}` });
      try {
        await decodeImageBlob(blob);
      } catch (decodeErr) {
        lastReason = `decode failed: ${decodeErr?.message || 'unknown'}`;
        if (attempt === maxAttempts) {
          const err = new Error(`Image fetch failed after ${maxAttempts} attempts: ${lastReason}`);
          err.detail = { url, byteLength: lastByteLength, statusCode: lastStatus, attempt, reason: lastReason };
          throw err;
        }
        await sleep(BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]);
        continue;
      }

      const data = arrayBufferToBase64DataUri(arrayBuffer, validation.mime);
      const elapsed = Date.now() - startTime;
      console.log(`Background image fetch: success in ${elapsed}ms, ${lastByteLength} bytes, mime: ${validation.mime}`);
      return { mime: validation.mime === 'jpg' ? 'jpeg' : validation.mime, data };
    } catch (err) {
      if (err?.name === 'AbortError') {
        if (!timedOut || signal?.aborted) {
          const e = new Error('Image fetch cancelled');
          e.detail = { url, byteLength: lastByteLength, statusCode: lastStatus, attempt, reason: 'aborted' };
          throw e;
        }
        lastReason = `timeout after ${timeoutMs}ms`;
      } else {
        lastReason = err?.message || 'network error';
      }

      // Do not retry on deterministic 4xx (except 429)
      if (err?.detail?.statusCode != null && !isRetryableStatus(err.detail.statusCode)) {
        throw err;
      }
      if (attempt === maxAttempts) {
        const e = new Error(`Image fetch failed after ${maxAttempts} attempts: ${lastReason}`);
        e.detail = { url, byteLength: lastByteLength ?? 0, statusCode: lastStatus, attempt, reason: lastReason };
        throw e;
      }
      await sleep(BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]);
    } finally {
      clearTimeout(timeoutId);
      if (signal) {
        signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  const err = new Error(`Image fetch failed after ${maxAttempts} attempts: ${lastReason}`);
  err.detail = { url, byteLength: lastByteLength ?? 0, statusCode: lastStatus, attempt: maxAttempts, reason: lastReason };
  throw err;
}

/**
 * Fetch image with timeout, retries, validation, and automatic Referer header handling via MV3 DNR.
 * If the primary Referer receives HTTP 403 (hotlink protection), tries alternate Referer strategies
 * (e.g. page origin, full page URL, image origin, no Referer) with cache bypass.
 *
 * @param {string} url
 * @param {{ timeoutMs?: number, maxAttempts?: number, signal?: AbortSignal, pageUrl?: string }} options
 * @returns {Promise<{ mime: string, data: string }>}
 */
export async function fetchImageWithRetry(url, options = {}) {
  const useHeaderRules = isDnrAvailable() && (options.pageUrl || /^https?:\/\//i.test(url));
  if (!useHeaderRules) {
    return fetchImageSingleStrategy(url, options);
  }

  const refererCandidates = buildRefererCandidates(url, options.pageUrl);
  let lastError = null;

  for (let i = 0; i < refererCandidates.length; i++) {
    const referer = refererCandidates[i];
    // Use no-store on alternate Referer attempts so browser doesn't replay a cached 403 response
    const cacheMode = i === 0 ? 'no-cache' : 'no-store';
    try {
      return await withRequestHeadersRule(url, referer, () =>
        fetchImageSingleStrategy(url, { ...options, cache: cacheMode }),
      );
    } catch (err) {
      lastError = err;
      const status = err?.detail?.statusCode;
      // Only fall back to alternate Referer strategies when server rejects with 403 or 401
      if (status !== 403 && status !== 401) {
        throw err;
      }
    }
  }

  throw lastError;
}
