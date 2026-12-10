/**
 * TrackOutlineService - Real circuit outline for a Jolpica race (circuit name, locality, country).
 *
 * Finds the matching OpenF1 meeting and reuses OpenF1TrackService.getTrackOutline, which draws
 * the outline from recorded car positions. OpenF1 covers 2023 onward: for older seasons, or when
 * the requested season has no usable match, the most recent prior OpenF1 season is tried once
 * (circuit geometry is stable between seasons). `meetingYear` tells which season was drawn.
 *
 * Request budget per call: at most two `/meetings` queries and one outline fetch. Outlines are
 * cached per circuit with no TTL. Never throws: failures return `{ disponible: false }`.
 */
import LocalStorageManager from '../storage/LocalStorageManager';
import OpenF1Client from './OpenF1Client';
import { FIRST_OPENF1_SEASON, getMeetingsForYear, getTrackOutline, parseOpenF1Date } from './OpenF1TrackService';
import { getCountryIso2 } from '../utils/countryFlags';

const CACHE_PREFIX = 'openf1_v1_track_outline_';

/** Accent-, case- and punctuation-insensitive text ('Monte-Carlo' -> 'monte carlo'). */
export function normalizePlace(value) {
  if (typeof value !== 'string') return '';
  const plain = typeof value.normalize === 'function'
    ? value.normalize('NFD').replace(/[̀-ͯ]/g, '')
    : value;
  return plain.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Storage key for a circuit: its Jolpica name, or locality + country when the name is missing. */
export function circuitCacheKey({ circuitName, locality, country } = {}) {
  const base = normalizePlace(circuitName) || [normalizePlace(locality), normalizePlace(country)].filter(Boolean).join(' ');
  return base ? `${CACHE_PREFIX}${base.replace(/ /g, '_')}` : null;
}

// Whole-word containment, so 'spa' does not match inside 'space'.
const containsWords = (text, words) => Boolean(text && words && words.length >= 3 && ` ${text} `.includes(` ${words} `));

function matchScore(meeting, { circuit, locality, countryIso }) {
  const location = normalizePlace(meeting.location);
  const shortName = normalizePlace(meeting.circuit_short_name);
  if (locality && (locality === location || locality === shortName)) return 3;
  if (circuit && (circuit === shortName || containsWords(circuit, shortName) || containsWords(circuit, location))) return 2;
  if (countryIso && getCountryIso2(meeting.country_name) === countryIso) return 1;
  return 0;
}

/**
 * Picks the OpenF1 meeting for a Jolpica race among already-held, non-cancelled Grands Prix
 * (testing excluded). Locality or circuit-name matches win; a country match is accepted only
 * when it is unique (countries such as the USA host several races).
 * @returns {object|null}
 */
export function matchMeeting(meetings, { circuitName, locality, country } = {}, now = Date.now()) {
  const query = {
    circuit: normalizePlace(circuitName),
    locality: normalizePlace(locality),
    countryIso: getCountryIso2(country),
  };
  const held = (Array.isArray(meetings) ? meetings : []).filter(meeting => {
    if (!meeting || meeting.meeting_key == null || meeting.is_cancelled === true) return false;
    if (/test/i.test(`${meeting.meeting_name ?? ''} ${meeting.meeting_official_name ?? ''}`)) return false;
    const start = parseOpenF1Date(meeting.date_start);
    return start == null || start <= now;
  });
  const scored = held.map(meeting => ({ meeting, score: matchScore(meeting, query) })).filter(({ score }) => score > 0);
  const best = Math.max(0, ...scored.map(({ score }) => score));
  const top = scored.filter(({ score }) => score === best);
  if (best >= 2) return top[top.length - 1].meeting; // latest of the season if repeated
  return top.length === 1 ? top[0].meeting : null;
}

/** Seasons to query, in order: the requested one (when OpenF1 covers it) and one prior fallback. */
export function candidateYears(year, now = Date.now()) {
  const currentYear = new Date(now).getUTCFullYear();
  const requested = Number(year);
  if (Number.isInteger(requested) && requested >= FIRST_OPENF1_SEASON) {
    return requested > FIRST_OPENF1_SEASON ? [requested, requested - 1] : [requested];
  }
  // Before 2023 (or unknown): the most recent complete OpenF1 season.
  return [Math.max(FIRST_OPENF1_SEASON, currentYear - 1)];
}

function isOutline(value) {
  return value && Array.isArray(value.points) && value.points.length >= 2
    && value.points.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y));
}

const pendingByKey = new Map();

async function loadOutline(race, cacheKey, client, now) {
  if (cacheKey) {
    try {
      const saved = await LocalStorageManager.obtenerUltimaCopiaCache(cacheKey);
      if (isOutline(saved)) {
        return { disponible: true, points: saved.points, meetingName: saved.meetingName ?? null, meetingYear: saved.meetingYear ?? null };
      }
    } catch { /* ignore unreadable cache */ }
  }

  let meeting = null;
  let meetingYear = null;
  for (const candidateYear of candidateYears(race.year, now)) {
    let meetings;
    try {
      meetings = await getMeetingsForYear(candidateYear, { client });
    } catch {
      return { disponible: false }; // network error: do not spend more requests
    }
    meeting = matchMeeting(meetings, race, now);
    if (meeting) { meetingYear = Number(meeting.year) || candidateYear; break; }
  }
  if (!meeting) return { disponible: false };

  try {
    const outline = await getTrackOutline(meeting, { client, ahora: now });
    const result = { points: outline.points, meetingName: meeting.meeting_name ?? null, meetingYear };
    if (!isOutline(result)) return { disponible: false };
    if (cacheKey) {
      try { await LocalStorageManager.guardarCache(cacheKey, result); } catch { /* best effort */ }
    }
    return { disponible: true, ...result };
  } catch {
    return { disponible: false };
  }
}

/**
 * @param {{year?: number|string, circuitName?: string, locality?: string, country?: string}} race
 * @param {{client?: object, now?: number}} [options] `client` defaults to the shared OpenF1Client.
 * @returns {Promise<{disponible: true, points: Array<{x:number,y:number}>, meetingName: string|null,
 *   meetingYear: number} | {disponible: false}>}
 */
export function getTrackOutlineForRace(race = {}, { client = OpenF1Client, now = Date.now() } = {}) {
  const { circuitName, locality, country } = race || {};
  if (![circuitName, locality, country].some(value => typeof value === 'string' && value.trim())) {
    return Promise.resolve({ disponible: false });
  }
  const cacheKey = circuitCacheKey(race);
  const shared = cacheKey && pendingByKey.get(cacheKey);
  if (shared) return shared;
  const request = loadOutline(race, cacheKey, client, now).catch(() => ({ disponible: false }));
  if (cacheKey) {
    pendingByKey.set(cacheKey, request);
    request.finally(() => { if (pendingByKey.get(cacheKey) === request) pendingByKey.delete(cacheKey); });
  }
  return request;
}

export default { getTrackOutlineForRace };
