import React from 'react';
import { Animated } from 'react-native';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ClasificacionScreen from '../../src/features/standings/screens/ClasificacionScreen';
import F1DataService from '../../src/core/services/F1DataService';
import LocalStorageManager from '../../src/core/storage/LocalStorageManager';
import { driverStanding, constructorStanding, standingsResponse, okStandings } from '../fixtures/jolpicaStandings';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return { Ionicons: ({ name }) => <Text>{name}</Text> };
});
// Servicios, modelos, hook y componentes reales; sin solicitudes HTTP reales.
const originalFetch = global.fetch;
const read = AsyncStorage.getItem.getMockImplementation();
const write = AsyncStorage.setItem.getMockImplementation();
const now = Date.parse('2026-11-02T12:00:00Z');
const driverKey = year => `@f1fan_cache_jolpica_v2_driver_standings_${year}`;
const teamKey = year => `@f1fan_cache_jolpica_v2_constructor_standings_${year}`;
function respond(url) {
  if (url.includes('/seasons.json')) return Promise.resolve(okStandings({ MRData: {
    total: '3', SeasonTable: { Seasons: ['2026', '2025', '2024'].map(season => ({ season })) },
  } }));
  const [, season, kind] = url.match(/\/(\d{4})\/(driver|constructor)standings.json/);
  const data = kind === 'driver'
    ? [driverStanding({ Driver: { driverId: `piloto_${season}`, permanentNumber: '81', givenName: 'Ana', familyName: season === '2026' ? 'Actual' : `Piloto${season}`, code: 'ANA' } })]
    : [constructorStanding({ Constructor: { constructorId: `equipo_${season}`, name: `Equipo ${season}` } })];
  return Promise.resolve(okStandings(standingsResponse(kind, data, { season })));
}
function open(route) {
  const navigation = { navigate: jest.fn(), addListener: jest.fn(() => jest.fn()) };
  return { ...render(<ClasificacionScreen navigation={navigation} route={route} />), navigation };
}
async function select(year) {
  fireEvent.press(screen.getByRole('button', { name: 'Seleccionar temporada de clasificación' }));
  fireEvent.press(await within(screen.getByLabelText('Temporadas disponibles')).findByRole('button', { name: `Temporada ${year}` }));
}
beforeEach(async () => {
  jest.clearAllMocks();
  AsyncStorage.getItem.mockImplementation(read);
  AsyncStorage.setItem.mockImplementation(write);
  await AsyncStorage.clear();
  jest.spyOn(Date, 'now').mockReturnValue(now);
  jest.spyOn(Animated, 'timing').mockImplementation(jest.requireActual('react-native/Libraries/Animated/AnimatedMock').default.timing);
  F1DataService.isOfflineMode = false;
  F1DataService.listeners = [];
  global.fetch = jest.fn(respond);
});
afterEach(() => { jest.restoreAllMocks(); global.fetch = originalFetch; });

test('al reabrir sin conexión unifica procedencia y fecha compartidas sin duplicar mensajes', async () => {
  const first = open();
  await screen.findByText('A. ACTUAL');
  expect(screen.getByText('Procedencia: API Jolpica · ronda 20')).toBeTruthy();
  expect(screen.getAllByText('Guardado local: 2026-11-02 09:00 (Santiago)')).toHaveLength(1);
  first.unmount();
  global.fetch.mockClear().mockRejectedValue(new Error('Sin conexión'));
  open();
  await screen.findByText('A. ACTUAL');
  expect(screen.getAllByText('Procedencia: copia local vigente · ronda 20')).toHaveLength(1);
  expect(screen.getAllByText('Guardado local: 2026-11-02 09:00 (Santiago)')).toHaveLength(1);
  expect(screen.getAllByText('La copia local no confirma cambios recientes en Jolpica.')).toHaveLength(1);
  expect(screen.queryByText(/Pilotos · Jolpica|Constructores · Procedencia/)).toBeNull();
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each(['ambas', 'solo pilotos', 'solo constructores', 'vacías'])('restaura la temporada sin lista remota cuando existen copias %s', async available => {
  Date.now.mockReturnValue(now - 7200000);
  await F1DataService.getChampionshipStandings('2025');
  if (available === 'solo pilotos') await AsyncStorage.removeItem(teamKey('2025'));
  if (available === 'solo constructores') await AsyncStorage.removeItem(driverKey('2025'));
  if (available === 'vacías') {
    await LocalStorageManager.guardarCache('jolpica_v2_driver_standings_2025', []);
    await LocalStorageManager.guardarCache('jolpica_v2_constructor_standings_2025', []);
  }
  Date.now.mockReturnValue(now);
  await LocalStorageManager.guardarTemporadaSeleccionada('clasificacion', '2025');
  global.fetch.mockClear().mockRejectedValue(new Error('Sin conexión'));
  const view = open();
  await screen.findByText(/Se conserva la temporada guardada con copia local/);
  await waitFor(() => expect(screen.queryByText('Consultando posiciones...')).toBeNull());
  expect(screen.getByText('CAMPEONATO MUNDIAL 2025')).toBeTruthy();
  const label = available === 'solo constructores' ? 'Constructores' : 'Pilotos';
  expect(screen.getByText(available === 'ambas' || available === 'vacías'
    ? `Procedencia: copia local vencida${available === 'vacías' ? '' : ' · ronda 20'}`
    : `${label}: copia local vencida · ronda 20`)).toBeTruthy();
  expect(global.fetch.mock.calls.some(([url]) => url.includes('/2026/'))).toBe(false);
  expect(await AsyncStorage.getItem('@f1fan_standings_season')).toBe('2025');
  if (available === 'vacías') {
    expect(screen.getByText('No hay clasificación disponible para esta temporada.')).toBeTruthy();
  } else if (available === 'solo constructores') {
    expect(screen.getByText('Pilotos: sin copia local válida')).toBeTruthy();
    fireEvent.press(screen.getByText('CONSTRUCTORES'));
    expect(screen.getByText('Equipo 2025')).toBeTruthy();
  } else {
    fireEvent.press(await screen.findByText('A. PILOTO2025'));
    expect(view.navigation.navigate).toHaveBeenCalledWith('PerfilPiloto', { driverId: 81, driver: expect.objectContaining({ season: '2025', driverId: 'piloto_2025' }) });
  }
});

test('la copia de Calendario o una clasificación corrupta no acreditan la preferencia de Clasificación', async () => {
  await LocalStorageManager.guardarTemporadaSeleccionada('clasificacion', '2025');
  await AsyncStorage.setItem(driverKey('2025'), '{roto');
  await LocalStorageManager.guardarCache('jolpica_v1_calendar_2025', []);
  global.fetch.mockRejectedValue(new Error('Sin conexión'));
  open();
  await screen.findByText(/No se pudo validar la temporada guardada/);
  await screen.findByText('Sin copia local válida para esta temporada.');
  expect(screen.getByText('CAMPEONATO MUNDIAL 2026')).toBeTruthy();
  expect(screen.queryByText('A. PILOTO2025')).toBeNull();
  expect(await AsyncStorage.getItem('@f1fan_standings_season')).toBe('2025');
});

test.each(['driver', 'constructor'])('si falla %s se conservan los metadatos y la tabla disponible de forma independiente', async failedKind => {
  Date.now.mockReturnValue(now - 7200000);
  await F1DataService.getChampionshipStandings('2026');
  Date.now.mockReturnValue(now);
  global.fetch.mockImplementation(url => url.includes(`/${failedKind}standings`)
    ? Promise.resolve({ ok: false, status: 503 }) : respond(url));
  open();
  await screen.findByText('A. ACTUAL');
  const stale = failedKind === 'driver' ? 'Pilotos' : 'Constructores';
  const api = failedKind === 'driver' ? 'Constructores' : 'Pilotos';
  expect(screen.getByText(`${stale}: copia local vencida · ronda 20`)).toBeTruthy();
  expect(screen.getByText(`Guardado local (${stale}): 2026-11-02 07:00 (Santiago)`)).toBeTruthy();
  expect(screen.getByText(`${api}: API Jolpica · ronda 20`)).toBeTruthy();
  expect(screen.queryByText(`Guardado local (${api}): 2026-11-02 07:00 (Santiago)`)).toBeNull();
});

test('Actualizar omite el TTL; el fallo mantiene las dos copias y la recuperación vuelve a consultar', async () => {
  const service = jest.spyOn(F1DataService, 'getChampionshipStandings');
  open();
  await screen.findByText('A. ACTUAL');
  const before = await AsyncStorage.getItem(driverKey('2026'));
  global.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
  fireEvent.press(screen.getByRole('button', { name: 'Actualizar clasificación' }));
  await screen.findByText('No se pudo actualizar. Se muestran los últimos datos guardados.');
  expect(screen.getByText('A. ACTUAL')).toBeTruthy();
  expect(screen.getByText('Procedencia: copia local vigente · ronda 20')).toBeTruthy();
  expect(await AsyncStorage.getItem(driverKey('2026'))).toBe(before);
  expect(service).toHaveBeenLastCalledWith('2026', { forceRefresh: true });
  expect(global.fetch).toHaveBeenCalledTimes(4);
  expect(screen.queryByText(/Failed to fetch|TypeError/)).toBeNull();
  const failed = await service.mock.results.at(-1).value;
  expect(failed.drivers.error).toBe('Failed to fetch');
  expect(failed.teams.error).toBe('Failed to fetch');
  global.fetch.mockImplementation(respond);
  fireEvent.press(screen.getByRole('button', { name: 'Actualizar clasificación' }));
  await screen.findByText('Procedencia: API Jolpica · ronda 20');
  expect(screen.queryByText('No se pudo actualizar. Se muestran los últimos datos guardados.')).toBeNull();
  expect(global.fetch).toHaveBeenCalledTimes(6);
});

test('fallar el guardado de pilotos no anuncia disponibilidad offline y no afecta constructores', async () => {
  AsyncStorage.setItem.mockImplementation((key, value) => key === driverKey('2026')
    ? Promise.reject(new Error('Sin espacio')) : write(key, value));
  open();
  await screen.findByText('A. ACTUAL');
  expect(screen.getByText('Pilotos: No se pudo guardar esta respuesta para consultarla sin conexión.')).toBeTruthy();
  expect(screen.queryByText('Guardado local (Pilotos): 2026-11-02 09:00 (Santiago)')).toBeNull();
  expect(screen.getByText('Guardado local (Constructores): 2026-11-02 09:00 (Santiago)')).toBeTruthy();
});

test('la actualización conserva la pestaña y búsqueda, sin consultar al filtrar', async () => {
  open();
  await screen.findByText('A. ACTUAL');
  fireEvent.press(screen.getByText('CONSTRUCTORES'));
  fireEvent.changeText(screen.getByLabelText('Filtrar tabla de clasificación'), 'Equipo');
  expect(screen.getByText('Equipo 2026')).toBeTruthy();
  expect(global.fetch).toHaveBeenCalledTimes(2);
  fireEvent.press(screen.getByRole('button', { name: 'Actualizar clasificación' }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(4));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Actualizar clasificación' }).props.accessibilityState.busy).toBe(false));
  expect(screen.getByLabelText('Filtrar tabla de clasificación').props.value).toBe('Equipo');
  expect(screen.getByText('Equipo 2026')).toBeTruthy();
});

test.each(['success', 'error'])('la respuesta tardía %s no reemplaza datos ni metadatos del último año', async kind => {
  const pending = [];
  global.fetch.mockImplementation(url => url.includes('/2025/')
    ? new Promise(resolve => pending.push({ url, resolve })) : respond(url));
  open();
  await screen.findByText('A. ACTUAL');
  await select('2025');
  await waitFor(() => expect(pending).toHaveLength(2));
  await select('2024');
  await screen.findByText('A. PILOTO2024');
  await act(async () => { await Promise.all(pending.map(async ({ url, resolve }) => resolve(kind === 'success'
    ? await respond(url) : { ok: false, status: 503 }))); });
  expect(screen.getByText('CAMPEONATO MUNDIAL 2024')).toBeTruthy();
  expect(screen.getByText('A. PILOTO2024')).toBeTruthy();
  expect(screen.queryByText('A. PILOTO2025')).toBeNull();
  expect(screen.getByText('Procedencia: API Jolpica · ronda 20')).toBeTruthy();
  expect(screen.queryByText(/HTTP 503/)).toBeNull();
});

test('una validación local tardía no revierte una selección manual mientras falla la lista remota', async () => {
  await LocalStorageManager.guardarTemporadaSeleccionada('clasificacion', '2025');
  await F1DataService.getChampionshipStandings('2025');
  let releaseRead;
  let listAttempts = 0;
  AsyncStorage.getItem.mockImplementation(key => key === driverKey('2025')
    ? new Promise(resolve => { releaseRead = resolve; }) : read(key));
  global.fetch.mockImplementation(url => url.includes('/seasons.json') && ++listAttempts === 1
    ? Promise.reject(new Error('Sin conexión')) : respond(url));
  const service = jest.spyOn(F1DataService, 'getChampionshipStandings');
  open();
  await waitFor(() => expect(releaseRead).toEqual(expect.any(Function)));
  await select('2024');
  await screen.findByText('A. PILOTO2024');
  await act(async () => { releaseRead(await read(driverKey('2025'))); });
  expect(screen.getByText('CAMPEONATO MUNDIAL 2024')).toBeTruthy();
  expect(service.mock.calls).toEqual([['2024']]);
  expect(await AsyncStorage.getItem('@f1fan_standings_season')).toBe('2024');
});

test('dos actualizaciones simultáneas y foco comparten la carga en curso', async () => {
  const view = open();
  await screen.findByText('A. ACTUAL');
  const pending = [];
  global.fetch.mockClear().mockImplementation(url => new Promise(resolve => pending.push({ url, resolve })));
  const button = screen.getByRole('button', { name: 'Actualizar clasificación' });
  fireEvent.press(button);
  fireEvent.press(button);
  const focus = view.navigation.addListener.mock.calls.at(-1)[1];
  let focused;
  act(() => { focused = focus(); });
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => {
    await Promise.all(pending.map(async ({ url, resolve }) => resolve(await respond(url))));
    await focused;
  });
  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect(screen.getByText('A. ACTUAL')).toBeTruthy();
});

test('el único botón de actualización está en el resumen entre selector y buscador', async () => {
  const view = open();
  const summary = screen.getByTestId('standings-status');
  expect(within(summary).getByRole('button', { name: 'Actualizar clasificación' }).props.accessibilityState.disabled).toBe(true);
  await screen.findByText('A. ACTUAL');
  expect(screen.getAllByRole('button', { name: 'Actualizar clasificación' })).toHaveLength(1);
  expect(within(summary).getByRole('button', { name: 'Actualizar clasificación' }).props.accessibilityState.disabled).toBe(false);
  const containsLabel = (node, label) => node && typeof node === 'object'
    && (node.props?.accessibilityLabel === label || node.children?.some(child => containsLabel(child, label)));
  const children = view.toJSON().children;
  const selector = children.findIndex(node => containsLabel(node, 'Seleccionar temporada de clasificación'));
  const status = children.findIndex(node => node.props?.testID === 'standings-status');
  const search = children.findIndex(node => containsLabel(node, 'Filtrar tabla de clasificación'));
  expect(selector).toBeGreaterThanOrEqual(0);
  expect(status).toBeGreaterThan(selector);
  expect(search).toBeGreaterThan(status);
});

test('copias locales del mismo origen con fechas distintas mantienen sus dos fechas identificadas', async () => {
  await F1DataService.getChampionshipStandings('2026');
  const driverCopy = JSON.parse(await AsyncStorage.getItem(driverKey('2026')));
  await AsyncStorage.setItem(driverKey('2026'), JSON.stringify({ ...driverCopy, timestamp: now - 60000 }));
  global.fetch.mockClear().mockRejectedValue(new Error('Sin conexión'));
  open();
  await screen.findByText('A. ACTUAL');
  expect(screen.getByText('Pilotos: copia local vigente · ronda 20')).toBeTruthy();
  expect(screen.getByText('Constructores: copia local vigente · ronda 20')).toBeTruthy();
  expect(screen.getByText('Guardado local (Pilotos): 2026-11-02 08:59 (Santiago)')).toBeTruthy();
  expect(screen.getByText('Guardado local (Constructores): 2026-11-02 09:00 (Santiago)')).toBeTruthy();
  expect(screen.queryByText('Procedencia: copia local vigente · ronda 20')).toBeNull();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('compartir origen y fecha no oculta las rondas distintas de cada tabla', async () => {
  await F1DataService.getChampionshipStandings('2026');
  const teamCopy = JSON.parse(await AsyncStorage.getItem(teamKey('2026')));
  teamCopy.data[0].round = '19';
  await AsyncStorage.setItem(teamKey('2026'), JSON.stringify(teamCopy));
  open();
  await screen.findByText('A. ACTUAL');
  expect(screen.getAllByText('Procedencia: copia local vigente')).toHaveLength(1);
  expect(screen.getByText('Rondas: pilotos 20 · constructores 19')).toBeTruthy();
  expect(screen.getAllByText('Guardado local: 2026-11-02 09:00 (Santiago)')).toHaveLength(1);
});

test('un mismo aviso de escritura aparece una sola vez y no anuncia fecha local', async () => {
  AsyncStorage.setItem.mockImplementation((key, value) => key.startsWith('@f1fan_cache_jolpica_v2_')
    ? Promise.reject(new Error('Sin espacio')) : write(key, value));
  open();
  await screen.findByText('A. ACTUAL');
  expect(screen.getByText('Procedencia: API Jolpica · ronda 20')).toBeTruthy();
  expect(screen.getAllByText('No se pudo guardar esta respuesta para consultarla sin conexión.')).toHaveLength(1);
  expect(screen.queryByText(/Guardado local/)).toBeNull();
});

test('los campos desconocidos se mantienen y el aviso parcial identifica solo pilotos', async () => {
  global.fetch.mockImplementation(url => url.includes('/driverstandings')
    ? Promise.resolve(okStandings(standingsResponse('driver', [driverStanding({ points: undefined, wins: undefined })]))) : respond(url));
  open();
  await screen.findByText('A. PRUEBA');
  expect(screen.getByText('Pilotos: Información parcial: hay campos no publicados.')).toBeTruthy();
  expect(screen.queryByText('Constructores: Información parcial: hay campos no publicados.')).toBeNull();
  expect(screen.getAllByText('No disponible').length).toBeGreaterThan(0);
});

test('dos guardados del mismo minuto se agrupan aunque sus milisegundos sean distintos', async () => {
  await F1DataService.getChampionshipStandings('2026');
  const teamCopy = JSON.parse(await AsyncStorage.getItem(teamKey('2026')));
  teamCopy.timestamp += 1;
  Date.now.mockReturnValue(now + 1000);
  await AsyncStorage.setItem(teamKey('2026'), JSON.stringify(teamCopy));
  open();
  await screen.findByText('A. ACTUAL');
  expect(screen.getAllByText('Procedencia: copia local vigente · ronda 20')).toHaveLength(1);
  expect(screen.getAllByText('Guardado local: 2026-11-02 09:00 (Santiago)')).toHaveLength(1);
  expect(screen.queryByText('Guardado local (Constructores): 2026-11-02 09:00 (Santiago)')).toBeNull();
});

test.each([
  ['driver', true], ['constructor', true], ['driver', false], ['constructor', false],
])('el error de %s con respaldo=%s muestra un aviso propio sin exponer el detalle técnico', async (kind, hasBackup) => {
  await F1DataService.getChampionshipStandings('2026');
  const key = kind === 'driver' ? driverKey('2026') : teamKey('2026');
  if (!hasBackup) await AsyncStorage.removeItem(key);
  const before = await AsyncStorage.getItem(key);
  Date.now.mockReturnValue(now + 7200000);
  global.fetch.mockImplementation(url => url.includes(`/${kind}standings`)
    ? Promise.reject(new TypeError('Failed to fetch')) : respond(url));
  const service = jest.spyOn(F1DataService, 'getChampionshipStandings');
  open();
  const label = kind === 'driver' ? 'Pilotos' : 'Constructores';
  const other = kind === 'driver' ? 'Constructores' : 'Pilotos';
  const message = hasBackup
    ? 'No se pudo actualizar. Se muestran los últimos datos guardados.'
    : 'No se pudo actualizar. Los datos no están disponibles.';
  await screen.findByText(`${label}: ${message}`);
  expect(screen.queryByText(`${other}: ${message}`)).toBeNull();
  expect(screen.queryByText(/Failed to fetch|TypeError|Jolpica HTTP/)).toBeNull();
  expect(await AsyncStorage.getItem(key)).toBe(before);
  const result = await service.mock.results[0].value;
  const failed = kind === 'driver' ? result.drivers : result.teams;
  const available = kind === 'driver' ? result.teams : result.drivers;
  expect(failed.error).toBe('Failed to fetch'); // Se conserva la causa para depuración.
  expect(failed.data).toHaveLength(hasBackup ? 1 : 0);
  expect(available).toMatchObject({ origin: 'api', error: null });
  expect(available.data).toHaveLength(1);
});

test('sin copias de ninguna tabla informa indisponibilidad sin anunciar datos guardados', async () => {
  global.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
  open();
  await screen.findByText('No se pudo actualizar. Los datos no están disponibles.');
  expect(screen.getAllByText('No se pudo actualizar. Los datos no están disponibles.')).toHaveLength(1);
  expect(screen.getByText('Sin copia local válida para esta temporada.')).toBeTruthy();
  expect(screen.queryByText(/Failed to fetch|TypeError|Se muestran los últimos datos guardados/)).toBeNull();
  expect(screen.queryByText('A. ACTUAL')).toBeNull();
});

test('una copia vacía no anuncia participantes de respaldo y conserva su estado vacío al fallar la actualización', async () => {
  global.fetch.mockResolvedValue(okStandings({ MRData: { total: '0', StandingsTable: { StandingsLists: [] } } }));
  await F1DataService.getChampionshipStandings('2026');
  Date.now.mockReturnValue(now + 7200000);
  global.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
  open();
  await screen.findByText('No se pudo actualizar. La última copia guardada no contiene clasificaciones.');
  expect(screen.getByText('No hay clasificación disponible para esta temporada.')).toBeTruthy();
  expect(screen.getByText('Procedencia: copia local vencida')).toBeTruthy();
  expect(screen.queryByText(/Failed to fetch|Se muestran los últimos datos guardados/)).toBeNull();
});

test('un fallo inesperado de la consulta general tampoco expone su mensaje técnico', async () => {
  const service = jest.spyOn(F1DataService, 'getChampionshipStandings')
    .mockRejectedValueOnce(new TypeError('Failed to fetch'));
  open();
  await screen.findByText('Los datos de clasificación no están disponibles. Inténtalo de nuevo.');
  expect(screen.queryByText(/Failed to fetch|TypeError|Se muestran los últimos datos guardados/)).toBeNull();
  await expect(service.mock.results[0].value).rejects.toThrow('Failed to fetch');
});
