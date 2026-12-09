import AsyncStorage from '@react-native-async-storage/async-storage';
import LocalStorageManager from '../../src/core/storage/LocalStorageManager';
import F1DataService from '../../src/core/services/F1DataService';
import { getSeasonDriverStandings, getSeasonConstructorStandings, getCachedSeasonStandings } from '../../src/core/services/JolpicaService';
import { driverStanding, secondDriverStanding, constructorStanding, standingsResponse, okStandings, mockStandingsFetch } from '../fixtures/jolpicaStandings';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
const originalFetch = global.fetch;
const write = AsyncStorage.setItem.getMockImplementation();
const read = AsyncStorage.getItem.getMockImplementation();
const now = Date.parse('2026-11-02T12:00:00Z');
const keyFor = (kind, year = '2026') => `@f1fan_cache_jolpica_v2_${kind}_standings_${year}`;
const nextTick = () => new Promise(resolve => setImmediate(resolve));
const cases = [
  { kind: 'driver', load: getSeasonDriverStandings, entry: driverStanding },
  { kind: 'constructor', load: getSeasonConstructorStandings, entry: constructorStanding },
];

beforeEach(async () => {
  jest.clearAllMocks();
  AsyncStorage.setItem.mockImplementation(write);
  AsyncStorage.getItem.mockImplementation(read);
  await AsyncStorage.clear();
  jest.spyOn(Date, 'now').mockReturnValue(now);
  global.fetch = mockStandingsFetch();
});
afterEach(() => { jest.restoreAllMocks(); global.fetch = originalFetch; });

describe.each(cases)('$kind: copia independiente por temporada', ({ kind, load, entry }) => {
  const key = keyFor(kind);
  test('guarda la respuesta API con fecha confirmada en la clave existente, sin duplicar almacenamiento', async () => {
    const result = await load('2026');
    expect(result).toMatchObject({ origin: 'api', persisted: true, storedAt: now, stale: false, error: null });
    expect(JSON.parse(await AsyncStorage.getItem(key))).toEqual({ timestamp: now, data: result.data });
    expect(result.data[0]).toMatchObject({ season: '2026', round: '20', points: entry().points });
    expect(await AsyncStorage.getAllKeys()).toEqual([key]);
  });

  test.each([0, 3600001])('recupera sin conexión una temporada previamente consultada con antigüedad %s', async age => {
    const first = await load('2026');
    const before = await AsyncStorage.getItem(key);
    Date.now.mockReturnValue(now + age);
    global.fetch.mockClear().mockRejectedValue(new Error('Sin conexión'));
    AsyncStorage.setItem.mockClear();
    const result = await load('2026');
    expect(result).toMatchObject({ data: first.data, origin: age ? 'stale-cache' : 'cache', storedAt: now, stale: Boolean(age), persisted: true });
    expect(global.fetch).toHaveBeenCalledTimes(age ? 1 : 0);
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(key)).toBe(before);
  });

  test('la actualización explícita omite el TTL y consulta sin caché HTTP', async () => {
    await load('2026');
    Date.now.mockReturnValue(now + 1000);
    global.fetch.mockResolvedValue(okStandings(standingsResponse(kind, [entry({ points: '300' })])));
    const updated = await load('2026', { forceRefresh: true });
    expect(updated).toMatchObject({ origin: 'api', persisted: true, storedAt: now + 1000 });
    expect(updated.data[0].points).toBe('300');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(global.fetch.mock.calls[1][1]).toMatchObject({ cache: 'no-store' });
    expect(JSON.parse(await AsyncStorage.getItem(key)).data).toEqual(updated.data);
  });

  test('actualizar sin red conserva la última copia vigente; recuperar conexión permite reemplazarla', async () => {
    await load('2026');
    const before = await AsyncStorage.getItem(key);
    global.fetch.mockResolvedValue({ ok: false, status: 503 });
    const failed = await load('2026', { forceRefresh: true });
    expect(failed).toMatchObject({ origin: 'cache', storedAt: now, stale: false, error: 'Jolpica HTTP 503' });
    expect(failed.warning).toMatch(/última copia guardada/);
    expect(await AsyncStorage.getItem(key)).toBe(before);
    Date.now.mockReturnValue(now + 2000);
    global.fetch.mockResolvedValue(okStandings(standingsResponse(kind, [entry({ points: '301' })])));
    const recovered = await load('2026', { forceRefresh: true });
    expect(recovered).toMatchObject({ origin: 'api', storedAt: now + 2000, error: null, warning: null });
    expect(recovered.data[0].points).toBe('301');
  });

  test('sin copia informa ausencia sin usar otra temporada ni OpenF1', async () => {
    await LocalStorageManager.guardarCache(`jolpica_v2_${kind}_standings_2025`, [{ ...entry(), season: '2025', round: '20' }]);
    await LocalStorageManager.guardarCache(kind === 'driver' ? 'driver_standings' : 'team_standings', [{ points: 999 }]);
    global.fetch.mockRejectedValue(new Error('Sin conexión'));
    await expect(load('2026')).rejects.toMatchObject({ message: 'Sin conexión', code: 'STANDINGS_UNAVAILABLE' });
    expect(await AsyncStorage.getItem(key)).toBeNull();
  });

  test.each([
    'JSON roto', JSON.stringify({ data: [] }),
    JSON.stringify({ timestamp: now + 1000, data: [] }),
    JSON.stringify({ timestamp: now, data: {} }),
    JSON.stringify({ timestamp: now, data: [null] }),
  ])('una copia corrupta no se muestra ni acredita el año: %s', async raw => {
    await AsyncStorage.setItem(key, raw);
    global.fetch.mockRejectedValue(new Error('Sin conexión'));
    expect(await getCachedSeasonStandings('2026')).toBeNull();
    await expect(load('2026')).rejects.toMatchObject({ code: 'STANDINGS_UNAVAILABLE' });
    expect(await AsyncStorage.getItem(key)).toBe(raw);
  });

  test.each(['otra temporada', 'identidad ausente', 'duplicados', 'rondas distintas', 'cifras malformadas', 'nombres malformados'])('rechaza %s del respaldo y de la API sin reemplazar la última copia válida', async problem => {
    await load('2026');
    const before = await AsyncStorage.getItem(key);
    let data = [{ ...entry(), season: '2026', round: '20' }];
    if (problem === 'otra temporada') data[0].season = '2025';
    if (problem === 'identidad ausente') delete data[0][kind === 'driver' ? 'Driver' : 'Constructor'];
    if (problem === 'duplicados') data.push({ ...data[0] });
    if (problem === 'rondas distintas') {
      const other = kind === 'driver' ? secondDriverStanding() : entry({ Constructor: { constructorId: 'otro', name: 'Otro' } });
      data.push({ ...other, season: '2026', round: '19' });
    }
    if (problem === 'cifras malformadas') data[0].points = { value: 300 };
    if (problem === 'nombres malformados') data[0][kind === 'driver' ? 'Driver' : 'Constructor'] = kind === 'driver'
      ? { driverId: 'piloto_prueba', familyName: [] } : { constructorId: 'equipo_prueba', name: {} };
    await AsyncStorage.setItem(key, JSON.stringify({ timestamp: now, data }));
    expect(await getCachedSeasonStandings('2026')).toBeNull();
    await AsyncStorage.setItem(key, before);
    global.fetch.mockResolvedValue(okStandings(standingsResponse(kind, data, { season: problem === 'otra temporada' ? '2025' : '2026' })));
    // Las rondas pertenecen a StandingsLists en la API: probarlas con dos listas.
    if (problem === 'rondas distintas') {
      const payload = standingsResponse(kind, [data[0]]);
      payload.MRData.total = '2';
      payload.MRData.StandingsTable.StandingsLists.push(standingsResponse(kind, [data[1]], { round: '19' }).MRData.StandingsTable.StandingsLists[0]);
      global.fetch.mockResolvedValue(okStandings(payload));
    }
    const result = await load('2026', { forceRefresh: true });
    expect(result.origin).toBe('cache');
    expect(result.error).toEqual(expect.any(String));
    expect(await AsyncStorage.getItem(key)).toBe(before);
  });

  test('un fallo de lectura permite consultar la API y guardar la respuesta', async () => {
    AsyncStorage.getItem.mockRejectedValueOnce(new Error('Lectura bloqueada'));
    expect(await load('2026')).toMatchObject({ origin: 'api', persisted: true });
  });

  test('un fallo de escritura informa que la API no se guardó y preserva la copia anterior', async () => {
    await load('2026');
    const previous = await AsyncStorage.getItem(key);
    AsyncStorage.setItem.mockRejectedValueOnce(new Error('Sin espacio'));
    global.fetch.mockResolvedValue(okStandings(standingsResponse(kind, [entry({ points: '400' })])));
    const result = await load('2026', { forceRefresh: true });
    expect(result).toMatchObject({ origin: 'api', persisted: false, storedAt: null });
    expect(result.warning).toMatch(/No se pudo guardar/);
    expect(result.data[0].points).toBe('400');
    expect(await AsyncStorage.getItem(key)).toBe(previous);
    expect((await load('2026', { forceRefresh: true })).persisted).toBe(true);
  });

  test.each([0, 7200000])('una respuesta completa vacía también es una copia válida con antigüedad %s', async age => {
    global.fetch.mockResolvedValue(okStandings(standingsResponse(kind, [])));
    await load('2026');
    Date.now.mockReturnValue(now + age);
    global.fetch.mockRejectedValue(new Error('Sin conexión'));
    const result = await load('2026');
    expect(result).toMatchObject({ data: [], origin: age ? 'stale-cache' : 'cache', storedAt: now });
  });

  test('no reemplaza una copia completa por una descarga truncada', async () => {
    await load('2026');
    const previous = await AsyncStorage.getItem(key);
    global.fetch.mockReset()
      .mockResolvedValueOnce(okStandings(standingsResponse(kind, [entry()], { total: 2 })))
      .mockResolvedValueOnce({ ok: false, status: 502 });
    const result = await load('2026', { forceRefresh: true });
    expect(result).toMatchObject({ origin: 'cache', error: 'Jolpica HTTP 502' });
    expect(await AsyncStorage.getItem(key)).toBe(previous);
  });

  test.each([
    { MRData: { StandingsTable: { StandingsLists: [] } } },
    { MRData: { total: '1', StandingsTable: { StandingsLists: [] } } },
  ])('no guarda respuestas con totales ausentes o incoherentes: %j', async payload => {
    global.fetch.mockResolvedValue(okStandings(payload));
    await expect(load('2026')).rejects.toMatchObject({ code: 'STANDINGS_UNAVAILABLE' });
    expect(await AsyncStorage.getItem(key)).toBeNull();
  });

  test('una actualización completa vacía sustituye la tabla anterior sin recuperar participantes antiguos', async () => {
    await load('2026');
    global.fetch.mockResolvedValue(okStandings(standingsResponse(kind, [])));
    expect((await load('2026', { forceRefresh: true })).data).toEqual([]);
    expect(JSON.parse(await AsyncStorage.getItem(key)).data).toEqual([]);
  });

  test('deduplica consultas y no deja que una descarga antigua reemplace una actualización forzada', async () => {
    let releaseOld;
    global.fetch.mockImplementationOnce(() => new Promise(resolve => { releaseOld = resolve; }));
    const old = load('2026');
    expect(load('2026')).toBe(old);
    await nextTick();
    expect(releaseOld).toEqual(expect.any(Function));
    global.fetch.mockResolvedValue(okStandings(standingsResponse(kind, [entry({ points: '401' })])));
    const latest = load('2026', { forceRefresh: true });
    expect(load('2026', { forceRefresh: true })).toBe(latest);
    await latest;
    releaseOld(okStandings(standingsResponse(kind, [entry()])));
    await old;
    expect(JSON.parse(await AsyncStorage.getItem(key)).data[0].points).toBe('401');
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});

test.each(['driver', 'constructor'])('si falla %s, conserva la otra tabla; la copia y los errores no se mezclan', async failedKind => {
  await F1DataService.getChampionshipStandings('2026');
  Date.now.mockReturnValue(now + 7200000);
  const respond = mockStandingsFetch();
  global.fetch = jest.fn(url => url.includes(`/${failedKind}standings`)
    ? Promise.reject(new Error('Sin conexión')) : respond(url));
  const result = await F1DataService.getChampionshipStandings('2026', { forceRefresh: true });
  const failed = failedKind === 'driver' ? result.drivers : result.teams;
  const success = failedKind === 'driver' ? result.teams : result.drivers;
  expect(failed).toMatchObject({ origin: 'stale-cache', storedAt: now, stale: true, error: 'Sin conexión' });
  expect(success).toMatchObject({ origin: 'api', storedAt: now + 7200000, stale: false, error: null });
  expect(failed.data.length).toBeGreaterThan(0);
  expect(success.data.length).toBeGreaterThan(0);
});

test('mantiene los contratos y la temporada, y conserva desconocidas las cifras ausentes', async () => {
  global.fetch = mockStandingsFetch({ drivers: [driverStanding({ points: undefined, wins: undefined, position: undefined })] });
  const result = await F1DataService.getChampionshipStandings('2026');
  expect(result).toMatchObject({ source: 'jolpica', season: '2026', drivers: { incomplete: true, origin: 'api', storedAt: now } });
  expect(result.drivers.data[0]).toMatchObject({ puntos: null, victorias: null, posicionCampeonato: null, driverId: 'piloto_prueba', season: '2026' });
  const fromCache = await getCachedSeasonStandings('2026');
  expect(fromCache.drivers.incomplete).toBe(true);
  expect(fromCache.teams.incomplete).toBe(false);
});

test('si falla el primer guardado de pilotos, constructores puede quedar preparado offline', async () => {
  AsyncStorage.setItem.mockImplementation((key, value) => key === keyFor('driver')
    ? Promise.reject(new Error('Sin espacio')) : write(key, value));
  const result = await F1DataService.getChampionshipStandings('2026');
  expect(result.drivers).toMatchObject({ origin: 'api', persisted: false, storedAt: null });
  expect(result.teams).toMatchObject({ origin: 'api', persisted: true, storedAt: now });
  expect(await getCachedSeasonStandings('2026')).toMatchObject({ drivers: null, teams: { origin: 'cache' } });
});
