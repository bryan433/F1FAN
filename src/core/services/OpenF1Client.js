/**
 * OpenF1Client - Cliente HTTP para la API comunitaria OpenF1
 * Endpoint base: https://api.openf1.org/v1/
 * Cumple con RNF-01 (< 3s), RNF-02 (no sobrepasar 30 req/min) y Tabla 4 del SRS.
 */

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
   */
  async fetchWithRateLimit(endpoint, params = {}) {
    await this.waitForRequestSlot();

    const queryString = buildQueryString(params);
    const url = `${this.baseUrl}${endpoint}${queryString ? `?${queryString}` : ''}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000); // 4 segundos de timeout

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
  async getDrivers(params = {}) {
    return this.fetchWithRateLimit('/drivers', params);
  }

  /**
   * Obtiene la lista de meetings / Grandes Premios de una temporada
   * Endpoint: /meetings?year=YYYY
   * @param {number} year 
   */
  async getMeetings(year) {
    if (!Number.isInteger(Number(year)) || Number(year) < 2023) {
      throw new Error('Temporada OpenF1 no válida.');
    }
    return this.fetchWithRateLimit('/meetings', { year });
  }

  /**
   * Obtiene las sesiones de un Gran Premio específico
   * Endpoint: /sessions?meeting_key=ID
   * @param {number} meetingId 
   */
  async getSessions(meetingId) {
    return this.fetchWithRateLimit('/sessions', { meeting_key: meetingId });
  }

  /**
   * Obtiene los resultados de una sesión terminada
   * Endpoint: /session_result?session_key=ID
   * @param {number} sessionId 
   */
  async getSessionResults(sessionId) {
    return this.fetchWithRateLimit('/session_result', { session_key: sessionId });
  }

  /**
   * Obtiene la clasificación general del campeonato de pilotos
   * Endpoint: /championship_drivers
   */
  async getDriverStandings(year) {
    if (!Number.isInteger(Number(year)) || Number(year) < 2023) {
      throw new Error('Temporada OpenF1 no válida.');
    }
    return this.fetchWithRateLimit('/championship_drivers', { year });
  }

  /**
   * Obtiene la clasificación general del campeonato de constructores
   * Endpoint: /championship_teams
   */
  async getTeamStandings(year) {
    if (!Number.isInteger(Number(year)) || Number(year) < 2023) {
      throw new Error('Temporada OpenF1 no válida.');
    }
    return this.fetchWithRateLimit('/championship_teams', { year });
  }

  /**
   * Obtiene las vueltas registradas de una sesión
   * Endpoint: /laps?session_key=ID&lap_number=N&driver_number=NUM
   * @param {object} params filtros de OpenF1 (session_key, lap_number, driver_number...)
   */
  async getLaps(params = {}) {
    return this.fetchWithRateLimit('/laps', params);
  }

  /**
   * Obtiene observaciones meteorológicas de una sesión.
   * Endpoint: /weather?session_key=ID
   */
  async getWeather(params = {}) {
    return this.fetchWithRateLimit('/weather', params);
  }

  /**
   * Obtiene mensajes de dirección de carrera de una sesión.
   * Endpoint: /race_control?session_key=ID
   */
  async getRaceControl(params = {}) {
    return this.fetchWithRateLimit('/race_control', params);
  }

  /**
   * Obtiene telemetría y coordenadas de posición para simulación / RA
   * Endpoint: /location?session_key=ID&driver_number=NUM
   * @param {number} sessionKey
   * @param {number} driverNumber
   * @param {object} extraParams filtros adicionales, p. ej. ventana de tiempo
   *   { 'date>=': inicioISO, 'date<=': finISO }
   */
  async getLocation(sessionKey, driverNumber, extraParams = {}) {
    return this.fetchWithRateLimit('/location', {
      session_key: sessionKey,
      ...(driverNumber ? { driver_number: driverNumber } : {}),
      ...extraParams
    });
  }
}

export default new OpenF1Client();

