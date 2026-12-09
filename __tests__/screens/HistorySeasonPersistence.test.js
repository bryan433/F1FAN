import React from 'react';
import { Animated } from 'react-native';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import HistorialWebScreen from '../../src/features/home/screens/HistorialWebScreen';
import AppNavigator from '../../src/navigation/AppNavigator';
import LocalStorageManager from '../../src/core/storage/LocalStorageManager';
import F1DataService from '../../src/core/services/F1DataService';
import { seasonsResponse, monza, silverstone, raceResponse, okResponse } from '../fixtures/jolpica';
import { calendarRace } from '../fixtures/calendar';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return { Ionicons: ({ name }) => <Text>{name}</Text> };
});

// Pantallas, navegación, almacenamiento y servicios reales. HTTP y AsyncStorage
// se simulan; estas pruebas no realizan consultas de red ni validaciones nativas.
const KEY = '@f1fan_history_season';
const originalFetch = global.fetch;
const read = AsyncStorage.getItem.getMockImplementation();
const write = AsyncStorage.setItem.getMockImplementation();
const now = Date.parse('2026-11-02T12:00:00Z');
function respond(url) {
  if (url.includes('/seasons.json')) return Promise.resolve(okResponse(seasonsResponse));
  if (url.includes('/results/') || url.includes('/qualifying/')) return Promise.resolve(okResponse(raceResponse([])));
  if (url.endsWith('/2024.json')) return Promise.resolve(okResponse(raceResponse([monza])));
  if (url.endsWith('/1950.json')) return Promise.resolve(okResponse(raceResponse([silverstone])));
  if (url.endsWith('/2023.json')) return Promise.resolve(okResponse(raceResponse([])));
  if (url.endsWith('/2026.json')) return Promise.resolve(okResponse(raceResponse([calendarRace()])));
  throw new Error(`Petición inesperada: ${url}`);
}
function openHistory() {
  const navigation = { goBack: jest.fn() };
  return { ...render(<HistorialWebScreen navigation={navigation} />), navigation };
}
async function selectSeason(year) {
  fireEvent.press(screen.getByRole('button', { name: 'Seleccionar temporada' }));
  fireEvent.press(within(screen.getByLabelText('Temporadas disponibles'))
    .getByRole('button', { name: `Temporada ${year}` }));
}
const requestsFor = year => global.fetch.mock.calls.filter(([url]) => url.includes(`/${year}`));

beforeEach(async () => {
  jest.clearAllMocks();
  AsyncStorage.getItem.mockImplementation(read);
  AsyncStorage.setItem.mockImplementation(write);
  await AsyncStorage.clear();
  jest.spyOn(Date, 'now').mockReturnValue(now);
  jest.spyOn(Animated, 'timing').mockImplementation(
    jest.requireActual('react-native/Libraries/Animated/AnimatedMock').default.timing,
  );
  F1DataService.isOfflineMode = false;
  F1DataService.calendarWarning = null;
  F1DataService.listeners = [];
  global.fetch = jest.fn(respond);
});
afterEach(() => { jest.restoreAllMocks(); global.fetch = originalFetch; });

test('sin preferencia usa el año más reciente publicado aunque Santiago esté en 2026, sin guardar el predeterminado', async () => {
  openHistory();
  expect(screen.getByText('Cargando temporadas...')).toBeTruthy();
  await screen.findByText('Italian Grand Prix');
  expect(screen.getByText('Temporada 2024')).toBeTruthy();
  expect(global.fetch).toHaveBeenCalledTimes(4);
  expect(requestsFor('2026')).toHaveLength(0);
  expect(AsyncStorage.setItem.mock.calls.some(([key]) => key === KEY)).toBe(false);
  expect(await AsyncStorage.getItem(KEY)).toBeNull();
});

test('restaura y valida 1950 sin descargar antes el historial predeterminado', async () => {
  await AsyncStorage.setItem(KEY, '1950');
  openHistory();
  await screen.findByText('British Grand Prix');
  expect(screen.getByText('Temporada 1950')).toBeTruthy();
  expect(requestsFor('2024')).toHaveLength(0);
  expect(global.fetch.mock.calls.filter(([url]) => url.includes('/seasons.json'))).toHaveLength(1);
  expect(global.fetch).toHaveBeenCalledTimes(4);
});

test('guarda solo la temporada, conserva búsqueda durante el cambio y la reinicia al reabrir', async () => {
  await LocalStorageManager.guardarTemporadaSeleccionada('calendario', '2025');
  await LocalStorageManager.guardarTemporadaSeleccionada('clasificacion', '2024');
  await AsyncStorage.setItem('@f1fan_favorite_drivers', '["piloto_prueba"]');
  const first = openHistory();
  await screen.findByText('Italian Grand Prix');
  fireEvent.changeText(screen.getByLabelText('Buscar en el historial'), 'Grand Prix');
  await selectSeason('1950');
  await screen.findByText('British Grand Prix');
  expect(screen.getByLabelText('Buscar en el historial').props.value).toBe('Grand Prix');
  await waitFor(async () => expect(await AsyncStorage.getItem(KEY)).toBe('1950'));
  first.unmount();
  global.fetch.mockClear();
  openHistory();
  await screen.findByText('British Grand Prix');
  expect(screen.getByLabelText('Buscar en el historial').props.value).toBe('');
  expect(screen.queryByText('Selecciona una temporada')).toBeNull();
  expect(global.fetch).not.toHaveBeenCalled(); // Reutiliza la caché existente sin cambiarla.
  expect(await AsyncStorage.getItem('@f1fan_calendar_season')).toBe('2025');
  expect(await AsyncStorage.getItem('@f1fan_standings_season')).toBe('2024');
  expect(await AsyncStorage.getItem('@f1fan_favorite_drivers')).toBe('["piloto_prueba"]');
  expect((await AsyncStorage.getAllKeys()).filter(key => !key.startsWith('@f1fan_cache_')).sort()).toEqual([
    '@f1fan_calendar_season', '@f1fan_favorite_drivers', KEY, '@f1fan_standings_season',
  ].sort());
});

test.each(['abc', '1949', '2025.5', '9999'])('ignora el año inválido o no disponible %s sin sobrescribirlo', async value => {
  await AsyncStorage.setItem(KEY, value);
  openHistory();
  await screen.findByText('Italian Grand Prix');
  expect(screen.getByText('Temporada 2024')).toBeTruthy();
  expect(requestsFor('2024')).toHaveLength(3);
  expect(await AsyncStorage.getItem(KEY)).toBe(value);
});

test('restaura una temporada publicada sin carreras y no recupera datos de otro año', async () => {
  await AsyncStorage.setItem(KEY, '2023');
  openHistory();
  await screen.findByText('No hay carreras disponibles para esta temporada.');
  expect(screen.getByText('Temporada 2023')).toBeTruthy();
  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect(requestsFor('2024')).toHaveLength(0);
});

test('un error de lectura informa y utiliza el año publicado más reciente', async () => {
  AsyncStorage.getItem.mockImplementation(key => key === KEY
    ? Promise.reject(new Error('Lectura bloqueada')) : read(key));
  openHistory();
  await screen.findByText('Italian Grand Prix');
  expect(screen.getByText('No se pudo leer la temporada guardada. Se muestra la más reciente publicada.')).toBeTruthy();
  expect(AsyncStorage.setItem.mock.calls.some(([key]) => key === KEY)).toBe(false);
});

test('un error de escritura mantiene la selección visible y permite guardar una elección posterior', async () => {
  await AsyncStorage.setItem(KEY, '2024');
  openHistory();
  await screen.findByText('Italian Grand Prix');
  AsyncStorage.setItem.mockImplementation((key, value) => key === KEY
    ? Promise.reject(new Error('Sin espacio')) : write(key, value));
  await selectSeason('1950');
  await screen.findByText('British Grand Prix');
  expect(screen.getByText('No se pudo guardar la temporada. La selección se conserva solo durante esta sesión.')).toBeTruthy();
  expect(await AsyncStorage.getItem(KEY)).toBe('2024');
  AsyncStorage.setItem.mockImplementation(write);
  await selectSeason('2023');
  await screen.findByText('No hay carreras disponibles para esta temporada.');
  await waitFor(async () => expect(await AsyncStorage.getItem(KEY)).toBe('2023'));
  expect(screen.queryByText(/No se pudo guardar la temporada/)).toBeNull();
});

test('una lectura lenta mantiene el selector en carga y evita descargar un año provisional', async () => {
  let release;
  AsyncStorage.getItem.mockImplementation(key => key === KEY
    ? new Promise(resolve => { release = resolve; }) : read(key));
  openHistory();
  await waitFor(() => expect(release).toEqual(expect.any(Function)));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('button', { name: 'Seleccionar temporada' }).props.accessibilityState.disabled).toBe(true);
  fireEvent.press(screen.getByRole('button', { name: 'Seleccionar temporada' }));
  expect(screen.queryByText('Selecciona una temporada')).toBeNull();
  await act(async () => { release('1950'); });
  await screen.findByText('British Grand Prix');
  expect(requestsFor('2024')).toHaveLength(0);
});

test('una respuesta de carreras tardía no reemplaza la última selección ni su preferencia', async () => {
  let release;
  global.fetch.mockImplementation(url => url.endsWith('/1950.json')
    ? new Promise(resolve => { release = resolve; }) : respond(url));
  openHistory();
  await screen.findByText('Italian Grand Prix');
  await selectSeason('1950');
  await waitFor(() => expect(release).toEqual(expect.any(Function)));
  await selectSeason('2024');
  await screen.findByText('Italian Grand Prix');
  await act(async () => { release(okResponse(raceResponse([silverstone]))); });
  expect(screen.getByText('Temporada 2024')).toBeTruthy();
  expect(screen.queryByText('British Grand Prix')).toBeNull();
  await waitFor(async () => expect(await AsyncStorage.getItem(KEY)).toBe('2024'));
});

test('las escrituras rápidas se ordenan y al reabrir se restaura la última selección', async () => {
  const view = openHistory();
  await screen.findByText('Italian Grand Prix');
  let release;
  AsyncStorage.setItem.mockImplementation((key, value) => key === KEY && value === '1950'
    ? new Promise(resolve => { release = async () => { await write(key, value); resolve(); }; }) : write(key, value));
  await selectSeason('1950');
  await waitFor(() => expect(release).toEqual(expect.any(Function)));
  await selectSeason('2023');
  await screen.findByText('No hay carreras disponibles para esta temporada.');
  await act(async () => { await release(); });
  await waitFor(async () => expect(await AsyncStorage.getItem(KEY)).toBe('2023'));
  view.unmount();
  openHistory();
  await screen.findByText('No hay carreras disponibles para esta temporada.');
  expect(screen.getByText('Temporada 2023')).toBeTruthy();
});

test('el error tardío de un guardado anterior no se atribuye a la última elección guardada', async () => {
  openHistory();
  await screen.findByText('Italian Grand Prix');
  let rejectOld;
  AsyncStorage.setItem.mockImplementation((key, value) => key === KEY && value === '1950'
    ? new Promise((resolve, reject) => { rejectOld = reject; }) : write(key, value));
  await selectSeason('1950');
  await waitFor(() => expect(rejectOld).toEqual(expect.any(Function)));
  await selectSeason('2023');
  await act(async () => { rejectOld(new Error('Error anterior')); });
  await screen.findByText('No hay carreras disponibles para esta temporada.');
  await waitFor(async () => expect(await AsyncStorage.getItem(KEY)).toBe('2023'));
  expect(screen.queryByText(/No se pudo guardar la temporada/)).toBeNull();
});

test('reintentar temporadas tras un fallo restaura la preferencia sin otra lectura ni consulta al año predeterminado', async () => {
  await AsyncStorage.setItem(KEY, '1950');
  global.fetch.mockRejectedValueOnce(new Error('Sin conexión'));
  openHistory();
  await screen.findByText('No se pudieron cargar las temporadas de Jolpica.');
  fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
  await screen.findByText('British Grand Prix');
  expect(AsyncStorage.getItem.mock.calls.filter(([key]) => key === KEY)).toHaveLength(1);
  expect(requestsFor('2024')).toHaveLength(0);
});

test('una lista vacía no descarga carreras ni elimina una preferencia guardada', async () => {
  await AsyncStorage.setItem(KEY, '1950');
  global.fetch.mockResolvedValue(okResponse({ MRData: { total: '0', SeasonTable: { Seasons: [] } } }));
  openHistory();
  await screen.findByText('No hay temporadas disponibles.');
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(await AsyncStorage.getItem(KEY)).toBe('1950');
});

test('actualizar la lista conserva la selección manual en vez de restaurar otra vez la preferencia inicial', async () => {
  await AsyncStorage.setItem(KEY, '1950');
  Date.now.mockReturnValue(now - 172800000);
  await LocalStorageManager.guardarCache('jolpica_v1_seasons', ['2024', '2023', '1950']);
  Date.now.mockReturnValue(now);
  global.fetch.mockImplementation(url => url.includes('/seasons.json')
    ? Promise.reject(new Error('Sin conexión')) : respond(url));
  openHistory();
  await screen.findByText('British Grand Prix');
  await selectSeason('2024');
  await screen.findByText('Italian Grand Prix');
  global.fetch.mockImplementation(respond);
  fireEvent.press(screen.getByRole('button', { name: 'Reintentar actualización' }));
  await waitFor(() => expect(screen.queryByText('Reintentar actualización')).toBeNull());
  expect(screen.getByText('Temporada 2024')).toBeTruthy();
  expect(screen.queryByText('British Grand Prix')).toBeNull();
  await waitFor(async () => expect(await AsyncStorage.getItem(KEY)).toBe('2024'));
});

test('desmontar antes de terminar la lectura descarta la restauración tardía', async () => {
  let release;
  AsyncStorage.getItem.mockImplementation(key => key === KEY
    ? new Promise(resolve => { release = resolve; }) : read(key));
  const view = openHistory();
  await waitFor(() => expect(release).toEqual(expect.any(Function)));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
  view.unmount();
  await act(async () => { release('1950'); });
  expect(requestsFor('1950')).toHaveLength(0);
  expect(AsyncStorage.setItem.mock.calls.some(([key]) => key === KEY)).toBe(false);
});

test('elegir el año ya visible lo guarda sin volver a consultar carreras; Volver usa goBack', async () => {
  const { navigation } = openHistory();
  await screen.findByText('Italian Grand Prix');
  const count = global.fetch.mock.calls.length;
  await selectSeason('2024');
  await waitFor(async () => expect(await AsyncStorage.getItem(KEY)).toBe('2024'));
  expect(global.fetch).toHaveBeenCalledTimes(count);
  fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
});

test('AppNavigator restaura Histórico al regresar al Calendario y abrirlo otra vez', async () => {
  render(<AppNavigator />);
  await screen.findByText('GP de prueba');
  fireEvent.press(screen.getByLabelText(/^Calendario, tab/));
  await screen.findByText('Registro Histórico');
  fireEvent.press(screen.getByText('Registro Histórico'));
  await screen.findByText('Italian Grand Prix');
  await selectSeason('1950');
  await screen.findByText('British Grand Prix');
  fireEvent.changeText(screen.getByLabelText('Buscar en el historial'), 'British');
  fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
  await screen.findByText('Registro Histórico');
  fireEvent.press(screen.getByText('Registro Histórico'));
  await screen.findByText('British Grand Prix');
  expect(screen.getByText('Temporada 1950')).toBeTruthy();
  expect(screen.getByLabelText('Buscar en el historial').props.value).toBe('');
  expect(global.fetch.mock.calls.filter(([url]) => url.includes('/seasons.json'))).toHaveLength(1);
});
