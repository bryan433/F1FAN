/**
 * LatestSessionService - The most recent session OpenF1 has published, for the "En Vivo" tab.
 *
 * OpenF1's free data is historical: it does not stream a session in progress. Everything here
 * describes "the latest session available in OpenF1", never real-time timing.
 *
 * Request budget (OpenF1 allows 30 requests per minute; OpenF1Client spaces calls ~2.1 s apart
 * and every call below is awaited before the next one starts):
 * - Saved snapshot of the same session: one request (`/sessions?session_key=latest`).
 * - A newer session: seven requests (sessions, meetings, drivers, session_result, race_control,
 *   team_radio, weather).
 * - Fastest-lap telemetry: two requests per driver (laps, then car_data for that lap only).
 * - Circuit outline: OpenF1TrackService.getTrackOutline (three requests), saved per meeting.
 *
 * No exported function rejects. A failed snapshot is `{ disponible: false, motivo }`; a failed
 * section of a snapshot degrades to empty data and is listed in `seccionesFallidas`.
 *
 * @typedef {Object} LatestSession
 * @property {number} sessionKey
 * @property {number|null} meetingKey
 * @property {string} nombre        Spanish session name ('Carrera', 'Clasificación', ...).
 * @property {string|null} tipo     OpenF1 session_type ('Race', 'Qualifying', 'Practice').
 * @property {string|null} gpNombre Meeting name ('Abu Dhabi Grand Prix').
 * @property {string|null} circuito Circuit short name ('Yas Marina Circuit').
 * @property {string|null} localidad
 * @property {string|null} pais
 * @property {number|null} anio
 * @property {string|null} inicio   ISO date.
 * @property {string|null} fin      ISO date.
 * @property {boolean} enCurso      True while `inicio <= now < fin`.
 *
 * @typedef {Object} ClassificationRow
 * @property {number|null} posicion
 * @property {number} numero
 * @property {string|null} codigo
 * @property {string|null} nombre
 * @property {string|null} apellido
 * @property {string|null} equipo
 * @property {string|null} colorHex     '#RRGGBB' team colour.
 * @property {string|null} headshotUrl  https photo URL.
 * @property {number|null} vueltas
 * @property {string} gap               Display text: '+1.672 s', '+1 VUELTA', 'LÍDER', 'DNF', ...
 * @property {boolean} dnf
 * @property {boolean} dns
 * @property {boolean} dsq
 * @property {number|null} puntos
 */
import LocalStorageManager from '../storage/LocalStorageManager';
import OpenF1Client, { SESSION_TIMEOUT_MS } from './OpenF1Client';
import { getTrackOutline, parseOpenF1Date } from './OpenF1TrackService';
import { getDriverHeadshots, findDriverMedia } from './DriverHeadshotService';

export const SNAPSHOT_CACHE_KEY = 'openf1_v1_latest_session_snapshot';
export const TELEMETRY_CACHE_KEY = 'openf1_v1_latest_session_telemetry';
export const OUTLINE_CACHE_KEY = 'openf1_v1_latest_session_outline';
/** OpenF1 keeps completing results and messages for a while after a session ends. */
export const SETTLE_MS = 2 * 60 * 60 * 1000;
/** Reuse window for a snapshot that can still change (in progress, just finished or partial). */
export const PROVISIONAL_TTL_MS = 2 * 60 * 1000;
/** Throttle position counted as "full throttle". */
export const FULL_THROTTLE_MIN = 98;
const MIN_TELEMETRY_SAMPLES = 10;
const CACHE_VERSION = 1;

// Real responses take 1-4 s: every request here waits up to 12 s before it is aborted.
const REQUEST_OPTIONS = Object.freeze({ timeoutMs: SESSION_TIMEOUT_MS });

/** Snapshot sections, in the order they are reported when they fail. */
export const SNAPSHOT_SECTIONS = ['gp', 'pilotos', 'clasificacion', 'controlCarrera', 'radios', 'clima'];

// ---- Small value helpers ----------------------------------------------------------------------

const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value);
const finiteOrNull = value => (isFiniteNumber(value) ? value : null);
const textOrNull = value => (typeof value === 'string' && value.trim() ? value.trim() : null);
const toIso = ms => (isFiniteNumber(ms) ? new Date(ms).toISOString() : null);
const httpsUrl = value => (typeof value === 'string' && /^https:\/\/[^\s<>"'`\\]+$/i.test(value.trim())
  ? value.trim() : null);
const colourHex = value => (typeof value === 'string' && /^#?[0-9a-f]{6}$/i.test(value.trim())
  ? `#${value.trim().replace('#', '').toUpperCase()}` : null);
const driverNumberOf = value => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
};
const upperOrNull = value => textOrNull(value)?.toUpperCase() ?? null;

/** 'sin-conexion' when a request never got an answer (network error or timeout), else 'error'. */
export function failureReason(error) {
  const name = error?.name;
  return name === 'TypeError' || name === 'AbortError' ? 'sin-conexion' : 'error';
}

/** Runs one OpenF1 list request. HTTP 404 means "no rows" in OpenF1, so it is an empty list. */
async function fetchList(request) {
  try {
    const data = await request();
    if (Array.isArray(data)) return { ok: true, data };
    return { ok: false, error: new Error('OpenF1 returned an unexpected payload.') };
  } catch (error) {
    if (error?.status === 404) return { ok: true, data: [] };
    return { ok: false, error };
  }
}

// ---- Mapping ---------------------------------------------------------------------------------

const SESSION_NAMES = {
  race: 'Carrera',
  qualifying: 'Clasificación',
  sprint: 'Sprint',
  'sprint qualifying': 'Clasificación Sprint',
  'sprint shootout': 'Clasificación Sprint',
  'practice 1': 'Práctica 1',
  'practice 2': 'Práctica 2',
  'practice 3': 'Práctica 3',
};

/** Spanish name of an OpenF1 session_name ('Race' -> 'Carrera'); unknown names are kept. */
export function sessionNameEs(name) {
  const key = typeof name === 'string' ? name.trim().toLowerCase() : '';
  if (!key) return 'Sesión';
  if (SESSION_NAMES[key]) return SESSION_NAMES[key];
  const day = /^day (\d+)$/.exec(key);
  return day ? `Día ${day[1]}` : name.trim();
}

function formatGapValue(value) {
  if (isFiniteNumber(value)) return `+${value.toFixed(3)} s`;
  const text = textOrNull(value);
  if (!text) return null;
  const laps = /^\+?\s*(\d+)\s*LAPS?$/i.exec(text);
  if (laps) return `+${laps[1]} ${Number(laps[1]) === 1 ? 'VUELTA' : 'VUELTAS'}`;
  const number = Number(text.replace(/^\+/, ''));
  return Number.isFinite(number) ? `+${number.toFixed(3)} s` : text.toUpperCase();
}

/**
 * Display gap of a /session_result row: 'DSQ', 'DNS', 'DNF', 'LÍDER', '+1.672 s', '+1 VUELTA'.
 * Qualifying rows carry one gap per segment (Q1, Q2, Q3): the last segment the driver took part
 * in is shown, prefixed with its name when it is not the final one ('Q2 +0.300 s').
 */
export function formatGap({ position, gap_to_leader: gap, dnf, dns, dsq } = {}) {
  if (dsq === true) return 'DSQ';
  if (dns === true) return 'DNS';
  if (dnf === true) return 'DNF';
  if (position === 1) return 'LÍDER';
  if (Array.isArray(gap)) {
    for (let index = gap.length - 1; index >= 0; index -= 1) {
      const text = formatGapValue(gap[index]);
      if (text) return index === gap.length - 1 ? text : `Q${index + 1} ${text}`;
    }
    return '—';
  }
  return formatGapValue(gap) ?? '—';
}

function indexDrivers(drivers) {
  const byNumber = new Map();
  (Array.isArray(drivers) ? drivers : []).forEach(row => {
    const numero = driverNumberOf(row?.driver_number);
    if (numero != null && !byNumber.has(numero)) byNumber.set(numero, row);
  });
  return byNumber;
}

function identity(row, media) {
  if (row) {
    return {
      codigo: upperOrNull(row.name_acronym),
      nombre: textOrNull(row.first_name),
      apellido: textOrNull(row.last_name),
      equipo: textOrNull(row.team_name),
      colorHex: colourHex(row.team_colour),
      headshotUrl: httpsUrl(row.headshot_url),
    };
  }
  return {
    codigo: media?.code ?? null,
    nombre: null,
    apellido: null,
    equipo: media?.teamName ?? null,
    colorHex: media?.colorHex ?? null,
    headshotUrl: media?.headshotUrl ?? null,
  };
}

/**
 * Classification rows from /session_result joined with /drivers, sorted by position (rows
 * without a position last). `mediaMaps` (DriverHeadshotService) fills identity gaps when the
 * /drivers request failed.
 * @returns {ClassificationRow[]}
 */
export function buildClassification(results, drivers, mediaMaps = null) {
  const byNumber = indexDrivers(drivers);
  return (Array.isArray(results) ? results : [])
    .map((row, index) => ({ row, index, numero: driverNumberOf(row?.driver_number) }))
    .filter(({ row, numero }) => row && typeof row === 'object' && numero != null)
    .map(({ row, index, numero }) => {
      const posicion = Number.isInteger(row.position) && row.position > 0 ? row.position : null;
      const driver = byNumber.get(numero);
      const media = !driver && mediaMaps ? findDriverMedia(mediaMaps, { number: numero }) : null;
      return {
        index,
        entry: {
          posicion,
          numero,
          ...identity(driver, media),
          vueltas: Number.isInteger(row.number_of_laps) ? row.number_of_laps : null,
          gap: formatGap({ ...row, position: posicion }),
          dnf: row.dnf === true,
          dns: row.dns === true,
          dsq: row.dsq === true,
          puntos: finiteOrNull(row.points),
        },
      };
    })
    .sort((a, b) => (a.entry.posicion ?? Infinity) - (b.entry.posicion ?? Infinity) || a.index - b.index)
    .map(({ entry }) => entry);
}

/** Newest-first order of rows with an OpenF1 `date`; equal or missing dates keep the later row first. */
function newestFirst(rows) {
  return rows
    .map((row, index) => ({ row, index, t: parseOpenF1Date(row?.date) }))
    .sort((a, b) => (b.t ?? -Infinity) - (a.t ?? -Infinity) || b.index - a.index)
    .map(({ row }) => row);
}

/** Race control messages, newest first. */
export function mapRaceControl(rows) {
  return newestFirst((Array.isArray(rows) ? rows : []).filter(row => row && textOrNull(row.message)))
    .map(row => ({
      fecha: textOrNull(row.date),
      vuelta: Number.isInteger(row.lap_number) ? row.lap_number : null,
      categoria: textOrNull(row.category),
      bandera: upperOrNull(row.flag),
      alcance: textOrNull(row.scope),
      sector: Number.isInteger(row.sector) ? row.sector : null,
      numero: driverNumberOf(row.driver_number),
      mensaje: row.message.trim(),
    }));
}

/** Team radio recordings with an https URL, newest first. `codes` maps driver number -> acronym. */
export function mapTeamRadio(rows, codes = new Map()) {
  return newestFirst((Array.isArray(rows) ? rows : [])
    .filter(row => row && httpsUrl(row.recording_url) && driverNumberOf(row.driver_number) != null))
    .map(row => {
      const numero = driverNumberOf(row.driver_number);
      return { fecha: textOrNull(row.date), numero, codigo: codes.get(numero) ?? null, url: httpsUrl(row.recording_url) };
    });
}

/** Last weather sample of the session, or null. */
export function latestWeather(rows) {
  const ordered = newestFirst((Array.isArray(rows) ? rows : []).filter(row => row && typeof row === 'object'));
  const last = ordered[0];
  if (!last) return null;
  return {
    fecha: textOrNull(last.date),
    temperaturaAire: finiteOrNull(last.air_temperature),
    temperaturaPista: finiteOrNull(last.track_temperature),
    humedad: finiteOrNull(last.humidity),
    viento: finiteOrNull(last.wind_speed),
    lluvia: isFiniteNumber(last.rainfall) ? last.rainfall > 0 : null,
  };
}

/** @returns {LatestSession} */
export function buildSession(row, meeting = null, now = Date.now()) {
  const start = parseOpenF1Date(row?.date_start);
  const end = parseOpenF1Date(row?.date_end);
  let anio = null;
  if (Number.isInteger(row?.year)) anio = row.year;
  else if (Number.isInteger(meeting?.year)) anio = meeting.year;
  else if (start != null) anio = new Date(start).getUTCFullYear();
  return {
    sessionKey: row.session_key,
    meetingKey: row.meeting_key ?? meeting?.meeting_key ?? null,
    nombre: sessionNameEs(row.session_name),
    tipo: textOrNull(row.session_type),
    gpNombre: textOrNull(meeting?.meeting_name),
    circuito: textOrNull(row.circuit_short_name) ?? textOrNull(meeting?.circuit_short_name),
    localidad: textOrNull(row.location) ?? textOrNull(meeting?.location),
    pais: textOrNull(row.country_name) ?? textOrNull(meeting?.country_name),
    anio,
    inicio: toIso(start),
    fin: toIso(end),
    enCurso: isInProgress(start, end, now),
  };
}

function isInProgress(start, end, now) {
  return start != null && end != null && now >= start && now < end;
}

/** `enCurso` depends on the clock: a saved session is re-evaluated whenever it is returned. */
function withCurrentState(sesion, now) {
  return { ...sesion, enCurso: isInProgress(parseOpenF1Date(sesion?.inicio), parseOpenF1Date(sesion?.fin), now) };
}

// ---- Track status --------------------------------------------------------------------------

const TRACK_FLAG_LABELS = {
  GREEN: 'PISTA VERDE',
  YELLOW: 'BANDERA AMARILLA',
  'DOUBLE YELLOW': 'DOBLE BANDERA AMARILLA',
  RED: 'BANDERA ROJA',
  CHEQUERED: 'BANDERA A CUADROS',
};
const TRACK_FLAG_TONES = { GREEN: 'verde', YELLOW: 'amarillo', 'DOUBLE YELLOW': 'amarillo', RED: 'rojo', CHEQUERED: 'neutro' };

/** Spanish text for a Safety Car message ('VIRTUAL SAFETY CAR DEPLOYED' -> '... DESPLEGADO'). */
export function safetyCarLabel(message) {
  const text = String(message ?? '').trim().toUpperCase();
  const vehicle = text.includes('VIRTUAL') ? 'VIRTUAL SAFETY CAR' : 'SAFETY CAR';
  if (text.includes('DEPLOYED')) return `${vehicle} DESPLEGADO`;
  if (text.includes('ENDING')) return `${vehicle} FINALIZANDO`;
  if (text.includes('IN THIS LAP')) return `${vehicle} ENTRA EN ESTA VUELTA`;
  return text || vehicle;
}

/** Messages that describe the whole track: Safety Car and track-wide flags (not sector or driver flags). */
function describesTrack(message) {
  if (message.categoria === 'SafetyCar') return true;
  return message.categoria === 'Flag' && Boolean(TRACK_FLAG_LABELS[message.bandera])
    && (message.alcance == null || message.alcance === 'Track');
}

/**
 * Status banner for a snapshot: 'SESIÓN FINALIZADA • BANDERA A CUADROS • V58' once the session is
 * over, otherwise the latest track-wide flag or Safety Car message.
 * @returns {{titulo: string, tono: 'verde'|'amarillo'|'rojo'|'neutro'|'finalizada'}}
 */
export function describeTrackStatus({ sesion, controlCarrera } = {}, now = Date.now()) {
  const last = (Array.isArray(controlCarrera) ? controlCarrera : []).find(describesTrack) ?? null;
  let label = null;
  let tono = 'neutro';
  if (last) {
    const base = last.categoria === 'SafetyCar' ? safetyCarLabel(last.mensaje) : TRACK_FLAG_LABELS[last.bandera];
    label = last.vuelta != null ? `${base} • V${last.vuelta}` : base;
    tono = last.categoria === 'SafetyCar' ? 'amarillo' : TRACK_FLAG_TONES[last.bandera];
  }
  const start = parseOpenF1Date(sesion?.inicio);
  const end = parseOpenF1Date(sesion?.fin);
  const ended = (end != null && now >= end) || last?.bandera === 'CHEQUERED';
  if (ended) return { titulo: label ? `SESIÓN FINALIZADA • ${label}` : 'SESIÓN FINALIZADA', tono: 'finalizada' };
  if (start != null && now < start) return { titulo: 'SESIÓN PROGRAMADA', tono: 'neutro' };
  return { titulo: label ?? 'SIN MENSAJES DE DIRECCIÓN DE CARRERA', tono };
}

const FLAG_CHIPS = {
  GREEN: ['VERDE', 'verde'],
  CLEAR: ['DESPEJADO', 'verde'],
  YELLOW: ['AMARILLA', 'amarillo'],
  'DOUBLE YELLOW': ['DOBLE AMARILLA', 'amarillo'],
  RED: ['ROJA', 'rojo'],
  BLUE: ['AZUL', 'azul'],
  CHEQUERED: ['A CUADROS', 'claro'],
  'BLACK AND WHITE': ['BLANCA Y NEGRA', 'neutro'],
};

/** Chip text and tone for one race control message. */
export function raceControlChip(message) {
  if (message?.categoria === 'Flag' && message.bandera) {
    const [etiqueta, tono] = FLAG_CHIPS[message.bandera] ?? [message.bandera, 'neutro'];
    return { etiqueta, tono };
  }
  if (message?.categoria === 'SafetyCar') {
    return { etiqueta: /VIRTUAL/i.test(message.mensaje ?? '') ? 'VSC' : 'SAFETY CAR', tono: 'amarillo' };
  }
  if (message?.categoria === 'Drs') return { etiqueta: 'DRS', tono: 'neutro' };
  return { etiqueta: 'AVISO', tono: 'neutro' };
}

// ---- Snapshot ------------------------------------------------------------------------------

const isSnapshot = value => Boolean(value && value.sesion && value.sesion.sessionKey != null
  && Array.isArray(value.clasificacion) && Array.isArray(value.controlCarrera) && Array.isArray(value.radios));

async function readSnapshotCache() {
  try {
    const entry = await LocalStorageManager.obtenerEntradaCache(SNAPSHOT_CACHE_KEY);
    const data = entry?.data;
    if (!data || data.version !== CACHE_VERSION || data.sessionKey == null || !isSnapshot(data.snapshot)) return null;
    return { sessionKey: data.sessionKey, definitivo: data.definitivo === true, snapshot: data.snapshot, timestamp: entry.timestamp };
  } catch {
    return null;
  }
}

function fromCache(saved, now) {
  return {
    disponible: true,
    ...saved.snapshot,
    sesion: withCurrentState(saved.snapshot.sesion, now),
    origen: 'cache',
    guardadoEn: toIso(saved.timestamp),
  };
}

/** A settled snapshot is immutable; one that can still change is reused only briefly. */
function canReuse(saved, now, forceRefresh) {
  if (saved.definitivo) return true;
  const age = now - saved.timestamp;
  return !forceRefresh && age >= 0 && age < PROVISIONAL_TTL_MS;
}

async function loadMediaFallback() {
  try {
    return await getDriverHeadshots();
  } catch {
    return null;
  }
}

async function fetchSnapshot(row) {
  const key = row.session_key;
  const failed = new Set();
  const section = async (name, request) => {
    const result = await fetchList(request);
    if (!result.ok) failed.add(name);
    return result.ok ? result.data : [];
  };

  let meeting = null;
  if (row.meeting_key != null) {
    const meetings = await section('gp', () => OpenF1Client.getMeetingByKey(row.meeting_key, REQUEST_OPTIONS));
    meeting = meetings.find(m => m && m.meeting_key === row.meeting_key) ?? null;
  }
  const drivers = await section('pilotos', () => OpenF1Client.getDrivers({ session_key: key }, REQUEST_OPTIONS));
  const results = await section('clasificacion', () => OpenF1Client.getSessionResults(key, REQUEST_OPTIONS));
  const control = await section('controlCarrera', () => OpenF1Client.getRaceControl({ session_key: key }, REQUEST_OPTIONS));
  const radio = await section('radios', () => OpenF1Client.getTeamRadio({ session_key: key }, REQUEST_OPTIONS));
  const weather = await section('clima', () => OpenF1Client.getWeather({ session_key: key }, REQUEST_OPTIONS));

  // Without /drivers, the latest-session photo maps (usually already saved) still give codes,
  // teams, colours and photos.
  const media = failed.has('pilotos') ? await loadMediaFallback() : null;
  const clasificacion = buildClassification(results, drivers, media);
  const codes = new Map();
  indexDrivers(drivers).forEach((driver, numero) => {
    const code = upperOrNull(driver.name_acronym);
    if (code) codes.set(numero, code);
  });
  clasificacion.forEach(entry => { if (entry.codigo && !codes.has(entry.numero)) codes.set(entry.numero, entry.codigo); });

  const now = Date.now();
  return {
    sesion: buildSession(row, meeting, now),
    clasificacion,
    controlCarrera: mapRaceControl(control),
    radios: mapTeamRadio(radio, codes),
    clima: latestWeather(weather),
    seccionesFallidas: SNAPSHOT_SECTIONS.filter(name => failed.has(name)),
  };
}

async function loadSnapshot(forceRefresh) {
  const saved = await readSnapshotCache();
  const latest = await fetchList(() => OpenF1Client.getSessionByKey('latest', REQUEST_OPTIONS));
  const now = Date.now();
  if (!latest.ok) return saved ? fromCache(saved, now) : { disponible: false, motivo: failureReason(latest.error) };
  const row = latest.data.find(session => session && session.session_key != null) ?? null;
  if (!row) return saved ? fromCache(saved, now) : { disponible: false, motivo: 'error' };
  if (saved && saved.sessionKey === row.session_key && canReuse(saved, now, forceRefresh)) return fromCache(saved, now);

  const snapshot = await fetchSnapshot(row);
  const savedAt = Date.now();
  const end = parseOpenF1Date(snapshot.sesion.fin);
  const definitivo = snapshot.seccionesFallidas.length === 0 && end != null && savedAt - end >= SETTLE_MS;
  try {
    await LocalStorageManager.guardarCache(SNAPSHOT_CACHE_KEY, { version: CACHE_VERSION, sessionKey: row.session_key, definitivo, snapshot });
  } catch { /* best effort */ }
  return { disponible: true, ...snapshot, origen: 'api', guardadoEn: toIso(savedAt) };
}

let pendingSnapshot = null;

/**
 * The latest OpenF1 session with its classification, race control, team radio and weather.
 *
 * Always asks OpenF1 which session is the latest (one cheap request). A saved snapshot of that
 * same session is reused when it is settled (finished more than SETTLE_MS before it was saved and
 * complete); a snapshot that can still change is reused for PROVISIONAL_TTL_MS unless
 * `forceRefresh` is set. When OpenF1 cannot be reached, the saved snapshot is returned.
 *
 * @param {{forceRefresh?: boolean}} [options]
 * @returns {Promise<{disponible: true, sesion: LatestSession, clasificacion: ClassificationRow[],
 *   controlCarrera: Array<object>, radios: Array<{fecha: string|null, numero: number, codigo: string|null, url: string}>,
 *   clima: object|null, seccionesFallidas: string[], origen: 'api'|'cache', guardadoEn: string|null}
 *   | {disponible: false, motivo: 'sin-conexion'|'error'}>} Never rejects.
 */
export function getLatestSessionSnapshot({ forceRefresh = false } = {}) {
  if (pendingSnapshot && !forceRefresh) return pendingSnapshot;
  const request = loadSnapshot(forceRefresh).catch(error => ({ disponible: false, motivo: failureReason(error) }));
  pendingSnapshot = request;
  request.finally(() => { if (pendingSnapshot === request) pendingSnapshot = null; });
  return request;
}

// ---- Fastest-lap telemetry -----------------------------------------------------------------

/** Fastest valid lap: not a pit-out lap, with a positive numeric duration and a start date. */
export function pickFastestLap(laps) {
  let best = null;
  (Array.isArray(laps) ? laps : []).forEach(lap => {
    if (!lap || lap.is_pit_out_lap === true) return;
    if (!isFiniteNumber(lap.lap_duration) || lap.lap_duration <= 0) return;
    if (parseOpenF1Date(lap.date_start) == null) return;
    if (!best || lap.lap_duration < best.lap_duration) best = lap;
  });
  return best;
}

/** Lap time text: 86.725 -> '1:26.725', 58.1 -> '58.100'. */
export function formatLapTime(seconds) {
  if (!isFiniteNumber(seconds) || seconds <= 0) return null;
  const totalMs = Math.round(seconds * 1000);
  const minutes = Math.floor(totalMs / 60000);
  const rest = ((totalMs - minutes * 60000) / 1000).toFixed(3);
  return minutes > 0 ? `${minutes}:${rest.padStart(6, '0')}` : rest;
}

/** Share of samples (0-100, rounded) per gear 1-8. */
export function gearDistribution(samples) {
  const geared = (Array.isArray(samples) ? samples : []).filter(s => Number.isInteger(s?.gear) && s.gear >= 1 && s.gear <= 8);
  return Array.from({ length: 8 }, (_, index) => {
    const marcha = index + 1;
    const count = geared.filter(s => s.gear === marcha).length;
    return { marcha, porcentaje: geared.length ? Math.round((count / geared.length) * 100) : 0 };
  });
}

/** car_data rows of one lap as samples (t in seconds from the lap start) plus summary figures. */
export function summarizeCarData(rows, lapStartMs) {
  const muestras = (Array.isArray(rows) ? rows : [])
    .map((row, index) => ({ row, index, t: parseOpenF1Date(row?.date) }))
    .filter(({ row, t }) => row && t != null && isFiniteNumber(row.speed) && row.speed >= 0)
    .sort((a, b) => a.t - b.t || a.index - b.index)
    .map(({ row, t }) => ({
      t: Math.round((t - lapStartMs) / 10) / 100,
      speed: row.speed,
      throttle: finiteOrNull(row.throttle),
      brake: finiteOrNull(row.brake),
      gear: Number.isInteger(row.n_gear) ? row.n_gear : null,
    }));
  if (muestras.length === 0) return null;
  const share = (matching, total) => (total.length ? Math.round((matching.length / total.length) * 100) : null);
  const conAcelerador = muestras.filter(s => s.throttle != null);
  const conFreno = muestras.filter(s => s.brake != null);
  const speeds = muestras.map(s => s.speed);
  return {
    muestras,
    velocidadMax: Math.max(...speeds),
    velocidadMedia: Math.round(speeds.reduce((sum, speed) => sum + speed, 0) / speeds.length),
    aceleradorPleno: share(conAcelerador.filter(s => s.throttle >= FULL_THROTTLE_MIN), conAcelerador),
    frenada: share(conFreno.filter(s => s.brake > 0), conFreno),
    distribucionMarchas: gearDistribution(muestras),
  };
}

/**
 * Static downsampling of a speed trace: at most `buckets` averaged speeds, in lap order.
 * @returns {number[]}
 */
export function downsampleSpeeds(samples, buckets = 60) {
  const speeds = (Array.isArray(samples) ? samples : []).map(s => s?.speed).filter(isFiniteNumber);
  if (speeds.length <= buckets) return speeds;
  return Array.from({ length: buckets }, (_, index) => {
    const from = Math.floor((index * speeds.length) / buckets);
    const to = Math.max(from + 1, Math.floor(((index + 1) * speeds.length) / buckets));
    const slice = speeds.slice(from, to);
    return slice.reduce((sum, speed) => sum + speed, 0) / slice.length;
  });
}

const isTelemetry = value => Boolean(value && value.disponible === true && Array.isArray(value.muestras));

async function readTelemetryCache() {
  try {
    const data = (await LocalStorageManager.obtenerEntradaCache(TELEMETRY_CACHE_KEY))?.data;
    if (!data || data.version !== CACHE_VERSION || data.sessionKey == null || !data.porPiloto || typeof data.porPiloto !== 'object') return null;
    return data;
  } catch {
    return null;
  }
}

// Saves are chained so two drivers loaded at once do not overwrite each other's entry.
let telemetryWrites = Promise.resolve();
function saveTelemetry(sessionKey, numero, result) {
  telemetryWrites = telemetryWrites.then(async () => {
    const current = await readTelemetryCache();
    // One session at a time: a newer session replaces every saved driver.
    const porPiloto = current && current.sessionKey === sessionKey ? { ...current.porPiloto } : {};
    porPiloto[numero] = result;
    await LocalStorageManager.guardarCache(TELEMETRY_CACHE_KEY, { version: CACHE_VERSION, sessionKey, porPiloto });
  }).catch(() => {});
  return telemetryWrites;
}

async function loadTelemetry(sessionKey, numero) {
  const saved = await readTelemetryCache();
  const cached = saved && saved.sessionKey === sessionKey ? saved.porPiloto[numero] : null;
  if (isTelemetry(cached)) return { ...cached, origen: 'cache' };

  const laps = await fetchList(() => OpenF1Client.getLaps({ session_key: sessionKey, driver_number: numero }, REQUEST_OPTIONS));
  if (!laps.ok) return { disponible: false, motivo: failureReason(laps.error) };
  const lap = pickFastestLap(laps.data);
  if (!lap) return { disponible: false, motivo: 'sin-datos' };

  const start = parseOpenF1Date(lap.date_start);
  const end = start + Math.round(lap.lap_duration * 1000);
  const car = await fetchList(() => OpenF1Client.getCarData({
    session_key: sessionKey,
    driver_number: numero,
    'date>=': toIso(start),
    'date<': toIso(end),
  }, REQUEST_OPTIONS));
  if (!car.ok) return { disponible: false, motivo: failureReason(car.error) };
  const summary = summarizeCarData(car.data, start);
  if (!summary || summary.muestras.length < MIN_TELEMETRY_SAMPLES) return { disponible: false, motivo: 'sin-datos' };

  const result = {
    disponible: true,
    sessionKey,
    numero,
    vuelta: Number.isInteger(lap.lap_number) ? lap.lap_number : null,
    duracion: lap.lap_duration,
    tiempo: formatLapTime(lap.lap_duration),
    ...summary,
  };
  await saveTelemetry(sessionKey, numero, result);
  return { ...result, origen: 'api' };
}

const pendingTelemetry = new Map();

/**
 * Telemetry of a driver's fastest valid lap in a session: laps, then car_data restricted to
 * that lap. Saved per session and driver (a newer session replaces the saved drivers).
 * @param {{sessionKey: number, driverNumber: number}} query
 * @returns {Promise<{disponible: true, sessionKey: number, numero: number, vuelta: number|null,
 *   duracion: number, tiempo: string, muestras: Array<{t: number, speed: number, throttle: number|null,
 *   brake: number|null, gear: number|null}>, velocidadMax: number, velocidadMedia: number,
 *   aceleradorPleno: number|null, frenada: number|null, distribucionMarchas: Array<{marcha: number, porcentaje: number}>,
 *   origen: 'api'|'cache'} | {disponible: false, motivo: 'sin-conexion'|'error'|'sin-datos'}>} Never rejects.
 */
export function getFastestLapTelemetry({ sessionKey, driverNumber } = {}) {
  const numero = driverNumberOf(driverNumber);
  if (sessionKey == null || numero == null) return Promise.resolve({ disponible: false, motivo: 'error' });
  const key = `${sessionKey}:${numero}`;
  const shared = pendingTelemetry.get(key);
  if (shared) return shared;
  const request = loadTelemetry(sessionKey, numero).catch(error => ({ disponible: false, motivo: failureReason(error) }));
  pendingTelemetry.set(key, request);
  request.finally(() => { if (pendingTelemetry.get(key) === request) pendingTelemetry.delete(key); });
  return request;
}

// ---- Circuit outline -----------------------------------------------------------------------

const isOutline = points => Array.isArray(points) && points.length >= 2
  && points.every(point => point && isFiniteNumber(point.x) && isFiniteNumber(point.y));

async function loadOutline(meetingKey) {
  try {
    const data = (await LocalStorageManager.obtenerEntradaCache(OUTLINE_CACHE_KEY))?.data;
    if (data?.version === CACHE_VERSION && data.meetingKey === meetingKey && isOutline(data.points)) {
      return { disponible: true, points: data.points, origen: 'cache' };
    }
  } catch { /* unreadable copy: draw it again */ }
  try {
    const outline = await getTrackOutline({ meeting_key: meetingKey });
    if (!isOutline(outline?.points)) return { disponible: false, mensaje: null };
    // Circuit geometry does not change: one meeting is kept until a newer one is drawn.
    try {
      await LocalStorageManager.guardarCache(OUTLINE_CACHE_KEY, { version: CACHE_VERSION, meetingKey, points: outline.points });
    } catch { /* best effort */ }
    return { disponible: true, points: outline.points, origen: 'api' };
  } catch (error) {
    // OpenF1TrackService errors carry a Spanish message meant for the user.
    return { disponible: false, mensaje: error?.name === 'TrackOutlineError' ? textOrNull(error.message) : null };
  }
}

const pendingOutlines = new Map();

/**
 * Real outline of the meeting's circuit (OpenF1TrackService.getTrackOutline), saved per meeting.
 * @param {{meetingKey: number}} query
 * @returns {Promise<{disponible: true, points: Array<{x: number, y: number}>, origen: 'api'|'cache'}
 *   | {disponible: false, mensaje: string|null}>} Never rejects.
 */
export function getSessionTrackOutline({ meetingKey } = {}) {
  const key = Number(meetingKey);
  if (!Number.isInteger(key) || key <= 0) return Promise.resolve({ disponible: false, mensaje: null });
  const shared = pendingOutlines.get(key);
  if (shared) return shared;
  const request = loadOutline(key).catch(() => ({ disponible: false, mensaje: null }));
  pendingOutlines.set(key, request);
  request.finally(() => { if (pendingOutlines.get(key) === request) pendingOutlines.delete(key); });
  return request;
}

export default {
  getLatestSessionSnapshot,
  getFastestLapTelemetry,
  getSessionTrackOutline,
  describeTrackStatus,
};
