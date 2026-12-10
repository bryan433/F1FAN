/**
 * DriverHeadshotService - Driver photos (and team colour) published by OpenF1 for the latest session.
 *
 * One request to `/drivers?session_key=latest`, cached for 24 h (OpenF1 allows at most
 * 30 req/min). Photos belong to the latest session's line-up: a driver missing from it has no
 * photo in these maps, and none is guessed. Never throws: on failure it returns the last saved
 * copy, or empty maps when nothing was saved.
 *
 * Drivers who raced this season but not in the latest session (replaced or reserve drivers) can
 * be looked up afterwards with getFallbackDriverMedia: their newest OpenF1 row that has a photo.
 * That lookup is bounded (MAX_FALLBACK_REQUESTS per app run, one at a time, answers saved for
 * 24 h) and separate from the maps, so it never delays them.
 *
 * @typedef {Object} DriverMedia
 * @property {string|null} headshotUrl https URL from media.formula1.com, or null.
 * @property {string|null} colorHex    Team colour of the latest session ('#RRGGBB'), or null.
 * @property {string|null} teamName    Team name of the latest session, or null.
 * @property {string|null} code        Three-letter acronym ('VER').
 * @property {string|null} number      Race number of the latest session, as text ('1').
 * @property {string|null} lastName    Normalized last name (lowercase, no accents).
 * @property {string|null} firstName   Normalized first name (lowercase, no accents).
 *
 * @typedef {Object} HeadshotMaps
 * @property {Object<string, DriverMedia>} byCode     Keyed by upper-case acronym.
 * @property {Object<string, DriverMedia>} byNumber   Keyed by race number as text.
 * @property {Object<string, DriverMedia>} byLastName Keyed by normalized last name.
 */
import LocalStorageManager from '../storage/LocalStorageManager';
import OpenF1Client, { SLOW_TIMEOUT_MS } from './OpenF1Client';

export const HEADSHOTS_CACHE_KEY = 'openf1_v1_driver_headshots';
export const HEADSHOTS_TTL_MS = 24 * 60 * 60 * 1000;
export const HEADSHOT_FALLBACK_CACHE_KEY = 'openf1_v1_driver_headshots_fallback';
export const MAX_FALLBACK_REQUESTS = 3;

// `/drivers` answers can take several seconds: they are secondary content, so they wait longer
// than the client default instead of being aborted.
const REQUEST_OPTIONS = Object.freeze({ timeoutMs: SLOW_TIMEOUT_MS });

/** Lowercase, accent-insensitive name key ('Pérez' -> 'perez', 'Hülkenberg' -> 'hulkenberg'). */
export function normalizeName(value) {
  if (typeof value !== 'string') return '';
  const plain = typeof value.normalize === 'function'
    ? value.normalize('NFD').replace(/[̀-ͯ]/g, '')
    : value;
  return plain.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const nameTokens = value => normalizeName(value).split(' ').filter(Boolean);

/**
 * True when two first names can belong to the same person: every word of one appears in the
 * other ('Andrea Kimi' and 'Kimi', 'Jean-Éric' and 'Jean Eric'). Different names such as 'Max'
 * and 'Jos' disagree. A missing name is unknown, not a conflict.
 */
export function firstNamesAgree(a, b) {
  const left = nameTokens(a);
  const right = nameTokens(b);
  if (left.length === 0 || right.length === 0) return true;
  const contains = (outer, inner) => inner.every(token => outer.includes(token));
  return contains(left, right) || contains(right, left);
}

/** Last names must match after normalization; first names follow firstNamesAgree. */
const namesAgree = (entry, last, first) => Boolean(entry)
  && (!last || !entry.lastName || entry.lastName === last)
  && (!first || !entry.firstName || firstNamesAgree(entry.firstName, first));

export const emptyHeadshotMaps = () => ({ byCode: {}, byNumber: {}, byLastName: {} });

const httpsUrl = value => (typeof value === 'string' && /^https:\/\/[^\s/?#<>"'`\\]+[^\s<>"'`\\]*$/i.test(value.trim())
  ? value.trim() : null);

const normalizeCode = value => (typeof value === 'string' && /^[a-z]{3}$/i.test(value.trim())
  ? value.trim().toUpperCase() : null);

const normalizeNumber = value => {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? String(number) : null;
};

/** One OpenF1 `/drivers` row as DriverMedia. */
function toMedia(driver) {
  const colour = typeof driver.team_colour === 'string' && /^[0-9a-f]{6}$/i.test(driver.team_colour.trim())
    ? `#${driver.team_colour.trim().toUpperCase()}` : null;
  return {
    headshotUrl: httpsUrl(driver.headshot_url),
    colorHex: colour,
    teamName: typeof driver.team_name === 'string' && driver.team_name.trim() ? driver.team_name.trim() : null,
    code: normalizeCode(driver.name_acronym),
    number: normalizeNumber(driver.driver_number),
    lastName: normalizeName(driver.last_name) || null,
    firstName: normalizeName(driver.first_name) || null,
  };
}

/** Builds the lookup maps from OpenF1 `/drivers` rows. Ambiguous keys are dropped, not guessed. */
export function buildHeadshotMaps(drivers) {
  const maps = emptyHeadshotMaps();
  const ambiguous = { byCode: new Set(), byNumber: new Set(), byLastName: new Set() };
  const add = (mapName, key, entry) => {
    if (!key || ambiguous[mapName].has(key)) return;
    const previous = maps[mapName][key];
    if (previous && previous !== entry) {
      delete maps[mapName][key];
      ambiguous[mapName].add(key);
      return;
    }
    maps[mapName][key] = entry;
  };
  (Array.isArray(drivers) ? drivers : []).forEach(driver => {
    if (!driver || typeof driver !== 'object') return;
    const entry = toMedia(driver);
    if (!entry.headshotUrl && !entry.colorHex) return;
    add('byCode', entry.code, entry);
    add('byNumber', entry.number, entry);
    add('byLastName', entry.lastName, entry);
  });
  return maps;
}

function isMaps(value) {
  return value && typeof value === 'object'
    && ['byCode', 'byNumber', 'byLastName'].every(name => value[name] && typeof value[name] === 'object' && !Array.isArray(value[name]));
}

const countEntries = maps => Object.keys(maps.byCode).length + Object.keys(maps.byNumber).length
  + Object.keys(maps.byLastName).length;

let pending = null;

async function loadHeadshots(forceRefresh) {
  let saved = null;
  try { saved = await LocalStorageManager.obtenerEntradaCache(HEADSHOTS_CACHE_KEY); } catch { saved = null; }
  const savedMaps = saved && isMaps(saved.data) ? saved.data : null;
  if (savedMaps && !forceRefresh && Date.now() - saved.timestamp < HEADSHOTS_TTL_MS) return savedMaps;

  try {
    const drivers = await OpenF1Client.getDrivers({ session_key: 'latest' }, REQUEST_OPTIONS);
    const maps = buildHeadshotMaps(drivers);
    if (countEntries(maps) === 0) throw new Error('OpenF1 returned no usable driver media.');
    try { await LocalStorageManager.guardarCache(HEADSHOTS_CACHE_KEY, maps); } catch { /* best effort */ }
    return maps;
  } catch {
    // Photos change rarely: an older saved copy is still the real published photo.
    return savedMaps || emptyHeadshotMaps();
  }
}

/**
 * @param {{forceRefresh?: boolean}} [options]
 * @returns {Promise<HeadshotMaps>} Never rejects.
 */
export function getDriverHeadshots({ forceRefresh = false } = {}) {
  if (pending && !forceRefresh) return pending;
  const request = loadHeadshots(forceRefresh).catch(() => emptyHeadshotMaps());
  pending = request;
  request.finally(() => { if (pending === request) pending = null; });
  return request;
}

/**
 * Finds a driver's media entry. Priority: acronym, then last name, then race number.
 * When `lastName`/`firstName` are given, a candidate whose names disagree is rejected, so a
 * reused acronym or number never maps to another driver. Last names must match (accents and
 * case ignored); first names may differ by extra words ('Andrea Kimi' matches 'Kimi').
 * @param {HeadshotMaps} maps
 * @param {{code?: string, number?: number|string, lastName?: string, firstName?: string}} query
 * @returns {DriverMedia|null}
 */
export function findDriverMedia(maps, { code, number, lastName, firstName } = {}) {
  if (!isMaps(maps)) return null;
  const last = normalizeName(lastName) || null;
  const first = normalizeName(firstName) || null;
  const candidates = [
    normalizeCode(code) && maps.byCode[normalizeCode(code)],
    last && maps.byLastName[last],
    normalizeNumber(number) && maps.byNumber[normalizeNumber(number)],
  ];
  return candidates.find(entry => namesAgree(entry, last, first)) || null;
}

/** https headshot URL for the driver, or null. Same matching rules as findDriverMedia. */
export function findHeadshot(maps, query = {}) {
  return findDriverMedia(maps, query)?.headshotUrl ?? null;
}

// ---- Fallback for drivers missing from the latest session ----------------------------------

/**
 * Newest row (highest session_key) with an https photo that belongs to the queried driver.
 * With a code the acronym must match: race numbers are reused (#31 was OCO and SHI). Team data
 * of an older session may be outdated, so only the photo and identity are kept.
 * @returns {DriverMedia|null}
 */
export function pickFallbackMedia(rows, { code, lastName, firstName } = {}) {
  const wantedCode = normalizeCode(code);
  const last = normalizeName(lastName) || null;
  const first = normalizeName(firstName) || null;
  if (!wantedCode && !last) return null;
  let best = null;
  let bestOrder = -Infinity;
  (Array.isArray(rows) ? rows : []).forEach(row => {
    if (!row || typeof row !== 'object') return;
    const media = toMedia(row);
    if (!media.headshotUrl || (wantedCode && media.code !== wantedCode) || !namesAgree(media, last, first)) return;
    const order = Number.isFinite(Number(row.session_key)) ? Number(row.session_key) : -1;
    if (order > bestOrder) {
      best = media;
      bestOrder = order;
    }
  });
  return best ? { ...best, colorHex: null, teamName: null } : null;
}

// Per app run: network requests spent, the serial queue and lookups in flight by key.
const fallback = { spent: 0, queue: Promise.resolve(null), inFlight: new Map() };

/** Restores the per-run fallback budget. For tests only. */
export function resetFallbackBudget() {
  fallback.spent = 0;
  fallback.queue = Promise.resolve(null);
  fallback.inFlight.clear();
}

const isRecord = record => record && typeof record === 'object' && Number.isFinite(record.savedAt)
  && (record.media === null || (record.media && typeof record.media === 'object' && httpsUrl(record.media.headshotUrl)));

async function readFallbackRecords() {
  try {
    const saved = await LocalStorageManager.obtenerEntradaCache(HEADSHOT_FALLBACK_CACHE_KEY);
    const data = saved?.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter(([, record]) => isRecord(record)));
  } catch {
    return {};
  }
}

async function loadFallback(key, number, query) {
  const records = await readFallbackRecords();
  const saved = records[key];
  const age = saved ? Date.now() - saved.savedAt : Infinity;
  if (saved && age >= 0 && age < HEADSHOTS_TTL_MS) return saved.media;
  // Out of budget or offline: an older saved photo is still the real published photo.
  if (fallback.spent >= MAX_FALLBACK_REQUESTS) return saved?.media ?? null;
  fallback.spent += 1;

  let media;
  try {
    media = pickFallbackMedia(await OpenF1Client.getDrivers({ driver_number: Number(number) }, REQUEST_OPTIONS), query);
  } catch (error) {
    // OpenF1 answers 404 when it has no rows: a real "no photo". Other failures are not saved.
    if (error?.status !== 404) return saved?.media ?? null;
    media = null;
  }
  const now = Date.now();
  const kept = Object.fromEntries(Object.entries(records)
    .filter(([, record]) => now - record.savedAt >= 0 && now - record.savedAt < HEADSHOTS_TTL_MS));
  kept[key] = { media, savedAt: now };
  try { await LocalStorageManager.guardarCache(HEADSHOT_FALLBACK_CACHE_KEY, kept); } catch { /* best effort */ }
  return media;
}

/**
 * Photo of a driver who is not in the latest-session maps, from that driver's newest OpenF1
 * row that has one (`/drivers?driver_number=N`). Needs the race number plus a code or last name
 * to tell apart drivers who shared a number.
 *
 * Bounded: at most MAX_FALLBACK_REQUESTS network requests per app run, made one at a time;
 * each answer (also "no photo") is saved for 24 h. Call it only after the main maps are in use.
 * @param {{code?: string, number?: number|string, lastName?: string, firstName?: string}} query
 * @returns {Promise<DriverMedia|null>} Never rejects.
 */
export function getFallbackDriverMedia(query = {}) {
  const number = normalizeNumber(query?.number);
  const code = normalizeCode(query?.code);
  const last = normalizeName(query?.lastName);
  if (!number || (!code && !last)) return Promise.resolve(null);
  const key = `${number}:${code || last}`;
  const shared = fallback.inFlight.get(key);
  if (shared) return shared;
  const run = fallback.queue
    .then(() => loadFallback(key, number, query))
    .catch(() => null);
  fallback.queue = run;
  fallback.inFlight.set(key, run);
  run.then(() => { if (fallback.inFlight.get(key) === run) fallback.inFlight.delete(key); });
  return run;
}

export default { getDriverHeadshots, findHeadshot, findDriverMedia, getFallbackDriverMedia };
