import LocalStorageManager from '../storage/LocalStorageManager';
import { combineUtcDateTime } from '../utils/timezone';

const BASE_URL = 'https://api.jolpi.ca/ergast/f1';
const SEASONS_CACHE_KEY = 'jolpica_v1_seasons';
const DAY_MS = 24 * 60 * 60 * 1000;

async function fetchCollection(path, tableName, collectionName, extractPage, strict = false) {
  const items = [];
  let offset = 0;

  while (true) {
    const pagePath = offset === 0
      ? path
      : `${path}${path.includes('?') ? '&' : '?'}offset=${offset}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let payload;
    try {
      const response = await fetch(`${BASE_URL}${pagePath}`, { signal: controller.signal, ...(strict ? { cache: 'no-store' } : {}) });
      if (!response.ok) throw new Error(`Jolpica HTTP ${response.status}`);
      payload = await response.json();
    } finally {
      clearTimeout(timeout);
    }

    const collection = payload?.MRData?.[tableName]?.[collectionName];
    const page = extractPage ? extractPage(collection) : collection;
    if (!Array.isArray(page)) throw new Error('Respuesta de Jolpica no válida.');
    items.push(...page);
    offset += page.length;
    const total = Number(payload.MRData.total ?? offset);
    if (strict && (!/^\d+$/.test(String(payload.MRData.total)) || !Number.isSafeInteger(total) || offset > total)) {
      throw new Error('Respuesta incompleta de Jolpica.');
    }
    if (!Number.isFinite(total) || total < 0) throw new Error('Paginación de Jolpica no válida.');
    if (offset >= total) return items;
    if (page.length === 0) throw new Error('Respuesta incompleta de Jolpica.');
  }
}

async function loadWithCache(key, maxAgeMs, loader, includeOrigin = false) {
  const cached = await LocalStorageManager.obtenerCache(key, maxAgeMs);
  if (Array.isArray(cached)) return { data: cached, warning: null, ...(includeOrigin ? { origin: 'cache' } : {}) };

  try {
    const result = await loader();
    // Una respuesta parcial no reemplaza una copia completa ya guardada.
    if (!result.warning) await LocalStorageManager.guardarCache(key, result.data);
    return { ...result, ...(includeOrigin ? { origin: 'api' } : {}) };
  } catch (error) {
    const backup = await LocalStorageManager.obtenerUltimaCopiaCache(key);
    if (Array.isArray(backup)) {
      return {
        data: backup,
        warning: 'No se pudo actualizar con Jolpica. Mostrando la última copia guardada.',
        ...(includeOrigin ? { origin: 'stale-cache', error: error.message } : {}),
      };
    }
    throw error;
  }
}

// Conserva las claves v2 existentes; pilotos y constructores tienen copias independientes.
const STANDINGS_TTL = 3600000;
const standingsRequests = new Map();

function standingsKey(year, kind) {
  if (!/^\d{4}$/.test(String(year)) || Number(year) < 1950) throw new Error('Temporada no válida.');
  return `jolpica_v2_${kind}_standings_${year}`;
}

function validateStandings(data, year, kind) {
  if (!Array.isArray(data)) throw new Error('Clasificación de Jolpica no válida.');
  const ids = new Set();
  const text = value => value == null || typeof value === 'string';
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  let round;
  for (const entry of data) {
    const participant = kind === 'driver' ? entry?.Driver : entry?.Constructor;
    const id = kind === 'driver' ? participant?.driverId : participant?.constructorId;
    if (!object(entry) || String(entry.season) !== String(year) || !object(participant)
        || typeof id !== 'string' || !id.trim() || ids.has(id)
        || (entry.round != null && !/^\d+$/.test(String(entry.round)))) {
      throw new Error('Identidad de clasificación no válida.');
    }
    if (ids.size && round !== entry.round) throw new Error('Rondas de clasificación incompatibles.');
    round = entry.round;
    for (const field of ['position', 'points', 'wins']) {
      const value = entry[field];
      if (value != null && (typeof value !== 'string' && typeof value !== 'number'
          || String(value).trim() && (!Number.isFinite(Number(value)) || Number(value) < 0))) {
        throw new Error('Cifras de clasificación no válidas.');
      }
    }
    if (!text(entry.positionText) || !['givenName', 'familyName', 'code', 'nationality', 'permanentNumber', 'name']
      .every(field => text(participant[field]))) throw new Error('Participante de clasificación no válido.');
    if (kind === 'driver' && entry.Constructors != null && (!Array.isArray(entry.Constructors)
      || entry.Constructors.some(team => !object(team) || !text(team.constructorId) || !text(team.name)))) {
      throw new Error('Constructores de clasificación no válidos.');
    }
    ids.add(id);
  }
}

function standingsSnapshot(record, origin, kind, extra = {}) {
  return {
    data: record.data, origin, storedAt: record.timestamp,
    stale: Date.now() - record.timestamp > STANDINGS_TTL, persisted: true,
    incomplete: record.data.some(entry => ['position', 'points', 'wins'].some(field => entry[field] == null || String(entry[field]).trim() === '')
      || (kind === 'driver' ? !entry.Driver.familyName || !entry.Constructors?.length : !entry.Constructor.name)),
    warning: null, error: null, ...extra,
  };
}

async function cachedStandings(year, kind) {
  const record = await LocalStorageManager.obtenerEntradaCache(standingsKey(year, kind));
  if (!record) return null;
  try { validateStandings(record.data, year, kind); } catch { return null; }
  return standingsSnapshot(record, Date.now() - record.timestamp > STANDINGS_TTL ? 'stale-cache' : 'cache', kind);
}

/** Solo lectura local: cualquiera de las tablas válidas acredita el año guardado. */
export async function getCachedSeasonStandings(year) {
  const [drivers, teams] = await Promise.all([cachedStandings(year, 'driver'), cachedStandings(year, 'constructor')]);
  return drivers || teams ? { drivers, teams } : null;
}

function getSeasonStandings(year, kind, { forceRefresh = false } = {}) {
  let key;
  try { key = standingsKey(year, kind); } catch (error) { return Promise.reject(error); }
  const pending = standingsRequests.get(key);
  if (pending && (!forceRefresh || pending.forceRefresh)) return pending.promise;
  const request = { forceRefresh };
  standingsRequests.set(key, request);
  const isCurrent = () => standingsRequests.get(key) === request;
  request.promise = (async () => {
    const cached = await cachedStandings(year, kind);
    if (cached && !cached.stale && !forceRefresh) return cached;
    let data;
    try {
      const collection = kind === 'driver' ? 'DriverStandings' : 'ConstructorStandings';
      data = await fetchCollection(`/${year}/${kind}standings.json?limit=100`, 'StandingsTable', 'StandingsLists', lists => {
        if (!Array.isArray(lists)) throw new Error('Clasificación de Jolpica no válida.');
        return lists.flatMap(list => {
          if (String(list?.season) !== String(year) || !Array.isArray(list?.[collection])) {
            throw new Error('La clasificación no corresponde a la temporada solicitada.');
          }
          return list[collection].map(entry => ({ ...entry, season: String(list.season), round: list.round ?? null }));
        });
      }, true);
      validateStandings(data, year, kind);
    } catch (error) {
      const backup = await cachedStandings(year, kind);
      if (backup) return { ...backup,
        warning: 'No se pudo actualizar con Jolpica. Mostrando la última copia guardada.', error: error.message,
      };
      error.code = 'STANDINGS_UNAVAILABLE';
      throw error;
    }
    let saved = null;
    let warning = null;
    try { saved = await LocalStorageManager.guardarCacheConfirmada(key, data, isCurrent); }
    catch { warning = 'No se pudo guardar esta respuesta para consultarla sin conexión.'; }
    return standingsSnapshot({ data, timestamp: saved?.timestamp ?? Date.now() }, 'api', kind, {
      storedAt: saved?.timestamp ?? null, stale: false, persisted: Boolean(saved), warning,
    });
  })().finally(() => { if (isCurrent()) standingsRequests.delete(key); });
  return request.promise;
}

export function getSeasonDriverStandings(year, options) {
  return getSeasonStandings(year, 'driver', options);
}

export function getSeasonConstructorStandings(year, options) {
  return getSeasonStandings(year, 'constructor', options);
}

function driverName(driver) {
  if (!driver) return null;
  const initial = driver.givenName ? `${driver.givenName[0]}.` : '';
  return [initial, driver.familyName].filter(Boolean).join(' ').toUpperCase() || null;
}

function firstPlacedDrivers(results) {
  if (!Array.isArray(results)) return null;
  return results.filter(result => String(result.position) === '1')
    .map(result => driverName(result.Driver)).filter(Boolean).join(' / ') || null;
}

export function transformRaces(races, winnerRaces = [], qualifyingRaces = []) {
  const winners = new Map(winnerRaces.map(race => [String(race.round), race.Results]));
  const qualifying = new Map(qualifyingRaces.map(race => [String(race.round), race.QualifyingResults]));

  return races.map(race => ({
    round: Number(race.round),
    gp: race.raceName || 'Sin datos',
    circuit: race.Circuit?.circuitName || 'Sin datos',
    winner: firstPlacedDrivers(winners.get(String(race.round))),
    qualifyingFirst: firstPlacedDrivers(qualifying.get(String(race.round))),
  })).sort((a, b) => a.round - b.round);
}

export function filterHistoricalRaces(races, query) {
  const search = query.trim().toLowerCase();
  if (!search) return races;
  return races.filter(race => [race.gp, race.circuit, race.winner, race.qualifyingFirst]
    .some(value => (value || '').toLowerCase().includes(search)));
}

export function getSeasons() {
  return loadWithCache(SEASONS_CACHE_KEY, DAY_MS, async () => {
    const seasons = await fetchCollection('/seasons.json?limit=100', 'SeasonTable', 'Seasons');
    const years = [...new Set(seasons.map(item => String(item.season)))]
      .filter(year => /^\d{4}$/.test(year) && Number(year) >= 1950)
      .sort((a, b) => Number(b) - Number(a));
    return { data: years, warning: null };
  });
}

// El calendario comparte su clave v1 con los consumidores existentes.
const CALENDAR_TTL = 3600000;
const calendarRequests = new Map();

function calendarKey(year) {
  if (!/^\d{4}$/.test(String(year)) || Number(year) < 1950) throw new Error('Temporada no válida.');
  return `jolpica_v1_calendar_${year}`;
}

function validateCalendar(data, year) {
  if (!Array.isArray(data)) throw new Error('Calendario no válido.');
  const rounds = new Set();
  for (const race of data) {
    const round = Number(race?.round);
    if (!race || String(race.season) !== String(year) || !/^\d+$/.test(String(race.round))
      || !Number.isSafeInteger(round) || round < 1 || rounds.has(round)) {
      throw new Error('Identidad de Gran Premio no válida en el calendario de Jolpica.');
    }
    const object = value => value == null || (typeof value === 'object' && !Array.isArray(value));
    const text = value => value == null || typeof value === 'string';
    if (!text(race.raceName) || !object(race.Circuit) || !text(race.Circuit?.circuitName)
      || !object(race.Circuit?.Location) || !text(race.Circuit?.Location?.country)
      || !text(race.Circuit?.Location?.locality)) throw new Error('Datos de calendario no válidos.');
    for (const session of [race, race.FirstPractice, race.SecondPractice, race.ThirdPractice,
      race.Qualifying, race.Sprint, race.SprintQualifying, race.SprintShootout]) {
      if (!object(session) || !text(session?.date) || !text(session?.time)) throw new Error('Horario de calendario no válido.');
    }
    rounds.add(round);
  }
}

function calendarSnapshot(record, origin, extra = {}) {
  return {
    data: record.data, origin, storedAt: record.timestamp,
    stale: Date.now() - record.timestamp > CALENDAR_TTL, persisted: true,
    incomplete: record.data.some(race => !race.raceName || !race.Circuit?.circuitName
      || !combineUtcDateTime(race.date, race.time)),
    warning: null, error: null, ...extra,
  };
}

/** Lee únicamente la copia pública del año indicado. No consulta la red. */
export async function getCachedSeasonCalendar(year) {
  const record = await LocalStorageManager.obtenerEntradaCache(calendarKey(year));
  if (!record) return null;
  try { validateCalendar(record.data, year); } catch { return null; }
  return calendarSnapshot(record, Date.now() - record.timestamp > CALENDAR_TTL ? 'stale-cache' : 'cache');
}

/** Metadatos por respuesta; TTL no equivale a actualidad oficial ni a conexión. */
export function getSeasonCalendarSnapshot(year, { forceRefresh = false } = {}) {
  let key;
  try { key = calendarKey(year); } catch (error) { return Promise.reject(error); }
  const pending = calendarRequests.get(key);
  if (pending && (!forceRefresh || pending.forceRefresh)) return pending.promise;
  const request = { forceRefresh };
  calendarRequests.set(key, request);
  const isCurrent = () => calendarRequests.get(key) === request;
  request.promise = (async () => {
    const cached = await getCachedSeasonCalendar(year);
    if (cached && !cached.stale && !forceRefresh) return cached;
    let data;
    try {
      data = await fetchCollection(`/${year}.json`, 'RaceTable', 'Races', undefined, true);
      validateCalendar(data, year);
    } catch (error) {
      const backup = await getCachedSeasonCalendar(year);
      if (backup) return { ...backup,
        warning: 'No se pudo actualizar con Jolpica. Mostrando la última copia guardada.',
        error: error.message,
      };
      error.code = 'CALENDAR_UNAVAILABLE';
      throw error;
    }
    let saved = null;
    let warning = null;
    // La validación/paginación completa precede al guardado. Nunca borra el respaldo.
    try {
      saved = await LocalStorageManager.guardarCacheConfirmada(key, data, isCurrent);
    } catch {
      warning = 'No se pudo guardar esta respuesta para consultarla sin conexión.';
    }
    return calendarSnapshot({ data, timestamp: saved?.timestamp ?? Date.now() }, 'api', {
      storedAt: saved?.timestamp ?? null, stale: false, persisted: Boolean(saved), warning,
    });
  })().finally(() => { if (isCurrent()) calendarRequests.delete(key); });
  return request.promise;
}

/** Conserva el formato público anterior para Inicio y otros consumidores. */
export function getSeasonCalendar(year) {
  // El aviso de escritura es propio del nuevo contrato; no implica desconexión en Inicio.
  return getSeasonCalendarSnapshot(year).then(({ data, warning, origin }) => ({ data, warning: origin === 'api' ? null : warning }));
}

export function getSeasonHistory(year) {
  if (!/^\d{4}$/.test(String(year)) || Number(year) < 1950) {
    return Promise.reject(new Error('Temporada no válida.'));
  }
  return loadWithCache(`jolpica_v1_history_${year}`, 60 * 60 * 1000, async () => {
    const races = await fetchCollection(`/${year}.json`, 'RaceTable', 'Races');
    if (races.length === 0) return { data: [], warning: null };

    const [winners, qualifying] = await Promise.allSettled([
      fetchCollection(`/${year}/results/1.json?limit=100`, 'RaceTable', 'Races'),
      fetchCollection(`/${year}/qualifying/1.json?limit=100`, 'RaceTable', 'Races'),
    ]);
    const partial = winners.status === 'rejected' || qualifying.status === 'rejected';
    return {
      data: transformRaces(
        races,
        winners.status === 'fulfilled' ? winners.value : [],
        qualifying.status === 'fulfilled' ? qualifying.value : [],
      ),
      warning: partial
        ? 'No se pudieron cargar todos los resultados. Los datos no disponibles se muestran con —.'
        : null,
    };
  });
}
