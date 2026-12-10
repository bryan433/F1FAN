/**
 * OpenF1Client - Cliente HTTP para la API comunitaria OpenF1
 * Endpoint base: https://api.openf1.org/v1/
 * Cumple con RNF-01 (< 3s), RNF-02 (no sobrepasar 30 req/min) y Tabla 4 del SRS.
 */

/** Default abort time for a request (ms). */
export const DEFAULT_TIMEOUT_MS = 4000;
// OpenF1 can take several seconds on heavy queries (driver lists, meetings, laps, positions):
// secondary content that is not on the critical path waits longer instead of being aborted.
export const SLOW_TIMEOUT_MS = 12000;
// The latest-session flow (sessions/meetings by key, results, race control) has been measured at
// 4-26 s on OpenF1; aborting earlier leaves En Vivo without data, so it waits up to 30 s.
export const SESSION_TIMEOUT_MS = 30000;

const resolveTimeout = value => (Number.isFinite(value) && value > 0 ? value : DEFAULT_TIMEOUT_MS);

// Claves con operador de comparación de OpenF1, p. ej. { 'date>=': '2024-03-02T15:05:20.099Z' }.
const CLAVE_COMPARACION = /^([A-Za-z0-9_]+)(>=|<=|>|<)$/;

/**
 * Construye la query string. Los parámetros normales se codifican con URLSearchParams.
 * En los filtros de comparación se codifican `<` y `>` (`date%3E=valor`): NSURL de iOS 16 o
 * anterior rechaza esos caracteres sin codificar y React Native recodifica entonces toda la
 * URL, con lo que `%3A` pasa a `%253A`. OpenF1 responde igual a ambas formas.
 */
export function buildQueryString(params = {}) {
  const normales = new URLSearchParams();
  const comparaciones = [];
  Object.entries(params).forEach(([clave, valor]) => {
    const coincidencia = CLAVE_COMPARACION.exec(clave);
    if (coincidencia) {
      const operador = coincidencia[2].replace('>', '%3E').replace('<', '%3C');
      comparaciones.push(`${coincidencia[1]}${operador}${encodeURIComponent(String(valor))}`);
    } else {
      normales.append(clave, valor);
    }
  });
  return [normales.toString(), ...comparaciones].filter(Boolean).join('&');
}

class OpenF1Client {
  constructor() {
    this.baseUrl = 'https://api.openf1.org/v1';
    this.requestQueue = Promise.resolve();
    this.lastRequestTimestamp = 0;
    this.minIntervalMs = 2100; // ~28 peticiones por minuto como máximo para respetar RNF-02
  }

  async waitForRequestSlot() {
    let release;
    const previous = this.requestQueue;
    this.requestQueue = new Promise(resolve => { release = resolve; });
    await previous;

    try {
      const waitMs = this.minIntervalMs - (Date.now() - this.lastRequestTimestamp);
      if (waitMs > 0) await new Promise(resolve => setTimeout(resolve, waitMs));
      this.lastRequestTimestamp = Date.now();
    } finally {
      release();
    }
  }

  /**
   * Ejecuta peticiones HTTP con control de tasa (rate limiting) y timeout seguro
   * @param {string} endpoint 
   * @param {object} params 
   * @param {{timeoutMs?: number}} [options] Abort time in ms; DEFAULT_TIMEOUT_MS when omitted.
   */
  async fetchWithRateLimit(endpoint, params = {}, { timeoutMs } = {}) {
    await this.waitForRequestSlot();

    const queryString = buildQueryString(params);
    const url = `${this.baseUrl}${endpoint}${queryString ? `?${queryString}` : ''}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), resolveTimeout(timeoutMs));

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        // OpenF1 responde 404 cuando la consulta no tiene resultados; `status` permite distinguirlo.
        throw Object.assign(new Error(`OpenF1 Error HTTP ${response.status}`), { status: response.status });
      }
      return await response.json();
    } catch (error) {
      clearTimeout(timeoutId);
      console.warn(`[OpenF1Client] Falló petición a ${endpoint}:`, error.message);
      throw error;
    }
  }

  /**
   * Obtiene la lista de pilotos oficiales
   * Endpoint: /drivers
   */
  async getDrivers(params = {}, options) {
    return this.fetchWithRateLimit('/drivers', params, options);
  }

  /**
   * Obtiene la lista de meetings / Grandes Premios de una temporada
   * Endpoint: /meetings?year=YYYY
   * @param {number} year 
   * @param {{timeoutMs?: number}} [options]
   */
  async getMeetings(year, options) {
    if (!Number.isInteger(Number(year)) || Number(year) < 2023) {
      throw new Error('Temporada OpenF1 no válida.');
    }
    return this.fetchWithRateLimit('/meetings', { year }, options);
  }

  /**
   * Obtiene las sesiones de un Gran Premio específico
   * Endpoint: /sessions?meeting_key=ID
   * @param {number} meetingId 
   * @param {{timeoutMs?: number}} [options]
   */
  async getSessions(meetingId, options) {
    return this.fetchWithRateLimit('/sessions', { meeting_key: meetingId }, options);
  }

  /**
   * Sessions matching one key; `'latest'` gives the most recent session OpenF1 knows.
   * Endpoint: /sessions?session_key=ID
   * @param {number|'latest'} sessionKey
   * @param {{timeoutMs?: number}} [options]
   */
  async getSessionByKey(sessionKey, options) {
    return this.fetchWithRateLimit('/sessions', { session_key: sessionKey }, options);
  }

  /**
   * One Grand Prix (meeting) by key.
   * Endpoint: /meetings?meeting_key=ID
   * @param {number} meetingKey
   * @param {{timeoutMs?: number}} [options]
   */
  async getMeetingByKey(meetingKey, options) {
    return this.fetchWithRateLimit('/meetings', { meeting_key: meetingKey }, options);
  }

  /**
   * Obtiene los resultados de una sesión terminada
   * Endpoint: /session_result?session_key=ID
   * @param {number} sessionId
   * @param {{timeoutMs?: number}} [options]
   */
  async getSessionResults(sessionId, options) {
    return this.fetchWithRateLimit('/session_result', { session_key: sessionId }, options);
  }

  /**
   * Race control messages (flags, Safety Car, penalties) of a session.
   * Endpoint: /race_control?session_key=ID
   * @param {object} params OpenF1 filters (session_key, driver_number...)
   * @param {{timeoutMs?: number}} [options]
   */
  async getRaceControl(params = {}, options) {
    return this.fetchWithRateLimit('/race_control', params, options);
  }

  /**
   * Team radio recordings (date, driver_number, recording_url) of a session.
   * Endpoint: /team_radio?session_key=ID
   * @param {object} params OpenF1 filters
   * @param {{timeoutMs?: number}} [options]
   */
  async getTeamRadio(params = {}, options) {
    return this.fetchWithRateLimit('/team_radio', params, options);
  }

  /**
   * Weather samples (about one per minute) of a session.
   * Endpoint: /weather?session_key=ID
   * @param {object} params OpenF1 filters
   * @param {{timeoutMs?: number}} [options]
   */
  async getWeather(params = {}, options) {
    return this.fetchWithRateLimit('/weather', params, options);
  }

  /**
   * Car telemetry samples (speed, throttle, brake, n_gear, rpm, drs; about 3.7 Hz).
   * Always narrow it to one driver and a short time window, e.g.
   * { session_key, driver_number, 'date>=': startISO, 'date<': endISO }.
   * Endpoint: /car_data
   * @param {object} params OpenF1 filters
   * @param {{timeoutMs?: number}} [options]
   */
  async getCarData(params = {}, options) {
    return this.fetchWithRateLimit('/car_data', params, options);
  }

  /**
   * Obtiene la clasificación general del campeonato de pilotos
   * Endpoint: /championship_drivers
   */
  async getDriverStandings(year, options) {
    if (!Number.isInteger(Number(year)) || Number(year) < 2023) {
      throw new Error('Temporada OpenF1 no válida.');
    }
    return this.fetchWithRateLimit('/championship_drivers', { year }, options);
  }

  /**
   * Obtiene la clasificación general del campeonato de constructores
   * Endpoint: /championship_teams
   */
  async getTeamStandings(year, options) {
    if (!Number.isInteger(Number(year)) || Number(year) < 2023) {
      throw new Error('Temporada OpenF1 no válida.');
    }
    return this.fetchWithRateLimit('/championship_teams', { year }, options);
  }

  /**
   * Obtiene las vueltas registradas de una sesión
   * Endpoint: /laps?session_key=ID&lap_number=N&driver_number=NUM
   * @param {object} params filtros de OpenF1 (session_key, lap_number, driver_number...)
   * @param {{timeoutMs?: number}} [options]
   */
  async getLaps(params = {}, options) {
    return this.fetchWithRateLimit('/laps', params, options);
  }

  /**
   * Obtiene telemetría y coordenadas de posición para simulación / RA
   * Endpoint: /location?session_key=ID&driver_number=NUM
   * @param {number} sessionKey
   * @param {number} driverNumber
   * @param {object} extraParams filtros adicionales, p. ej. ventana de tiempo
   *   { 'date>=': inicioISO, 'date<=': finISO }
   * @param {{timeoutMs?: number}} [options]
   */
  async getLocation(sessionKey, driverNumber, extraParams = {}, options) {
    return this.fetchWithRateLimit('/location', {
      session_key: sessionKey,
      ...(driverNumber ? { driver_number: driverNumber } : {}),
      ...extraParams
    }, options);
  }
}

export default new OpenF1Client();

