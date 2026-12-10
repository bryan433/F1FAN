import AsyncStorage from '@react-native-async-storage/async-storage';
import LocalStorageManager from '../../src/core/storage/LocalStorageManager';
import F1DataService from '../../src/core/services/F1DataService';
import OpenF1Client from '../../src/core/services/OpenF1Client';
import { GranPremio } from '../../src/core/models/GranPremio';
import { calendarRace } from '../fixtures/calendar';
import { okResponse, raceResponse } from '../fixtures/jolpica';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const originalFetch = global.fetch;
const now = '2026-11-01T12:00:00Z';

beforeEach(async () => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.setSystemTime(new Date(now));
  await AsyncStorage.clear();
  F1DataService.isOfflineMode = false;
  F1DataService.listeners = [];
  F1DataService.calendarWarning = null;
  global.fetch = jest.fn();
});

afterEach(() => {
  global.fetch = originalFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('getCalendar devuelve modelos con sesiones propias y deja de consultar OpenF1 para el calendario', async () => {
  global.fetch.mockResolvedValue(okResponse(raceResponse([calendarRace()])));
  const calendar = await F1DataService.getCalendar('2026');
  expect(Array.isArray(calendar)).toBe(true);
  expect(calendar[0]).toBeInstanceOf(GranPremio);
  expect(calendar[0]).toMatchObject({ season: '2026', round: '1', source: 'jolpica', isNext: true });
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch.mock.calls[0][0]).toBe('https://api.jolpi.ca/ergast/f1/2026.json');
});

test('getNextRace usa el año actual de Santiago y devuelve el GP futuro más cercano', async () => {
  global.fetch.mockResolvedValue(okResponse(raceResponse([
    calendarRace({ round: '1', date: '2026-10-25' }),
    calendarRace({ round: '2', date: '2026-11-15' }),
    calendarRace({ round: '3', date: '2026-11-08' }),
  ])));
  const next = await F1DataService.getNextRace();
  expect(next).toBeInstanceOf(GranPremio);
  expect(next).toMatchObject({ disponible: true, season: '2026', round: '3', esProximo: true });
  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual(['https://api.jolpi.ca/ergast/f1/2026.json']);
  expect(next.calcularTiempoRestante()).toEqual({ days: 7, hours: 5, minutes: 0, seconds: 0, isPassed: false });
});

test('el año por defecto respeta el cambio de fecha chileno en Año Nuevo', async () => {
  jest.setSystemTime(new Date('2027-01-01T01:00:00Z')); // En Santiago todavía es 2026.
  global.fetch.mockResolvedValue(okResponse(raceResponse([])));
  await F1DataService.getCalendar();
  expect(global.fetch.mock.calls[0][0]).toBe('https://api.jolpi.ca/ergast/f1/2026.json');
});

test('al terminar la temporada consulta únicamente años futuros publicados hasta encontrar un GP', async () => {
  global.fetch.mockImplementation(url => {
    if (url.endsWith('/2026.json')) return Promise.resolve(okResponse(raceResponse([calendarRace({ date: '2026-10-25' })])));
    if (url.includes('/seasons.json')) return Promise.resolve(okResponse({ MRData: { total: '4', SeasonTable: { Seasons: [
      { season: '2025' }, { season: '2026' }, { season: '2027' }, { season: '2028' },
    ] } } }));
    if (url.endsWith('/2027.json')) return Promise.resolve(okResponse(raceResponse([calendarRace({ season: '2027', date: '2027-03-07' })])));
    throw new Error(`Consulta inesperada: ${url}`);
  });
  const next = await F1DataService.getNextRace();
  expect(next).toMatchObject({ season: '2027', round: '1', esProximo: true });
  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([
    'https://api.jolpi.ca/ergast/f1/2026.json',
    'https://api.jolpi.ca/ergast/f1/seasons.json?limit=100',
    'https://api.jolpi.ca/ergast/f1/2027.json',
  ]);
});

test('si solo hay carreras pasadas devuelve ausencia explícita y no el último GP de la temporada', async () => {
  global.fetch
    .mockResolvedValueOnce(okResponse(raceResponse([calendarRace({ date: '2026-10-25' })])))
    .mockResolvedValueOnce(okResponse({ MRData: { total: '1', SeasonTable: { Seasons: [{ season: '2026' }] } } }));
  const next = await F1DataService.getNextRace();
  expect(next).toMatchObject({ disponible: false, estadoConsulta: 'sin_proxima_carrera', esProximo: false, idMeeting: null, sesiones: [] });
});

test('si el calendario está vacío no lo reemplaza por Singapur', async () => {
  global.fetch
    .mockResolvedValueOnce(okResponse(raceResponse([])))
    .mockResolvedValueOnce(okResponse({ MRData: { total: '0', SeasonTable: { Seasons: [] } } }));
  expect(await F1DataService.getNextRace()).toMatchObject({ disponible: false, estadoConsulta: 'sin_proxima_carrera', sesiones: [] });
});

test('no oculta una fecha incompleta seleccionando otra carrera como si la primera no existiera', async () => {
  global.fetch.mockResolvedValue(okResponse(raceResponse([calendarRace({ date: undefined }), calendarRace({ round: '2' })])));
  expect(await F1DataService.getNextRace()).toMatchObject({ disponible: false, estadoConsulta: 'calendario_incompleto', sesiones: [] });
});

test('reutiliza la caché de Jolpica y recalcula cuál es el próximo GP al avanzar el reloj', async () => {
  const races = [calendarRace({ round: '1', date: '2026-11-01', time: '12:20:00Z' }), calendarRace({ round: '2' })];
  global.fetch.mockResolvedValue(okResponse(raceResponse(races)));
  expect((await F1DataService.getNextRace()).round).toBe('1');
  jest.setSystemTime(new Date('2026-11-01T12:30:00Z'));
  expect((await F1DataService.getNextRace()).round).toBe('2');
  expect(global.fetch).toHaveBeenCalledTimes(1);
  // Se guardan datos originales, no los estados derivados del reloj.
  expect(await LocalStorageManager.obtenerCache('jolpica_v1_calendar_2026')).toEqual(races);
});

test('si falla la red usa el calendario vencido del mismo año y conserva un aviso', async () => {
  await LocalStorageManager.guardarCache('jolpica_v1_calendar_2026', [calendarRace()]);
  jest.setSystemTime(new Date('2026-11-01T14:00:00Z'));
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  const next = await F1DataService.getNextRace();
  expect(next).toMatchObject({ disponible: true, season: '2026', round: '1' });
  expect(next.warning).toContain('última copia guardada');
  expect(F1DataService.isOfflineMode).toBe(true);
});

test('un GP vencido en caché nunca se convierte en próximo por estar sin conexión', async () => {
  await LocalStorageManager.guardarCache('jolpica_v1_calendar_2026', [calendarRace({ date: '2026-11-01', time: '15:00:00Z' })]);
  await LocalStorageManager.guardarCache('jolpica_v1_seasons', ['2026']);
  jest.setSystemTime(new Date('2026-11-03T12:00:00Z'));
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  const next = await F1DataService.getNextRace();
  expect(next).toMatchObject({ disponible: false, estadoConsulta: 'sin_proxima_carrera', sesiones: [] });
  expect(next.warning).toContain('última copia guardada');
});

test('sin copia de Jolpica propaga el error, aunque exista una antigua caché simulada', async () => {
  await LocalStorageManager.guardarCache('next_race_meeting', { nombreOficial: 'Singapur simulado', sesiones: [{ tipo: 'Practice 2' }] });
  await LocalStorageManager.guardarCache('calendar_2026', [{ name: 'Singapur simulado' }]);
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  await expect(F1DataService.getNextRace()).rejects.toThrow('Sin conexión');
  await expect(F1DataService.getCalendar('2026')).rejects.toThrow('Sin conexión');
  expect(F1DataService.isOfflineMode).toBe(true);
});

describe('notificaciones del estado de conexión', () => {
  test('notifica a todos los suscriptores solamente cuando cambia el estado', () => {
    const first = jest.fn();
    const second = jest.fn();
    F1DataService.subscribeConnectionChange(first);
    F1DataService.subscribeConnectionChange(second);

    F1DataService.setOfflineMode(false);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    F1DataService.setOfflineMode(true);
    F1DataService.setOfflineMode(true);
    F1DataService.setOfflineMode(false);
    expect(first.mock.calls).toEqual([[true], [false]]);
    expect(second.mock.calls).toEqual([[true], [false]]);
    expect(F1DataService.isOfflineMode).toBe(false);
  });

  test('cancelar una suscripción no elimina las demás y puede repetirse', () => {
    const removed = jest.fn();
    const retained = jest.fn();
    const unsubscribe = F1DataService.subscribeConnectionChange(removed);
    F1DataService.subscribeConnectionChange(retained);
    unsubscribe();
    unsubscribe();
    F1DataService.setOfflineMode(true);
    expect(removed).not.toHaveBeenCalled();
    expect(retained).toHaveBeenCalledWith(true);
    expect(retained).toHaveBeenCalledTimes(1);
  });
});

describe('clasificaciones usadas por ClasificacionScreen', () => {
  beforeEach(() => {
    jest.spyOn(F1DataService, 'getChampionshipStandings').mockResolvedValue({
      drivers: { data: [{ idPiloto: 22, puntos: 18 }], error: null },
      teams: { data: [{ idEscuderia: 'constructor-test', puntos: 30 }], error: null },
    });
  });

  test('adapta las llamadas legadas a la clasificación actual de Jolpica', async () => {
    const drivers = await F1DataService.getDriverStandings();
    const teams = await F1DataService.getTeamStandings();
    expect(F1DataService.getChampionshipStandings).toHaveBeenCalledWith(2026);
    expect(drivers).toEqual([{ idPiloto: 22, puntos: 18 }]);
    expect(teams).toEqual([{ idEscuderia: 'constructor-test', puntos: 30 }]);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('no encuentra un piloto inexistente ni devuelve el primer resultado como sustituto', async () => {
    await expect(F1DataService.getDriverById('no-existe')).resolves.toBeNull();
  });
});

describe('getLiveTiming (API heredada; LiveScreen ya usa LatestSessionService)', () => {
  beforeEach(() => {
    jest.spyOn(OpenF1Client, 'getSessionResults');
    jest.spyOn(OpenF1Client, 'getDrivers');
  });

  afterEach(() => {
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('usa latest, asocia datos de piloto del mismo OpenF1 y no inventa neumáticos', async () => {
    OpenF1Client.getSessionResults.mockResolvedValue([
      { driver_number: 22, position: 1, gap_to_leader: null, duration: '1:31.2' },
    ]);
    OpenF1Client.getDrivers.mockResolvedValue([
      { driver_number: 22, name_acronym: 'TST', full_name: 'Test Driver', team_name: 'Test Team', team_colour: '123456' },
    ]);
    F1DataService.isOfflineMode = true;
    const result = await F1DataService.getLiveTiming();
    expect(OpenF1Client.getSessionResults).toHaveBeenCalledWith('latest');
    expect(OpenF1Client.getDrivers).toHaveBeenCalledWith({ session_key: 'latest' });
    expect(result).toEqual([{
      position: 1, driverNumber: 22, driverCode: 'TST', driverName: 'Test Driver',
      team: 'Test Team', color: '#123456', gap: '—', time: '1:31.2',
    }]);
    expect(F1DataService.isOfflineMode).toBe(false);
  });

  test('una sesión sin resultados devuelve una colección vacía, no una torre de muestra', async () => {
    OpenF1Client.getSessionResults.mockResolvedValue([]);
    expect(await F1DataService.getLiveTiming()).toEqual([]);
    expect(OpenF1Client.getDrivers).not.toHaveBeenCalled();
  });

  test('un error de red activa offline y devuelve una colección vacía', async () => {
    OpenF1Client.getSessionResults.mockRejectedValue(new Error('Consulta de sesión fallida'));
    const listener = jest.fn();
    F1DataService.subscribeConnectionChange(listener);
    expect(await F1DataService.getLiveTiming()).toEqual([]);
    expect(F1DataService.isOfflineMode).toBe(true);
    expect(listener.mock.calls).toEqual([[true]]);
  });
});

describe('ramas adicionales del calendario vigente', () => {
  test('omite una temporada futura publicada sin carreras y busca en la siguiente', async () => {
    global.fetch.mockImplementation(async url => {
      if (url.endsWith('/2026.json') || url.endsWith('/2027.json')) return okResponse(raceResponse([]));
      if (url.includes('/seasons.json')) return okResponse({ MRData: { total: '4', SeasonTable: { Seasons: [
        { season: '2029' }, { season: '2027' }, { season: '2028' }, { season: '2026' },
      ] } } });
      if (url.endsWith('/2028.json')) return okResponse(raceResponse([calendarRace({ season: '2028', date: '2028-03-05' })]));
      throw new Error(`Consulta inesperada: ${url}`);
    });
    const next = await F1DataService.getNextRace();
    expect(next).toMatchObject({ season: '2028', round: '1', disponible: true });
    expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://api.jolpi.ca/ergast/f1/2026.json',
      'https://api.jolpi.ca/ergast/f1/seasons.json?limit=100',
      'https://api.jolpi.ca/ergast/f1/2027.json',
      'https://api.jolpi.ca/ergast/f1/2028.json',
    ]);
  });

  test('conserva la advertencia incluso en un calendario vacío y la limpia tras recuperarse', async () => {
    await LocalStorageManager.guardarCache('jolpica_v1_calendar_2026', []);
    jest.setSystemTime(new Date('2026-11-01T14:00:00Z'));
    global.fetch.mockRejectedValueOnce(new Error('Sin conexión')).mockResolvedValueOnce(okResponse(raceResponse([calendarRace()])));
    const listener = jest.fn();
    F1DataService.subscribeConnectionChange(listener);

    expect(await F1DataService.getCalendar()).toEqual([]);
    expect(F1DataService.calendarWarning).toContain('última copia guardada');
    expect(F1DataService.isOfflineMode).toBe(true);
    expect(await F1DataService.getCalendar()).toHaveLength(1);
    expect(F1DataService.calendarWarning).toBeNull();
    expect(F1DataService.isOfflineMode).toBe(false);
    expect(listener.mock.calls).toEqual([[true], [false]]);
  });

  test('una temporada inválida limpia advertencias anteriores y propaga la validación sin HTTP', async () => {
    F1DataService.calendarWarning = 'Advertencia anterior';
    await expect(F1DataService.getCalendar('no-es-un-año')).rejects.toThrow('Temporada no válida.');
    expect(F1DataService.calendarWarning).toBeNull();
    expect(F1DataService.isOfflineMode).toBe(true);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
