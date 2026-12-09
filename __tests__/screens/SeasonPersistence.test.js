import React from 'react';
import { Animated } from 'react-native';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CalendarioScreen from '../../src/features/races/screens/CalendarioScreen';
import ClasificacionScreen from '../../src/features/standings/screens/ClasificacionScreen';
import F1DataService from '../../src/core/services/F1DataService';
import { calendarRace } from '../fixtures/calendar';
import { raceResponse, okResponse } from '../fixtures/jolpica';
import { driverStanding, secondDriverStanding, constructorStanding, standingsResponse } from '../fixtures/jolpicaStandings';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return { Ionicons: ({ name }) => <Text>{name}</Text> };
});

// Componentes, hook, adaptadores y servicios reales. Solo almacenamiento nativo,
// HTTP, reloj y animaciones se controlan; ningún test consulta Jolpica por red.
const originalFetch = global.fetch;
const cases = [
  { name: 'Calendario', Component: CalendarioScreen, key: '@f1fan_calendar_season',
    selector: 'Seleccionar temporada del calendario', service: 'getCalendarSnapshot',
    content: year => `GP ${year}`, loading: 'Cargando calendario de carreras...' },
  { name: 'Clasificación', Component: ClasificacionScreen, key: '@f1fan_standings_season',
    selector: 'Seleccionar temporada de clasificación', service: 'getChampionshipStandings',
    content: year => `Equipo ${year}`, loading: 'Consultando posiciones...' },
];
const years = ['2026', '2025', '2024', '1950'];
function respond(url) {
  if (url.includes('/seasons.json')) return Promise.resolve(okResponse({ MRData: {
    total: String(years.length), SeasonTable: { Seasons: years.map(season => ({ season })) },
  } }));
  const calendar = url.match(/\/(\d{4})\.json$/);
  if (calendar) {
    const year = calendar[1];
    return Promise.resolve(okResponse(raceResponse([calendarRace({
      season: year, raceName: `GP ${year}`, date: `${year}-11-08`,
    })])));
  }
  const standings = url.match(/\/(\d{4})\/(driver|constructor)standings.json/);
  if (standings) {
    const [, season, kind] = standings;
    const entries = kind === 'driver' ? [
      driverStanding({ Constructors: [{ constructorId: 'equipo_prueba', name: `Equipo ${season}` }] }),
      secondDriverStanding(),
    ] : [constructorStanding()];
    return Promise.resolve(okResponse(standingsResponse(kind, entries, { season })));
  }
  throw new Error(`Endpoint inesperado: ${url}`);
}
function open(config, route) {
  const navigation = { navigate: jest.fn(), addListener: jest.fn(() => jest.fn()) };
  const { Component } = config;
  return { ...render(<Component navigation={navigation} route={route} />), navigation };
}
async function select(config, year) {
  fireEvent.press(screen.getByRole('button', { name: config.selector }));
  fireEvent.press(await within(screen.getByLabelText('Temporadas disponibles'))
    .findByRole('button', { name: `Temporada ${year}` }));
}
beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-01T01:00:00Z')); // Santiago sigue en 2026.
  jest.spyOn(Animated, 'timing').mockImplementation(
    jest.requireActual('react-native/Libraries/Animated/AnimatedMock').default.timing,
  );
  F1DataService.isOfflineMode = false;
  F1DataService.calendarWarning = null;
  F1DataService.listeners = [];
  global.fetch = jest.fn(respond);
});
afterEach(() => { jest.restoreAllMocks(); global.fetch = originalFetch; });

describe.each(cases)('$name: preferencia persistente', config => {
  test('sin preferencia consulta una sola vez el año de Santiago y no consulta la lista de años', async () => {
    const service = jest.spyOn(F1DataService, config.service);
    open(config);
    expect(screen.getByText(config.loading)).toBeTruthy();
    await screen.findByText(config.content('2026'));
    expect(service.mock.calls).toEqual([['2026']]);
    expect(global.fetch.mock.calls.some(([url]) => url.includes('/seasons.json'))).toBe(false);
    expect(await AsyncStorage.getItem(config.key)).toBeNull();
  });

  test('guarda la elección y la restaura al desmontar y abrir, sin consultar primero el año actual', async () => {
    const service = jest.spyOn(F1DataService, config.service);
    const first = open(config);
    await screen.findByText(config.content('2026'));
    await select(config, '2025');
    await screen.findByText(config.content('2025'));
    await waitFor(async () => expect(await AsyncStorage.getItem(config.key)).toBe('2025'));
    first.unmount();
    service.mockClear();
    global.fetch.mockClear();
    open(config);
    await screen.findByText(config.content('2025'));
    expect(service.mock.calls).toEqual([['2025']]);
    expect(screen.getByText('Temporada 2025')).toBeTruthy();
    expect(global.fetch).not.toHaveBeenCalled(); // Datos y lista reutilizan las cachés reales.
  });

  test('elegir el año ya visible también guarda la preferencia sin repetir la consulta deportiva', async () => {
    const service = jest.spyOn(F1DataService, config.service);
    open(config);
    await screen.findByText(config.content('2026'));
    await select(config, '2026');
    await waitFor(async () => expect(await AsyncStorage.getItem(config.key)).toBe('2026'));
    expect(service.mock.calls).toEqual([['2026']]);
    expect(screen.queryByText('Selecciona una temporada')).toBeNull();
  });

  test.each(['abc', '1949', '19000'])('descarta el valor inválido %s sin inventar años ni sobrescribirlo', async value => {
    await AsyncStorage.setItem(config.key, value);
    const service = jest.spyOn(F1DataService, config.service);
    open(config);
    await screen.findByText(config.content('2026'));
    expect(service.mock.calls).toEqual([['2026']]);
    expect(await AsyncStorage.getItem(config.key)).toBe(value);
    expect(global.fetch.mock.calls.some(([url]) => url.includes('/seasons.json'))).toBe(false);
  });

  test('una temporada válida pero no publicada vuelve al año actual', async () => {
    await AsyncStorage.setItem(config.key, '2023');
    const service = jest.spyOn(F1DataService, config.service);
    open(config);
    await screen.findByText(config.content('2026'));
    expect(screen.getByText('La temporada guardada no está disponible. Se usa el año actual.')).toBeTruthy();
    expect(service.mock.calls).toEqual([['2026']]);
    expect(global.fetch.mock.calls.filter(([url]) => url.includes('/seasons.json'))).toHaveLength(1);
  });

  test('un fallo leyendo preferencias informa y permite consultar el año actual', async () => {
    const read = AsyncStorage.getItem.getMockImplementation();
    AsyncStorage.getItem.mockImplementation(key => key === config.key
      ? Promise.reject(new Error('Almacenamiento bloqueado')) : read(key));
    open(config);
    await screen.findByText(config.content('2026'));
    expect(screen.getByText('No se pudo leer la temporada guardada. Se usa el año actual.')).toBeTruthy();
    expect(AsyncStorage.setItem.mock.calls.some(([key]) => key === config.key)).toBe(false);
    AsyncStorage.getItem.mockImplementation(read);
  });

  test('un fallo al guardar mantiene el año visible e informa que no persistió', async () => {
    await AsyncStorage.setItem(config.key, '2026');
    open(config);
    await screen.findByText(config.content('2026'));
    const write = AsyncStorage.setItem.getMockImplementation();
    AsyncStorage.setItem.mockImplementation((key, value) => key === config.key
      ? Promise.reject(new Error('Sin espacio')) : write(key, value));
    await select(config, '2025');
    await screen.findByText(config.content('2025'));
    expect(screen.getByText('No se pudo guardar la temporada. La selección se conserva solo durante esta sesión.')).toBeTruthy();
    expect(await AsyncStorage.getItem(config.key)).toBe('2026');
    AsyncStorage.setItem.mockImplementation(write);
  });

  test('si falla la validación HTTP conserva la preferencia para otra apertura y no consulta el año sin validar', async () => {
    await AsyncStorage.setItem(config.key, '2025');
    global.fetch.mockImplementation(url => url.includes('/seasons.json')
      ? Promise.resolve({ ok: false, status: 503 }) : respond(url));
    const service = jest.spyOn(F1DataService, config.service);
    const first = open(config);
    await screen.findByText(config.content('2026'));
    expect(screen.getByText(/No se pudo validar la temporada guardada/)).toBeTruthy();
    expect(await AsyncStorage.getItem(config.key)).toBe('2025');
    expect(service.mock.calls).toEqual([['2026']]);
    first.unmount();
    global.fetch.mockImplementation(respond);
    open(config);
    await screen.findByText(config.content('2025'));
  });

  test('la lista vacía no valida una temporada guardada y mantiene el comportamiento predeterminado', async () => {
    await AsyncStorage.setItem(config.key, '2025');
    global.fetch.mockImplementation(url => url.includes('/seasons.json')
      ? Promise.resolve(okResponse({ MRData: { total: '0', SeasonTable: { Seasons: [] } } })) : respond(url));
    const service = jest.spyOn(F1DataService, config.service);
    open(config);
    await screen.findByText(config.content('2026'));
    expect(service.mock.calls).toEqual([['2026']]);
    expect(await AsyncStorage.getItem(config.key)).toBe('2025');
  });

  test('una lectura tardía no revierte una elección manual ni causa una consulta al año anterior', async () => {
    const read = AsyncStorage.getItem.getMockImplementation();
    let resolveRead;
    AsyncStorage.getItem.mockImplementation(key => key === config.key
      ? new Promise(resolve => { resolveRead = resolve; }) : read(key));
    const service = jest.spyOn(F1DataService, config.service);
    open(config);
    expect(service).not.toHaveBeenCalled();
    await select(config, '2024');
    await screen.findByText(config.content('2024'));
    await act(async () => { resolveRead('2025'); });
    expect(screen.getByText('Temporada 2024')).toBeTruthy();
    expect(service.mock.calls).toEqual([['2024']]);
    AsyncStorage.getItem.mockImplementation(read);
    expect(await AsyncStorage.getItem(config.key)).toBe('2024');
  });

  test('comparte la consulta de años entre restauración y selector y después permite cambiar el año', async () => {
    await AsyncStorage.setItem(config.key, '2025');
    let release;
    global.fetch.mockImplementation(url => url.includes('/seasons.json')
      ? new Promise(resolve => { release = async () => resolve(await respond(url)); }) : respond(url));
    const service = jest.spyOn(F1DataService, config.service);
    open(config);
    await waitFor(() => expect(release).toBeDefined());
    fireEvent.press(screen.getByRole('button', { name: config.selector }));
    expect(screen.getByText('Cargando temporadas...')).toBeTruthy();
    expect(service).not.toHaveBeenCalled();
    await act(async () => { await release(); });
    await screen.findByText(config.content('2025'));
    expect(global.fetch.mock.calls.filter(([url]) => url.includes('/seasons.json'))).toHaveLength(1);
    fireEvent.press(within(screen.getByLabelText('Temporadas disponibles')).getByRole('button', { name: 'Temporada 2024' }));
    await screen.findByText(config.content('2024'));
    expect(service.mock.calls).toEqual([['2025'], ['2024']]);
  });

  test('desmontar durante la validación no carga datos ni cambia la preferencia al llegar la respuesta', async () => {
    await AsyncStorage.setItem(config.key, '2025');
    let release;
    global.fetch.mockImplementation(url => url.includes('/seasons.json')
      ? new Promise(resolve => { release = async () => resolve(await respond(url)); }) : respond(url));
    const service = jest.spyOn(F1DataService, config.service);
    const view = open(config);
    await waitFor(() => expect(release).toBeDefined());
    view.unmount();
    await act(async () => { await release(); });
    expect(service).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(config.key)).toBe('2025');
  });
});

test('Calendario y Clasificación restauran preferencias distintas sin sincronizar años entre pantallas', async () => {
  await AsyncStorage.setItem(cases[0].key, '2025');
  await AsyncStorage.setItem(cases[1].key, '2024');
  const calendar = open(cases[0]);
  await screen.findByText('GP 2025');
  calendar.unmount();
  open(cases[1]);
  await screen.findByText('Equipo 2024');
  expect(await AsyncStorage.getItem(cases[0].key)).toBe('2025');
  expect(await AsyncStorage.getItem(cases[1].key)).toBe('2024');
});

test('la temporada explícita de navegación gana a la guardada sin sobrescribir la preferencia', async () => {
  await AsyncStorage.setItem(cases[1].key, '2025');
  const service = jest.spyOn(F1DataService, 'getChampionshipStandings');
  open(cases[1], { params: { season: '2024' } });
  await screen.findByText('Equipo 2024');
  expect(service.mock.calls).toEqual([['2024']]);
  expect(await AsyncStorage.getItem(cases[1].key)).toBe('2025');
  expect(global.fetch.mock.calls.some(([url]) => url.includes('/seasons.json'))).toBe(false);
});

test('un cambio de ruta durante la restauración gana a la respuesta tardía', async () => {
  await AsyncStorage.setItem(cases[1].key, '2025');
  let release;
  global.fetch.mockImplementation(url => url.includes('/seasons.json')
    ? new Promise(resolve => { release = async () => resolve(await respond(url)); }) : respond(url));
  const service = jest.spyOn(F1DataService, 'getChampionshipStandings');
  const view = open(cases[1]);
  await waitFor(() => expect(release).toBeDefined());
  view.rerender(<ClasificacionScreen navigation={view.navigation} route={{ params: { season: '2024' } }} />);
  await screen.findByText('Equipo 2024');
  await act(async () => { await release(); });
  expect(screen.getByText('Temporada 2024')).toBeTruthy();
  expect(service.mock.calls).toEqual([['2024']]);
});
