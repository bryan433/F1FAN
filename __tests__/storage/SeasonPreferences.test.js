import AsyncStorage from '@react-native-async-storage/async-storage';
import LocalStorageManager from '../../src/core/storage/LocalStorageManager';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

beforeEach(async () => { jest.clearAllMocks(); await AsyncStorage.clear(); });
afterEach(() => jest.restoreAllMocks());

test('guarda temporadas independientes sin modificar favoritos ni ajustes', async () => {
  await AsyncStorage.setItem('@f1fan_favorite_drivers', '[{"driverId":"piloto_prueba"}]');
  await AsyncStorage.setItem('@f1fan_user_settings', '{"modoExperto":true}');
  await LocalStorageManager.guardarTemporadaSeleccionada('calendario', 2025);
  await LocalStorageManager.guardarTemporadaSeleccionada('clasificacion', '2024');
  await LocalStorageManager.guardarTemporadaSeleccionada('historico', '1950');
  expect(await LocalStorageManager.obtenerTemporadaSeleccionada('calendario')).toBe('2025');
  expect(await LocalStorageManager.obtenerTemporadaSeleccionada('clasificacion')).toBe('2024');
  expect(await LocalStorageManager.obtenerTemporadaSeleccionada('historico')).toBe('1950');
  expect(await AsyncStorage.getItem('@f1fan_history_season')).toBe('1950');
  expect(await AsyncStorage.getItem('@f1fan_calendar_season')).toBe('2025');
  expect(await AsyncStorage.getItem('@f1fan_standings_season')).toBe('2024');
  expect(await AsyncStorage.getItem('@f1fan_favorite_drivers')).toBe('[{"driverId":"piloto_prueba"}]');
  expect(await AsyncStorage.getItem('@f1fan_user_settings')).toBe('{"modoExperto":true}');
});

test.each([null, '', 'abc', '1949', '2025.5', '{"year":2025}'])('ignora una preferencia ausente o inválida: %s', async raw => {
  if (raw !== null) await AsyncStorage.setItem('@f1fan_calendar_season', raw);
  AsyncStorage.setItem.mockClear();
  expect(await LocalStorageManager.obtenerTemporadaSeleccionada('calendario')).toBeNull();
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});

test('rechaza valores de escritura inválidos y ámbitos desconocidos sin crear claves', async () => {
  await expect(LocalStorageManager.guardarTemporadaSeleccionada('calendario', {})).rejects.toThrow('Temporada no válida');
  await expect(LocalStorageManager.obtenerTemporadaSeleccionada('otra')).rejects.toThrow('Pantalla de temporada no válida');
  expect(() => LocalStorageManager.guardarTemporadaSeleccionada('otra', '2025')).toThrow('Pantalla de temporada no válida');
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});

test('propaga errores de lectura y escritura y permite guardar después de un fallo', async () => {
  AsyncStorage.getItem.mockRejectedValueOnce(new Error('Lectura bloqueada'));
  await expect(LocalStorageManager.obtenerTemporadaSeleccionada('calendario')).rejects.toThrow('Lectura bloqueada');
  AsyncStorage.setItem.mockRejectedValueOnce(new Error('Sin espacio'));
  await expect(LocalStorageManager.guardarTemporadaSeleccionada('calendario', '2025')).rejects.toThrow('Sin espacio');
  await LocalStorageManager.guardarTemporadaSeleccionada('calendario', '2024');
  expect(await LocalStorageManager.obtenerTemporadaSeleccionada('calendario')).toBe('2024');
});

test('serializa escrituras rápidas para que la última elección quede guardada', async () => {
  const write = AsyncStorage.setItem.getMockImplementation();
  let release;
  AsyncStorage.setItem.mockImplementationOnce((key, value) => new Promise(resolve => {
    release = async () => { await write(key, value); resolve(); };
  }));
  const first = LocalStorageManager.guardarTemporadaSeleccionada('calendario', '2025');
  const second = LocalStorageManager.guardarTemporadaSeleccionada('calendario', '2024');
  await Promise.resolve();
  expect(AsyncStorage.setItem).toHaveBeenCalledTimes(1);
  await release();
  await Promise.all([first, second]);
  expect(await LocalStorageManager.obtenerTemporadaSeleccionada('calendario')).toBe('2024');
});

test('leer al reabrir espera la última escritura pendiente de esa pantalla', async () => {
  await AsyncStorage.setItem('@f1fan_calendar_season', '2026');
  const write = AsyncStorage.setItem.getMockImplementation();
  let release;
  AsyncStorage.setItem.mockImplementationOnce((key, value) => new Promise(resolve => {
    release = async () => { await write(key, value); resolve(); };
  }));
  const saving = LocalStorageManager.guardarTemporadaSeleccionada('calendario', '2025');
  const restoring = LocalStorageManager.obtenerTemporadaSeleccionada('calendario');
  await Promise.resolve();
  await release();
  await saving;
  expect(await restoring).toBe('2025');
});
