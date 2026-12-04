/**
 * Temporary MV3 declarativeNetRequest session rules for background image fetches.
 * Sends the page's Referer header, strips extension Origin, and sets an image Accept header
 * so hotlink-protected CDNs that already served <img> on the page don't return HTTP 403.
 * Works across Chrome, Brave, and Firefox MV3 (requires declarativeNetRequestWithHostAccess + host_permissions).
 */

const RULE_ID_MIN = 10000;
const RULE_ID_MAX = 19999;
let nextRuleId = RULE_ID_MIN;

function allocateRuleId() {
  const id = nextRuleId;
  nextRuleId = nextRuleId >= RULE_ID_MAX ? RULE_ID_MIN : nextRuleId + 1;
  return id;
}

function getDnrApi() {
  if (typeof browser !== 'undefined' && browser.declarativeNetRequest?.updateSessionRules) {
    return browser.declarativeNetRequest;
  }
  if (typeof chrome !== 'undefined' && chrome.declarativeNetRequest?.updateSessionRules) {
    return chrome.declarativeNetRequest;
  }
  return null;
}

/**
 * Convert a URL into an ASCII-safe declarativeNetRequest urlFilter.
 */
export function buildUrlFilter(targetUrl) {
  let asciiUrl = '';
  try {
    asciiUrl = new URL(targetUrl).href;
  } catch {
    return null;
  }
  // Strip fragment (never sent on wire)
  const hashIdx = asciiUrl.indexOf('#');
  if (hashIdx >= 0) {
    asciiUrl = asciiUrl.slice(0, hashIdx);
  }
  // DNR urlFilter must be pure ASCII
  if (/[^\x20-\x7E]/.test(asciiUrl)) {
    asciiUrl = encodeURI(asciiUrl).replace(/[^\x20-\x7E]/g, '*');
  }
  if (/[|*^]/.test(asciiUrl)) {
    return asciiUrl.replace(/[|*^]+/g, '*');
  }
  return `|${asciiUrl}|`;
}

/**
 * Build ordered Referer header candidates to match browser <img> loading behavior.
 * `null` represents explicitly removing the Referer header.
 *
 * @param {string} imageUrl
 * @param {string} [pageUrl]
 * @returns {Array<string|null>}
 */
export function buildRefererCandidates(imageUrl, pageUrl) {
  const candidates = [];
  const addUnique = (val) => {
    if (!candidates.includes(val)) candidates.push(val);
  };

  let imgOrigin = null;
  try {
    const u = new URL(imageUrl);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      imgOrigin = u.origin;
    }
  } catch {
    return [null];
  }

  let pageOrigin = null;
  let cleanPageUrl = null;
  if (pageUrl && typeof pageUrl === 'string') {
    try {
      const pu = new URL(pageUrl);
      if (pu.protocol === 'http:' || pu.protocol === 'https:') {
        pageOrigin = pu.origin;
        pu.hash = '';
        cleanPageUrl = pu.href;
      }
    } catch {
      // ignore invalid pageUrl
    }
  }

  if (pageOrigin && cleanPageUrl) {
    const pageOriginSlash = `${pageOrigin}/`;
    if (imgOrigin && pageOrigin === imgOrigin) {
      // Same-origin browsers send full page URL by default
      addUnique(cleanPageUrl);
      addUnique(pageOriginSlash);
    } else {
      // Cross-origin browsers default to strict-origin-when-cross-origin (origin + '/')
      addUnique(pageOriginSlash);
      addUnique(cleanPageUrl);
      if (imgOrigin) addUnique(`${imgOrigin}/`);
    }
  } else if (imgOrigin) {
    addUnique(`${imgOrigin}/`);
  }

  // Final fallback: no Referer header
  addUnique(null);
  return candidates;
}

/**
 * Execute an async function while a temporary session header-modification rule is active
 * for out-of-tab (service worker / background, tabId = -1) requests to `imageUrl`.
 *
 * @param {string} imageUrl
 * @param {string|null} refererValue - Referer URL string to set, or null to remove Referer
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withRequestHeadersRule(imageUrl, refererValue, fn) {
  const dnr = getDnrApi();
  if (!dnr) {
    return fn();
  }

  const urlFilter = buildUrlFilter(imageUrl);
  if (!urlFilter) {
    return fn();
  }

  const ruleId = allocateRuleId();
  const requestHeaders = [
    refererValue
      ? { header: 'Referer', operation: 'set', value: refererValue }
      : { header: 'Referer', operation: 'remove' },
    { header: 'Origin', operation: 'remove' },
    {
      header: 'Accept',
      operation: 'set',
      value: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    },
  ];

  const rule = {
    id: ruleId,
    priority: 10,
    action: {
      type: 'modifyHeaders',
      requestHeaders,
    },
    condition: {
      urlFilter,
      isUrlFilterCaseSensitive: false,
      tabIds: [-1],
      resourceTypes: ['xmlhttprequest', 'image', 'other'],
    },
  };

  let installed = false;
  try {
    await dnr.updateSessionRules({
      removeRuleIds: [ruleId],
      addRules: [rule],
    });
    installed = true;
  } catch (err) {
    console.warn('Could not install temporary header rule:', err?.message || err);
  }

  try {
    return await fn();
  } finally {
    if (installed) {
      await dnr.updateSessionRules({ removeRuleIds: [ruleId] }).catch(() => {});
    }
  }
}

/**
 * Remove any leftover temporary header rules (e.g. if service worker was terminated mid-fetch).
 */
export async function cleanupStaleHeaderRules() {
  const dnr = getDnrApi();
  if (!dnr?.getSessionRules) return;
  try {
    const existing = await dnr.getSessionRules();
    const staleIds = existing
      .map((r) => r.id)
      .filter((id) => id >= RULE_ID_MIN && id <= RULE_ID_MAX);
    if (staleIds.length > 0) {
      await dnr.updateSessionRules({ removeRuleIds: staleIds });
    }
  } catch (err) {
    console.warn('Could not clean up stale header rules:', err?.message || err);
  }
}

export function isDnrAvailable() {
  return getDnrApi() !== null;
}
