/**
 * NewsService - Latest F1 headlines from the Motorsport.com RSS feed (Spanish edition).
 *
 * Headlines are third-party editorial content: never official, never real-time. When no source
 * can be reached and nothing was saved before, the service returns an explicit unavailable state
 * instead of inventing news.
 *
 * Backend base URL: EXPO_PUBLIC_NEWS_API_URL, else EXPO_PUBLIC_BACKEND_URL (the app backend).
 * Its proxy route is `/api/news/f1?lang=es`.
 *
 * Fetch order:
 *   - Native: the RSS feed directly (native fetch has no CORS limits and needs no backend);
 *     if it fails and a backend is configured, the backend proxy.
 *   - Web: the feed sends no CORS headers, so only proxies are tried. First the same-origin
 *     route `/api/news/f1` (the Vercel function in api/news/f1.js) when the page is served from
 *     a deployed host, then the backend proxy if one is configured. Without either there is no
 *     request: saved copy or `motivo: 'sin-servidor'`. A proxy without the news route
 *     (HTTP 404) is a load error, never invented news.
 * When every source fails: saved copy of any age, else `sin-conexion` (only network failures)
 * or `error`.
 */
import { Platform } from 'react-native';
import LocalStorageManager from '../storage/LocalStorageManager';
import { parseRssFeed, safeHttpUrl } from './news/parseRssFeed';

/** Trims a base URL and removes trailing slashes; '' for missing values. */
export function normalizeNewsApiUrl(value) {
  return typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '';
}

/** News backend base URL: the news-specific one when set, else the app backend; '' when neither is. */
export function resolveNewsApiUrl(newsApiUrl, backendUrl) {
  return normalizeNewsApiUrl(newsApiUrl) || normalizeNewsApiUrl(backendUrl);
}

// Expo inlines EXPO_PUBLIC_* when transforming: each expression must stay a literal member access.
/** Backend base URL without trailing slash; '' when not configured. */
export const NEWS_API_URL = resolveNewsApiUrl(process.env.EXPO_PUBLIC_NEWS_API_URL, process.env.EXPO_PUBLIC_BACKEND_URL);

export const NEWS_FEED_URL = 'https://es.motorsport.com/rss/f1/news/';
/** Same-origin news route served next to the web build (api/news/f1.js on Vercel). */
export const SAME_ORIGIN_NEWS_PATH = '/api/news/f1?lang=es';
export const NEWS_SOURCE_LABEL = 'Motorsport.com';
export const NEWS_CACHE_KEY = 'news_v1_motorsport_f1_es';
export const NEWS_FRESH_MS = 30 * 60 * 1000;
export const NEWS_TIMEOUT_MS = 8000;
export const NEWS_DEFAULT_LIMIT = 8;
// Upper bound of items kept in storage; callers choose how many to show with `limit`.
const MAX_STORED_ITEMS = 30;

function isNewsItem(item) {
  return item && typeof item === 'object' && typeof item.title === 'string' && item.title
    && Boolean(safeHttpUrl(item.link));
}

/** Last saved copy at any age, or null when missing or malformed. */
async function readCache() {
  const data = await LocalStorageManager.obtenerUltimaCopiaCache(NEWS_CACHE_KEY);
  if (!data || !Array.isArray(data.items) || typeof data.guardadoEn !== 'string'
    || !Number.isFinite(Date.parse(data.guardadoEn))) return null;
  const items = data.items.filter(isNewsItem);
  return items.length > 0 ? { items, guardadoEn: data.guardadoEn } : null;
}

const clampLimit = limit => {
  const value = Number(limit);
  return Number.isInteger(value) && value > 0 ? value : NEWS_DEFAULT_LIMIT;
};

const fromCache = (cached, limit) => ({
  disponible: true, items: cached.items.slice(0, limit), origen: 'cache', guardadoEn: cached.guardadoEn,
});

/**
 * True when the page comes from a deployed http(s) host, whose own /api/news/f1 route can answer.
 * A local dev server (localhost) serves the app shell for unknown paths, so it is skipped there.
 */
export function hasSameOriginNewsRoute(location = globalThis.location) {
  if (!location || !/^https?:$/.test(location.protocol || '')) return false;
  return !/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(location.hostname || '');
}

/** Sources to try, in order (see the fetch order above). */
function sourceUrls(apiUrl, platform, sameOrigin) {
  const backend = apiUrl ? `${apiUrl}/api/news/f1?lang=es` : null;
  if (platform === 'web') return [sameOrigin ? SAME_ORIGIN_NEWS_PATH : null, backend].filter(Boolean);
  return backend ? [NEWS_FEED_URL, backend] : [NEWS_FEED_URL];
}

/** Downloads and parses the feed; throws with `kind` 'network' or 'invalid'. */
async function downloadItems(url) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), NEWS_TIMEOUT_MS);
  let text;
  try {
    let response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8' },
        signal: controller.signal,
      });
    } catch (error) {
      throw Object.assign(new Error(error?.message || 'Network error'), { kind: 'network' });
    }
    if (!response.ok) throw Object.assign(new Error(`News HTTP ${response.status}`), { kind: 'invalid' });
    try {
      text = await response.text();
    } catch (error) {
      throw Object.assign(new Error(error?.message || 'Network error'), { kind: controller.signal.aborted ? 'network' : 'invalid' });
    }
  } finally {
    clearTimeout(timeoutId);
  }
  const items = parseRssFeed(text, { source: NEWS_SOURCE_LABEL });
  // An empty parse usually means an HTML error page or a changed format, not "no news".
  if (items.length === 0) throw Object.assign(new Error('Feed without usable items'), { kind: 'invalid' });
  return items;
}

/**
 * @param {{limit?: number, forceRefresh?: boolean}} [options] `limit` defaults to NEWS_DEFAULT_LIMIT.
 * @param {{apiUrl?: string, platform?: string, sameOrigin?: boolean}} [environment] Defaults to
 *   NEWS_API_URL, Platform.OS and, on web, whether the page host can serve /api/news/f1;
 *   overridable for tests (Expo inlines EXPO_PUBLIC_* when transforming).
 * @returns {Promise<
 *   {disponible: true, items: import('./news/parseRssFeed').NewsItem[], origen: 'api'|'cache', guardadoEn: string}
 *   | {disponible: false, motivo: 'sin-servidor'|'sin-conexion'|'error'}
 * >} Never rejects for expected failures (network, HTTP, parse, storage).
 */
export async function getLatestNews(
  { limit = NEWS_DEFAULT_LIMIT, forceRefresh = false } = {},
  { apiUrl = NEWS_API_URL, platform = Platform.OS, sameOrigin = platform === 'web' && hasSameOriginNewsRoute() } = {},
) {
  const max = clampLimit(limit);
  let cached = null;
  try { cached = await readCache(); } catch { cached = null; }

  const age = cached ? Date.now() - Date.parse(cached.guardadoEn) : Infinity;
  if (cached && !forceRefresh && age >= 0 && age < NEWS_FRESH_MS) return fromCache(cached, max);

  const urls = sourceUrls(normalizeNewsApiUrl(apiUrl), platform, sameOrigin);
  if (urls.length === 0) return cached ? fromCache(cached, max) : { disponible: false, motivo: 'sin-servidor' };

  const failures = [];
  for (const url of urls) {
    try {
      // eslint-disable-next-line no-await-in-loop -- the next source is only tried if this one fails.
      const items = (await downloadItems(url)).slice(0, MAX_STORED_ITEMS);
      const guardadoEn = new Date().toISOString();
      try { await LocalStorageManager.guardarCache(NEWS_CACHE_KEY, { items, guardadoEn }); } catch { /* best effort */ }
      return { disponible: true, items: items.slice(0, max), origen: 'api', guardadoEn };
    } catch (error) {
      failures.push(error);
    }
  }
  if (cached) return fromCache(cached, max);
  // "No connection" only when no source answered at all; any answer means the device is online.
  const offline = failures.every(error => error?.kind === 'network');
  return { disponible: false, motivo: offline ? 'sin-conexion' : 'error' };
}

export default { getLatestNews, NEWS_API_URL, NEWS_SOURCE_LABEL };
