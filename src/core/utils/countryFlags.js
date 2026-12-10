/**
 * Country and nationality names to ISO 3166-1 alpha-2 codes, plus flag image URLs.
 *
 * Covers every country that has hosted a Formula 1 Grand Prix, written the way Jolpica
 * (Ergast) and OpenF1 name them ("UK", "USA", "UAE", "United Kingdom"...), with Spanish
 * equivalents. Unknown names return null: a flag is never guessed.
 */

/** Accent-, case- and punctuation-insensitive key ("EE. UU." -> "ee uu", "México" -> "mexico"). */
export function normalizeCountryKey(value) {
  if (typeof value !== 'string') return '';
  const plain = typeof value.normalize === 'function'
    ? value.normalize('NFD').replace(/[̀-ͯ]/g, '')
    : value;
  return plain.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const COUNTRY_NAMES = {
  ar: ['Argentina'],
  au: ['Australia'],
  at: ['Austria'],
  az: ['Azerbaijan', 'Azerbaiyán'],
  bh: ['Bahrain', 'Baréin', 'Bahréin', 'Barein'],
  be: ['Belgium', 'Bélgica'],
  br: ['Brazil', 'Brasil'],
  ca: ['Canada', 'Canadá'],
  cn: ['China'],
  fr: ['France', 'Francia'],
  de: ['Germany', 'Alemania'],
  hu: ['Hungary', 'Hungría'],
  in: ['India'],
  it: ['Italy', 'Italia'],
  jp: ['Japan', 'Japón'],
  kr: ['Korea', 'South Korea', 'Republic of Korea', 'Corea', 'Corea del Sur'],
  my: ['Malaysia', 'Malasia'],
  mx: ['Mexico', 'México'],
  mc: ['Monaco', 'Mónaco'],
  ma: ['Morocco', 'Marruecos'],
  nl: ['Netherlands', 'The Netherlands', 'Holland', 'Países Bajos', 'Holanda'],
  pt: ['Portugal'],
  qa: ['Qatar', 'Catar'],
  ru: ['Russia', 'Russian Federation', 'Rusia'],
  sa: ['Saudi Arabia', 'Arabia Saudita', 'Arabia Saudí'],
  sg: ['Singapore', 'Singapur'],
  za: ['South Africa', 'Sudáfrica'],
  es: ['Spain', 'España'],
  se: ['Sweden', 'Suecia'],
  ch: ['Switzerland', 'Suiza'],
  tr: ['Turkey', 'Türkiye', 'Turquía'],
  ae: ['UAE', 'United Arab Emirates', 'Abu Dhabi', 'Emiratos Árabes Unidos', 'Emiratos Árabes', 'EAU'],
  gb: ['UK', 'United Kingdom', 'Great Britain', 'Britain', 'England', 'Reino Unido', 'Gran Bretaña', 'Inglaterra'],
  us: ['USA', 'United States', 'United States of America', 'US', 'Estados Unidos', 'EE. UU.', 'EEUU', 'EUA'],
  vn: ['Vietnam', 'Viet Nam'],
};

const NATIONALITY_NAMES = {
  ar: ['Argentine', 'Argentinian', 'Argentino', 'Argentina'],
  au: ['Australian', 'Australiano', 'Australiana'],
  at: ['Austrian', 'Austriaco', 'Austríaco', 'Austriaca'],
  be: ['Belgian', 'Belga'],
  br: ['Brazilian', 'Brasileño', 'Brasileña'],
  ca: ['Canadian', 'Canadiense'],
  cn: ['Chinese', 'Chino', 'China'],
  co: ['Colombian', 'Colombiano', 'Colombiana'],
  cz: ['Czech', 'Checo', 'Checa'],
  dk: ['Danish', 'Danés', 'Danesa'],
  fi: ['Finnish', 'Finlandés', 'Finlandesa'],
  fr: ['French', 'Francés', 'Francesa'],
  de: ['German', 'East German', 'West German', 'Alemán', 'Alemana'],
  gb: ['British', 'English', 'Scottish', 'Welsh', 'Británico', 'Británica', 'Inglés', 'Escocés', 'Galés'],
  hu: ['Hungarian', 'Húngaro', 'Húngara'],
  in: ['Indian', 'Indio', 'India'],
  id: ['Indonesian', 'Indonesio', 'Indonesia'],
  ie: ['Irish', 'Irlandés', 'Irlandesa'],
  it: ['Italian', 'Italiano', 'Italiana'],
  jp: ['Japanese', 'Japonés', 'Japonesa'],
  li: ['Liechtensteiner'],
  my: ['Malaysian', 'Malasio', 'Malayo'],
  mx: ['Mexican', 'Mexicano', 'Mexicana'],
  mc: ['Monegasque', 'Monegasco', 'Monegasca'],
  nl: ['Dutch', 'Neerlandés', 'Neerlandesa', 'Holandés', 'Holandesa'],
  nz: ['New Zealander', 'New Zealand', 'Kiwi', 'Neozelandés', 'Neozelandesa'],
  pl: ['Polish', 'Polaco', 'Polaca'],
  pt: ['Portuguese', 'Portugués', 'Portuguesa'],
  ru: ['Russian', 'Ruso', 'Rusa'],
  za: ['South African', 'Sudafricano', 'Sudafricana'],
  es: ['Spanish', 'Español', 'Española'],
  se: ['Swedish', 'Sueco', 'Sueca'],
  ch: ['Swiss', 'Suizo', 'Suiza'],
  th: ['Thai', 'Tailandés', 'Tailandesa'],
  us: ['American', 'Estadounidense', 'Norteamericano', 'Norteamericana'],
  uy: ['Uruguayan', 'Uruguayo', 'Uruguaya'],
  ve: ['Venezuelan', 'Venezolano', 'Venezolana'],
  cl: ['Chilean', 'Chileno', 'Chilena'],
};

function buildIndex(table) {
  const index = new Map();
  Object.entries(table).forEach(([iso, names]) => {
    names.forEach(name => index.set(normalizeCountryKey(name), iso));
  });
  return index;
}

const COUNTRY_INDEX = buildIndex(COUNTRY_NAMES);
const NATIONALITY_INDEX = buildIndex(NATIONALITY_NAMES);

/** ISO2 (lowercase) of a host country as Jolpica/OpenF1 name it, in English or Spanish; null if unknown. */
export function getCountryIso2(name) {
  return COUNTRY_INDEX.get(normalizeCountryKey(name)) ?? null;
}

/**
 * ISO2 (lowercase) of a driver nationality ("Dutch", "Monegasque", "New Zealander"...); null if unknown.
 * Compound values such as "American-Italian" resolve to their first part.
 */
export function getNationalityIso2(nationality) {
  const key = normalizeCountryKey(nationality);
  if (!key) return null;
  if (NATIONALITY_INDEX.has(key)) return NATIONALITY_INDEX.get(key);
  if (typeof nationality === 'string' && nationality.includes('-')) {
    return NATIONALITY_INDEX.get(normalizeCountryKey(nationality.split('-')[0])) ?? null;
  }
  return null;
}

// Widths flagcdn.com serves for PNG flags.
const FLAG_WIDTHS = [20, 40, 80, 160, 320, 640, 1280, 2560];

/**
 * flagcdn.com PNG URL for an ISO2 code, or null for an invalid code.
 * `width` snaps up to the nearest width flagcdn serves (max 2560).
 */
export function getFlagImageUrl(iso2, width = 80) {
  if (typeof iso2 !== 'string' || !/^[a-z]{2}$/i.test(iso2.trim())) return null;
  const requested = Number(width);
  const size = Number.isFinite(requested) && requested > 0
    ? (FLAG_WIDTHS.find(candidate => candidate >= requested) ?? FLAG_WIDTHS[FLAG_WIDTHS.length - 1])
    : 80;
  return `https://flagcdn.com/w${size}/${iso2.trim().toLowerCase()}.png`;
}

export default { getCountryIso2, getNationalityIso2, getFlagImageUrl, normalizeCountryKey };
