import React from 'react';
import { Alert, Linking, ScrollView, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Audio } from 'expo-av';
import LiveScreen from '../../src/features/telemetry/screens/LiveScreen';
import {
  getLatestSessionSnapshot, getFastestLapTelemetry, getSessionTrackOutline,
} from '../../src/core/services/LatestSessionService';
import { problemasDeControles, objetivosPequenos, textosPequenos } from '../integridad-usabilidad/helpers/arbolAccesible';

// In-app radio playback: expo-av is replaced per suite (the repo mocks native modules per suite).
jest.mock('expo-av', () => ({
  __esModule: true,
  Audio: {
    setAudioModeAsync: jest.fn(() => Promise.resolve()),
    Sound: { createAsync: jest.fn() },
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
// Only the network-backed functions are replaced; formatting and status helpers stay real.
jest.mock('../../src/core/services/LatestSessionService', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/core/services/LatestSessionService'),
  getLatestSessionSnapshot: jest.fn(),
  getFastestLapTelemetry: jest.fn(),
  getSessionTrackOutline: jest.fn(),
}));

const NOW = Date.parse('2026-12-10T15:00:00Z');
const NOTICE = 'Datos de la última sesión disponible en OpenF1: Carrera · Abu Dhabi Grand Prix 2026, 6 dic. No es una transmisión en vivo.';
const FALLBACK = 'No se pudo cargar la última sesión de OpenF1.';
// The demo mode was removed; these guard against it coming back.
const DEMO_NOTICE = /^DATOS DE DEMOSTRACIÓN: tiempos, posiciones, telemetría y radio simulados/;
const DEMO_DATA = /Russell|RUSSELL|Verstappen|VERSTAPPEN|Norris|NORRIS|Marina Bay|MARINA BAY/;
// The Header avatar is a known pre-existing defect tracked by the QA suite (Accesibilidad.test.js).
const notHeaderAvatar = problem => !problem.includes('texto="DM"');

// ---- Synthetic snapshot in the LatestSessionService shape (test data, not real results) ------

const row = (posicion, numero, codigo, nombre, apellido, equipo, gap, vueltas, extra = {}) => ({
  posicion, numero, codigo, nombre, apellido, equipo, colorHex: '#3671C6', headshotUrl: `https://media.example.test/${codigo}.png`,
  vueltas, gap, dnf: false, dns: false, dsq: false, puntos: 0, ...extra,
});
const CLASSIFICATION = [
  row(1, 1, 'UNO', 'Ana', 'Uno', 'Equipo A', 'LÍDER', 58),
  row(2, 2, 'DOS', 'Bruno', 'Dos', 'Equipo B', '+1.672 s', 58),
  row(3, 3, 'TRE', 'Carla', 'Tres', 'Equipo C', '+1 VUELTA', 57),
  row(null, 4, 'CUA', 'Diego', 'Cuatro', 'Equipo D', 'DNF', 36, { dnf: true }),
];
// Newest first: the chequered flag, then 34 older messages.
const RACE_CONTROL = [
  { fecha: '2026-12-06T14:36:00+00:00', vuelta: 58, categoria: 'Flag', bandera: 'CHEQUERED', alcance: 'Track', sector: null, numero: null, mensaje: 'CHEQUERED FLAG' },
  ...Array.from({ length: 34 }, (_, index) => ({
    fecha: new Date(Date.parse('2026-12-06T14:30:00Z') - index * 60000).toISOString(),
    vuelta: 57 - index, categoria: 'Other', bandera: null, alcance: null, sector: null, numero: null, mensaje: `MENSAJE ${index + 1}`,
  })),
];
const radioUrl = name => `https://livetiming.formula1.com/static/2026/prueba/TeamRadio/${name}.mp3`;
const RADIOS = [
  { fecha: '2026-12-06T14:36:23.172000+00:00', numero: 1, codigo: 'UNO', url: radioUrl('UNO_1') },
  { fecha: '2026-12-06T13:10:00+00:00', numero: 2, codigo: 'DOS', url: radioUrl('DOS_2') },
];
const snapshot = (overrides = {}) => ({
  disponible: true,
  origen: 'api',
  guardadoEn: '2026-12-10T14:59:00.000Z',
  seccionesFallidas: [],
  sesion: {
    sessionKey: 9001, meetingKey: 1302, nombre: 'Carrera', tipo: 'Race', gpNombre: 'Abu Dhabi Grand Prix',
    circuito: 'Yas Marina Circuit', localidad: 'Yas Marina', pais: 'United Arab Emirates', anio: 2026,
    inicio: '2026-12-06T13:00:00.000Z', fin: '2026-12-06T15:00:00.000Z', enCurso: false,
  },
  clasificacion: CLASSIFICATION,
  controlCarrera: RACE_CONTROL,
  radios: RADIOS,
  clima: { fecha: '2026-12-06T14:38:08Z', temperaturaAire: 25.4, temperaturaPista: 28.8, humedad: 71.2, viento: 1.3, lluvia: false },
  ...overrides,
});
const TELEMETRY = {
  disponible: true, origen: 'api', sessionKey: 9001, numero: 1, vuelta: 36, duracion: 87.335, tiempo: '1:27.335',
  muestras: Array.from({ length: 240 }, (_, index) => ({ t: index * 0.36, speed: 120 + (index % 60) * 3, throttle: 100, brake: 0, gear: 7 })),
  velocidadMax: 321, velocidadMedia: 214, aceleradorPleno: 54, frenada: 16,
  distribucionMarchas: [1, 2, 3, 4, 5, 6, 7, 8].map(marcha => ({ marcha, porcentaje: marcha === 7 ? 40 : 8 })),
};
const OUTLINE = { disponible: true, origen: 'api', points: [{ x: 10, y: 10 }, { x: 200, y: 20 }, { x: 260, y: 150 }, { x: 40, y: 180 }, { x: 10, y: 10 }] };

function navigation() {
  const listeners = {};
  return {
    listeners,
    navigate: jest.fn(),
    addListener: jest.fn((event, callback) => {
      listeners[event] = callback;
      return () => { delete listeners[event]; };
    }),
  };
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

async function openLive(value = snapshot()) {
  getLatestSessionSnapshot.mockResolvedValueOnce(value);
  const nav = navigation();
  render(<LiveScreen navigation={nav} />);
  await settle();
  return nav;
}

// Sounds created by the mocked expo-av, in creation order, with the status callback they received.
let clips;
const fakeSound = () => ({
  playAsync: jest.fn(() => Promise.resolve({ isLoaded: true })),
  pauseAsync: jest.fn(() => Promise.resolve({ isLoaded: true })),
  unloadAsync: jest.fn(() => Promise.resolve({ isLoaded: false })),
  setOnPlaybackStatusUpdate: jest.fn(),
});
function loadClipsNormally() {
  Audio.Sound.createAsync.mockImplementation(async (source, initialStatus, onStatus) => {
    const sound = fakeSound();
    clips.push({ source, initialStatus, onStatus, sound });
    return { sound, status: { isLoaded: true } };
  });
}
const pressAndSettle = async name => {
  await act(async () => { fireEvent.press(screen.getByRole('button', { name })); });
  await settle();
};
const status = (positionMillis, durationMillis, extra = {}) => ({
  isLoaded: true, isPlaying: true, shouldPlay: true, positionMillis, durationMillis, ...extra,
});

async function openRadioTab() {
  const nav = await openLive();
  fireEvent.press(screen.getByRole('tab', { name: 'Radio' }));
  return nav;
}

beforeEach(() => {
  clips = [];
  Audio.Sound.createAsync.mockReset();
  loadClipsNormally();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  getLatestSessionSnapshot.mockReset();
  getFastestLapTelemetry.mockReset().mockResolvedValue(TELEMETRY);
  getSessionTrackOutline.mockReset().mockResolvedValue(OUTLINE);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('LiveScreen with the latest OpenF1 session', () => {
  test('shows skeletons while the snapshot loads', async () => {
    const pending = deferred();
    getLatestSessionSnapshot.mockReturnValueOnce(pending.promise);
    render(<LiveScreen navigation={navigation()} />);

    expect(screen.getByTestId('live-loading')).toBeTruthy();
    expect(screen.getByText('ÚLTIMA SESIÓN • CARGANDO')).toBeTruthy();
    expect(screen.getByLabelText('Cargando clasificación')).toBeTruthy();
    expect(screen.queryByText(DEMO_NOTICE)).toBeNull();
    expect(getLatestSessionSnapshot).toHaveBeenCalledWith({ forceRefresh: false });

    await act(async () => { pending.resolve(snapshot()); });
    expect(screen.queryByTestId('live-loading')).toBeNull();
    expect(screen.getByText(NOTICE)).toBeTruthy();
  });

  test('renders the honest notice, the session status and the classification with gaps', async () => {
    await openLive();

    expect(screen.getByText('ÚLTIMA SESIÓN • YAS MARINA')).toBeTruthy();
    expect(screen.getByText(NOTICE)).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('SESIÓN FINALIZADA • BANDERA A CUADROS • V58')).toBeTruthy();
    expect(screen.queryByText(/Sesión en curso/)).toBeNull();
    // No demo content and no simulated Safety Car in real mode.
    expect(screen.queryByText(DEMO_NOTICE)).toBeNull();
    expect(screen.queryByText('Simular SC')).toBeNull();
    expect(screen.queryByText('DEMOSTRACIÓN • MARINA BAY')).toBeNull();

    expect(screen.getByRole('tab', { name: 'Tiempos', selected: true })).toBeTruthy();
    expect(screen.getByText('LÍDER')).toBeTruthy();
    expect(screen.getByText('+1.672 s')).toBeTruthy();
    expect(screen.getByText('+1 VUELTA')).toBeTruthy();
    const unclassified = screen.getByTestId('latest-row-4');
    // DNF chip next to the code, and DNF in the gap column.
    expect(within(unclassified).getAllByText('DNF')).toHaveLength(2);
    expect(screen.getByLabelText('P2, Bruno Dos, Equipo B, +1.672 s, 58 vueltas')).toBeTruthy();
    expect(screen.getByLabelText('Sin posición, Diego Cuatro, Equipo D, DNF, 36 vueltas, no terminó')).toBeTruthy();
    // Rows are summaries, not buttons: the driver profile does not support OpenF1 session drivers.
    fireEvent.press(screen.getByText('+1.672 s'));
    expect(screen.queryAllByRole('button', { name: /Bruno Dos/ })).toEqual([]);
  });

  test('a session in progress adds a warning that the data may be incomplete', async () => {
    const base = snapshot();
    await openLive({ ...base, sesion: { ...base.sesion, enCurso: true, fin: '2026-12-10T16:00:00.000Z' }, controlCarrera: [] });

    expect(screen.getByText('Sesión en curso: los datos pueden estar incompletos.')).toBeTruthy();
    expect(screen.getByText(NOTICE)).toBeTruthy();
    expect(screen.getByText('SIN MENSAJES DE DIRECCIÓN DE CARRERA')).toBeTruthy();
  });

  test('sections OpenF1 did not deliver are named', async () => {
    await openLive(snapshot({ seccionesFallidas: ['radios', 'clima'], radios: [], clima: null }));

    expect(screen.getByText('OpenF1 no entregó: radios de equipo, clima. Desliza hacia abajo para reintentar.')).toBeTruthy();
  });

  test('radio tab lists recordings newest first and nothing plays until "Escuchar"', async () => {
    await openRadioTab();

    expect(screen.getByRole('tab', { name: 'Radio', selected: true })).toBeTruthy();
    expect(screen.getByText('RADIOS DE EQUIPO')).toBeTruthy();
    const rows = screen.getAllByTestId('latest-radio-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('UNO')).toBeTruthy();
    // 14:36 UTC is 11:36 in Santiago (UTC-3 in December).
    expect(within(rows[0]).getByText('Equipo A · 11:36 (hora de Chile)')).toBeTruthy();
    expect(within(rows[1]).getByText('DOS')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Escuchar radio de UNO, 11:36' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Escuchar radio de DOS, 10:10' })).toBeTruthy();
    expect(Audio.Sound.createAsync).not.toHaveBeenCalled();
    expect(screen.queryByTestId('latest-radio-progress')).toBeNull();
  });

  test('race control shows 30 messages with flag chips and "Ver más" reveals the rest', async () => {
    await openLive();
    fireEvent.press(screen.getByRole('tab', { name: 'Radio' }));

    expect(screen.getByText('DIRECCIÓN DE CARRERA')).toBeTruthy();
    expect(screen.getByText('CHEQUERED FLAG')).toBeTruthy();
    expect(screen.getByText('A CUADROS')).toBeTruthy();
    expect(screen.getByLabelText('A CUADROS. Vuelta 58 · 11:36. CHEQUERED FLAG')).toBeTruthy();
    expect(screen.getAllByText(/^MENSAJE \d+$/)).toHaveLength(29);
    expect(screen.queryByText('MENSAJE 30')).toBeNull();

    fireEvent.press(screen.getByRole('button', { name: 'Ver más mensajes de dirección de carrera, quedan 5' }));
    expect(screen.getAllByText(/^MENSAJE \d+$/)).toHaveLength(34);
    expect(screen.getByText('MENSAJE 34')).toBeTruthy();
    expect(screen.queryByText('Ver más')).toBeNull();
  });

  test('telemetry tab loads the fastest lap of P1 on demand and switches driver', async () => {
    await openLive();
    expect(getFastestLapTelemetry).not.toHaveBeenCalled();

    fireEvent.press(screen.getByRole('tab', { name: 'Telemetría' }));
    expect(screen.getByLabelText('Cargando telemetría de UNO')).toBeTruthy();
    expect(getFastestLapTelemetry).toHaveBeenCalledWith({ sessionKey: 9001, driverNumber: 1 });

    expect(await screen.findByText('321 km/h')).toBeTruthy();
    expect(screen.getByText('1:27.335')).toBeTruthy();
    expect(screen.getByText('UNO · VUELTA 36')).toBeTruthy();
    expect(screen.getByLabelText('Velocidad media: 214 km/h')).toBeTruthy();
    expect(screen.getByLabelText('Acelerador a fondo: 54 %')).toBeTruthy();
    expect(screen.getByLabelText('Frenada: 16 %')).toBeTruthy();
    expect(screen.getByTestId('latest-speed-trace').children).toHaveLength(60);
    expect(screen.getByLabelText('Marcha 7: 40 % de la vuelta')).toBeTruthy();
    // Only classified drivers (top 10) are offered.
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('radio', { name: 'P1 Ana Uno', checked: true })).toBeTruthy();

    getFastestLapTelemetry.mockResolvedValueOnce({ ...TELEMETRY, numero: 2, vuelta: 41, tiempo: '1:27.900', velocidadMax: 318 });
    fireEvent.press(screen.getByRole('radio', { name: 'P2 Bruno Dos' }));
    expect(getFastestLapTelemetry).toHaveBeenLastCalledWith({ sessionKey: 9001, driverNumber: 2 });
    expect(await screen.findByText('318 km/h')).toBeTruthy();
    expect(screen.getByText('DOS · VUELTA 41')).toBeTruthy();
  });

  test('telemetry that cannot be loaded offers a retry', async () => {
    getFastestLapTelemetry.mockReset()
      .mockResolvedValueOnce({ disponible: false, motivo: 'sin-conexion' })
      .mockResolvedValueOnce(TELEMETRY);
    await openLive();
    fireEvent.press(screen.getByRole('tab', { name: 'Telemetría' }));

    expect(await screen.findByText('No se pudo conectar con OpenF1 para cargar la telemetría de UNO.')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Reintentar telemetría de UNO' }));
    expect(await screen.findByText('321 km/h')).toBeTruthy();
    expect(getFastestLapTelemetry).toHaveBeenCalledTimes(2);
  });

  test('map tab draws the real outline with the circuit, flag, weather and podium', async () => {
    await openLive();
    fireEvent.press(screen.getByRole('tab', { name: 'Mapa' }));

    expect(screen.getByText('Yas Marina Circuit')).toBeTruthy();
    expect(screen.getByText('Yas Marina · United Arab Emirates')).toBeTruthy();
    expect(await screen.findByLabelText('Trazado de Yas Marina Circuit')).toBeTruthy();
    expect(getSessionTrackOutline).toHaveBeenCalledWith({ meetingKey: 1302 });
    expect(screen.getByText(/^Último registro de clima: Pista 29 °C · Aire 25 °C/)).toBeTruthy();
    expect(screen.getByText('PODIO')).toBeTruthy();
    expect(screen.getByLabelText('P1, Ana Uno, Equipo A, LÍDER, 58 vueltas')).toBeTruthy();
    expect(screen.getByText('P3')).toBeTruthy();
    expect(screen.queryByText('MARINA BAY STREET CIRCUIT')).toBeNull();
  });

  test('pull-to-refresh forces a new request and keeps the data when it fails', async () => {
    await openLive();
    const refreshControl = () => screen.UNSAFE_getByType(ScrollView).props.refreshControl;
    expect(refreshControl().props.refreshing).toBe(false);

    const pending = deferred();
    getLatestSessionSnapshot.mockReturnValueOnce(pending.promise);
    act(() => { refreshControl().props.onRefresh(); });
    expect(getLatestSessionSnapshot).toHaveBeenLastCalledWith({ forceRefresh: true });
    expect(refreshControl().props.refreshing).toBe(true);

    await act(async () => { pending.resolve({ disponible: false, motivo: 'sin-conexion' }); });
    expect(refreshControl().props.refreshing).toBe(false);
    expect(screen.getByText('No se pudo actualizar con OpenF1. Se mantiene la información anterior.')).toBeTruthy();
    expect(screen.getByText('+1.672 s')).toBeTruthy();
    expect(screen.queryByText(FALLBACK)).toBeNull();

    getLatestSessionSnapshot.mockResolvedValueOnce(snapshot({ origen: 'api', clasificacion: CLASSIFICATION.slice(0, 1) }));
    await act(async () => { await refreshControl().props.onRefresh(); });
    expect(screen.queryByText('No se pudo actualizar con OpenF1. Se mantiene la información anterior.')).toBeNull();
    expect(screen.queryByText('+1.672 s')).toBeNull();
  });

  test.each(['Tiempos', 'Mapa', 'Telemetría', 'Radio'])('%s tab: controls are named, at least 44 pt and text is at least 12 px', async tab => {
    await openLive();
    fireEvent.press(screen.getByRole('tab', { name: tab }));
    await settle();

    expect(problemasDeControles(screen.UNSAFE_root).filter(notHeaderAvatar)).toEqual([]);
    expect(objetivosPequenos(screen.UNSAFE_root).filter(notHeaderAvatar)).toEqual([]);
    expect(textosPequenos(screen.UNSAFE_root)).toEqual([]);
  });

  test('a late answer after leaving the screen is ignored', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const pending = deferred();
    getLatestSessionSnapshot.mockReturnValueOnce(pending.promise);
    render(<LiveScreen navigation={navigation()} />);
    screen.unmount();

    await act(async () => { pending.resolve(snapshot()); });
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('LiveScreen in-app team radio player', () => {
  test('"Escuchar" creates and plays the sound in the app, with position, duration and progress', async () => {
    await openRadioTab();
    await pressAndSettle('Escuchar radio de UNO, 11:36');

    expect(Audio.Sound.createAsync).toHaveBeenCalledTimes(1);
    expect(clips[0].source).toEqual({ uri: radioUrl('UNO_1') });
    expect(clips[0].initialStatus).toEqual(expect.objectContaining({ shouldPlay: false }));
    expect(clips[0].sound.playAsync).toHaveBeenCalledTimes(1);
    expect(Linking.openURL).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Pausar radio de UNO' })).toBeTruthy();
    expect(screen.getByText('Pausar')).toBeTruthy();

    act(() => { clips[0].onStatus(status(4200, 12000)); });
    expect(screen.getByText('0:04 / 0:12')).toBeTruthy();
    const progress = screen.getByTestId('latest-radio-progress');
    expect(progress.props.accessibilityRole).toBe('progressbar');
    expect(progress.props.accessibilityLabel).toBe('Radio de UNO: 0:04 de 0:12');
    expect(progress.props.accessibilityValue).toEqual({ min: 0, max: 12, now: 4 });
    expect(StyleSheet.flatten(screen.getByTestId('latest-radio-progress-fill').props.style).width).toBe('35%');

    // When the clip ends the row goes back to idle and the sound is released.
    act(() => { clips[0].onStatus(status(12000, 12000, { isPlaying: false, didJustFinish: true })); });
    await settle();
    expect(screen.getByRole('button', { name: 'Escuchar radio de UNO, 11:36' })).toBeTruthy();
    expect(screen.queryByTestId('latest-radio-progress')).toBeNull();
    expect(clips[0].sound.unloadAsync).toHaveBeenCalledTimes(1);
  });

  test('while loading, the row shows "Cargando…" and is marked busy', async () => {
    let finishLoading;
    Audio.Sound.createAsync.mockImplementationOnce((source, initialStatus, onStatus) => new Promise(resolve => {
      finishLoading = () => {
        const sound = fakeSound();
        clips.push({ source, initialStatus, onStatus, sound });
        resolve({ sound, status: { isLoaded: true } });
      };
    }));
    await openRadioTab();
    await pressAndSettle('Escuchar radio de UNO, 11:36');

    const loading = screen.getByRole('button', { name: 'Cargando radio de UNO' });
    expect(loading.props.accessibilityState).toEqual(expect.objectContaining({ busy: true }));
    expect(screen.getByText('Cargando…')).toBeTruthy();

    await act(async () => { finishLoading(); });
    await settle();
    expect(screen.getByRole('button', { name: 'Pausar radio de UNO' })).toBeTruthy();
  });

  test('starting a second radio stops and unloads the first one', async () => {
    await openRadioTab();
    await pressAndSettle('Escuchar radio de UNO, 11:36');
    await pressAndSettle('Escuchar radio de DOS, 10:10');

    expect(clips).toHaveLength(2);
    expect(clips[0].sound.unloadAsync).toHaveBeenCalledTimes(1);
    expect(clips[0].sound.setOnPlaybackStatusUpdate).toHaveBeenCalledWith(null);
    expect(clips[1].source).toEqual({ uri: radioUrl('DOS_2') });
    expect(clips[1].sound.playAsync).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Escuchar radio de UNO, 11:36' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pausar radio de DOS' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Pausar radio/ })).toHaveLength(1);

    // A late update from the first sound is ignored.
    act(() => { clips[0].onStatus(status(1000, 5000)); });
    expect(screen.queryByRole('button', { name: 'Pausar radio de UNO' })).toBeNull();
  });

  test('pause and resume', async () => {
    await openRadioTab();
    await pressAndSettle('Escuchar radio de UNO, 11:36');
    act(() => { clips[0].onStatus(status(3000, 12000)); });

    await pressAndSettle('Pausar radio de UNO');
    expect(clips[0].sound.pauseAsync).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Reanudar radio de UNO' })).toBeTruthy();
    expect(screen.getByText('0:03 / 0:12')).toBeTruthy();

    await pressAndSettle('Reanudar radio de UNO');
    expect(clips[0].sound.playAsync).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Pausar radio de UNO' })).toBeTruthy();
    expect(Audio.Sound.createAsync).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['the screen unmounts', () => { screen.unmount(); }],
    ['the screen loses focus', nav => { act(() => { nav.listeners.blur(); }); }],
    ['the user leaves the radio sub-tab', () => { fireEvent.press(screen.getByRole('tab', { name: 'Tiempos' })); }],
  ])('the sound is unloaded when %s', async (_case, leave) => {
    const nav = await openRadioTab();
    await pressAndSettle('Escuchar radio de UNO, 11:36');
    expect(clips[0].sound.unloadAsync).not.toHaveBeenCalled();

    leave(nav);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(clips[0].sound.unloadAsync).toHaveBeenCalledTimes(1);
  });

  test('a clip that cannot be loaded shows the error and the browser link, and can be retried', async () => {
    Audio.Sound.createAsync.mockRejectedValueOnce(new Error('Unsupported format'));
    await openRadioTab();
    await pressAndSettle('Escuchar radio de UNO, 11:36');

    const row = screen.getAllByTestId('latest-radio-row')[0];
    expect(within(row).getByText('No se pudo reproducir este audio.')).toBeTruthy();
    expect(Linking.openURL).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Abrir radio de UNO en el navegador' }));
    expect(Linking.openURL).toHaveBeenCalledWith(radioUrl('UNO_1'));

    // Pressing "Escuchar" again retries in the app.
    await pressAndSettle('Escuchar radio de UNO, 11:36');
    expect(screen.queryByText('No se pudo reproducir este audio.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Pausar radio de UNO' })).toBeTruthy();
  });

  test('a playback error reported by expo-av also falls back to the browser link', async () => {
    await openRadioTab();
    await pressAndSettle('Escuchar radio de DOS, 10:10');

    act(() => { clips[0].onStatus({ isLoaded: false, error: 'Decoder failure' }); });
    await settle();
    expect(screen.getByText('No se pudo reproducir este audio.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Abrir radio de DOS en el navegador' })).toBeTruthy();
    expect(clips[0].sound.unloadAsync).toHaveBeenCalledTimes(1);
  });

  test('a browser link that cannot be opened is reported', async () => {
    Audio.Sound.createAsync.mockRejectedValueOnce(new Error('Unsupported format'));
    Linking.openURL.mockRejectedValue(new Error('No handler'));
    await openRadioTab();
    await pressAndSettle('Escuchar radio de UNO, 11:36');

    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Abrir radio de UNO en el navegador' })); });
    expect(Alert.alert).toHaveBeenCalledWith('No se pudo abrir la radio', expect.any(String));
  });

  test('player controls are named, at least 44 pt and text is at least 12 px while playing and after an error', async () => {
    Audio.Sound.createAsync.mockRejectedValueOnce(new Error('Unsupported format'));
    await openRadioTab();
    await pressAndSettle('Escuchar radio de UNO, 11:36');
    await pressAndSettle('Escuchar radio de DOS, 10:10');
    act(() => { clips[0].onStatus(status(4000, 12000)); });

    expect(screen.getByText('No se pudo reproducir este audio.')).toBeTruthy();
    expect(screen.getByText('0:04 / 0:12')).toBeTruthy();
    expect(problemasDeControles(screen.UNSAFE_root).filter(notHeaderAvatar)).toEqual([]);
    expect(objetivosPequenos(screen.UNSAFE_root).filter(notHeaderAvatar)).toEqual([]);
    expect(textosPequenos(screen.UNSAFE_root)).toEqual([]);
  });
});

describe('LiveScreen when the latest session is unavailable', () => {
  test.each([
    ['sin-conexion', 'No se pudo consultar OpenF1. Revisa la conexión e inténtalo más tarde.'],
    ['error', 'OpenF1 no tiene resultados de sesión disponibles en este momento.'],
  ])('motivo %s: shows the honest fallback card and no demo data', async (motivo, detail) => {
    const nav = await openLive({ disponible: false, motivo });

    expect(screen.getByTestId('live-fallback-card')).toBeTruthy();
    expect(screen.getByText(FALLBACK)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.getByText('OPENF1 • ÚLTIMA SESIÓN DISPONIBLE')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Tiempos', selected: true })).toBeTruthy();
    expect(screen.getByText(detail)).toBeTruthy();
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.queryByTestId('live-track-status')).toBeNull();

    // Nothing simulated: no demo notice, no fake track status or Safety Car toggle, no fixed drivers.
    expect(screen.queryByText(DEMO_NOTICE)).toBeNull();
    expect(screen.queryByText('DEMOSTRACIÓN • MARINA BAY')).toBeNull();
    expect(screen.queryByText('PISTA VERDE • CONDICIONES ÓPTIMAS')).toBeNull();
    expect(screen.queryByText('Simular SC')).toBeNull();
    expect(screen.queryByText('NOR')).toBeNull();
    expect(screen.queryByText(DEMO_DATA)).toBeNull();

    // The other tabs say what is missing instead of inventing data.
    fireEvent.press(screen.getByRole('tab', { name: 'Telemetría' }));
    expect(screen.getByText(/^Telemetría no disponible/)).toBeTruthy();
    fireEvent.press(screen.getByRole('tab', { name: 'Radio' }));
    expect(screen.getByText(/^Radio de equipo no disponible/)).toBeTruthy();
    fireEvent.press(screen.getByRole('tab', { name: 'Mapa' }));
    expect(screen.getByText(/^Trazado no disponible/)).toBeTruthy();
    expect(screen.queryByText(DEMO_DATA)).toBeNull();
    expect(nav.navigate).not.toHaveBeenCalled();

    expect(problemasDeControles(screen.UNSAFE_root).filter(notHeaderAvatar)).toEqual([]);
    expect(objetivosPequenos(screen.UNSAFE_root).filter(notHeaderAvatar)).toEqual([]);
    expect(textosPequenos(screen.UNSAFE_root)).toEqual([]);
  });

  test('"Reintentar" asks OpenF1 again and shows the real session when it answers', async () => {
    await openLive({ disponible: false, motivo: 'sin-conexion' });
    expect(getLatestSessionSnapshot).toHaveBeenCalledTimes(1);

    const pending = deferred();
    getLatestSessionSnapshot.mockReturnValueOnce(pending.promise);
    fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(getLatestSessionSnapshot).toHaveBeenCalledTimes(2);
    expect(getLatestSessionSnapshot).toHaveBeenLastCalledWith({ forceRefresh: true });
    expect(screen.getByTestId('live-loading')).toBeTruthy();

    await act(async () => { pending.resolve(snapshot()); });
    expect(screen.getByText(NOTICE)).toBeTruthy();
    expect(screen.queryByText(FALLBACK)).toBeNull();
    expect(screen.queryByText(DEMO_NOTICE)).toBeNull();
  });

  test('"Reintentar" that fails again keeps the fallback card, still without demo data', async () => {
    await openLive({ disponible: false, motivo: 'error' });
    getLatestSessionSnapshot.mockResolvedValueOnce({ disponible: false, motivo: 'error' });

    fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.getByText(FALLBACK)).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.queryByText(DEMO_NOTICE)).toBeNull();
    expect(screen.queryByText(DEMO_DATA)).toBeNull();
    expect(getLatestSessionSnapshot).toHaveBeenCalledTimes(2);
  });
});
