import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getLatestNews, normalizeNewsApiUrl, resolveNewsApiUrl, hasSameOriginNewsRoute, NEWS_FEED_URL, NEWS_DEFAULT_LIMIT,
  SAME_ORIGIN_NEWS_PATH,
} from '../../src/core/services/NewsService';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const NOW = Date.parse('2026-12-10T12:00:00Z');
const CACHE_STORAGE_KEY = '@f1fan_cache_news_v1_motorsport_f1_es';
const BACKEND = 'https://f1fan-api.example.test';
const WEB_NO_BACKEND = { apiUrl: '', platform: 'web' };
const NATIVE_NO_BACKEND = { apiUrl: '', platform: 'ios' };
const NATIVE_WITH_BACKEND = { apiUrl: BACKEND, platform: 'android' };
const PROXY_URL = `${BACKEND}/api/news/f1?lang=es`;
const originalFetch = global.fetch;

// Synthetic RSS (test data, not real headlines).
const feedXml = count => `<rss version="2.0"><channel>${Array.from({ length: count }, (_, i) => `
  <item>
    <title><![CDATA[Headline ${i + 1}]]></title>
    <link>https://es.motorsport.com/f1/news/test-${i + 1}/</link>
    <pubDate>Thu, 10 Dec 2026 10:00:00 +0000</pubDate>
    <enclosure url="https://cdn-1.motorsport.com/images/test-${i + 1}.jpg" type="image/jpeg"/>
  </item>`).join('')}</channel></rss>`;

const textResponse = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => body });

async function seedCache({ guardadoEn, titles = ['Saved headline'] }) {
  const items = titles.map((title, i) => ({
    id: `https://es.motorsport.com/f1/news/saved-${i}/`, title, link: `https://es.motorsport.com/f1/news/saved-${i}/`,
    publishedAt: null, imageUrl: null, source: 'Motorsport.com',
  }));
  await AsyncStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify({ timestamp: Date.parse(guardadoEn), data: { items, guardadoEn } }));
}

beforeEach(async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(NOW));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await AsyncStorage.clear();
  global.fetch = jest.fn();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  global.fetch = originalFetch;
});

test('normalizeNewsApiUrl trims the value and removes trailing slashes', () => {
  expect(normalizeNewsApiUrl(' https://f1fan-api.example.test/// ')).toBe('https://f1fan-api.example.test');
  expect(normalizeNewsApiUrl(undefined)).toBe('');
  expect(normalizeNewsApiUrl('')).toBe('');
});

test('on web without a backend it skips the network and reports sin-servidor', async () => {
  await expect(getLatestNews({}, WEB_NO_BACKEND)).resolves.toEqual({ disponible: false, motivo: 'sin-servidor' });
  expect(global.fetch).not.toHaveBeenCalled();
});

test('on web without a backend it serves a saved copy of any age', async () => {
  await seedCache({ guardadoEn: '2026-12-01T08:00:00.000Z' });
  await expect(getLatestNews({}, WEB_NO_BACKEND)).resolves.toEqual({
    disponible: true, origen: 'cache', guardadoEn: '2026-12-01T08:00:00.000Z',
    items: [expect.objectContaining({ title: 'Saved headline' })],
  });
  expect(global.fetch).not.toHaveBeenCalled();
});

test('with a backend it calls the proxy, returns origen api with the limit and caches the result', async () => {
  global.fetch.mockResolvedValue(textResponse(feedXml(8)));

  const result = await getLatestNews({ limit: 3 }, { apiUrl: `${BACKEND}/`, platform: 'web' });

  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith(`${BACKEND}/api/news/f1?lang=es`,
    expect.objectContaining({ signal: expect.anything() }));
  expect(result).toMatchObject({ disponible: true, origen: 'api', guardadoEn: new Date(NOW).toISOString() });
  expect(result.items.map(news => news.title)).toEqual(['Headline 1', 'Headline 2', 'Headline 3']);
  expect(result.items[0]).toMatchObject({
    source: 'Motorsport.com', imageUrl: 'https://cdn-1.motorsport.com/images/test-1.jpg',
    publishedAt: '2026-12-10T10:00:00.000Z',
  });

  const stored = JSON.parse(await AsyncStorage.getItem(CACHE_STORAGE_KEY));
  expect(stored.data.guardadoEn).toBe(new Date(NOW).toISOString());
  expect(stored.data.items).toHaveLength(8);

  // Within 30 minutes the saved copy is served without a new request.
  jest.setSystemTime(new Date(NOW + 29 * 60 * 1000));
  const cached = await getLatestNews({ limit: 2 }, { apiUrl: BACKEND, platform: 'web' });
  expect(cached).toMatchObject({ disponible: true, origen: 'cache', guardadoEn: new Date(NOW).toISOString() });
  expect(cached.items).toHaveLength(2);
  expect(global.fetch).toHaveBeenCalledTimes(1);

  // After 30 minutes it asks the backend again.
  jest.setSystemTime(new Date(NOW + 31 * 60 * 1000));
  await expect(getLatestNews({}, { apiUrl: BACKEND, platform: 'web' })).resolves.toMatchObject({ origen: 'api' });
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('on native without a backend it fetches the Motorsport.com feed directly', async () => {
  global.fetch.mockResolvedValue(textResponse(feedXml(2)));
  await expect(getLatestNews({}, { apiUrl: '', platform: 'android' })).resolves.toMatchObject({ disponible: true, origen: 'api' });
  expect(global.fetch.mock.calls[0][0]).toBe(NEWS_FEED_URL);
  expect(NEWS_FEED_URL).toBe('https://es.motorsport.com/rss/f1/news/');
});

test('returns eight headlines by default', async () => {
  global.fetch.mockResolvedValue(textResponse(feedXml(12)));
  const result = await getLatestNews({}, NATIVE_NO_BACKEND);
  expect(NEWS_DEFAULT_LIMIT).toBe(8);
  expect(result.items).toHaveLength(8);
});

test('on native it reads the feed first and does not need the backend when the feed answers', async () => {
  global.fetch.mockResolvedValue(textResponse(feedXml(3)));
  await expect(getLatestNews({}, NATIVE_WITH_BACKEND)).resolves.toMatchObject({ disponible: true, origen: 'api' });
  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([NEWS_FEED_URL]);
});

test('on native it asks the configured backend when the feed fails', async () => {
  global.fetch
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockResolvedValueOnce(textResponse(feedXml(2)));
  const result = await getLatestNews({}, NATIVE_WITH_BACKEND);
  expect(result).toMatchObject({ disponible: true, origen: 'api' });
  expect(result.items.map(news => news.title)).toEqual(['Headline 1', 'Headline 2']);
  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([NEWS_FEED_URL, PROXY_URL]);
});

test('when every source fails it reports sin-conexion only if none of them answered', async () => {
  global.fetch.mockRejectedValue(new TypeError('Network request failed'));
  await expect(getLatestNews({}, NATIVE_WITH_BACKEND)).resolves.toEqual({ disponible: false, motivo: 'sin-conexion' });
  expect(global.fetch).toHaveBeenCalledTimes(2);

  // The backend answered (route not deployed): the device is online, so it is a load error.
  global.fetch.mockReset()
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockResolvedValueOnce(textResponse('Not found', 404));
  await expect(getLatestNews({}, NATIVE_WITH_BACKEND)).resolves.toEqual({ disponible: false, motivo: 'error' });
});

test('on web a backend without the news route (HTTP 404) is reported as an error, never as news', async () => {
  global.fetch.mockResolvedValue(textResponse('<html>Cannot GET /api/news/f1</html>', 404));
  await expect(getLatestNews({}, { apiUrl: BACKEND, platform: 'web' })).resolves.toEqual({ disponible: false, motivo: 'error' });
  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([PROXY_URL]);
});

test('the backend URL is EXPO_PUBLIC_NEWS_API_URL, else EXPO_PUBLIC_BACKEND_URL', () => {
  // Expo inlines both variables when transforming, so the resolution is tested on its own.
  expect(resolveNewsApiUrl(undefined, 'https://f1fan-backend.example.test/')).toBe('https://f1fan-backend.example.test');
  expect(resolveNewsApiUrl('https://news.example.test', 'https://f1fan-backend.example.test')).toBe('https://news.example.test');
  expect(resolveNewsApiUrl('  ', 'https://f1fan-backend.example.test')).toBe('https://f1fan-backend.example.test');
  expect(resolveNewsApiUrl(undefined, undefined)).toBe('');
});

test('when the request fails it falls back to a stale saved copy with origen cache', async () => {
  await seedCache({ guardadoEn: '2026-12-09T08:00:00.000Z', titles: ['Old 1', 'Old 2'] });
  global.fetch.mockRejectedValue(new TypeError('Network request failed'));

  const result = await getLatestNews({}, NATIVE_NO_BACKEND);

  expect(result).toMatchObject({ disponible: true, origen: 'cache', guardadoEn: '2026-12-09T08:00:00.000Z' });
  expect(result.items.map(news => news.title)).toEqual(['Old 1', 'Old 2']);
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('without a saved copy it reports sin-conexion for network errors and error for bad responses', async () => {
  global.fetch.mockRejectedValueOnce(new TypeError('Network request failed'));
  await expect(getLatestNews({}, NATIVE_NO_BACKEND)).resolves.toEqual({ disponible: false, motivo: 'sin-conexion' });

  global.fetch.mockResolvedValueOnce(textResponse('Bad gateway', 502));
  await expect(getLatestNews({}, NATIVE_NO_BACKEND)).resolves.toEqual({ disponible: false, motivo: 'error' });

  global.fetch.mockResolvedValueOnce(textResponse('<html>Not a feed</html>'));
  await expect(getLatestNews({}, NATIVE_NO_BACKEND)).resolves.toEqual({ disponible: false, motivo: 'error' });
});

test('forceRefresh bypasses a fresh saved copy', async () => {
  await seedCache({ guardadoEn: new Date(NOW - 60 * 1000).toISOString() });
  global.fetch.mockResolvedValue(textResponse(feedXml(1)));
  const result = await getLatestNews({ forceRefresh: true }, NATIVE_NO_BACKEND);
  expect(result).toMatchObject({ origen: 'api' });
  expect(result.items.map(news => news.title)).toEqual(['Headline 1']);
});

test('aborts a request that takes longer than 8 seconds', async () => {
  let signal;
  global.fetch.mockImplementation((url, options) => new Promise((resolve, reject) => {
    signal = options.signal;
    signal.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })));
  }));

  const pending = getLatestNews({}, NATIVE_NO_BACKEND);
  await jest.advanceTimersByTimeAsync(7999);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(signal.aborted).toBe(false);
  await jest.advanceTimersByTimeAsync(1);
  expect(signal.aborted).toBe(true);
  await expect(pending).resolves.toEqual({ disponible: false, motivo: 'sin-conexion' });
});

test('on a deployed web host it reads the same-origin route first, then falls back to the backend', async () => {
  global.fetch
    .mockResolvedValueOnce(textResponse('<html>app shell</html>'))
    .mockResolvedValueOnce(textResponse(feedXml(2)));

  const result = await getLatestNews({}, { apiUrl: BACKEND, platform: 'web', sameOrigin: true });

  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([SAME_ORIGIN_NEWS_PATH, PROXY_URL]);
  expect(result).toMatchObject({ disponible: true, origen: 'api' });
});

test('on a deployed web host without a backend it still loads news from the same-origin route', async () => {
  global.fetch.mockResolvedValue(textResponse(feedXml(3)));

  const result = await getLatestNews({ limit: 2 }, { apiUrl: '', platform: 'web', sameOrigin: true });

  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([SAME_ORIGIN_NEWS_PATH]);
  expect(result.items.map(news => news.title)).toEqual(['Headline 1', 'Headline 2']);
});

test('native apps ignore the same-origin route and read the feed directly', async () => {
  global.fetch.mockResolvedValue(textResponse(feedXml(1)));
  await getLatestNews({}, { ...NATIVE_NO_BACKEND, sameOrigin: true });
  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([NEWS_FEED_URL]);
});

test('hasSameOriginNewsRoute is true only for deployed http(s) hosts', () => {
  expect(hasSameOriginNewsRoute({ protocol: 'https:', hostname: 'f1fan.example.test' })).toBe(true);
  expect(hasSameOriginNewsRoute({ protocol: 'http:', hostname: 'localhost' })).toBe(false);
  expect(hasSameOriginNewsRoute({ protocol: 'http:', hostname: '127.0.0.1' })).toBe(false);
  expect(hasSameOriginNewsRoute({ protocol: 'file:', hostname: '' })).toBe(false);
  expect(hasSameOriginNewsRoute(null)).toBe(false);
});
