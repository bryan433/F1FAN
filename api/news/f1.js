/**
 * Vercel serverless function: GET /api/news/f1?lang=es|en
 *
 * Serves the Motorsport.com F1 RSS feed from the same origin as the web build, because the
 * feed sends no CORS headers and the browser cannot read it directly. This is NOT an open
 * proxy: it only fetches the whitelisted feed for each language, never a URL from the request.
 * Same contract as the `/api/news/f1` route in server/index.js.
 */
const NEWS_FEEDS = Object.freeze({
  es: 'https://es.motorsport.com/rss/f1/news/',
  en: 'https://www.motorsport.com/rss/f1/news/',
});
const NEWS_ALLOWED_HOSTS = new Set(['es.motorsport.com', 'www.motorsport.com']);
const NEWS_CACHE_TTL_MS = 10 * 60 * 1000;
const NEWS_TIMEOUT_MS = 8000;
const NEWS_MAX_BYTES = 3 * 1024 * 1024;
const NEWS_USER_AGENT = 'F1FanWeb/1.0 (RSS reader)';

// Per-instance memory cache; the CDN cache (s-maxage) absorbs most traffic.
const cache = new Map();
const inFlight = new Map();

async function fetchFeedXml(feedUrl, fetchImpl = fetch) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), NEWS_TIMEOUT_MS);
  try {
    const response = await fetchImpl(feedUrl, {
      headers: {
        'User-Agent': NEWS_USER_AGENT,
        Accept: 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    // Redirects are followed, so check where the feed actually came from.
    const finalHost = response.url ? new URL(response.url).hostname : new URL(feedUrl).hostname;
    if (!NEWS_ALLOWED_HOSTS.has(finalHost)) throw new Error('Upstream redirect outside the allowed feed hosts');
    if (!response.ok) throw new Error(`Upstream HTTP ${response.status}`);
    const xml = await response.text();
    if (xml.length > NEWS_MAX_BYTES) throw new Error('Upstream response too large');
    if (!/<rss[\s>]/i.test(xml) || !/<item[\s>]/i.test(xml)) {
      throw new Error('Upstream response is not an RSS feed with items');
    }
    return xml;
  } catch (error) {
    if (controller.signal.aborted) throw new Error(`Timeout after ${NEWS_TIMEOUT_MS} ms`);
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function getFeed(lang, fetchImpl) {
  const hit = cache.get(lang);
  if (hit && Date.now() - hit.savedAt < NEWS_CACHE_TTL_MS) return hit.xml;
  // Concurrent cache misses share one upstream request.
  if (!inFlight.has(lang)) {
    inFlight.set(lang, fetchFeedXml(NEWS_FEEDS[lang], fetchImpl)
      .then(xml => { cache.set(lang, { xml, savedAt: Date.now() }); return xml; })
      .finally(() => inFlight.delete(lang)));
  }
  return inFlight.get(lang);
}

async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const rawLang = req.query && req.query.lang !== undefined ? req.query.lang : 'es';
  const lang = typeof rawLang === 'string' ? rawLang.trim().toLowerCase() : '';
  if (!Object.prototype.hasOwnProperty.call(NEWS_FEEDS, lang)) {
    return res.status(400).json({ error: 'Unsupported lang. Use "es" or "en".' });
  }

  let xml;
  try {
    xml = await getFeed(lang, handler.fetchImpl);
  } catch (error) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: `Could not fetch the news feed: ${error.message}` });
  }

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=600, stale-while-revalidate=600');
  return res.status(200).send(xml);
}

// Tests swap the fetch implementation and clear the cache between cases.
handler.fetchImpl = undefined;
handler.resetCache = () => { cache.clear(); inFlight.clear(); };

module.exports = handler;
