import AsyncStorage from '@react-native-async-storage/async-storage';
import LocalStorageManager from '../../src/core/storage/LocalStorageManager';
import F1DataService from '../../src/core/services/F1DataService';
import { getSeasonCalendar, getSeasonCalendarSnapshot, getCachedSeasonCalendar } from '../../src/core/services/JolpicaService';
import { calendarRace } from '../fixtures/calendar';
import { okResponse, raceResponse } from '../fixtures/jolpica';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
const originalFetch = global.fetch;
const write = AsyncStorage.setItem.getMockImplementation();
const read = AsyncStorage.getItem.getMockImplementation();
const now = Date.parse('2026-11-02T12:00:00Z');
const key = '@f1fan_cache_jolpica_v1_calendar_2026';
const race = () => calendarRace();
const respond = data => Promise.resolve(okResponse(raceResponse(data)));

beforeEach(async () => {
  jest.clearAllMocks();
  AsyncStorage.setItem.mockImplementation(write);
  AsyncStorage.getItem.mockImplementation(read);
  await AsyncStorage.clear();
  jest.spyOn(Date, 'now').mockReturnValue(now);
  F1DataService.calendarWarning = null;
  F1DataService.isOfflineMode = false;
  F1DataService.listeners = [];
  global.fetch = jest.fn(() => respond([race()]));
});
afterEach(() => { jest.restoreAllMocks(); global.fetch = originalFetch; });

test('confirma la copia API en la clave existente, con fecha de guardado y sin duplicarla', async () => {
  const result = await getSeasonCalendarSnapshot('2026');
  expect(result).toMatchObject({ origin: 'api', storedAt: now, persisted: true, stale: false, warning: null });
  expect(JSON.parse(await AsyncStorage.getItem(key))).toEqual({ timestamp: now, data: [race()] });
  expect(await AsyncStorage.getAllKeys()).toEqual([key]);
});

test('una copia vigente previamente consultada funciona sin red y no se declara recién actualizada', async () => {
  await getSeasonCalendarSnapshot('2026');
  Date.now.mockReturnValue(now + 1000);
  global.fetch.mockClear().mockRejectedValue(new Error('Sin conexión'));
  const result = await getSeasonCalendarSnapshot('2026');
  expect(result).toMatchObject({ origin: 'cache', storedAt: now, stale: false, persisted: true });
  expect(global.fetch).not.toHaveBeenCalled();
});

test('una copia vencida se recupera tras el fallo, conserva su fecha y no se reescribe', async () => {
  await getSeasonCalendarSnapshot('2026');
  Date.now.mockReturnValue(now + 3600001);
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  AsyncStorage.setItem.mockClear();
  const result = await getSeasonCalendarSnapshot('2026');
  expect(result).toMatchObject({ origin: 'stale-cache', storedAt: now, stale: true, error: 'Sin conexión' });
  expect(result.warning).toMatch(/última copia guardada/);
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});

test('sin copia informa el error original y el estado de ausencia, sin usar otro año', async () => {
  await LocalStorageManager.guardarCache('jolpica_v1_calendar_2025', [calendarRace({ season: '2025' })]);
  global.fetch.mockResolvedValue({ ok: false, status: 503 });
  await expect(getSeasonCalendarSnapshot('2026')).rejects.toMatchObject({ message: 'Jolpica HTTP 503', code: 'CALENDAR_UNAVAILABLE' });
  expect(await AsyncStorage.getItem(key)).toBeNull();
});

test('actualizar explícitamente omite el TTL y reemplaza la copia con la respuesta validada', async () => {
  await getSeasonCalendarSnapshot('2026');
  const changed = race(); changed.raceName = 'GP revisado';
  Date.now.mockReturnValue(now + 1000);
  global.fetch.mockImplementation(() => respond([changed]));
  const result = await getSeasonCalendarSnapshot('2026', { forceRefresh: true });
  expect(result).toMatchObject({ origin: 'api', persisted: true, storedAt: now + 1000 });
  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect(global.fetch.mock.calls[1][1]).toMatchObject({ cache: 'no-store' });
  expect(JSON.parse(await AsyncStorage.getItem(key)).data).toEqual([changed]);
});

test('si falla la actualización explícita de una copia vigente conserva datos, fecha y procedencia local', async () => {
  await getSeasonCalendarSnapshot('2026');
  const before = await AsyncStorage.getItem(key);
  global.fetch.mockResolvedValue({ ok: false, status: 404 });
  const result = await getSeasonCalendarSnapshot('2026', { forceRefresh: true });
  expect(result).toMatchObject({ origin: 'cache', stale: false, storedAt: now, error: 'Jolpica HTTP 404' });
  expect(result.warning).toMatch(/última copia guardada/);
  expect(await AsyncStorage.getItem(key)).toBe(before);
});

test.each([
  'JSON roto',
  JSON.stringify({ data: [] }),
  JSON.stringify({ timestamp: '2026', data: [] }),
  JSON.stringify({ timestamp: now + 1000, data: [] }),
  JSON.stringify({ timestamp: now, data: {} }),
  JSON.stringify({ timestamp: now, data: [null] }),
  JSON.stringify({ timestamp: now, data: [calendarRace({ season: '2025' })] }),
  JSON.stringify({ timestamp: now, data: [calendarRace(), calendarRace()] }),
])('rechaza una copia corrupta o incompatible sin presentarla como calendario: %s', async raw => {
  await AsyncStorage.setItem(key, raw);
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  expect(await getCachedSeasonCalendar('2026')).toBeNull();
  await expect(getSeasonCalendarSnapshot('2026')).rejects.toMatchObject({ code: 'CALENDAR_UNAVAILABLE' });
});

test('una lectura de almacenamiento fallida no impide consultar y guardar desde API', async () => {
  AsyncStorage.getItem.mockRejectedValueOnce(new Error('Lectura fallida'));
  expect(await getSeasonCalendarSnapshot('2026')).toMatchObject({ origin: 'api', persisted: true });
});

test('un fallo al guardar informa sin presentar la respuesta API como disponible offline', async () => {
  AsyncStorage.setItem.mockRejectedValueOnce(new Error('Sin espacio'));
  const result = await getSeasonCalendarSnapshot('2026');
  expect(result).toMatchObject({ origin: 'api', persisted: false, storedAt: null });
  expect(result.warning).toMatch(/No se pudo guardar/);
  expect(await AsyncStorage.getItem(key)).toBeNull();
});

test('un fallo de escritura al actualizar no destruye la copia anterior y la siguiente escritura puede funcionar', async () => {
  await getSeasonCalendarSnapshot('2026');
  const previous = await AsyncStorage.getItem(key);
  AsyncStorage.setItem.mockRejectedValueOnce(new Error('Sin espacio'));
  const failed = await getSeasonCalendarSnapshot('2026', { forceRefresh: true });
  expect(failed.persisted).toBe(false);
  expect(await AsyncStorage.getItem(key)).toBe(previous);
  expect((await getSeasonCalendarSnapshot('2026', { forceRefresh: true })).persisted).toBe(true);
});

test.each([0, 7200000])('una copia vacía es una consulta válida guardada, con antigüedad %s', async age => {
  global.fetch.mockImplementation(() => respond([]));
  await getSeasonCalendarSnapshot('2026');
  Date.now.mockReturnValue(now + age);
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  const result = await getSeasonCalendarSnapshot('2026');
  expect(result.data).toEqual([]);
  expect(result.origin).toBe(age ? 'stale-cache' : 'cache');
  expect(result.storedAt).toBe(now);
});

test('una respuesta vacía completa explícita se guarda como vacía, sin inventar ni recuperar carreras antiguas', async () => {
  await getSeasonCalendarSnapshot('2026');
  global.fetch.mockImplementation(() => respond([]));
  expect((await getSeasonCalendarSnapshot('2026', { forceRefresh: true })).data).toEqual([]);
  expect(JSON.parse(await AsyncStorage.getItem(key)).data).toEqual([]);
});

test('horarios opcionales ausentes se conservan desconocidos, se identifican como incompletos y pueden guardarse', async () => {
  const partial = calendarRace({ date: undefined, time: undefined, Circuit: undefined, FirstPractice: undefined });
  global.fetch.mockImplementation(() => respond([partial]));
  const result = await F1DataService.getCalendarSnapshot('2026');
  expect(result).toMatchObject({ incomplete: true, persisted: true });
  expect(result.data[0]).toMatchObject({ fechaCarreraUTC: null, localChileHour: 'Hora por confirmar' });
  expect((await getCachedSeasonCalendar('2026')).incomplete).toBe(true);
});

test('una descarga incompleta por paginación no reemplaza una copia válida', async () => {
  await getSeasonCalendarSnapshot('2026');
  const previous = await AsyncStorage.getItem(key);
  global.fetch.mockReset()
    .mockResolvedValueOnce(okResponse({ MRData: { total: '2', RaceTable: { Races: [race()] } } }))
    .mockResolvedValueOnce({ ok: false, status: 503 });
  const result = await getSeasonCalendarSnapshot('2026', { forceRefresh: true });
  expect(result.origin).toBe('cache');
  expect(result.error).toMatch(/HTTP 503/);
  expect(await AsyncStorage.getItem(key)).toBe(previous);
});

test.each([
  { MRData: { total: '1', RaceTable: { Races: [] } } },
  { MRData: { RaceTable: { Races: [] } } },
  { MRData: { total: '0', RaceTable: { Races: [calendarRace()] } } },
])('no guarda respuestas parciales con totales incoherentes: %j', async payload => {
  global.fetch.mockResolvedValue(okResponse(payload));
  await expect(getSeasonCalendarSnapshot('2026')).rejects.toMatchObject({ code: 'CALENDAR_UNAVAILABLE' });
  expect(await AsyncStorage.getItem(key)).toBeNull();
});

test('mantiene los formatos públicos de getCalendar y getSeasonCalendar', async () => {
  const data = await F1DataService.getCalendar('2026');
  expect(Array.isArray(data)).toBe(true);
  expect(data[0]).toMatchObject({ season: '2026', round: '1' });
  expect(data).not.toHaveProperty('origin');
  expect(await getSeasonCalendar('2026')).toEqual({ data: [race()], warning: null });
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('dos consultas simultáneas del mismo año comparten la descarga', async () => {
  const [first, second] = await Promise.all([getSeasonCalendarSnapshot('2026'), getSeasonCalendarSnapshot('2026')]);
  expect(first).toBe(second);
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('una respuesta normal tardía no sobrescribe una actualización explícita más reciente', async () => {
  let releaseOld;
  global.fetch.mockImplementationOnce(() => new Promise(resolve => { releaseOld = resolve; }));
  const old = getSeasonCalendarSnapshot('2026');
  await new Promise(resolve => setImmediate(resolve));
  expect(releaseOld).toEqual(expect.any(Function));
  const latest = calendarRace({ raceName: 'GP última versión' });
  global.fetch.mockImplementation(() => respond([latest]));
  await getSeasonCalendarSnapshot('2026', { forceRefresh: true });
  releaseOld(okResponse(raceResponse([race()])));
  await old;
  expect(JSON.parse(await AsyncStorage.getItem(key)).data).toEqual([latest]);
});

test('un guardado ya iniciado se termina antes del nuevo guardado para mantener la última versión', async () => {
  let release;
  AsyncStorage.setItem.mockImplementationOnce((storageKey, value) => new Promise(resolve => {
    release = async () => { await write(storageKey, value); resolve(); };
  }));
  const first = getSeasonCalendarSnapshot('2026');
  await new Promise(resolve => setImmediate(resolve));
  expect(release).toEqual(expect.any(Function));
  const latest = calendarRace({ raceName: 'GP nueva versión' });
  global.fetch.mockImplementation(() => respond([latest]));
  const next = getSeasonCalendarSnapshot('2026', { forceRefresh: true });
  await release();
  await Promise.all([first, next]);
  expect(JSON.parse(await AsyncStorage.getItem(key)).data).toEqual([latest]);
});

test.each([
  { raceName: { texto: 'No es un nombre' } },
  { Circuit: { circuitName: [] } },
  { FirstPractice: 'texto inválido' },
  { time: { hora: '12:00' } },
])('un campo malformado no se guarda ni reemplaza el respaldo: %j', async malformed => {
  await getSeasonCalendarSnapshot('2026');
  const previous = await AsyncStorage.getItem(key);
  global.fetch.mockImplementation(() => respond([calendarRace(malformed)]));
  const result = await getSeasonCalendarSnapshot('2026', { forceRefresh: true });
  expect(result.origin).toBe('cache');
  expect(result.warning).toMatch(/última copia guardada/);
  expect(await AsyncStorage.getItem(key)).toBe(previous);
});

test('los avisos de guardado de Calendario no notifican una desconexión global a otras pantallas', async () => {
  const listener = jest.fn();
  const unsubscribe = F1DataService.subscribeConnectionChange(listener);
  AsyncStorage.setItem.mockRejectedValueOnce(new Error('Sin espacio'));
  const result = await F1DataService.getCalendarSnapshot('2026');
  expect(result.persisted).toBe(false);
  expect(result.warning).toMatch(/No se pudo guardar/);
  expect(listener).not.toHaveBeenCalled();
  expect(F1DataService.isOfflineMode).toBe(false);
  unsubscribe();
});
