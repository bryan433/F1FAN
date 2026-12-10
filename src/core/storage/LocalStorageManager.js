import AsyncStorage from '@react-native-async-storage/async-storage';
import { resolveDriverFavorites } from '../utils/favorites';

const sameId = (a, b) => a !== undefined && b !== undefined
  && String(a).toLowerCase() === String(b).toLowerCase();

function sameDriver(a, b) {
  if (a.driverId && b.driverId) return sameId(a.driverId, b.driverId);
  return sameId(a.idPiloto, b.idPiloto) || sameId(a.driverId, b.idPiloto)
    || sameId(a.idPiloto, b.driverId)
    || Boolean(resolveDriverFavorites([a], [b])[0]?.current)
    || Boolean(resolveDriverFavorites([b], [a])[0]?.current);
}

function driverRecords(raw) {
  if (!raw) return [];
  let value;
  try { value = JSON.parse(raw); }
  catch (error) {
    if (/^[\[{]/.test(raw.trim())) throw error;
    value = raw; // Formato original: número/código/driverId escrito como texto.
  }
  const records = [];
  for (const item of Array.isArray(value) ? value : [value]) {
    if (item === null) continue;
    const data = typeof item === 'object' ? item : { idPiloto: item };
    const id = data.idPiloto ?? data.driverId ?? data.id;
    if (!['string', 'number'].includes(typeof id) || !String(id).trim()) throw new Error('Favorito guardado no válido.');
    const text = String(id).trim();
    const record = { ...data, idPiloto: /^\d+$/.test(text) ? Number(text) : text };
    const previous = records.findIndex(entry => sameDriver(entry, record));
    if (previous < 0) records.push(record);
    else records[previous] = { ...records[previous], ...record };
  }
  return records;
}

function matchesDriver(record, id) {
  return [record.idPiloto, record.driverId, record.codigo]
    .some(value => value !== undefined && String(value).toLowerCase() === String(id).toLowerCase());
}

function teamIds(raw) {
  const list = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(list)) throw new Error('Escuderías guardadas no válidas.');
  return [...new Set(list.map(item => {
    const id = typeof item === 'object' && item ? item.idEscuderia ?? item.constructorId ?? item.id : item;
    if (typeof id !== 'string' || !id.trim()) throw new Error('Identificador de escudería no válido.');
    return id.trim().toLowerCase();
  }))];
}

const AJUSTES_PREDETERMINADOS = {
  modoExperto: false,
  evitarSpoilers: false,
  unidades: 'km/h', // 'km/h' o 'mph'
  horaChilenaActivada: true,
};
const SEASON_KEYS = {
  calendario: '@f1fan_calendar_season',
  clasificacion: '@f1fan_standings_season',
  historico: '@f1fan_history_season',
};
const seasonWrites = new Map();
const cacheWrites = new Map();

function seasonKey(scope) {
  if (!Object.prototype.hasOwnProperty.call(SEASON_KEYS, scope)) throw new Error('Pantalla de temporada no válida.');
  return SEASON_KEYS[scope];
}

function validSeason(value) {
  if (!['string', 'number'].includes(typeof value)) return null;
  const year = String(value).trim();
  return /^\d{4}$/.test(year) && Number(year) >= 1950 ? year : null;
}

const ALERTAS_PREDETERMINADAS = { boxes: true, radio: true, safetyCar: true };

// Serializa cambios de preferencias para no perder una selección al pulsar rápido
// y coordina escrituras y refrescos entre pestañas en navegador Web/PWA.
const CROSS_TAB_LOCK_KEY = '@f1fan_cross_tab_lock';
let preferenceWrite = Promise.resolve();
const preferenceListeners = new Set();
let attachedStorageWindow = null;

function notifyPreferences() {
  preferenceListeners.forEach(listener => listener());
}

function ensureCrossTabStorageListener() {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  if (attachedStorageWindow === window) return;
  attachedStorageWindow = window;
  window.addEventListener('storage', (event) => {
    const key = event?.key;
    if (key === CROSS_TAB_LOCK_KEY) return;
    if (key === null || key === undefined || String(key).includes('@f1fan_') || String(key).startsWith('sb-')) {
      notifyPreferences();
    }
  });
}
ensureCrossTabStorageListener();

const waitLockMs = ms => new Promise(resolve => setTimeout(resolve, ms));

async function withCrossTabLock(task) {
  if (typeof globalThis !== 'undefined' && globalThis.navigator?.locks && typeof globalThis.navigator.locks.request === 'function') {
    return globalThis.navigator.locks.request('f1fan_storage_preferences', () => task());
  }
  const ls = typeof window !== 'undefined' ? window.localStorage : null;
  if (!ls || typeof ls.getItem !== 'function' || typeof ls.setItem !== 'function' || typeof ls.removeItem !== 'function') {
    return task();
  }
  const token = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const leaseMs = 30000;
  const deadline = Date.now() + leaseMs + 5000;
  let acquired = false;
  while (Date.now() < deadline) {
    try {
      const raw = ls.getItem(CROSS_TAB_LOCK_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || !parsed.expiresAt || Number(parsed.expiresAt) <= Date.now()) {
        ls.setItem(CROSS_TAB_LOCK_KEY, JSON.stringify({ token, expiresAt: Date.now() + leaseMs }));
        const check = JSON.parse(ls.getItem(CROSS_TAB_LOCK_KEY) || '{}');
        if (check.token === token) {
          acquired = true;
          break;
        }
      }
    } catch {}
    await waitLockMs(8);
  }

  if (!acquired) {
    throw new Error('No se pudo adquirir el bloqueo de preferencias entre pestañas.');
  }

  const renewId = setInterval(() => {
    try {
      const current = JSON.parse(ls.getItem(CROSS_TAB_LOCK_KEY) || '{}');
      if (current.token === token) {
        ls.setItem(CROSS_TAB_LOCK_KEY, JSON.stringify({ token, expiresAt: Date.now() + leaseMs }));
      }
    } catch {}
  }, leaseMs / 3);

  try {
    return await task();
  } finally {
    clearInterval(renewId);
    try {
      const current = JSON.parse(ls.getItem(CROSS_TAB_LOCK_KEY) || '{}');
      if (current.token === token) ls.removeItem(CROSS_TAB_LOCK_KEY);
    } catch {}
  }
}

function updatePreferences(update) {
  const pending = preferenceWrite.then(() => withCrossTabLock(update));
  preferenceWrite = pending.catch(() => {});
  return pending;
}

/**
 * LocalStorageManager - Administrador de persistencia en AsyncStorage
 * Gestiona el caché con expiración, pilotos favoritos y ajustes locales del aficionado.
 * Cumple con RNF-PER-01, RNF-PER-02, CU-02 y CU-06 del SRS.
 */
class LocalStorageManager {
  static CACHE_PREFIX = '@f1fan_cache_';
  static FAVORITES_KEY = '@f1fan_favorite_driver';
  static FAVORITE_DRIVERS_KEY = '@f1fan_favorite_drivers';
  static FAVORITE_TEAMS_KEY = '@f1fan_favorite_teams';
  static SETTINGS_KEY = '@f1fan_user_settings';
  static SETTINGS_META_KEY = '@f1fan_user_settings_meta';
  static ALERTS_KEY = '@f1fan_alerts_settings';
  static WATCHED_RACES_KEY = '@f1fan_watched_races';
  static RACE_REVIEWS_KEY = '@f1fan_race_reviews';
  static USER_PROFILE_KEY = '@f1fan_user_profile';

  _storageScope = null;

  _scopedKey(baseKey, scope = this._storageScope) {
    if (!scope) return baseKey;
    const suffix = String(baseKey).replace(/^@f1fan_/, '');
    return `@f1fan_u_${scope}_${suffix}`;
  }

  /**
   * Cambia el espacio de almacenamiento privado activo (null para invitado o userId para cuenta).
   * Evita mezcla de favoritos/reseñas/ajustes entre cuentas en el mismo dispositivo.
   */
  async activarEspacioUsuario(userId) {
    const nextScope = userId ? String(userId).trim() : null;
    return updatePreferences(async () => {
      if (!nextScope) {
        if (this._storageScope !== null) {
          this._storageScope = null;
          notifyPreferences();
        }
        return;
      }
      const initKey = `@f1fan_u_${nextScope}_initialized`;
      const alreadyInitialized = await AsyncStorage.getItem(initKey);
      const changed = this._storageScope !== nextScope;
      this._storageScope = nextScope;
      if (!alreadyInitialized) {
        // Migrar datos de invitado previos a esta primera cuenta y limpiar espacio de invitado
        // para que un usuario posterior no herede los datos de quien usó el dispositivo antes.
        const guestPrivateKeys = [
          LocalStorageManager.FAVORITE_DRIVERS_KEY,
          LocalStorageManager.FAVORITES_KEY,
          LocalStorageManager.FAVORITE_TEAMS_KEY,
          LocalStorageManager.WATCHED_RACES_KEY,
          LocalStorageManager.RACE_REVIEWS_KEY,
          LocalStorageManager.SETTINGS_KEY,
          LocalStorageManager.SETTINGS_META_KEY,
          LocalStorageManager.ALERTS_KEY,
        ];
        const guestDriversRaw = await AsyncStorage.getItem(LocalStorageManager.FAVORITE_DRIVERS_KEY);
        const guestLegacyRaw = await AsyncStorage.getItem(LocalStorageManager.FAVORITES_KEY);
        if (guestDriversRaw === null && guestLegacyRaw !== null) {
          const migratedDrivers = driverRecords(guestLegacyRaw);
          await AsyncStorage.setItem(this._scopedKey(LocalStorageManager.FAVORITE_DRIVERS_KEY, nextScope), JSON.stringify(migratedDrivers));
        }
        for (const baseKey of [
          LocalStorageManager.FAVORITE_DRIVERS_KEY,
          LocalStorageManager.FAVORITE_TEAMS_KEY,
          LocalStorageManager.WATCHED_RACES_KEY,
          LocalStorageManager.RACE_REVIEWS_KEY,
          LocalStorageManager.SETTINGS_KEY,
          LocalStorageManager.SETTINGS_META_KEY,
          LocalStorageManager.ALERTS_KEY,
        ]) {
          const raw = await AsyncStorage.getItem(baseKey);
          if (raw !== null) {
            await AsyncStorage.setItem(this._scopedKey(baseKey, nextScope), raw);
          }
        }
        const guestProfileRaw = await AsyncStorage.getItem(LocalStorageManager.USER_PROFILE_KEY);
        if (guestProfileRaw !== null) {
          const scopedProfileKey = this._scopedKey(LocalStorageManager.USER_PROFILE_KEY, nextScope);
          const existingAccountProfile = await AsyncStorage.getItem(scopedProfileKey);
          if (existingAccountProfile === null) {
            try {
              const parsedProfile = JSON.parse(guestProfileRaw);
              if (parsedProfile && typeof parsedProfile === 'object' && !Array.isArray(parsedProfile)) {
                await AsyncStorage.setItem(scopedProfileKey, JSON.stringify({ ...parsedProfile, fromGuest: true }));
              }
            } catch {}
          }
        }
        await AsyncStorage.setItem(initKey, '1');
        for (const baseKey of [...guestPrivateKeys, LocalStorageManager.USER_PROFILE_KEY]) {
          await AsyncStorage.removeItem(baseKey);
        }
      }
      if (changed) notifyPreferences();
    });
  }

  /** Preferencias sin TTL, independientes de la caché deportiva y de favoritos.
   * La disponibilidad del año se valida con Jolpica en el consumidor.
   * Los errores de almacenamiento se propagan para informar al usuario.
   */
  async obtenerTemporadaSeleccionada(scope) {
    const key = seasonKey(scope);
    // Si la pantalla se reabre antes de completar el guardado, lee la última elección.
    await seasonWrites.get(key);
    return validSeason(await AsyncStorage.getItem(key));
  }

  guardarTemporadaSeleccionada(scope, value) {
    const key = seasonKey(scope);
    const year = validSeason(value);
    if (!year) return Promise.reject(new Error('Temporada no válida.'));
    // Orden por pantalla: una escritura lenta no puede reemplazar la última elección.
    const pending = (seasonWrites.get(key) ?? Promise.resolve())
      .then(() => AsyncStorage.setItem(key, year));
    seasonWrites.set(key, pending.catch(() => {}));
    return pending;
  }

  /** Lectura estricta con metadatos. No elimina ni modifica claves existentes. */
  async obtenerEntradaCache(key) {
    try {
      await cacheWrites.get(key);
      const raw = await AsyncStorage.getItem(LocalStorageManager.CACHE_PREFIX + key);
      if (!raw) return null;
      const entry = JSON.parse(raw);
      if (!entry || !Number.isFinite(entry.timestamp) || entry.timestamp <= 0
        || entry.timestamp > Date.now() || !Object.prototype.hasOwnProperty.call(entry, 'data')) return null;
      return entry;
    } catch { return null; }
  }

  /** Guardado confirmado y ordenado; propaga fallos en vez de prometer persistencia. */
  guardarCacheConfirmada(key, data, sigueVigente = () => true) {
    const pending = (cacheWrites.get(key) ?? Promise.resolve()).then(async () => {
      if (!sigueVigente()) return null;
      const entry = { timestamp: Date.now(), data };
      await AsyncStorage.setItem(LocalStorageManager.CACHE_PREFIX + key, JSON.stringify(entry));
      return entry;
    });
    cacheWrites.set(key, pending.catch(() => {}));
    return pending;
  }

  /**
   * Guarda un objeto en caché junto con su marca de tiempo (timestamp)
   * @param {string} key 
   * @param {any} value 
   */
  async guardarCache(key, value) {
    try {
      const payload = {
        timestamp: Date.now(),
        data: value,
      };
      await AsyncStorage.setItem(LocalStorageManager.CACHE_PREFIX + key, JSON.stringify(payload));
    } catch (error) {
      console.warn(`[LocalStorageManager] Error al guardar caché para "${key}":`, error);
    }
  }

  /**
   * Obtiene un elemento del caché si no ha expirado
   * @param {string} key 
   * @param {number} maxAgeMs Tiempo máximo de validez en ms (ej: 3600000 para 1 hora)
   * @returns {Promise<any|null>} Datos almacenados o null si expiró/no existe
   */
  async obtenerCache(key, maxAgeMs = 3600000) {
    try {
      const item = await AsyncStorage.getItem(LocalStorageManager.CACHE_PREFIX + key);
      if (!item) return null;

      const payload = JSON.parse(item);
      if (
        !payload ||
        typeof payload !== 'object' ||
        Array.isArray(payload) ||
        !Number.isFinite(payload.timestamp) ||
        payload.timestamp <= 0 ||
        !Object.prototype.hasOwnProperty.call(payload, 'data')
      ) {
        return null;
      }

      const isExpired = Date.now() - payload.timestamp > maxAgeMs;

      if (isExpired && maxAgeMs > 0) {
        return null;
      }
      return payload.data;
    } catch (error) {
      console.warn(`[LocalStorageManager] Error al leer caché para "${key}":`, error);
      return null;
    }
  }

  /**
   * Obtiene la última copia guardada en caché sin importar si venció
   * Requisito RNF-PER-02 para modo sin conexión
   */
  async obtenerUltimaCopiaCache(key) {
    return this.obtenerCache(key, 0);
  }

  /**
   * Agrega o actualiza un piloto sin reemplazar los demás favoritos.
   * driverId identifica al piloto aunque cambie su dorsal.
   * @param {number|string} pilotoId 
   */
  async guardarFavorito(pilotoId, piloto, expectedScope = undefined) {
    return updatePreferences(async () => {
      try {
        if (expectedScope !== undefined && this._storageScope !== expectedScope) return false;
        if (!['string', 'number'].includes(typeof pilotoId) || !String(pilotoId).trim()) throw new Error('Identificador de piloto no válido.');
        const value = piloto ? JSON.stringify({ idPiloto: pilotoId, driverId: piloto.driverId,
          codigo: piloto.codigo, numero: piloto.numero, nombre: piloto.nombre, apellido: piloto.apellido }) : String(pilotoId);
        const [record] = driverRecords(value);
        if (!record) throw new Error('Identificador de piloto no válido.');
        const previous = await this._leerColeccionFavoritos();
        const matching = previous.filter(entry => sameDriver(entry, record));
        // Un consumidor antiguo puede guardar solo el número: no debe borrar
        // la identidad estable ni el nombre que ya conocemos.
        const updated = Object.assign({}, ...matching, record);
        const records = [updated, ...previous.filter(entry => !sameDriver(entry, record))];
        await AsyncStorage.setItem(this._scopedKey(LocalStorageManager.FAVORITE_DRIVERS_KEY), JSON.stringify(records));
        notifyPreferences();
        return true;
      } catch (error) {
        console.warn('[LocalStorageManager] Error al guardar favorito:', error);
        return false;
      }
    });
  }

  /**
   * Obtiene los identificadores compatibles con los consumidores existentes.
   * @returns {Promise<Array<number|string>>}
   */
  async obtenerFavoritos() {
    const records = await this.obtenerDetalleFavoritos();
    return records.map(record => record.idPiloto);
  }

  // Se ejecuta dentro de la cola: migración y cambios no pueden sobrescribirse.
  async _leerColeccionFavoritos() {
    const driversKey = this._scopedKey(LocalStorageManager.FAVORITE_DRIVERS_KEY);
    const raw = await AsyncStorage.getItem(driversKey);
    if (raw !== null) {
      if (!Array.isArray(JSON.parse(raw))) throw new Error('Colección de favoritos no válida.');
      return driverRecords(raw); // [] es definitivo; nunca se recupera el favorito antiguo.
    }
    if (this._storageScope) return [];
    const legacy = await AsyncStorage.getItem(LocalStorageManager.FAVORITES_KEY);
    const records = driverRecords(legacy);
    if (legacy !== null) {
      await AsyncStorage.setItem(driversKey, JSON.stringify(records));
    }
    // Se conserva la clave antigua como respaldo, pero no se vuelve a consultar
    // cuando existe la colección nueva, incluso si quedó vacía.
    return records;
  }

  async obtenerDetalleFavoritos() {
    return updatePreferences(async () => {
      try { return await this._leerColeccionFavoritos(); }
      catch (error) {
        console.warn('[LocalStorageManager] Error al obtener favoritos:', error);
        return [];
      }
    });
  }

  suscribirFavoritos(listener) {
    ensureCrossTabStorageListener();
    preferenceListeners.add(listener);
    return () => preferenceListeners.delete(listener);
  }

  /**
   * Elimina el piloto favorito de AsyncStorage
   * @param {number|string|Array<number|string>} pilotoId ID o alias de la misma identidad.
   */
  async eliminarFavorito(pilotoId) {
    return updatePreferences(async () => {
      try {
        const actual = await this._leerColeccionFavoritos();
        const ids = Array.isArray(pilotoId) ? pilotoId : [pilotoId];
        const remaining = actual.filter(record => !ids.some(id => matchesDriver(record, id)));
        if (remaining.length !== actual.length) {
          await AsyncStorage.setItem(this._scopedKey(LocalStorageManager.FAVORITE_DRIVERS_KEY), JSON.stringify(remaining));
          notifyPreferences();
        }
        return true;
      } catch (error) {
        console.warn('[LocalStorageManager] Error al eliminar favorito:', error);
        return false;
      }
    });
  }

  /**
   * Comprueba si un piloto está en la colección de favoritos.
   * @param {number|string} pilotoId 
   * @returns {Promise<boolean>}
   */
  async esFavorito(pilotoId) {
    try {
      const actual = await updatePreferences(() => this._leerColeccionFavoritos());
      return actual.some(record => matchesDriver(record, pilotoId));
    } catch (error) {
      return false;
    }
  }

  /**
   * Gestión de Escuderías Favoritas
   * Nunca inventa favoritas: si la lectura falla o lo guardado no es válido, la promesa
   * se rechaza para que cada pantalla informe el problema.
   */
  async obtenerEscuderiasFavoritas() {
    try {
      return teamIds(
        await AsyncStorage.getItem(this._scopedKey(LocalStorageManager.FAVORITE_TEAMS_KEY))
      );
    } catch (error) {
      console.warn('[LocalStorageManager] Error al obtener escuderías favoritas:', error);
      throw new Error('No se pudieron leer las escuderías favoritas guardadas.');
    }
  }

  /**
   * Agrega o quita una escudería favorita y devuelve la lista resultante.
   * - Si lo guardado no es legible o tiene forma inválida, el cambio explícito del usuario
   *   lo reemplaza por una lista válida (se parte de [] más la escudería indicada).
   * - Si falla la lectura (o la escritura de una lista reparada), la promesa se rechaza.
   * - Si falla la escritura, devuelve la lista guardada sin cambios.
   */
  async toggleEscuderiaFavorita(equipoId, expectedScope = undefined) {
    return updatePreferences(async () => {
      if (expectedScope !== undefined && this._storageScope !== expectedScope) return null;
      const id = teamIds(JSON.stringify([equipoId]))[0];
      const teamsKey = this._scopedKey(LocalStorageManager.FAVORITE_TEAMS_KEY);
      let raw;
      try {
        raw = await AsyncStorage.getItem(teamsKey);
      } catch (error) {
        console.warn('[LocalStorageManager] Error al leer escuderías favoritas:', error);
        throw new Error('No se pudieron leer las escuderías favoritas guardadas.');
      }
      let lista;
      let reparada = false;
      try {
        lista = teamIds(raw);
      } catch (error) {
        console.warn('[LocalStorageManager] Escuderías favoritas guardadas no válidas; se reemplazan:', error);
        lista = [];
        reparada = true;
      }
      const nuevaLista = lista.includes(id) ? lista.filter(item => item !== id) : [...lista, id];
      try {
        await AsyncStorage.setItem(teamsKey, JSON.stringify(nuevaLista));
      } catch (error) {
        console.warn('[LocalStorageManager] Error al guardar escuderías favoritas:', error);
        if (reparada) throw new Error('No se pudieron guardar las escuderías favoritas.');
        return lista;
      }
      notifyPreferences();
      return nuevaLista;
    });
  }

  /**
   * Lectura interna de ajustes o alertas. Un fallo de AsyncStorage se propaga para no
   * confundir "no se pudo leer" con "no hay nada guardado"; sin valor guardado o con
   * JSON corrupto se usan los valores predeterminados.
   */
  async _leerPreferencia(clave, predeterminados) {
    const data = await AsyncStorage.getItem(this._scopedKey(clave));
    if (!data) return { ...predeterminados };
    try {
      const parsed = JSON.parse(data);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ...predeterminados };
      }
      return { ...predeterminados, ...parsed };
    } catch (e) {
      return { ...predeterminados };
    }
  }

  /**
   * Gestión de Ajustes de Usuario (Modo Experto, Anti-Spoilers, Unidades)
   */
  async obtenerAjustes() {
    try {
      const { updatedAt, ...settings } = await this._leerPreferencia(
        LocalStorageManager.SETTINGS_KEY,
        AJUSTES_PREDETERMINADOS
      );
      return settings;
    } catch (e) {
      return { ...AJUSTES_PREDETERMINADOS };
    }
  }

  async _leerTimestampAjustesHeredado() {
    const raw = await AsyncStorage.getItem(this._scopedKey(LocalStorageManager.SETTINGS_META_KEY));
    if (!raw) return 0;
    const timestamp = Number(JSON.parse(raw)?.updatedAt);
    return Number.isFinite(timestamp) && timestamp >= 0 ? timestamp : 0;
  }

  async guardarAjustes(
    nuevosAjustes,
    expectedScope = undefined,
    customUpdatedAt = null,
    expectedCurrentUpdatedAt = undefined
  ) {
    return updatePreferences(async () => {
      try {
        if (expectedScope !== undefined && this._storageScope !== expectedScope) return null;
        // Si la lectura falla no se escribe: los predeterminados pisarían los ajustes reales.
        const actual = await this._leerPreferencia(LocalStorageManager.SETTINGS_KEY, AJUSTES_PREDETERMINADOS);
        const hasStoredTimestamp = actual.updatedAt !== undefined
          && Number.isFinite(Number(actual.updatedAt));
        const currentUpdatedAt = hasStoredTimestamp
          ? Number(actual.updatedAt)
          : await this._leerTimestampAjustesHeredado();
        if (
          expectedCurrentUpdatedAt !== undefined
          && currentUpdatedAt !== Number(expectedCurrentUpdatedAt)
        ) {
          return null;
        }

        const actualSettings = { ...actual };
        const incomingSettings = { ...(nuevosAjustes || {}) };
        delete actualSettings.updatedAt;
        delete incomingSettings.updatedAt;
        const updated = { ...AJUSTES_PREDETERMINADOS, ...actualSettings, ...incomingSettings };
        const nextUpdatedAt = Number.isFinite(customUpdatedAt)
          ? customUpdatedAt
          : Math.max(Date.now(), currentUpdatedAt + 1);
        await AsyncStorage.setItem(
          this._scopedKey(LocalStorageManager.SETTINGS_KEY),
          JSON.stringify({ ...updated, updatedAt: nextUpdatedAt })
        );
        notifyPreferences();
        return updated;
      } catch (e) {
        return null;
      }
    });
  }

  /**
   * Gestión de Alertas (Boxes, Radio, Safety Car)
   */
  async obtenerAlertas() {
    try {
      return await this._leerPreferencia(LocalStorageManager.ALERTS_KEY, ALERTAS_PREDETERMINADAS);
    } catch (e) {
      return { ...ALERTAS_PREDETERMINADAS };
    }
  }

  async guardarAlertas(nuevasAlertas) {
    return updatePreferences(async () => {
      try {
        // Si la lectura falla no se escribe: los predeterminados pisarían las alertas reales.
        const actual = await this._leerPreferencia(LocalStorageManager.ALERTS_KEY, ALERTAS_PREDETERMINADAS);
        const updated = { ...ALERTAS_PREDETERMINADAS, ...actual, ...nuevasAlertas };
        await AsyncStorage.setItem(this._scopedKey(LocalStorageManager.ALERTS_KEY), JSON.stringify(updated));
        notifyPreferences();
        return updated;
      } catch (e) {
        return null;
      }
    });
  }

  /**
   * Gestión de Carreras Vistas (Seguimiento del Aficionado)
   */
  async _leerCarrerasVistasEstricto() {
    const raw = await AsyncStorage.getItem(this._scopedKey(LocalStorageManager.WATCHED_RACES_KEY));
    if (raw === null) return { list: [], present: false };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Carreras vistas no válidas.');
    return { list: parsed, present: true };
  }

  async obtenerCarrerasVistas() {
    try {
      return (await this._leerCarrerasVistasEstricto()).list;
    } catch (e) {
      return [];
    }
  }

  async toggleCarreraVista(meetingId, expectedScope = undefined) {
    return updatePreferences(async () => {
      try {
        if (expectedScope !== undefined && this._storageScope !== expectedScope) return null;
        const id = String(meetingId).trim();
        const { list: current } = await this._leerCarrerasVistasEstricto();
        const index = current.indexOf(id);
        let updated;
        if (index >= 0) {
          updated = current.filter(item => item !== id);
        } else {
          updated = [...current, id];
        }
        await AsyncStorage.setItem(this._scopedKey(LocalStorageManager.WATCHED_RACES_KEY), JSON.stringify(updated));
        notifyPreferences();
        return updated;
      } catch (e) {
        console.warn('[LocalStorageManager] Error al alternar carrera vista:', e);
        return [];
      }
    });
  }

  async esCarreraVista(meetingId) {
    try {
      const id = String(meetingId).trim();
      const current = await this.obtenerCarrerasVistas();
      return current.includes(id);
    } catch {
      return false;
    }
  }

  /**
   * Calificaciones y notas de Grandes Premios
   */
  async _leerCalificacionesEstricto() {
    const raw = await AsyncStorage.getItem(this._scopedKey(LocalStorageManager.RACE_REVIEWS_KEY));
    if (raw === null) return { reviews: {}, present: false };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Reseñas de GP no válidas.');
    }
    return { reviews: parsed, present: true };
  }

  async obtenerCalificacionesCarreras() {
    try {
      return (await this._leerCalificacionesEstricto()).reviews;
    } catch {
      return {};
    }
  }

  async obtenerCalificacionCarrera(meetingId) {
    try {
      const id = String(meetingId).trim();
      const all = await this.obtenerCalificacionesCarreras();
      return all[id] || null;
    } catch {
      return null;
    }
  }

  async guardarCalificacionCarrera(
    meetingId,
    rating,
    nota = '',
    customTimestamp = null,
    expectedScope = undefined,
    expectedCurrentTimestamp = undefined
  ) {
    return updatePreferences(async () => {
      try {
        if (expectedScope !== undefined && this._storageScope !== expectedScope) return null;
        const id = String(meetingId).trim();
        const { reviews: all } = await this._leerCalificacionesEstricto();
        if (
          expectedCurrentTimestamp !== undefined
          && (Number(all[id]?.timestamp) || 0) !== Number(expectedCurrentTimestamp)
        ) {
          return null;
        }
        all[id] = {
          rating: Number(rating) || 0,
          nota: String(nota || '').trim(),
          timestamp: Number.isFinite(customTimestamp) ? customTimestamp : Date.now()
        };
        await AsyncStorage.setItem(this._scopedKey(LocalStorageManager.RACE_REVIEWS_KEY), JSON.stringify(all));
        notifyPreferences();
        return all[id];
      } catch (e) {
        console.warn('[LocalStorageManager] Error al guardar calificación:', e);
        return null;
      }
    });
  }

  /**
   * Lectura estricta del estado privado del espacio activo para sincronización con Supabase.
   * Nunca convierte un fallo de lectura en colección vacía.
   */
  async obtenerEstadoSincronizacion(expectedScope = undefined) {
    return updatePreferences(async () => {
      if (expectedScope !== undefined && this._storageScope !== expectedScope) {
        const err = { ok: false, error: 'La sesión cambió antes de leer el estado local.' };
        return { cancelled: true, drivers: err, teams: err, watched: err, reviews: err, settings: err };
      }
      const safeDomain = async (fn) => {
        try {
          return { ok: true, ...(await fn()) };
        } catch (error) {
          return { ok: false, error: error.message };
        }
      };

      const [drivers, teams, watched, reviews, settings] = await Promise.all([
        safeDomain(async () => {
          const raw = await AsyncStorage.getItem(this._scopedKey(LocalStorageManager.FAVORITE_DRIVERS_KEY));
          const list = await this._leerColeccionFavoritos();
          return { value: list.map(r => r.idPiloto), present: raw !== null };
        }),
        safeDomain(async () => {
          const raw = await AsyncStorage.getItem(this._scopedKey(LocalStorageManager.FAVORITE_TEAMS_KEY));
          return { value: teamIds(raw), present: raw !== null };
        }),
        safeDomain(async () => {
          const { list, present } = await this._leerCarrerasVistasEstricto();
          return { value: list, present };
        }),
        safeDomain(async () => {
          const { reviews: map, present } = await this._leerCalificacionesEstricto();
          return { value: map, present };
        }),
        safeDomain(async () => {
          const raw = await AsyncStorage.getItem(this._scopedKey(LocalStorageManager.SETTINGS_KEY));
          if (raw === null) {
            return {
              value: null,
              present: false,
              updatedAt: await this._leerTimestampAjustesHeredado(),
            };
          }
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Ajustes guardados no válidos.');
          }
          const hasStoredTimestamp = parsed.updatedAt !== undefined
            && Number.isFinite(Number(parsed.updatedAt));
          const updatedAt = hasStoredTimestamp
            ? Number(parsed.updatedAt)
            : await this._leerTimestampAjustesHeredado();
          const savedSettings = { ...parsed };
          delete savedSettings.updatedAt;
          return {
            value: { ...AJUSTES_PREDETERMINADOS, ...savedSettings },
            present: true,
            updatedAt,
          };
        }),
      ]);

      return { drivers, teams, watched, reviews, settings };
    });
  }

  /**
   * Perfil local personalizado del aficionado
   */
  async obtenerPerfil() {
    try {
      const data = await AsyncStorage.getItem(this._scopedKey(LocalStorageManager.USER_PROFILE_KEY));
      if (!data) return {};
      return JSON.parse(data);
    } catch (error) {
      console.warn('[LocalStorageManager] Error al leer perfil:', error);
      throw new Error('No se pudo leer el perfil guardado.');
    }
  }

  async guardarPerfil(nuevosDatos) {
    return updatePreferences(async () => {
      try {
        const actual = await this.obtenerPerfil();
        const updated = { ...actual, ...nuevosDatos };
        if (!Object.prototype.hasOwnProperty.call(nuevosDatos || {}, 'fromGuest')) {
          delete updated.fromGuest;
        }
        await AsyncStorage.setItem(this._scopedKey(LocalStorageManager.USER_PROFILE_KEY), JSON.stringify(updated));
        notifyPreferences();
        return updated;
      } catch (e) {
        console.warn('[LocalStorageManager] Error al guardar perfil:', e);
        return null;
      }
    });
  }
}

export default new LocalStorageManager();

