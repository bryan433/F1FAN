import React from 'react';
import { Animated } from 'react-native';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CalendarioScreen from '../../src/features/races/screens/CalendarioScreen';
import LocalStorageManager from '../../src/core/storage/LocalStorageManager';
import F1DataService from '../../src/core/services/F1DataService';
import { calendarRace } from '../fixtures/calendar';
import { okResponse, raceResponse } from '../fixtures/jolpica';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return { Ionicons: ({ name }) => <Text>{name}</Text> };
});
const originalFetch = global.fetch;
const read = AsyncStorage.getItem.getMockImplementation();
const write = AsyncStorage.setItem.getMockImplementation();
const now = Date.parse('2026-11-02T12:00:00Z');
const historicRace = () => calendarRace({ season: '2025', raceName: 'GP histórico', date: '2025-11-08' });
function respond(url) {
  if (url.includes('/seasons.json')) return Promise.resolve(okResponse({ MRData: {
    total: '2', SeasonTable: { Seasons: [{ season: '2026' }, { season: '2025' }] },
  } }));
  return Promise.resolve(okResponse(raceResponse(url.endsWith('/2025.json') ? [historicRace()] : [calendarRace()])));
}
function openCalendar() {
  const navigation = { navigate: jest.fn() };
  return { ...render(<CalendarioScreen navigation={navigation} />), navigation };
}
async function select(year) {
  fireEvent.press(screen.getByRole('button', { name: 'Seleccionar temporada del calendario' }));
  fireEvent.press(await within(screen.getByLabelText('Temporadas disponibles')).findByRole('button', { name: `Temporada ${year}` }));
}
beforeEach(async () => {
  jest.clearAllMocks();
  AsyncStorage.getItem.mockImplementation(read);
  AsyncStorage.setItem.mockImplementation(write);
  await AsyncStorage.clear();
  jest.spyOn(Date, 'now').mockReturnValue(now);
  jest.spyOn(Animated, 'timing').mockImplementation(jest.requireActual('react-native/Libraries/Animated/AnimatedMock').default.timing);
  F1DataService.listeners = [];
  F1DataService.calendarWarning = null;
  F1DataService.isOfflineMode = false;
  global.fetch = jest.fn(respond);
});
afterEach(() => { jest.restoreAllMocks(); global.fetch = originalFetch; });

test('presenta la API y confirma el guardado; al reabrir sin red muestra origen y fecha local', async () => {
  const first = openCalendar();
  await screen.findByText('GP de prueba');
  expect(screen.getByText('Procedencia: API Jolpica')).toBeTruthy();
  expect(screen.getByText('Respuesta guardada para consulta local.')).toBeTruthy();
  first.unmount();
  global.fetch.mockClear().mockRejectedValue(new Error('Sin conexión'));
  openCalendar();
  await screen.findByText('GP de prueba');
  expect(screen.getByText('Procedencia: copia local vigente')).toBeTruthy();
  expect(screen.getByText('Guardado local: 2026-11-02 09:00 (Santiago)')).toBeTruthy();
  expect(screen.getByText('El plazo de caché no confirma cambios recientes en Jolpica.')).toBeTruthy();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('recupera la temporada seleccionada sin lista de años ni red mediante su copia vencida', async () => {
  await LocalStorageManager.guardarTemporadaSeleccionada('calendario', '2025');
  Date.now.mockReturnValue(now - 7200000);
  await LocalStorageManager.guardarCache('jolpica_v1_calendar_2025', [historicRace()]);
  Date.now.mockReturnValue(now);
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  const view = openCalendar();
  await screen.findByText('GP histórico');
  expect(screen.getByText('TEMPORADA 2025 • HORA DE SANTIAGO')).toBeTruthy();
  expect(screen.getByText('Procedencia: copia local vencida')).toBeTruthy();
  expect(screen.getByText('Guardado local: 2026-11-02 07:00 (Santiago)')).toBeTruthy();
  expect(screen.getByText(/Se conserva la temporada guardada con copia local/)).toBeTruthy();
  expect(global.fetch.mock.calls.some(([url]) => url.endsWith('/2026.json'))).toBe(false);
  expect(await AsyncStorage.getItem('@f1fan_calendar_season')).toBe('2025');
  fireEvent.press(screen.getByText('GP histórico'));
  expect(view.navigation.navigate).toHaveBeenCalledWith('DetalleGP', { meeting: expect.objectContaining({ season: '2025', round: '1' }) });
});

test('también restaura la copia vigente sin lista; no consulta el calendario por red', async () => {
  await LocalStorageManager.guardarTemporadaSeleccionada('calendario', '2025');
  await LocalStorageManager.guardarCache('jolpica_v1_calendar_2025', [historicRace()]);
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  openCalendar();
  await screen.findByText('GP histórico');
  expect(screen.getByText('Procedencia: copia local vigente')).toBeTruthy();
  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual(['https://api.jolpi.ca/ergast/f1/seasons.json?limit=100']);
});

test('sin copia indica la ausencia y permite reintentar sin inventar datos', async () => {
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  openCalendar();
  await screen.findByText('No se pudo consultar Jolpica y no hay una copia local válida de esta temporada.');
  expect(screen.queryByText('GP de prueba')).toBeNull();
  global.fetch.mockImplementation(respond);
  fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
  await screen.findByText('GP de prueba');
});

test('Actualizar calendario fuerza la red con TTL vigente, mantiene filtros y búsqueda', async () => {
  openCalendar();
  await screen.findByText('GP de prueba');
  fireEvent.changeText(screen.getByLabelText('Buscar carrera en el calendario'), 'GP');
  fireEvent.press(screen.getByRole('button', { name: 'PRÓXIMAS' }));
  global.fetch.mockResolvedValue(okResponse(raceResponse([calendarRace({ raceName: 'GP revisado' })])));
  fireEvent.press(screen.getByRole('button', { name: 'Actualizar calendario' }));
  await screen.findByText('GP revisado');
  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText('Buscar carrera en el calendario').props.value).toBe('GP');
  expect(screen.getByRole('button', { name: 'PRÓXIMAS' }).props.accessibilityState.selected).toBe(true);
});

test('actualizar sin red conserva la última copia y explica que no se pudo actualizar', async () => {
  openCalendar();
  await screen.findByText('GP de prueba');
  global.fetch.mockResolvedValue({ ok: false, status: 503 });
  fireEvent.press(screen.getByRole('button', { name: 'Actualizar calendario' }));
  await screen.findByText('Procedencia: copia local vigente');
  expect(screen.getByText('GP de prueba')).toBeTruthy();
  expect(screen.getByText('No se pudo actualizar con Jolpica. Mostrando la última copia guardada.')).toBeTruthy();
  expect(screen.queryByText('No se pudo cargar el calendario.')).toBeNull();
});

test('un fallo de escritura muestra datos API pero no anuncia preparación offline', async () => {
  AsyncStorage.setItem.mockImplementation((key, value) => key.startsWith('@f1fan_cache_jolpica_v1_calendar_')
    ? Promise.reject(new Error('Sin espacio')) : write(key, value));
  openCalendar();
  await screen.findByText('GP de prueba');
  expect(screen.getByText('Procedencia: API Jolpica')).toBeTruthy();
  expect(screen.getByText('No se pudo guardar esta respuesta para consultarla sin conexión.')).toBeTruthy();
  expect(screen.queryByText('Respuesta guardada para consulta local.')).toBeNull();
});

test('una copia vacía restaurada sigue siendo vacía y muestra su origen local', async () => {
  await LocalStorageManager.guardarTemporadaSeleccionada('calendario', '2025');
  await LocalStorageManager.guardarCache('jolpica_v1_calendar_2025', []);
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  openCalendar();
  await screen.findByText('No hay Grandes Premios publicados para esta temporada.');
  expect(screen.getByText('TEMPORADA 2025 • HORA DE SANTIAGO')).toBeTruthy();
  expect(screen.getByText('Procedencia: copia local vigente')).toBeTruthy();
});

test('una copia corrupta no acredita una temporada guardada ni muestra sus datos', async () => {
  await LocalStorageManager.guardarTemporadaSeleccionada('calendario', '2025');
  await LocalStorageManager.guardarCache('jolpica_v1_calendar_2025', [calendarRace({ raceName: 'GP de otro año' })]);
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  openCalendar();
  await screen.findByText('No se pudo cargar el calendario.');
  expect(screen.getByText('TEMPORADA 2026 • HORA DE SANTIAGO')).toBeTruthy();
  expect(screen.queryByText('GP de otro año')).toBeNull();
});

test('una consulta anterior tardía no reemplaza datos ni procedencia del año elegido', async () => {
  let release;
  global.fetch.mockImplementation(url => url.endsWith('/2026.json')
    ? new Promise(resolve => { release = resolve; }) : respond(url));
  openCalendar();
  await waitFor(() => expect(release).toEqual(expect.any(Function)));
  await select('2025');
  await screen.findByText('GP histórico');
  await act(async () => { release(okResponse(raceResponse([calendarRace()]))); });
  expect(screen.getByText('GP histórico')).toBeTruthy();
  expect(screen.queryByText('GP de prueba')).toBeNull();
  expect(screen.getByText('Procedencia: API Jolpica')).toBeTruthy();
  expect(screen.getByText('TEMPORADA 2025 • HORA DE SANTIAGO')).toBeTruthy();
});

test('las propiedades ausentes se explican como información parcial, sin completar horarios', async () => {
  global.fetch.mockResolvedValue(okResponse(raceResponse([calendarRace({ time: undefined, date: undefined })])));
  openCalendar();
  await screen.findByText('GP de prueba');
  expect(screen.getByText('Información parcial: algunos datos u horarios no están publicados.')).toBeTruthy();
  expect(screen.getByText('Hora por confirmar')).toBeTruthy();
  expect(screen.getByText('Fecha por confirmar')).toBeTruthy();
});
