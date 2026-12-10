import F1DataService from '../../src/core/services/F1DataService';
import { getSeasonHistory, getSeasons } from '../../src/core/services/JolpicaService';
import { getDriverHeadshots, buildHeadshotMaps } from '../../src/core/services/DriverHeadshotService';
import {
  getOffseasonSummary, resolveOffseasonYear, isSeasonFinished,
} from '../../src/core/services/HomeOffseasonService';
import { unavailableNextRace } from '../../src/core/services/JolpicaCalendarAdapter';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../src/core/services/F1DataService', () => ({
  __esModule: true, default: { getCalendarSnapshot: jest.fn(), getChampionshipStandings: jest.fn() },
}));
jest.mock('../../src/core/services/JolpicaService', () => ({ getSeasonHistory: jest.fn(), getSeasons: jest.fn() }));
jest.mock('../../src/core/services/DriverHeadshotService', () => ({
  ...jest.requireActual('../../src/core/services/DriverHeadshotService'),
  getDriverHeadshots: jest.fn(),
}));

const NOW = Date.parse('2026-12-10T12:00:00Z');

// Synthetic data: names, teams and results are test values, not real results.
const race = (round, date, overrides = {}) => ({
  round: String(round), date, fechaCarreraUTC: `${date}T13:00:00Z`,
  nombreOficial: `GP de prueba ${round}`, pais: `País ${round}`,
  circuito: { nombreCircuito: `Circuito ${round}`, ciudad: `Ciudad ${round}` },
  ...overrides,
});
const CALENDAR_2026 = [
  race(1, '2026-03-08'),
  race(2, '2026-11-22'),
  race(3, '2026-12-06', { nombreOficial: 'GP final', pais: 'UAE', circuito: { nombreCircuito: 'Yas Marina Circuit', ciudad: 'Abu Dhabi' } }),
];
const CALENDAR_2027 = [race(2, '2027-03-21'), race(1, '2027-03-07', { nombreOficial: 'GP inaugural' })];

const piloto = (posicion, apellido, codigo, overrides = {}) => ({
  posicionCampeonato: posicion, nombre: 'Piloto', apellido, codigo, numero: posicion * 10,
  nombreEscuderia: `Equipo ${posicion}`, puntos: 400 - posicion * 50, victorias: 4 - posicion, pais: 'Dutch',
  round: '3', ...overrides,
});
const standings = (round, drivers = [piloto(2, 'Dos', 'DOS'), piloto(1, 'Uno', 'UNO'), piloto(3, 'Tres', 'TRE'), piloto(4, 'Cuatro', 'CUA')]) => ({
  source: 'jolpica', season: '2026',
  drivers: { data: drivers, origin: 'api', warning: null, error: null, round, storedAt: 1765000000000 },
  teams: { data: [], origin: 'api', warning: null, error: null, round },
});
const HISTORY_2026 = {
  data: [
    { round: 1, gp: 'GP de prueba 1', circuit: 'Circuito 1', winner: 'P. UNO', qualifyingFirst: 'P. DOS' },
    { round: 2, gp: 'GP de prueba 2', circuit: 'Circuito 2', winner: 'P. DOS', qualifyingFirst: null },
    { round: 3, gp: 'GP final', circuit: 'Yas Marina Circuit', winner: 'P. TRES', qualifyingFirst: 'P. UNO' },
  ],
  warning: null,
};
const HEADSHOTS = buildHeadshotMaps([
  { driver_number: 1, name_acronym: 'UNO', first_name: 'Piloto', last_name: 'Uno', team_colour: '112233', headshot_url: 'https://media.formula1.com/uno.png' },
  { driver_number: 2, name_acronym: 'DOS', first_name: 'Piloto', last_name: 'Dos', team_colour: '445566', headshot_url: 'https://media.formula1.com/dos.png' },
]);

function mockSources({ calendars = { 2026: CALENDAR_2026, 2027: CALENDAR_2027 }, seasons = ['2027', '2026', '2025'] } = {}) {
  F1DataService.getCalendarSnapshot.mockImplementation(async year => ({ data: calendars[year] ?? [], origin: 'api', warning: null }));
  F1DataService.getChampionshipStandings.mockResolvedValue(standings('3'));
  getSeasonHistory.mockResolvedValue(HISTORY_2026);
  getSeasons.mockResolvedValue({ data: seasons, warning: null });
  getDriverHeadshots.mockResolvedValue(HEADSHOTS);
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers();
  jest.setSystemTime(new Date(NOW));
});

afterEach(() => jest.useRealTimers());

test('summarizes a finished season: final standings with photos, last race and next season', async () => {
  mockSources();

  const summary = await getOffseasonSummary({ year: 2026 });

  expect(summary.temporada).toBe(2026);
  expect(summary.temporadaSolicitada).toBe(2026);
  expect(F1DataService.getChampionshipStandings).toHaveBeenCalledWith(2026);
  expect(getSeasonHistory).toHaveBeenCalledWith(2026);
  expect(summary.standings).toMatchObject({ disponible: true, temporada: 2026, ronda: 3, totalRondas: 3, temporadaTerminada: true });
  expect(summary.standings.top3).toEqual([
    {
      posicion: 1, nombre: 'Piloto', apellido: 'Uno', codigo: 'UNO', numero: 10, equipo: 'Equipo 1',
      colorHex: '#112233', puntos: 350, victorias: 3, nacionalidad: 'Dutch', headshotUrl: 'https://media.formula1.com/uno.png',
    },
    expect.objectContaining({ posicion: 2, codigo: 'DOS', headshotUrl: 'https://media.formula1.com/dos.png', colorHex: '#445566' }),
    // No OpenF1 photo for this driver: null, never a placeholder.
    expect.objectContaining({ posicion: 3, codigo: 'TRE', headshotUrl: null, colorHex: null }),
  ]);
  expect(summary.ultimaCarrera).toEqual({
    disponible: true, temporada: 2026, ronda: 3, nombre: 'GP final', circuito: 'Yas Marina Circuit',
    localidad: 'Abu Dhabi', pais: 'UAE', fecha: '2026-12-06', fechaCarreraUTC: '2026-12-06T13:00:00Z',
    ganador: 'P. TRES', pole: 'P. UNO',
  });
  expect(summary.proximaTemporada).toEqual({
    disponible: true, temporada: 2027, ronda: 1, totalRondas: 2, nombre: 'GP inaugural', circuito: 'Circuito 1',
    localidad: 'Ciudad 1', pais: 'País 1', fecha: '2027-03-07', fechaCarreraUTC: '2027-03-07T13:00:00Z',
  });
});

test('hero photos match names Jolpica and OpenF1 write differently, never another person', async () => {
  mockSources();
  // Jolpica spelling (synthetic standings) against OpenF1 spelling of the same drivers.
  F1DataService.getChampionshipStandings.mockResolvedValue(standings('3', [
    piloto(1, 'Antonelli', 'ANT', { nombre: 'Andrea Kimi', numero: 12 }),
    piloto(2, 'Hülkenberg', 'HUL', { nombre: 'Nico', numero: 27 }),
    piloto(3, 'Verstappen', 'VER', { nombre: 'Jos', numero: 3 }),
  ]));
  getDriverHeadshots.mockResolvedValue(buildHeadshotMaps([
    { driver_number: 12, name_acronym: 'ANT', first_name: 'Kimi', last_name: 'Antonelli', team_colour: '00D7B6', headshot_url: 'https://media.example.test/ant.png' },
    { driver_number: 27, name_acronym: 'HUL', first_name: 'Nico', last_name: 'Hulkenberg', team_colour: 'F50537', headshot_url: 'https://media.example.test/hul.png' },
    { driver_number: 3, name_acronym: 'VER', first_name: 'Max', last_name: 'Verstappen', team_colour: '4781D7', headshot_url: 'https://media.example.test/ver.png' },
  ]));

  const summary = await getOffseasonSummary({ year: 2026 });

  expect(summary.standings.top3.map(driver => [driver.codigo, driver.headshotUrl, driver.colorHex])).toEqual([
    ['ANT', 'https://media.example.test/ant.png', '#00D7B6'],
    ['HUL', 'https://media.example.test/hul.png', '#F50537'],
    ['VER', null, null],
  ]);
});

test('a failing part does not break the others', async () => {
  mockSources();
  F1DataService.getChampionshipStandings.mockRejectedValue(new Error('Jolpica HTTP 500'));
  getSeasons.mockRejectedValue(new TypeError('Network request failed'));

  const summary = await getOffseasonSummary({ year: 2026 });

  expect(summary.standings).toEqual({ disponible: false });
  expect(summary.proximaTemporada).toEqual({ disponible: false, temporada: 2027 });
  expect(summary.ultimaCarrera).toMatchObject({ disponible: true, ronda: 3, ganador: 'P. TRES' });
});

test('without calendar or history the standings stay available but are not called final', async () => {
  mockSources();
  F1DataService.getCalendarSnapshot.mockRejectedValue(new Error('CALENDAR_UNAVAILABLE'));
  getSeasonHistory.mockRejectedValue(new Error('Jolpica HTTP 503'));
  getDriverHeadshots.mockRejectedValue(new Error('unexpected'));

  const summary = await getOffseasonSummary({ year: 2026 });

  expect(summary.standings).toMatchObject({ disponible: true, ronda: 3, totalRondas: null, temporadaTerminada: false });
  expect(summary.standings.top3.map(driver => driver.headshotUrl)).toEqual([null, null, null]);
  expect(summary.ultimaCarrera).toEqual({ disponible: false });
  expect(summary.proximaTemporada).toEqual({ disponible: false, temporada: 2027 });
});

test('empty standings, races without winners and an unpublished next season are unavailable', async () => {
  mockSources({ seasons: ['2026', '2025'] });
  F1DataService.getChampionshipStandings.mockResolvedValue(standings(null, []));
  getSeasonHistory.mockResolvedValue({ data: HISTORY_2026.data.map(item => ({ ...item, winner: null })), warning: 'partial' });

  const summary = await getOffseasonSummary({ year: 2026 });

  expect(summary.standings).toEqual({ disponible: false });
  expect(summary.ultimaCarrera).toEqual({ disponible: false });
  expect(summary.proximaTemporada).toEqual({ disponible: false, temporada: 2027 });
});

test('the standings are not final while the last round is missing from them', async () => {
  mockSources();
  F1DataService.getChampionshipStandings.mockResolvedValue(standings('2'));
  const summary = await getOffseasonSummary({ year: 2026 });
  expect(summary.standings).toMatchObject({ disponible: true, ronda: 2, temporadaTerminada: false });
});

test('a season without published rounds falls back to the previous season', async () => {
  mockSources({ calendars: { 2026: CALENDAR_2026, 2027: [] }, seasons: ['2027', '2026'] });
  jest.setSystemTime(new Date('2027-01-15T12:00:00Z'));

  const summary = await getOffseasonSummary({ year: 2027 });

  expect(summary.temporadaSolicitada).toBe(2027);
  expect(summary.temporada).toBe(2026);
  expect(F1DataService.getChampionshipStandings).toHaveBeenCalledWith(2026);
  expect(summary.standings).toMatchObject({ disponible: true, temporadaTerminada: true });
  // OpenF1 colours belong to the latest session, so they are not applied to a past season.
  expect(summary.standings.top3[0]).toMatchObject({ headshotUrl: 'https://media.formula1.com/uno.png', colorHex: null });
  expect(summary.proximaTemporada).toEqual({ disponible: false, temporada: 2027 });
});

describe('isSeasonFinished', () => {
  test('requires every round in the past and standings after the last round', () => {
    expect(isSeasonFinished(CALENDAR_2026, '3', NOW)).toBe(true);
    expect(isSeasonFinished(CALENDAR_2026, 3, NOW)).toBe(true);
    expect(isSeasonFinished(CALENDAR_2026, '2', NOW)).toBe(false);
    expect(isSeasonFinished(CALENDAR_2026, null, NOW)).toBe(false);
    expect(isSeasonFinished(CALENDAR_2026, '3', Date.parse('2026-12-06T12:59:59Z'))).toBe(false);
    expect(isSeasonFinished([], '3', NOW)).toBe(false);
    expect(isSeasonFinished(null, '3', NOW)).toBe(false);
  });

  test('uses the race date when the time is unknown', () => {
    const noTime = [race(1, '2026-12-09', { fechaCarreraUTC: null }), race(2, '2026-12-10', { fechaCarreraUTC: null })];
    expect(isSeasonFinished(noTime, '2', NOW)).toBe(false);
    expect(isSeasonFinished(noTime, '2', Date.parse('2026-12-11T00:00:00Z'))).toBe(true);
  });
});

describe('resolveOffseasonYear', () => {
  test('uses temporadaConsultada when it is the current or a past season', () => {
    expect(resolveOffseasonYear(unavailableNextRace('sin_proxima_carrera', 2026), NOW)).toBe(2026);
  });

  test('keeps the current season when a later season was queried with an incomplete calendar', () => {
    expect(resolveOffseasonYear(unavailableNextRace('calendario_incompleto', 2027), NOW)).toBe(2026);
  });

  test('falls back to the current Santiago year for races, errors and invalid values', () => {
    expect(resolveOffseasonYear({ disponible: true, temporada: 2027 }, NOW)).toBe(2026);
    expect(resolveOffseasonYear(null, NOW)).toBe(2026);
    expect(resolveOffseasonYear({ disponible: false, temporadaConsultada: 'x' }, NOW)).toBe(2026);
    // 01:00 UTC on 1 January is still 31 December in Santiago.
    expect(resolveOffseasonYear(null, Date.parse('2027-01-01T01:00:00Z'))).toBe(2026);
  });
});
