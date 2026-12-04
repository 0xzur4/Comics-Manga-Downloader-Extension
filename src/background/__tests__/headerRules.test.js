import {
  buildUrlFilter,
  buildRefererCandidates,
  withRequestHeadersRule,
  cleanupStaleHeaderRules,
} from '../headerRules.js';
import { fetchImageWithRetry } from '../imageFetch.js';

describe('headerRules', () => {
  afterEach(() => {
    delete global.browser;
    delete global.chrome;
  });

  describe('buildUrlFilter', () => {
    it('wraps exact ASCII URLs with start/end anchors', () => {
      expect(buildUrlFilter('https://cdn.example.com/manga/001.jpg')).toBe('|https://cdn.example.com/manga/001.jpg|');
    });

    it('strips URL fragments and escapes special DNR characters', () => {
      expect(buildUrlFilter('https://cdn.example.com/img.jpg?a=1#frag')).toBe('|https://cdn.example.com/img.jpg?a=1|');
      expect(buildUrlFilter('https://cdn.example.com/img.jpg?a=1|2')).toBe('https://cdn.example.com/img.jpg?a=1*2');
    });

    it('percent-encodes non-ASCII paths to valid ASCII', () => {
      const filter = buildUrlFilter('https://cdn.example.com/漫画/01.jpg');
      expect(/^[\x20-\x7E]+$/.test(filter)).toBe(true);
    });
  });

  describe('buildRefererCandidates', () => {
    it('prioritizes page origin slash, full page URL, image origin, then null for cross-origin images', () => {
      const candidates = buildRefererCandidates(
        'https://cdn.images.net/ch1/001.webp',
        'https://reader.example.com/series/ch-1#page=2',
      );
      expect(candidates).toEqual([
        'https://reader.example.com/',
        'https://reader.example.com/series/ch-1',
        'https://cdn.images.net/',
        null,
      ]);
    });

    it('prioritizes full page URL for same-origin images', () => {
      const candidates = buildRefererCandidates(
        'https://reader.example.com/img/001.jpg',
        'https://reader.example.com/series/ch-1',
      );
      expect(candidates).toEqual([
        'https://reader.example.com/series/ch-1',
        'https://reader.example.com/',
        null,
      ]);
    });
  });

  describe('withRequestHeadersRule & HTTP 403 Referer fallback', () => {
    it('installs and removes a session DNR rule around the callback', async () => {
      const updateSessionRules = jest.fn().mockResolvedValue(undefined);
      global.browser = { declarativeNetRequest: { updateSessionRules } };

      const result = await withRequestHeadersRule(
        'https://cdn.example.com/01.jpg',
        'https://reader.example.com/',
        async () => 'ok',
      );

      expect(result).toBe('ok');
      expect(updateSessionRules).toHaveBeenCalledTimes(2);
      const addCall = updateSessionRules.mock.calls[0][0];
      expect(addCall.addRules).toHaveLength(1);
      expect(addCall.addRules[0].condition.tabIds).toEqual([-1]);
      expect(addCall.addRules[0].action.requestHeaders).toEqual(
        expect.arrayContaining([
          { header: 'Referer', operation: 'set', value: 'https://reader.example.com/' },
          { header: 'Origin', operation: 'remove' },
        ]),
      );
      const removeCall = updateSessionRules.mock.calls[1][0];
      expect(removeCall.removeRuleIds).toEqual([addCall.addRules[0].id]);
    });

    it('falls back through Referer candidates when server returns HTTP 403', async () => {
      const updateSessionRules = jest.fn().mockResolvedValue(undefined);
      global.browser = { declarativeNetRequest: { updateSessionRules } };

      const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0x01, 0x02, 0x03]);
      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 403,
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(4543)),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          arrayBuffer: () => Promise.resolve(jpegBytes.buffer.slice(0)),
        });

      const res = await fetchImageWithRetry('https://cdn.images.net/001.jpg', {
        maxAttempts: 1,
        timeoutMs: 5000,
        pageUrl: 'https://reader.example.com/ch1',
      });

      expect(res.mime).toBe('jpeg');
      expect(global.fetch).toHaveBeenCalledTimes(2);
      // 2 strategies x (1 add + 1 remove) = 4 session rule updates
      expect(updateSessionRules).toHaveBeenCalledTimes(4);
      const firstRule = updateSessionRules.mock.calls[0][0].addRules[0];
      const secondRule = updateSessionRules.mock.calls[2][0].addRules[0];
      expect(firstRule.action.requestHeaders[0].value).toBe('https://reader.example.com/');
      expect(secondRule.action.requestHeaders[0].value).toBe('https://reader.example.com/ch1');
    });

    it('cleans up leftover rules in the managed ID range', async () => {
      const updateSessionRules = jest.fn().mockResolvedValue(undefined);
      const getSessionRules = jest.fn().mockResolvedValue([{ id: 5 }, { id: 10002 }, { id: 15000 }]);
      global.browser = { declarativeNetRequest: { updateSessionRules, getSessionRules } };

      await cleanupStaleHeaderRules();
      expect(updateSessionRules).toHaveBeenCalledWith({ removeRuleIds: [10002, 15000] });
    });
  });
});
