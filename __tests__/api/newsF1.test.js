const handler = require('../../api/news/f1');

const ES_FEED = 'https://es.motorsport.com/rss/f1/news/';
const EN_FEED = 'https://www.motorsport.com/rss/f1/news/';
// Synthetic RSS (test data, not real headlines).
const RSS = '<rss version="2.0"><channel><item><title>Headline</title></item></channel></rss>';

const feedResponse = (body, { status = 200, url = ES_FEED } = {}) => ({
  ok: status >= 200 && status < 300, status, url, text: async () => body,
});

function mockRes() {
  const res = { statusCode: 200, headers: {}, body: undefined };
  res.status = jest.fn(code => { res.statusCode = code; return res; });
  res.setHeader = jest.fn((name, value) => { res.headers[name.toLowerCase()] = value; });
  res.json = jest.fn(body => { res.body = body; return res; });
  res.send = jest.fn(body => { res.body = body; return res; });
  return res;
}

async function call(req) {
  const res = mockRes();
  await handler({ method: 'GET', query: {}, ...req }, res);
  return res;
}

beforeEach(() => {
  handler.resetCache();
  handler.fetchImpl = jest.fn();
});

afterAll(() => {
  handler.fetchImpl = undefined;
});

test('serves the Spanish feed by default as XML that the CDN can cache', async () => {
  handler.fetchImpl.mockResolvedValue(feedResponse(RSS));

  const res = await call({});

  expect(handler.fetchImpl).toHaveBeenCalledWith(ES_FEED, expect.objectContaining({ signal: expect.anything() }));
  expect(res.statusCode).toBe(200);
  expect(res.body).toBe(RSS);
  expect(res.headers['content-type']).toMatch(/^application\/xml/);
  expect(res.headers['cache-control']).toMatch(/s-maxage=600/);
});

test('uses the English feed for lang=en and reuses the cached copy on the next request', async () => {
  handler.fetchImpl.mockResolvedValue(feedResponse(RSS, { url: EN_FEED }));

  await call({ query: { lang: ' EN ' } });
  const second = await call({ query: { lang: 'en' } });

  expect(handler.fetchImpl).toHaveBeenCalledTimes(1);
  expect(handler.fetchImpl).toHaveBeenCalledWith(EN_FEED, expect.anything());
  expect(second.body).toBe(RSS);
});

test('rejects unsupported languages and other methods without calling the feed', async () => {
  const badLang = await call({ query: { lang: 'https://evil.example.test/feed' } });
  const post = await call({ method: 'POST' });

  expect(badLang.statusCode).toBe(400);
  expect(post.statusCode).toBe(405);
  expect(handler.fetchImpl).not.toHaveBeenCalled();
});

test.each([
  ['an upstream HTTP error', feedResponse('', { status: 503 })],
  ['a redirect off the allowed hosts', feedResponse(RSS, { url: 'https://evil.example.test/rss' })],
  ['a page that is not an RSS feed', feedResponse('<html>Error</html>')],
])('answers 502 without caching for %s', async (_label, response) => {
  handler.fetchImpl.mockResolvedValue(response);

  const res = await call({});

  expect(res.statusCode).toBe(502);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.body).toEqual({ error: expect.stringMatching(/^Could not fetch the news feed/) });
});
