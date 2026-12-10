import OpenF1Client from './OpenF1Client';
import LocalStorageManager from '../storage/LocalStorageManager';
import { Piloto } from '../models/Piloto';
import { Escuderia } from '../models/Escuderia';
import { getSeasonCalendar, getSeasonCalendarSnapshot, getSeasons, getSeasonDriverStandings, getSeasonConstructorStandings } from './JolpicaService';
import { adaptSeasonCalendar, selectUpcomingGrandPrix, unavailableNextRace } from './JolpicaCalendarAdapter';
import { getChileDateTimeParts } from '../utils/timezone';

function publishedNumber(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

/**
 * F1DataService - Servicio unificado de datos de F1
 * Orquesta OpenF1Client, LocalStorageManager y datos reales en caché.
 * Implementa la interfaz IF1Data descrita en la sección 5.1 del SRS.
 */
class F1DataService {
  constructor() {
    this.isOfflineMode = false;
    this.listeners = [];
    this.calendarWarning = null;
  }

  subscribeConnectionChange(listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  setOfflineMode(status) {
    if (this.isOfflineMode !== status) {
      this.isOfflineMode = status;
      this.listeners.forEach(fn => fn(this.isOfflineMode));
    }
  }

  /** Clasificación verificable. No utiliza los respaldos de demostración antiguos.
   * Las incidencias son propias de cada tabla: un HTTP 404 no implica desconexión.
   */
  async getChampionshipStandings(year, options) {
    const localDate = getChileDateTimeParts(Date.now());
    const season = String(year ?? localDate?.fechaChile.slice(0, 4));
    if (!/^\d{4}$/.test(season) || Number(season) < 1950) throw new Error('Temporada no válida.');
    const [driverResult, teamResult] = await Promise.allSettled([
      getSeasonDriverStandings(season, options), getSeasonConstructorStandings(season, options),
    ]);
    const favorites = await LocalStorageManager.obtenerFavoritos();
    const table = (result, transform) => result.status === 'fulfilled'
      ? {
        data: result.value.data.map(transform), origin: result.value.origin,
        warning: result.value.warning, error: result.value.error || null,
        round: result.value.data[0]?.round ?? null,
        storedAt: result.value.storedAt ?? null, stale: Boolean(result.value.stale),
        persisted: Boolean(result.value.persisted), incomplete: Boolean(result.value.incomplete),
      }
      : { data: [], origin: null, warning: null, error: result.reason.message, round: null };
    const drivers = table(driverResult, entry => {
      const driver = entry.Driver;
      const number = publishedNumber(driver.permanentNumber);
      const id = number ?? driver.driverId;
      return Object.assign(new Piloto({
        idPiloto: id, numero: number, nombre: driver.givenName || '', apellido: driver.familyName || '',
        codigo: driver.code || driver.driverId, pais: driver.nationality || '',
        escuderiaId: entry.Constructors?.map(team => team.constructorId).join(' / ') || null,
        nombreEscuderia: entry.Constructors?.map(team => team.name).filter(Boolean).join(' / ') || 'No disponible',
        puntos: publishedNumber(entry.points), victorias: publishedNumber(entry.wins),
        podios: null, poles: null, posicionCampeonato: publishedNumber(entry.position),
        esFavorito: favorites.some(favorite => [String(id), driver.driverId].includes(String(favorite))),
      }), { source: 'jolpica', season, round: entry.round, driverId: driver.driverId, positionText: entry.positionText || null });
    });
    const teams = table(teamResult, entry => Object.assign(new Escuderia({
      idEscuderia: entry.Constructor.constructorId, nombre: entry.Constructor.name || 'No disponible',
      puntos: publishedNumber(entry.points), posicionCampeonato: publishedNumber(entry.position),
    }), { source: 'jolpica', season, round: entry.round, victorias: publishedNumber(entry.wins), positionText: entry.positionText || null }));
    return { source: 'jolpica', season, drivers, teams };
  }

  async _getCalendarResult(year, now) {
    const { data, warning } = await getSeasonCalendar(year);
    return { data: adaptSeasonCalendar(data, year, now, warning), warning };
  }

  /**
   * Devuelve un GranPremio o un estado con disponible:false y sesiones:[].
   * La ausencia no usa un GP anterior como respaldo. Inicio deberá representar
   * estadoConsulta en la siguiente etapa; su acceso al contador sigue siendo válido.
   */
  async getNextRace() {
    const now = Date.now();
    const localDate = getChileDateTimeParts(now);
    if (!localDate) throw new Error('No se pudo determinar la fecha de Santiago.');
    const year = Number(localDate.fechaChile.slice(0, 4));
    const warnings = [];
    const finish = (selection, queriedYear) => {
      const warning = [...new Set(warnings.filter(Boolean))].join(' ') || null;
      this.setOfflineMode(Boolean(warning));
      return selection.race
        ? Object.assign(selection.race, { warning })
        : unavailableNextRace(selection.reason, queriedYear, warning);
    };

    try {
      const current = await this._getCalendarResult(year, now);
      warnings.push(current.warning);
      const selection = selectUpcomingGrandPrix(current.data, now);
      if (selection.reason !== 'sin_proxima_carrera') return finish(selection, year);

      // Consultar solo temporadas futuras publicadas, una por vez y hasta hallar la próxima.
      const published = await getSeasons();
      warnings.push(published.warning);
      const futureYears = published.data.filter(value => Number(value) > year)
        .sort((a, b) => Number(a) - Number(b));
      for (const futureYear of futureYears) {
        const calendar = await this._getCalendarResult(futureYear, now);
        warnings.push(calendar.warning);
        const upcoming = selectUpcomingGrandPrix(calendar.data, now);
        if (upcoming.reason !== 'sin_proxima_carrera') return finish(upcoming, Number(futureYear));
      }
      return finish({ race: null, reason: 'sin_proxima_carrera' }, year);
    } catch (error) {
      this.setOfflineMode(true);
      throw error;
    }
  }

  /** Adaptador legado: conserva el contrato de pantalla sin incorporar catálogos de demostración. */
  async getDriverStandings() {
    const localDate = getChileDateTimeParts(Date.now());
    const season = Number(localDate?.fechaChile.slice(0, 4));
    const standings = await this.getChampionshipStandings(season);
    if (standings.drivers.error) this.setOfflineMode(true);
    return standings.drivers.data;
  }

  /** Adaptador legado: usa clasificación real de Jolpica y su caché validada. */
  async getTeamStandings() {
    const localDate = getChileDateTimeParts(Date.now());
    const season = Number(localDate?.fechaChile.slice(0, 4));
    const standings = await this.getChampionshipStandings(season);
    if (standings.teams.error) this.setOfflineMode(true);
    return standings.teams.data;
  }

  /**
   * Conserva un arreglo compatible con Calendario y Detalle, con season/round
   * originales y sesiones propias. No marca como Finalizado un inicio pasado:
   * eso requeriría resultados confirmados y un cambio posterior del filtro de UI.
   * calendarWarning conserva el aviso incluso cuando el calendario está vacío.
   */
  async getCalendar(year) {
    try {
      const result = await this.getCalendarSnapshot(year);
      this.calendarWarning = result.warning;
      this.setOfflineMode(result.origin !== 'api' && Boolean(result.warning));
      return result.data;
    } catch (error) {
      this.calendarWarning = null;
      const msg = String(error?.message || '');
      if (!/404/.test(msg)) {
        this.setOfflineMode(true);
      }
      throw error;
    }
  }

  /** Contrato adicional por respuesta, sin modificar el indicador global de conexión. */
  async getCalendarSnapshot(year, options) {
    const localDate = getChileDateTimeParts(Date.now());
    const selectedYear = year ?? (localDate ? Number(localDate.fechaChile.slice(0, 4)) : null);
    const result = await getSeasonCalendarSnapshot(selectedYear, options);
    return { ...result, data: adaptSeasonCalendar(result.data, selectedYear, Date.now(), result.warning) };
  }

  /**
   * Obtiene datos en vivo para la torre de tiempos (Live Timing)
   */
  async getLiveTiming(sessionId = 'latest') {
    try {
      const res = await OpenF1Client.getSessionResults(sessionId);
      if (!Array.isArray(res)) throw new Error('Respuesta de resultados OpenF1 no válida.');
      if (res.length === 0) {
        this.setOfflineMode(false);
        return [];
      }

      let drivers = [];
      try {
        const response = await OpenF1Client.getDrivers({ session_key: sessionId });
        if (Array.isArray(response)) drivers = response;
      } catch (error) {
        if (error?.status !== 404) throw error;
      }
      const byNumber = new Map(drivers.map(driver => [String(driver.driver_number), driver]));
      this.setOfflineMode(false);
      return res
        .filter(row => row && Number.isFinite(Number(row.position)) && row.driver_number != null)
        .map(row => {
          const driver = byNumber.get(String(row.driver_number));
          const position = Number(row.position);
          return {
            position,
            driverNumber: row.driver_number,
            driverCode: driver?.name_acronym || `#${row.driver_number}`,
            driverName: driver?.full_name || driver?.broadcast_name || null,
            team: driver?.team_name || null,
            color: driver?.team_colour ? `#${driver.team_colour}` : '#FFFFFF',
            gap: row.gap_to_leader == null ? '—' : String(row.gap_to_leader),
            time: row.duration == null ? '—' : String(row.duration),
          };
        })
        .sort((a, b) => a.position - b.position);
    } catch (error) {
      if (error?.status === 404) {
        this.setOfflineMode(false);
        return [];
      }
      this.setOfflineMode(true);
      return [];
    }
  }

  /**
   * Obtiene información detallada de un piloto específico
   */
  async getDriverById(driverId) {
    const standings = await this.getDriverStandings();
    return standings.find(p => [p.idPiloto, p.driverId, p.numero, p.codigo]
      .some(id => id != null && String(id).toLowerCase() === String(driverId).toLowerCase())) || null;
  }
}

export default new F1DataService();

