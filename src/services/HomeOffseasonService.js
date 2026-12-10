/**
 * HomeOffseasonService - Content for Inicio when there is no upcoming race.
 *
 * Summarizes a season from published data only (Jolpica standings/calendar/results and OpenF1
 * driver photos). Each part loads independently: one failing part is `{ disponible: false }`
 * and never hides the others. Champion wording is only justified when `temporadaTerminada`
 * is true; otherwise the UI must present the table as standings "after round N".
 */
import F1DataService from './F1DataService';
import { getSeasonHistory, getSeasons } from './JolpicaService';
import { getDriverHeadshots, findDriverMedia } from './DriverHeadshotService';
import { getChileDateTimeParts, isValidCalendarDate } from '../utils/timezone';

const validYear = value => {
  const year = Number(value);
  return Number.isInteger(year) && year >= 1950 && year <= 9999 ? year : null;
};

function currentChileYear(now) {
  const parts = getChileDateTimeParts(now);
  return parts ? Number(parts.fechaChile.slice(0, 4)) : new Date(now).getUTCFullYear();
}

/**
 * Which season Inicio should summarize, from the value returned by F1DataService.getNextRace().
 *
 * getNextRace() only returns the unavailable state (unavailableNextRace) after checking the
 * current Santiago year and every later published season. Its `temporadaConsultada` is:
 *   - the current year when neither it nor a later season has an upcoming race. That season
 *     has ended, or its calendar is not published yet (e.g. January). Use it: when it has no
 *     published round, getOffseasonSummary falls back to the previous season by itself.
 *   - a later year when the current season ended and that later season's calendar is
 *     incomplete ('calendario_incompleto'). The season to summarize is still the current one.
 * Anything else (a race object, missing or invalid value) resolves to the current year.
 * @param {object|null} nextRace Value returned by getNextRace().
 * @param {number} [now]
 * @returns {number}
 */
export function resolveOffseasonYear(nextRace, now = Date.now()) {
  const current = currentChileYear(now);
  const queried = validYear(nextRace?.temporadaConsultada);
  if (nextRace?.disponible === false && queried !== null && queried <= current) return queried;
  return current;
}

/**
 * True only when the published data proves the season finished: every round of the calendar
 * is in the past and the standings were computed after the last round.
 * @param {Array<object>} races Calendar from F1DataService.getCalendarSnapshot(year).data.
 * @param {number|string|null} standingsRound Round reported by the standings source.
 */
export function isSeasonFinished(races, standingsRound, now = Date.now()) {
  if (!Array.isArray(races) || races.length === 0) return false;
  const rounds = races.map(race => Number(race?.round));
  if (rounds.some(round => !Number.isInteger(round) || round < 1)) return false;
  const lastRound = Math.max(...rounds);
  const todayUTC = new Date(now).toISOString().slice(0, 10);
  const allPast = races.every(race => {
    const instant = race.fechaCarreraUTC ? Date.parse(race.fechaCarreraUTC) : NaN;
    if (Number.isFinite(instant)) return instant < now;
    return isValidCalendarDate(race.date) && race.date < todayUTC;
  });
  const round = standingsRound === null || standingsRound === undefined || String(standingsRound).trim() === ''
    ? NaN : Number(standingsRound);
  return allPast && round === lastRound;
}

const settled = promise => Promise.resolve(promise)
  .then(value => ({ ok: true, value }), reason => ({ ok: false, reason }));

const lastRoundOf = races => (Array.isArray(races) && races.length > 0
  ? Math.max(...races.map(race => Number(race.round)).filter(Number.isInteger)) : null);

const textOrNull = value => (typeof value === 'string' && value.trim() ? value.trim() : null);

function buildStandings(result, { temporada, races, headshots, useTeamColour, now }) {
  const drivers = result?.drivers;
  const table = Array.isArray(drivers?.data) ? drivers.data : [];
  const top3 = table
    .filter(driver => Number.isInteger(driver?.posicionCampeonato) && driver.posicionCampeonato >= 1)
    .sort((a, b) => a.posicionCampeonato - b.posicionCampeonato)
    .slice(0, 3)
    .map(driver => {
      const media = findDriverMedia(headshots, {
        code: driver.codigo, number: driver.numero, lastName: driver.apellido, firstName: driver.nombre,
      });
      return {
        posicion: driver.posicionCampeonato,
        nombre: driver.nombre || '',
        apellido: driver.apellido || '',
        codigo: /^[A-Z]{3}$/.test(String(driver.codigo || '')) ? driver.codigo : null,
        numero: driver.numero ?? null,
        equipo: driver.nombreEscuderia && driver.nombreEscuderia !== 'No disponible' ? driver.nombreEscuderia : null,
        // OpenF1 colours describe the latest session's teams: only valid for the current season.
        colorHex: useTeamColour ? media?.colorHex ?? null : null,
        puntos: driver.puntos ?? null,
        victorias: driver.victorias ?? null,
        nacionalidad: textOrNull(driver.pais),
        headshotUrl: media?.headshotUrl ?? null,
      };
    });
  if (top3.length === 0) return { disponible: false };
  const ronda = drivers.round === null || drivers.round === undefined ? null : Number(drivers.round);
  return {
    disponible: true,
    temporada,
    ronda: Number.isInteger(ronda) ? ronda : null,
    totalRondas: lastRoundOf(races),
    temporadaTerminada: isSeasonFinished(races, drivers.round, now),
    origen: drivers.origin ?? null,
    guardadoEn: drivers.storedAt ?? null,
    aviso: drivers.warning ?? null,
    top3,
  };
}

function buildLastRace(history, { temporada, races }) {
  const list = Array.isArray(history?.data) ? [...history.data] : [];
  const last = list.sort((a, b) => b.round - a.round).find(race => textOrNull(race?.winner));
  if (!last) return { disponible: false };
  const gp = (races || []).find(race => Number(race.round) === Number(last.round)) || null;
  const placeholder = value => (value && value !== 'Sin datos' ? value : null);
  return {
    disponible: true,
    temporada,
    ronda: Number(last.round),
    nombre: gp?.nombreOficial ?? placeholder(last.gp),
    circuito: gp?.circuito?.nombreCircuito ?? placeholder(last.circuit),
    localidad: gp?.circuito?.ciudad ?? null,
    pais: gp?.pais ?? null,
    fecha: gp?.date ?? null,
    fechaCarreraUTC: gp?.fechaCarreraUTC ?? null,
    ganador: last.winner,
    pole: textOrNull(last.qualifyingFirst),
  };
}

async function loadNextSeason(nextYear) {
  const unavailable = { disponible: false, temporada: nextYear };
  const seasons = await getSeasons();
  if (!Array.isArray(seasons?.data) || !seasons.data.map(String).includes(String(nextYear))) return unavailable;
  const snapshot = await F1DataService.getCalendarSnapshot(nextYear);
  const races = Array.isArray(snapshot?.data) ? snapshot.data : [];
  const first = [...races].sort((a, b) => Number(a.round) - Number(b.round))[0];
  if (!first) return unavailable;
  return {
    disponible: true,
    temporada: nextYear,
    ronda: Number(first.round),
    totalRondas: races.length,
    nombre: first.nombreOficial ?? null,
    circuito: first.circuito?.nombreCircuito ?? null,
    localidad: first.circuito?.ciudad ?? null,
    pais: first.pais ?? null,
    fecha: first.date ?? null,
    fechaCarreraUTC: first.fechaCarreraUTC ?? null,
  };
}

/**
 * @param {{year?: number}} [options] Season to summarize; see resolveOffseasonYear.
 * @returns {Promise<{temporada: number, temporadaSolicitada: number, standings: object,
 *   ultimaCarrera: object, proximaTemporada: object}>} Never rejects.
 */
export async function getOffseasonSummary({ year } = {}) {
  const now = Date.now();
  const currentYear = currentChileYear(now);
  const temporadaSolicitada = validYear(year) ?? currentYear;
  let temporada = temporadaSolicitada;

  // A season with no published round (e.g. January, before the new calendar) has nothing to
  // summarize yet: the previous season is the latest one with results.
  const loadCalendar = season => settled(Promise.resolve().then(() => F1DataService.getCalendarSnapshot(season)));
  let calendar = await loadCalendar(temporada);
  if (calendar.ok && Array.isArray(calendar.value?.data) && calendar.value.data.length === 0 && temporada > 1950) {
    temporada -= 1;
    calendar = await loadCalendar(temporada);
  }
  const races = calendar.ok && Array.isArray(calendar.value?.data) ? calendar.value.data : null;

  const [standingsResult, historyResult, headshotsResult, nextSeasonResult] = await Promise.allSettled([
    F1DataService.getChampionshipStandings(temporada),
    getSeasonHistory(temporada),
    getDriverHeadshots(),
    loadNextSeason(temporada + 1),
  ]);
  const headshots = headshotsResult.status === 'fulfilled' ? headshotsResult.value : null;

  const part = (build, fallback) => {
    try { return build(); } catch { return fallback; }
  };
  const standings = standingsResult.status === 'fulfilled'
    ? part(() => buildStandings(standingsResult.value, {
      temporada, races, headshots, useTeamColour: temporada === currentYear, now,
    }), { disponible: false })
    : { disponible: false };
  const ultimaCarrera = historyResult.status === 'fulfilled'
    ? part(() => buildLastRace(historyResult.value, { temporada, races }), { disponible: false })
    : { disponible: false };
  const proximaTemporada = nextSeasonResult.status === 'fulfilled'
    ? nextSeasonResult.value
    : { disponible: false, temporada: temporada + 1 };

  return { temporada, temporadaSolicitada, standings, ultimaCarrera, proximaTemporada };
}

export default { getOffseasonSummary, resolveOffseasonYear, isSeasonFinished };
