import AsyncStorage from '@react-native-async-storage/async-storage';
import OpenF1Client from '../../src/core/services/OpenF1Client';
import { getTrackOutline } from '../../src/core/services/OpenF1TrackService';
import { getDriverHeadshots, buildHeadshotMaps } from '../../src/core/services/DriverHeadshotService';
import {
  getLatestSessionSnapshot, getFastestLapTelemetry, getSessionTrackOutline, formatGap, pickFastestLap,
  describeTrackStatus, formatLapTime, downsampleSpeeds, raceControlChip, PROVISIONAL_TTL_MS,
} from '../../src/core/services/LatestSessionService';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../src/core/services/OpenF1Client', () => ({
  __esModule: true,
  SESSION_TIMEOUT_MS: 30000,
  default: {
    getSessionByKey: jest.fn(),
    getMeetingByKey: jest.fn(),
    getDrivers: jest.fn(),
    getSessionResults: jest.fn(),
    getRaceControl: jest.fn(),
    getTeamRadio: jest.fn(),
    getWeather: jest.fn(),
    getLaps: jest.fn(),
    getCarData: jest.fn(),
  },
}));
jest.mock('../../src/core/services/OpenF1TrackService', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/core/services/OpenF1TrackService'),
  getTrackOutline: jest.fn(),
}));
jest.mock('../../src/core/services/DriverHeadshotService', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/core/services/DriverHeadshotService'),
  getDriverHeadshots: jest.fn(),
}));

const SLOW = { timeoutMs: 30000 };
const MINUTE = 60 * 1000;
// Session times as OpenF1 publishes them; the race ended days before AFTER_RACE (settled data).
const RACE_START = '2026-12-06T13:00:00+00:00';
const RACE_END = '2026-12-06T15:00:00+00:00';
const AFTER_RACE = Date.parse('2026-12-10T12:00:00Z');
const DURING_RACE = Date.parse('2026-12-06T14:00:00Z');

// ---- Synthetic OpenF1 rows (shapes as published by OpenF1; values are test data) ----------------

const sessionRow = (overrides = {}) => ({
  session_key: 9001, meeting_key: 1302, session_name: 'Race', session_type: 'Race',
  date_start: RACE_START, date_end: RACE_END, location: 'Ciudad Prueba', country_name: 'United Arab Emirates',
  circuit_short_name: 'Circuito Prueba Circuit', year: 2026, ...overrides,
});
const MEETING = { meeting_key: 1302, meeting_name: 'GP de prueba', circuit_short_name: 'Circuito Prueba Circuit', location: 'Ciudad Prueba', country_name: 'United Arab Emirates', year: 2026 };
const photo = code => `https://media.example.test/${code}.png`;
const driverRow = (number, code, first, last, team, colour) => ({
  driver_number: number, name_acronym: code, first_name: first, last_name: last, team_name: team, team_colour: colour, headshot_url: photo(code),
});
const DRIVERS = [
  driverRow(1, 'UNO', 'Ana', 'Uno', 'Equipo A', 'f47600'),
  driverRow(2, 'DOS', 'Bruno', 'Dos', 'Equipo B', '4781D7'),
  driverRow(3, 'TRE', 'Carla', 'Tres', 'Equipo C', '27F4D2'),
  driverRow(4, 'CUA', 'Diego', 'Cuatro', 'Equipo D', '909090'),
];
const result = overrides => ({ dnf: false, dns: false, dsq: false, points: 0, ...overrides });
const RACE_RESULTS = [
  // Unclassified row first: rows without a position are listed last.
  result({ position: null, driver_number: 4, number_of_laps: 36, dnf: true, duration: null, gap_to_leader: null }),
  result({ position: 1, driver_number: 1, number_of_laps: 58, points: 25, duration: 5000.1, gap_to_leader: 0 }),
  result({ position: 2, driver_number: 2, number_of_laps: 58, points: 18, duration: 5001.772, gap_to_leader: 1.672 }),
  result({ position: 3, driver_number: 3, number_of_laps: 57, points: 15, duration: null, gap_to_leader: '+1 LAP' }),
];
const rc = (date, lap, category, flag, scope, message, driver = null) => ({
  date, lap_number: lap, category, flag, scope, sector: null, driver_number: driver, message,
});
const RACE_CONTROL = [
  rc('2026-12-06T13:03:00+00:00', 1, 'Flag', 'GREEN', 'Track', 'GREEN LIGHT - PIT EXIT OPEN'),
  rc('2026-12-06T13:40:00+00:00', 20, 'SafetyCar', null, 'Track', 'SAFETY CAR DEPLOYED'),
  rc('2026-12-06T14:36:00+00:00', 58, 'Flag', 'CHEQUERED', 'Track', 'CHEQUERED FLAG'),
  rc('2026-12-06T14:38:27+00:00', 58, 'Flag', 'BLACK AND WHITE', 'Driver', 'BLACK AND WHITE FLAG FOR CAR 2 (DOS) - TRACK LIMITS', 2),
];
const radioUrl = name => `https://livetiming.formula1.com/static/2026/prueba/TeamRadio/${name}.mp3`;
const TEAM_RADIO = [
  { date: '2026-12-06T13:10:00.123000+00:00', driver_number: 2, recording_url: radioUrl('DOS_2') },
  { date: '2026-12-06T14:36:23.172000+00:00', driver_number: 1, recording_url: radioUrl('UNO_1') },
  // Not https: dropped.
  { date: '2026-12-06T14:00:00+00:00', driver_number: 3, recording_url: 'http://insecure.example.test/TRE.mp3' },
];
const WEATHER = [
  { date: '2026-12-06T13:00:08+00:00', air_temperature: 27, track_temperature: 33, humidity: 60, wind_speed: 2.1, rainfall: 0 },
  { date: '2026-12-06T14:38:08.763000+00:00', air_temperature: 25.4, track_temperature: 28.8, humidity: 71.2, wind_speed: 1.3, rainfall: 0 },
];

// ---- Client stub that records order and overlap of requests ----------------------------------

const ENDPOINTS = {
  getSessionByKey: 'sessions',
  getMeetingByKey: 'meetings',
  getDrivers: 'drivers',
  getSessionResults: 'session_result',
  getRaceControl: 'race_control',
  getTeamRadio: 'team_radio',
  getWeather: 'weather',
  getLaps: 'laps',
  getCarData: 'car_data',
};
const httpError = status => Object.assign(new Error(`OpenF1 Error HTTP ${status}`), { status });
const networkError = () => new TypeError('Network request failed');
let calls;

/** Each endpoint answers its value (a function receives the call arguments; an Error is thrown). */
function stubClient(answers) {
  calls = { order: [], overlaps: 0, inFlight: 0 };
  Object.entries(ENDPOINTS).forEach(([method, name]) => {
    OpenF1Client[method].mockReset();
    OpenF1Client[method].mockImplementation(async (...args) => {
      calls.order.push(name);
      if (calls.inFlight > 0) calls.overlaps += 1;
      calls.inFlight += 1;
      try {
        await Promise.resolve();
        const answer = answers[name];
        const value = typeof answer === 'function' ? answer(...args) : answer;
        if (value instanceof Error) throw value;
        if (value === undefined) throw new Error(`Unexpected request to ${name}`);
        return value;
      } finally {
        calls.inFlight -= 1;
      }
    });
  });
}

const raceAnswers = (overrides = {}) => ({
  sessions: [sessionRow()],
  meetings: [MEETING],
  drivers: DRIVERS,
  session_result: RACE_RESULTS,
  race_control: RACE_CONTROL,
  team_radio: TEAM_RADIO,
  weather: WEATHER,
  ...overrides,
});

let clock;
beforeEach(async () => {
  clock = AFTER_RACE;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await AsyncStorage.clear();
  getTrackOutline.mockReset();
  getDriverHeadshots.mockReset();
  getDriverHeadshots.mockResolvedValue(buildHeadshotMaps([]));
});
afterEach(() => { jest.restoreAllMocks(); });

describe('getLatestSessionSnapshot', () => {
  test('maps a race into the snapshot shape with seven requests made one after another', async () => {
    stubClient(raceAnswers());

    const snapshot = await getLatestSessionSnapshot();

    expect(calls.order).toEqual(['sessions', 'meetings', 'drivers', 'session_result', 'race_control', 'team_radio', 'weather']);
    expect(calls.overlaps).toBe(0);
    expect(OpenF1Client.getSessionByKey).toHaveBeenCalledWith('latest', SLOW);
    expect(OpenF1Client.getMeetingByKey).toHaveBeenCalledWith(1302, SLOW);
    expect(OpenF1Client.getDrivers).toHaveBeenCalledWith({ session_key: 9001 }, SLOW);
    expect(OpenF1Client.getSessionResults).toHaveBeenCalledWith(9001, SLOW);
    expect(OpenF1Client.getRaceControl).toHaveBeenCalledWith({ session_key: 9001 }, SLOW);
    expect(OpenF1Client.getTeamRadio).toHaveBeenCalledWith({ session_key: 9001 }, SLOW);
    expect(OpenF1Client.getWeather).toHaveBeenCalledWith({ session_key: 9001 }, SLOW);

    expect(snapshot).toMatchObject({
      disponible: true,
      origen: 'api',
      guardadoEn: new Date(AFTER_RACE).toISOString(),
      seccionesFallidas: [],
      sesion: {
        sessionKey: 9001, meetingKey: 1302, nombre: 'Carrera', tipo: 'Race', gpNombre: 'GP de prueba',
        circuito: 'Circuito Prueba Circuit', localidad: 'Ciudad Prueba', pais: 'United Arab Emirates', anio: 2026,
        inicio: '2026-12-06T13:00:00.000Z', fin: '2026-12-06T15:00:00.000Z', enCurso: false,
      },
    });
    expect(snapshot.clasificacion[0]).toEqual({
      posicion: 1, numero: 1, codigo: 'UNO', nombre: 'Ana', apellido: 'Uno', equipo: 'Equipo A', colorHex: '#F47600',
      headshotUrl: photo('UNO'), vueltas: 58, gap: 'LÍDER', dnf: false, dns: false, dsq: false, puntos: 25,
    });
    expect(snapshot.clasificacion.map(row => [row.posicion, row.codigo, row.gap, row.vueltas, row.dnf])).toEqual([
      [1, 'UNO', 'LÍDER', 58, false],
      [2, 'DOS', '+1.672 s', 58, false],
      [3, 'TRE', '+1 VUELTA', 57, false],
      [null, 'CUA', 'DNF', 36, true],
    ]);
    // Newest first.
    expect(snapshot.controlCarrera.map(message => message.mensaje)).toEqual([
      'BLACK AND WHITE FLAG FOR CAR 2 (DOS) - TRACK LIMITS', 'CHEQUERED FLAG', 'SAFETY CAR DEPLOYED', 'GREEN LIGHT - PIT EXIT OPEN',
    ]);
    expect(snapshot.controlCarrera[1]).toEqual({
      fecha: '2026-12-06T14:36:00+00:00', vuelta: 58, categoria: 'Flag', bandera: 'CHEQUERED', alcance: 'Track', sector: null, numero: null, mensaje: 'CHEQUERED FLAG',
    });
    expect(snapshot.radios).toEqual([
      { fecha: '2026-12-06T14:36:23.172000+00:00', numero: 1, codigo: 'UNO', url: radioUrl('UNO_1') },
      { fecha: '2026-12-06T13:10:00.123000+00:00', numero: 2, codigo: 'DOS', url: radioUrl('DOS_2') },
    ]);
    expect(snapshot.clima).toEqual({
      fecha: '2026-12-06T14:38:08.763000+00:00', temperaturaAire: 25.4, temperaturaPista: 28.8, humedad: 71.2, viento: 1.3, lluvia: false,
    });
  });

  test('maps qualifying, whose gaps and durations are Q1/Q2/Q3 arrays, and keeps rows without position last', async () => {
    stubClient(raceAnswers({
      sessions: [sessionRow({ session_key: 9000, session_name: 'Qualifying', session_type: 'Qualifying' })],
      drivers: DRIVERS,
      session_result: [
        result({ position: null, driver_number: 99, number_of_laps: 0, duration: [null, null, null], gap_to_leader: [null, null, null] }),
        result({ position: 17, driver_number: 4, number_of_laps: 7, duration: [84.0, null, null], gap_to_leader: [0.8, null, null] }),
        result({ position: 1, driver_number: 1, number_of_laps: 18, duration: [83.1, 82.6, 82.2], gap_to_leader: [0, 0, 0] }),
        result({ position: 12, driver_number: 3, number_of_laps: 12, duration: [83.4, 82.9, null], gap_to_leader: [0.3, 0.3, null] }),
        result({ position: 2, driver_number: 2, number_of_laps: 18, duration: [83.3, 82.7, 82.45], gap_to_leader: [0.2, 0.1, 0.25] }),
      ],
    }));

    const snapshot = await getLatestSessionSnapshot();

    expect(snapshot.sesion).toMatchObject({ sessionKey: 9000, nombre: 'Clasificación', tipo: 'Qualifying' });
    expect(snapshot.clasificacion.map(row => [row.posicion, row.numero, row.codigo, row.gap])).toEqual([
      [1, 1, 'UNO', 'LÍDER'],
      [2, 2, 'DOS', '+0.250 s'],
      [12, 3, 'TRE', 'Q2 +0.300 s'],
      [17, 4, 'CUA', 'Q1 +0.800 s'],
      // Not in /drivers: no identity is guessed.
      [null, 99, null, '—'],
    ]);
  });

  test('a failed section degrades to empty data and is reported, without making the snapshot unavailable', async () => {
    getDriverHeadshots.mockResolvedValue(buildHeadshotMaps(DRIVERS.slice(0, 1)));
    stubClient(raceAnswers({
      drivers: httpError(500),
      team_radio: networkError(),
      // HTTP 404 is OpenF1's "no rows": no weather, but nothing failed.
      weather: httpError(404),
    }));

    const snapshot = await getLatestSessionSnapshot();

    expect(snapshot.disponible).toBe(true);
    expect(snapshot.seccionesFallidas).toEqual(['pilotos', 'radios']);
    expect(snapshot.radios).toEqual([]);
    expect(snapshot.clima).toBeNull();
    expect(snapshot.controlCarrera).toHaveLength(4);
    // Without /drivers, the latest-session photo maps still identify driver 1; no names are guessed.
    expect(snapshot.clasificacion[0]).toMatchObject({ numero: 1, codigo: 'UNO', nombre: null, apellido: null, equipo: 'Equipo A', colorHex: '#F47600', headshotUrl: photo('UNO') });
    expect(snapshot.clasificacion[1]).toMatchObject({ numero: 2, codigo: null, equipo: null, gap: '+1.672 s' });

    // A partial snapshot is not kept as final: a later visit asks OpenF1 again.
    clock += PROVISIONAL_TTL_MS + MINUTE;
    stubClient(raceAnswers());
    const retried = await getLatestSessionSnapshot();
    expect(calls.order).toHaveLength(7);
    expect(retried).toMatchObject({ origen: 'api', seccionesFallidas: [] });
    expect(retried.radios).toHaveLength(2);
  });

  test.each([
    ['a network error', networkError(), 'sin-conexion'],
    ['a timeout', Object.assign(new Error('Aborted'), { name: 'AbortError' }), 'sin-conexion'],
    ['HTTP 500', httpError(500), 'error'],
    ['HTTP 404 (no session)', httpError(404), 'error'],
    ['an empty list', [], 'error'],
    ['an unexpected payload', {}, 'error'],
  ])('without a saved copy, %s on the latest-session request gives an unavailable result', async (_name, answer, motivo) => {
    stubClient({ sessions: answer });

    await expect(getLatestSessionSnapshot()).resolves.toEqual({ disponible: false, motivo });
    expect(calls.order).toEqual(['sessions']);
  });

  test('never rejects, even when the client throws synchronously', async () => {
    OpenF1Client.getSessionByKey.mockReset();
    OpenF1Client.getSessionByKey.mockImplementation(() => { throw new Error('boom'); });

    await expect(getLatestSessionSnapshot()).resolves.toEqual({ disponible: false, motivo: 'error' });
  });

  test('a settled session is reused from the device with only the cheap latest-session request', async () => {
    stubClient(raceAnswers());
    const first = await getLatestSessionSnapshot();

    clock += 3 * 24 * 60 * MINUTE;
    stubClient({ sessions: [sessionRow()] });
    const second = await getLatestSessionSnapshot({ forceRefresh: true });

    expect(calls.order).toEqual(['sessions']);
    expect(second).toMatchObject({ disponible: true, origen: 'cache', guardadoEn: first.guardadoEn });
    expect(second.clasificacion).toEqual(first.clasificacion);
    expect(second.radios).toEqual(first.radios);
  });

  test('a newer session_key replaces the saved snapshot', async () => {
    stubClient(raceAnswers());
    await getLatestSessionSnapshot();

    clock += 2 * 24 * 60 * MINUTE;
    stubClient(raceAnswers({
      sessions: [sessionRow({ session_key: 9010, session_name: 'Practice 1', session_type: 'Practice', date_start: '2026-12-11T09:30:00+00:00', date_end: '2026-12-11T10:30:00+00:00' })],
      session_result: [result({ position: 1, driver_number: 3, number_of_laps: 25, duration: 85.1, gap_to_leader: 0 })],
    }));
    const newer = await getLatestSessionSnapshot();

    expect(calls.order).toEqual(['sessions', 'meetings', 'drivers', 'session_result', 'race_control', 'team_radio', 'weather']);
    expect(OpenF1Client.getDrivers).toHaveBeenCalledWith({ session_key: 9010 }, SLOW);
    expect(newer).toMatchObject({ origen: 'api', sesion: { sessionKey: 9010, nombre: 'Práctica 1' } });
    expect(newer.clasificacion.map(row => row.codigo)).toEqual(['TRE']);
  });

  test('when OpenF1 cannot be reached, the saved snapshot is returned', async () => {
    stubClient(raceAnswers());
    const first = await getLatestSessionSnapshot();

    stubClient({ sessions: networkError() });
    const offline = await getLatestSessionSnapshot();

    expect(offline).toMatchObject({ disponible: true, origen: 'cache', guardadoEn: first.guardadoEn });
    expect(offline.sesion.sessionKey).toBe(9001);
  });

  test('a session in progress is flagged, reused only briefly and refreshed on demand', async () => {
    clock = DURING_RACE;
    stubClient(raceAnswers());
    const live = await getLatestSessionSnapshot();
    expect(live.sesion.enCurso).toBe(true);

    clock += MINUTE;
    stubClient({ sessions: [sessionRow()] });
    expect(await getLatestSessionSnapshot()).toMatchObject({ origen: 'cache', sesion: { enCurso: true } });
    expect(calls.order).toEqual(['sessions']);

    stubClient(raceAnswers());
    expect(await getLatestSessionSnapshot({ forceRefresh: true })).toMatchObject({ origen: 'api' });
    expect(calls.order).toHaveLength(7);

    clock += PROVISIONAL_TTL_MS + MINUTE;
    stubClient(raceAnswers());
    expect(await getLatestSessionSnapshot()).toMatchObject({ origen: 'api' });
    expect(calls.order).toHaveLength(7);
  });
});

describe('formatting and status helpers', () => {
  test.each([
    [{ position: 1, gap_to_leader: 0 }, 'LÍDER'],
    [{ position: 2, gap_to_leader: 1.672 }, '+1.672 s'],
    [{ position: 9, gap_to_leader: 74.4 }, '+74.400 s'],
    [{ position: 14, gap_to_leader: '+1 LAP' }, '+1 VUELTA'],
    [{ position: 19, gap_to_leader: '+2 LAPS' }, '+2 VUELTAS'],
    [{ position: 5, gap_to_leader: '3.5' }, '+3.500 s'],
    [{ position: null, gap_to_leader: null, dnf: true }, 'DNF'],
    [{ position: null, gap_to_leader: null, dns: true }, 'DNS'],
    [{ position: 4, gap_to_leader: 2, dsq: true }, 'DSQ'],
    [{ position: 1, gap_to_leader: [0, 0, 0] }, 'LÍDER'],
    [{ position: 8, gap_to_leader: [0.2, 0.15, 0.61] }, '+0.610 s'],
    [{ position: 13, gap_to_leader: [0.4, 0.52, null] }, 'Q2 +0.520 s'],
    [{ position: 20, gap_to_leader: [null, null, null] }, '—'],
    [{ position: 7, gap_to_leader: null }, '—'],
  ])('formatGap(%j) is %s', (row, expected) => {
    expect(formatGap(row)).toBe(expected);
  });

  test('formatLapTime and downsampleSpeeds', () => {
    expect(formatLapTime(86.725)).toBe('1:26.725');
    expect(formatLapTime(65.05)).toBe('1:05.050');
    expect(formatLapTime(58.1)).toBe('58.100');
    expect(formatLapTime(null)).toBeNull();
    const samples = Array.from({ length: 300 }, (_, index) => ({ speed: index }));
    const trace = downsampleSpeeds(samples, 60);
    expect(trace).toHaveLength(60);
    expect(trace[0]).toBe(2); // mean of 0..4
    expect(trace[59]).toBe(297); // mean of 295..299
    expect(downsampleSpeeds(samples.slice(0, 10), 60)).toHaveLength(10);
  });

  test('describeTrackStatus: finished session, Safety Car in progress, scheduled session', () => {
    const sesion = { inicio: '2026-12-06T13:00:00.000Z', fin: '2026-12-06T15:00:00.000Z' };
    const finished = { sesion, controlCarrera: [...RACE_CONTROL].reverse().map(row => ({
      fecha: row.date, vuelta: row.lap_number, categoria: row.category, bandera: row.flag, alcance: row.scope, mensaje: row.message,
    })) };
    expect(describeTrackStatus(finished, AFTER_RACE)).toEqual({ titulo: 'SESIÓN FINALIZADA • BANDERA A CUADROS • V58', tono: 'finalizada' });

    const underSafetyCar = { sesion, controlCarrera: finished.controlCarrera.slice(2) };
    expect(describeTrackStatus(underSafetyCar, DURING_RACE)).toEqual({ titulo: 'SAFETY CAR DESPLEGADO • V20', tono: 'amarillo' });
    expect(describeTrackStatus({ sesion, controlCarrera: [] }, DURING_RACE)).toEqual({ titulo: 'SIN MENSAJES DE DIRECCIÓN DE CARRERA', tono: 'neutro' });
    expect(describeTrackStatus({ sesion, controlCarrera: [] }, Date.parse('2026-12-06T12:00:00Z'))).toEqual({ titulo: 'SESIÓN PROGRAMADA', tono: 'neutro' });
    expect(describeTrackStatus({ sesion, controlCarrera: [] }, AFTER_RACE)).toEqual({ titulo: 'SESIÓN FINALIZADA', tono: 'finalizada' });
  });

  test('raceControlChip labels flags and categories', () => {
    expect(raceControlChip({ categoria: 'Flag', bandera: 'DOUBLE YELLOW' })).toEqual({ etiqueta: 'DOBLE AMARILLA', tono: 'amarillo' });
    expect(raceControlChip({ categoria: 'Flag', bandera: 'BLUE' })).toEqual({ etiqueta: 'AZUL', tono: 'azul' });
    expect(raceControlChip({ categoria: 'SafetyCar', mensaje: 'VIRTUAL SAFETY CAR DEPLOYED' })).toEqual({ etiqueta: 'VSC', tono: 'amarillo' });
    expect(raceControlChip({ categoria: 'Other', mensaje: 'FIA STEWARDS: ...' })).toEqual({ etiqueta: 'AVISO', tono: 'neutro' });
  });
});

describe('getFastestLapTelemetry', () => {
  const lap = (number, duration, overrides = {}) => ({
    lap_number: number, lap_duration: duration, is_pit_out_lap: false,
    date_start: `2026-12-06T13:${String(10 + number).padStart(2, '0')}:00.000000+00:00`, ...overrides,
  });
  const LAPS = [
    lap(1, 80.0, { is_pit_out_lap: true }), // fastest number, but a pit-out lap
    lap(2, null),
    lap(3, 85.2),
    lap(4, 84.9),
    lap(5, '83.0'), // not numeric
    lap(6, 86.1, { date_start: null }),
  ];
  // 12 samples of lap 4 (starts 13:14:00), deliberately out of order.
  const CAR_DATA = [
    [0.27, 250, 100, 0, 6], [0.54, 262, 100, 0, 6], [0.81, 275, 100, 0, 7], [1.08, 290, 100, 0, 7],
    [1.35, 301, 99, 0, 8], [1.62, 310, 100, 0, 8], [1.89, 280, 0, 100, 7], [2.16, 200, 0, 100, 5],
    [2.43, 140, 20, 0, 3], [2.7, 160, 60, 0, 4], [2.97, 190, 98, 0, 5], [3.24, 220, 97, 0, 6],
  ].map(([t, speed, throttle, brake, gear]) => ({
    date: new Date(Date.parse('2026-12-06T13:14:00Z') + t * 1000).toISOString(), speed, throttle, brake, n_gear: gear, rpm: 11000, drs: 0,
  })).reverse();

  test('picks the fastest valid lap and summarizes car_data of that lap only', async () => {
    stubClient({ laps: LAPS, car_data: CAR_DATA });

    const telemetry = await getFastestLapTelemetry({ sessionKey: 9001, driverNumber: 1 });

    expect(calls.order).toEqual(['laps', 'car_data']);
    expect(OpenF1Client.getLaps).toHaveBeenCalledWith({ session_key: 9001, driver_number: 1 }, SLOW);
    expect(OpenF1Client.getCarData).toHaveBeenCalledWith({
      session_key: 9001, driver_number: 1, 'date>=': '2026-12-06T13:14:00.000Z', 'date<': '2026-12-06T13:15:24.900Z',
    }, SLOW);
    expect(telemetry).toMatchObject({
      disponible: true, origen: 'api', sessionKey: 9001, numero: 1, vuelta: 4, duracion: 84.9, tiempo: '1:24.900',
      // 7 of 12 samples at >= 98 % throttle; 2 of 12 braking.
      velocidadMax: 310, velocidadMedia: 240, aceleradorPleno: 58, frenada: 17,
    });
    expect(telemetry.muestras).toHaveLength(12);
    expect(telemetry.muestras[0]).toEqual({ t: 0.27, speed: 250, throttle: 100, brake: 0, gear: 6 });
    expect(telemetry.distribucionMarchas.find(gear => gear.marcha === 7)).toEqual({ marcha: 7, porcentaje: 25 });
    expect(telemetry.distribucionMarchas).toHaveLength(8);
  });

  test('is saved per session and driver', async () => {
    stubClient({ laps: LAPS, car_data: CAR_DATA });
    const first = await getFastestLapTelemetry({ sessionKey: 9001, driverNumber: 1 });

    stubClient({ laps: LAPS, car_data: CAR_DATA });
    expect(await getFastestLapTelemetry({ sessionKey: 9001, driverNumber: 1 })).toEqual({ ...first, origen: 'cache' });
    expect(calls.order).toEqual([]);

    await getFastestLapTelemetry({ sessionKey: 9001, driverNumber: 2 });
    expect(calls.order).toEqual(['laps', 'car_data']);

    // Both drivers stay saved for that session.
    stubClient({});
    expect((await getFastestLapTelemetry({ sessionKey: 9001, driverNumber: 1 })).origen).toBe('cache');
    expect((await getFastestLapTelemetry({ sessionKey: 9001, driverNumber: 2 })).origen).toBe('cache');
    expect(calls.order).toEqual([]);
  });

  test.each([
    ['no valid lap', { laps: [lap(1, 80, { is_pit_out_lap: true }), lap(2, null)] }, 'sin-datos', ['laps']],
    ['no car data', { laps: LAPS, car_data: [] }, 'sin-datos', ['laps', 'car_data']],
    ['a network error on laps', { laps: networkError() }, 'sin-conexion', ['laps']],
    ['HTTP 500 on car_data', { laps: LAPS, car_data: httpError(500) }, 'error', ['laps', 'car_data']],
  ])('%s gives an unavailable result', async (_name, answers, motivo, order) => {
    stubClient(answers);
    await expect(getFastestLapTelemetry({ sessionKey: 9001, driverNumber: 3 })).resolves.toEqual({ disponible: false, motivo });
    expect(calls.order).toEqual(order);
  });

  test('pickFastestLap ignores pit-out laps and non-numeric durations', () => {
    expect(pickFastestLap(LAPS).lap_number).toBe(4);
    expect(pickFastestLap([])).toBeNull();
  });
});

describe('getSessionTrackOutline', () => {
  const POINTS = [{ x: 0, y: 0 }, { x: 10, y: 5 }, { x: 20, y: 0 }];

  test('draws the meeting outline once and then reuses it', async () => {
    getTrackOutline.mockResolvedValue({ points: POINTS });

    expect(await getSessionTrackOutline({ meetingKey: 1302 })).toEqual({ disponible: true, points: POINTS, origen: 'api' });
    expect(getTrackOutline).toHaveBeenCalledWith({ meeting_key: 1302 });
    expect(await getSessionTrackOutline({ meetingKey: 1302 })).toEqual({ disponible: true, points: POINTS, origen: 'cache' });
    expect(getTrackOutline).toHaveBeenCalledTimes(1);
  });

  test('reports the Spanish OpenF1TrackService message when the outline cannot be drawn', async () => {
    getTrackOutline.mockRejectedValue(Object.assign(new Error('OpenF1 no tiene vueltas completas registradas para este Gran Premio.'), { name: 'TrackOutlineError', code: 'NO_LAPS' }));

    expect(await getSessionTrackOutline({ meetingKey: 77 })).toEqual({ disponible: false, mensaje: 'OpenF1 no tiene vueltas completas registradas para este Gran Premio.' });
    expect(await getSessionTrackOutline({ meetingKey: null })).toEqual({ disponible: false, mensaje: null });
  });
});
