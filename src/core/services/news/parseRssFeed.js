/**
 * parseRssFeed - Pure RSS 2.0 parser for news headlines (no React Native or DOM dependencies).
 *
 * @typedef {Object} NewsItem
 * @property {string} id           Stable identifier (the item link, unique after dedupe).
 * @property {string} title        Plain-text headline (tags stripped, entities decoded).
 * @property {string} link         http(s) URL of the article.
 * @property {string|null} publishedAt ISO 8601 date, or null when the feed gives none or it is invalid.
 * @property {string|null} imageUrl http(s) image URL, or null.
 * @property {string|null} source  Label given by the caller (e.g. 'Motorsport.com').
 *
 * Items without a title or a valid http(s) link are skipped; items are deduped by link.
 * Nothing is invented: missing dates and images stay null.
 */

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  agrave: 'à', egrave: 'è', igrave: 'ì', ograve: 'ò', ugrave: 'ù',
  acirc: 'â', ecirc: 'ê', icirc: 'î', ocirc: 'ô', ucirc: 'û',
  auml: 'ä', euml: 'ë', iuml: 'ï', ouml: 'ö', uuml: 'ü', Uuml: 'Ü', Ouml: 'Ö', Auml: 'Ä',
  atilde: 'ã', otilde: 'õ', ntilde: 'ñ', Ntilde: 'Ñ', ccedil: 'ç', Ccedil: 'Ç', szlig: 'ß',
  iexcl: '¡', iquest: '¿', laquo: '«', raquo: '»', ordf: 'ª', ordm: 'º', deg: '°',
  middot: '·', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’',
  sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', bull: '•', euro: '€', pound: '£',
  copy: '©', reg: '®', trade: '™',
};

/** Decodes named and numeric (decimal/hex) entities in a single pass; unknown ones are kept. */
export function decodeEntities(text) {
  if (typeof text !== 'string' || !text.includes('&')) return text ?? '';
  return text.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/gi, (match, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      const valid = Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
      return valid ? String.fromCodePoint(code) : match;
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body) ? NAMED_ENTITIES[body] : match;
  });
}

const stripTags = text => text.replace(/<[^>]*>/g, ' ');
const collapse = text => text.replace(/\s+/g, ' ').trim();

/**
 * Element content as plain text. CDATA sections hold raw (HTML-ish) text: tags are stripped
 * and HTML entities decoded. Outside CDATA, XML entities are decoded once and any tags removed.
 */
function toPlainText(raw) {
  if (typeof raw !== 'string') return '';
  const parts = [];
  const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/g;
  let last = 0;
  let match;
  while ((match = cdata.exec(raw)) !== null) {
    parts.push(stripTags(decodeEntities(raw.slice(last, match.index))));
    parts.push(decodeEntities(stripTags(match[1])));
    last = cdata.lastIndex;
  }
  parts.push(stripTags(decodeEntities(raw.slice(last))));
  return collapse(parts.join(''));
}

const escapeTag = tag => tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Raw inner content of the first non-empty `<tag>` (tag names may include a namespace,
 * e.g. `dc:date`). Self-closing tags such as `<link href="..."/>` have no content and are skipped.
 */
function innerOf(block, tag) {
  const name = escapeTag(tag);
  const open = new RegExp(`<${name}(\\s[^>]*)?>`, 'gi');
  let match;
  while ((match = open.exec(block)) !== null) {
    if ((match[1] || '').trim().endsWith('/')) continue;
    const rest = block.slice(open.lastIndex);
    const end = new RegExp(`</${name}\\s*>`, 'i').exec(rest);
    return end ? rest.slice(0, end.index) : null;
  }
  return null;
}

/** Attribute maps of every `<tag ...>` (self-closing or not) in the block. */
function tagsWithAttributes(block, tag) {
  const name = escapeTag(tag);
  const regex = new RegExp(`<${name}(\\s[^>]*?)?\\s*/?>`, 'gi');
  const result = [];
  let match;
  while ((match = regex.exec(block)) !== null) {
    const attributes = {};
    const attrRegex = /([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let attr;
    while ((attr = attrRegex.exec(match[1] || '')) !== null) {
      attributes[attr[1].toLowerCase()] = decodeEntities(attr[3] ?? attr[4] ?? '').trim();
    }
    result.push(attributes);
  }
  return result;
}

/**
 * Only absolute http(s) URLs with a host and without whitespace or markup characters.
 * Rejects `javascript:`, `data:`, protocol-relative and host-less URLs.
 */
export function safeHttpUrl(value) {
  if (typeof value !== 'string') return null;
  const url = value.trim();
  return /^https?:\/\/[^\s/?#<>"'`\\]+[^\s<>"'`\\]*$/i.test(url) ? url : null;
}

const IMAGE_EXTENSION = /\.(jpe?g|png|gif|webp|avif)(?:[?#]|$)/i;

function looksLikeImage({ type, medium, url }) {
  if (type) return /^image\//i.test(type);
  if (medium) return medium.toLowerCase() === 'image';
  return IMAGE_EXTENSION.test(url || '');
}

/** Image priority: image enclosure, then media:content (image), then media:thumbnail. */
function pickImage(block) {
  const enclosure = tagsWithAttributes(block, 'enclosure')
    .find(attrs => safeHttpUrl(attrs.url) && looksLikeImage(attrs));
  if (enclosure) return safeHttpUrl(enclosure.url);
  const media = tagsWithAttributes(block, 'media:content')
    .find(attrs => safeHttpUrl(attrs.url) && looksLikeImage(attrs));
  if (media) return safeHttpUrl(media.url);
  const thumbnail = tagsWithAttributes(block, 'media:thumbnail').find(attrs => safeHttpUrl(attrs.url));
  return thumbnail ? safeHttpUrl(thumbnail.url) : null;
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const ZONES = { gmt: 0, ut: 0, utc: 0, z: 0, est: -300, edt: -240, cst: -360, cdt: -300, mst: -420, mdt: -360, pst: -480, pdt: -420 };

/** RFC 822/2822 (RSS pubDate) or ISO 8601 (dc:date) to an ISO string; null when invalid. */
export function parseFeedDate(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  const rfc = /^(?:[a-z]{3},?\s*)?(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{4}|[a-z]{1,5})?$/i.exec(text);
  if (rfc) {
    const month = MONTHS[rfc[2].toLowerCase()];
    let year = Number(rfc[3]);
    if (year < 100) year += year < 50 ? 2000 : 1900;
    const zone = rfc[7] ? rfc[7].toLowerCase() : 'gmt';
    let offset;
    if (/^[+-]\d{4}$/.test(zone)) {
      const sign = zone[0] === '-' ? -1 : 1;
      offset = sign * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(3, 5)));
    } else {
      offset = ZONES[zone];
    }
    const [day, hour, minute, second] = [rfc[1], rfc[4], rfc[5], rfc[6] || '0'].map(Number);
    if (month === undefined || offset === undefined || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 60) return null;
    const ms = Date.UTC(year, month, day, hour, minute, second) - offset * 60000;
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  if (/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i.test(text)) {
    const ms = Date.parse(text.replace(' ', 'T'));
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  return null;
}

/**
 * Parses RSS 2.0 XML into NewsItem[] in feed order.
 * @param {string} xmlText
 * @param {{source?: string}} [options]
 * @returns {NewsItem[]}
 */
export function parseRssFeed(xmlText, { source = null } = {}) {
  if (typeof xmlText !== 'string' || !xmlText) return [];
  const items = [];
  const seenLinks = new Set();
  const itemRegex = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item\s*>/gi;
  let match;
  while ((match = itemRegex.exec(xmlText)) !== null) {
    const block = match[1];
    const title = toPlainText(innerOf(block, 'title'));
    const guid = innerOf(block, 'guid');
    const link = safeHttpUrl(toPlainText(innerOf(block, 'link'))) || safeHttpUrl(toPlainText(guid));
    if (!title || !link || seenLinks.has(link)) continue;
    seenLinks.add(link);
    const dateText = innerOf(block, 'pubDate') ?? innerOf(block, 'dc:date');
    items.push({
      id: link,
      title,
      link,
      publishedAt: parseFeedDate(toPlainText(dateText)),
      imageUrl: pickImage(block),
      source: typeof source === 'string' && source ? source : null,
    });
  }
  return items;
}

export default parseRssFeed;
