import { useEffect, useRef, useState } from 'react';
import { findHeadshot, getDriverHeadshots, getFallbackDriverMedia } from '../services/DriverHeadshotService';

// After an empty result (OpenF1 unreachable and nothing saved) screens wait this long before
// asking again, so lists that mount and unmount do not spend the 30 req/min OpenF1 budget.
export const HEADSHOTS_RETRY_MS = 5 * 60 * 1000;

const EMPTY_MAPS = Object.freeze({ byCode: {}, byNumber: {}, byLastName: {} });

const hasEntries = maps => Boolean(maps) && ['byCode', 'byNumber', 'byLastName']
  .some(name => maps[name] && Object.keys(maps[name]).length > 0);

// Module-level memo shared by every mounted screen: one request per app session.
const memo = { maps: null, pending: null, emptyAt: null };

function loadShared() {
  if (memo.maps) return Promise.resolve(memo.maps);
  if (memo.pending) return memo.pending;
  if (memo.emptyAt !== null && Date.now() - memo.emptyAt < HEADSHOTS_RETRY_MS) return Promise.resolve(EMPTY_MAPS);
  const request = Promise.resolve()
    .then(() => getDriverHeadshots())
    .catch(() => null)
    .then(maps => {
      if (hasEntries(maps)) {
        memo.maps = maps;
        memo.emptyAt = null;
        return maps;
      }
      memo.emptyAt = Date.now();
      return EMPTY_MAPS;
    })
    .finally(() => { if (memo.pending === request) memo.pending = null; });
  memo.pending = request;
  return request;
}

/**
 * Copy of `maps` with a fallback entry under each key it can fill. It never replaces another
 * driver's entry; the same driver's entry without a photo keeps its team colour and gains the photo.
 */
function withFallbackMedia(maps, media) {
  const next = { byCode: { ...maps.byCode }, byNumber: { ...maps.byNumber }, byLastName: { ...maps.byLastName } };
  const put = (mapName, key) => {
    if (!key) return;
    const existing = next[mapName][key];
    if (!existing) next[mapName][key] = media;
    else if (!existing.headshotUrl && existing.code && existing.code === media.code) {
      next[mapName][key] = { ...existing, headshotUrl: media.headshotUrl };
    }
  };
  put('byCode', media.code);
  put('byNumber', media.number);
  put('byLastName', media.lastName);
  return next;
}

/**
 * Looks up, one at a time, the drivers that still have no photo in the shared maps. Runs only
 * after the main maps are in use and stops when the screen goes away.
 * @returns {Promise<object|null>} The updated shared maps, or null when nothing was added.
 */
async function fillMissing(queries, isActive) {
  if (typeof getFallbackDriverMedia !== 'function') return null;
  let changed = false;
  for (const query of queries) {
    if (!isActive() || !memo.maps) break;
    if (!query || findHeadshot(memo.maps, query)) continue;
    // eslint-disable-next-line no-await-in-loop -- one request at a time protects the rate limit.
    const media = await getFallbackDriverMedia(query);
    if (media?.headshotUrl && memo.maps) {
      memo.maps = withFallbackMedia(memo.maps, media);
      changed = true;
    }
  }
  return changed ? memo.maps : null;
}

const queryKey = query => [query?.code, query?.number, query?.lastName, query?.firstName]
  .map(value => (value === null || value === undefined ? '' : String(value)))
  .join('|');

/** Clears the shared memo. For tests only. */
export function resetDriverHeadshotsMemo() {
  memo.maps = null;
  memo.pending = null;
  memo.emptyAt = null;
}

/**
 * Driver photo lookup maps (see DriverHeadshotService) shared across screens.
 * Pass `enabled = false` until the screen has drivers to show: photos are an enhancement and
 * must not compete with the screen's own data request.
 *
 * `fallbackFor` lists the drivers the screen shows ({code, number, lastName, firstName}). Once
 * the maps are in use, those still without a photo (e.g. not in the latest session) are looked
 * up with DriverHeadshotService.getFallbackDriverMedia, which caps the extra requests.
 * @param {boolean} [enabled]
 * @param {Array<{code?: string, number?: number|string, lastName?: string, firstName?: string}>|null} [fallbackFor]
 * @returns {{byCode: object, byNumber: object, byLastName: object}}
 */
export default function useDriverHeadshots(enabled = true, fallbackFor = null) {
  const [maps, setMaps] = useState(() => memo.maps ?? EMPTY_MAPS);
  const wanted = Array.isArray(fallbackFor) ? fallbackFor : [];
  const wantedRef = useRef(wanted);
  wantedRef.current = wanted;
  const wantedKey = wanted.map(queryKey).join(',');

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    loadShared().then(result => {
      // An empty result keeps the initial empty maps: no re-render, rows keep their initials.
      if (!active || !result || result === EMPTY_MAPS) return;
      setMaps(result);
      if (wantedRef.current.length === 0) return;
      fillMissing(wantedRef.current, () => active).then(next => {
        if (active && next) setMaps(next);
      }, () => {});
    });
    return () => { active = false; };
  }, [enabled, wantedKey]);

  return maps;
}
