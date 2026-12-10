import { parseRssFeed, decodeEntities, parseFeedDate, safeHttpUrl } from '../../src/core/services/news/parseRssFeed';

// Synthetic feed with the shape of the Motorsport.com RSS (values are test data, not real news).
const rss = items => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Test feed</title>
    <link>https://example.test/</link>
    ${items.join('\n')}
  </channel>
</rss>`;

const item = ({ title = '<title>Headline</title>', link = '<link>https://example.test/a</link>', extra = '' } = {}) =>
  `<item>${title}${link}${extra}</item>`;

describe('parseRssFeed', () => {
  test('reads CDATA titles, strips their tags and decodes HTML entities inside them', () => {
    const [news] = parseRssFeed(rss([item({
      title: '<title><![CDATA[<b>Verstappen</b> &amp; Norris: "duelo" en Las Vegas]]></title>',
      extra: '<pubDate>Thu, 10 Dec 2026 15:53:53 +0000</pubDate>',
    })]), { source: 'Motorsport.com' });

    expect(news).toEqual({
      id: 'https://example.test/a',
      title: 'Verstappen & Norris: "duelo" en Las Vegas',
      link: 'https://example.test/a',
      publishedAt: '2026-12-10T15:53:53.000Z',
      imageUrl: null,
      source: 'Motorsport.com',
    });
  });

  test('decodes named and numeric entities outside CDATA and in link query strings', () => {
    const [news] = parseRssFeed(rss([item({
      title: '<title>P&eacute;rez &#8220;feliz&#8221; con el &#x2018;upgrade&#x2019; &lt;oficial&gt;</title>',
      link: '<link>https://example.test/a?utm_source=RSS&amp;utm_medium=referral</link>',
    })]));

    expect(news.title).toBe('Pérez “feliz” con el ‘upgrade’');
    expect(news.link).toBe('https://example.test/a?utm_source=RSS&utm_medium=referral');
    expect(news.source).toBeNull();
  });

  test('prefers an image enclosure, then media:content, then media:thumbnail', () => {
    const [withEnclosure, withMediaContent, withThumbnail, audioOnly] = parseRssFeed(rss([
      item({
        link: '<link>https://example.test/1</link>',
        extra: '<enclosure url="https://cdn.example.test/1.jpg" type="image/jpeg" length="1"/>'
          + '<media:content url="https://cdn.example.test/other.jpg" medium="image"/>',
      }),
      item({
        link: '<link>https://example.test/2</link>',
        extra: '<enclosure url="https://cdn.example.test/2.mp3" type="audio/mpeg"/>'
          + '<media:content url="https://cdn.example.test/video.mp4" medium="video"></media:content>'
          + '<media:content url="https://cdn.example.test/2.jpg?w=600&amp;h=400" medium="image"></media:content>',
      }),
      item({
        link: '<link>https://example.test/3</link>',
        extra: '<media:thumbnail url="https://cdn.example.test/3.png" width="120"/>',
      }),
      item({
        link: '<link>https://example.test/4</link>',
        extra: '<enclosure url="https://cdn.example.test/4.mp3" type="audio/mpeg"/>',
      }),
    ]));

    expect(withEnclosure.imageUrl).toBe('https://cdn.example.test/1.jpg');
    expect(withMediaContent.imageUrl).toBe('https://cdn.example.test/2.jpg?w=600&h=400');
    expect(withThumbnail.imageUrl).toBe('https://cdn.example.test/3.png');
    expect(audioOnly.imageUrl).toBeNull();
  });

  test('leaves the image null when the item has none', () => {
    expect(parseRssFeed(rss([item()]))[0].imageUrl).toBeNull();
  });

  test('rejects javascript: links and images, and skips items without title or valid link', () => {
    const items = parseRssFeed(rss([
      item({ link: '<link>javascript:alert(1)</link>' }),
      item({ title: '<title>   </title>', link: '<link>https://example.test/no-title</link>' }),
      item({ title: '', link: '<link>https://example.test/missing-title</link>' }),
      item({ link: '<link>//example.test/protocol-relative</link>' }),
      item({
        title: '<title>Safe item</title>',
        link: '<link>https://example.test/safe</link>',
        extra: '<enclosure url="javascript:alert(1)" type="image/jpeg"/>',
      }),
    ]));

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: 'Safe item', link: 'https://example.test/safe', imageUrl: null });
  });

  test('falls back to a permalink guid when the item has no link', () => {
    const [news] = parseRssFeed(rss([item({ link: '<guid isPermaLink="true">https://example.test/guid</guid>' })]));
    expect(news.link).toBe('https://example.test/guid');
  });

  test('dedupes items by link and keeps feed order', () => {
    const items = parseRssFeed(rss([
      item({ title: '<title>First</title>', link: '<link>https://example.test/same</link>' }),
      item({ title: '<title>Second</title>', link: '<link>https://example.test/other</link>' }),
      item({ title: '<title>Duplicate</title>', link: '<link> https://example.test/same </link>' }),
    ]));
    expect(items.map(news => news.title)).toEqual(['First', 'Second']);
    expect(new Set(items.map(news => news.id)).size).toBe(2);
  });

  test('returns an empty list for empty or non-string input', () => {
    expect(parseRssFeed('')).toEqual([]);
    expect(parseRssFeed(null)).toEqual([]);
    expect(parseRssFeed('<html><body>Error</body></html>')).toEqual([]);
  });
});

describe('parseRssFeed helpers', () => {
  test('parseFeedDate handles RFC 822 offsets and zones, ISO dates and invalid values', () => {
    expect(parseFeedDate('Thu, 10 Dec 2026 15:53:53 +0100')).toBe('2026-12-10T14:53:53.000Z');
    expect(parseFeedDate('10 Dec 2026 15:53 GMT')).toBe('2026-12-10T15:53:00.000Z');
    expect(parseFeedDate('Wed, 09 Dec 2026 20:00:00 EST')).toBe('2026-12-10T01:00:00.000Z');
    expect(parseFeedDate('2026-12-10T12:00:00Z')).toBe('2026-12-10T12:00:00.000Z');
    expect(parseFeedDate('yesterday')).toBeNull();
    expect(parseFeedDate('Thu, 10 Foo 2026 15:53:53 +0000')).toBeNull();
    expect(parseFeedDate(undefined)).toBeNull();
  });

  test('decodeEntities keeps unknown or invalid entities untouched', () => {
    expect(decodeEntities('&unknown; &#xD800; &#0; &amp;amp;')).toBe('&unknown; &#xD800; &#0; &amp;');
  });

  test('safeHttpUrl accepts only absolute http(s) URLs with a host', () => {
    expect(safeHttpUrl('https://cdn-1.motorsport.com/images/a.jpg')).toBe('https://cdn-1.motorsport.com/images/a.jpg');
    expect(safeHttpUrl('http://example.test')).toBe('http://example.test');
    ['javascript:alert(1)', 'data:image/png;base64,AAA', 'ftp://example.test/a', 'https://', 'https:///path',
      'https://exa mple.test', 'https://example.test/"onload="x', null].forEach(value => {
      expect(safeHttpUrl(value)).toBeNull();
    });
  });
});
