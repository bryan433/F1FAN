import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import DetalleGPScreen from '../../src/features/races/screens/DetalleGPScreen';
import OpenF1Client from '../../src/core/services/OpenF1Client';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('../../src/core/services/OpenF1Client', () => ({
  __esModule: true, default: {
    getSessionResults: jest.fn(), getDrivers: jest.fn(), getLaps: jest.fn(),
    getWeather: jest.fn(), getRaceControl: jest.fn(),
  },
}));
jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return { Ionicons: ({ name }) => <Text>{name}</Text> };
});

// DetalleGP requests the circuit outline when it opens; it stays pending here (the outline
// service reads AsyncStorage and OpenF1, covered by its own suite).
jest.mock('../../src/core/services/TrackOutlineService', () => ({
  getTrackOutlineForRace: jest.fn(() => new Promise(() => {})),
}));

const session = { idSesion: 7782, session_key: 7782, tipo: 'Carrera', estado: 'Finalizado', source: 'openf1' };
const meeting = { source: 'openf1', meeting_key: 1143, nombreCorto: 'GP controlado', sesiones: [session] };
const result = overrides => ({ session_key: 7782, meeting_key: 1143, driver_number: 81,
  position: 1, duration: 77.565, gap_to_leader: 0, ...overrides });
const navigation = { goBack: jest.fn(), navigate: jest.fn() };
function open(gp = meeting) {
  const view = render(<DetalleGPScreen route={{ params: { meeting: gp } }} navigation={navigation} />);
  fireEvent.press(screen.getByText('Carrera'));
  return view;
}
beforeEach(() => {
  jest.resetAllMocks();
  OpenF1Client.getSessionResults.mockResolvedValue([result()]);
  OpenF1Client.getDrivers.mockResolvedValue([{ session_key: 7782, driver_number: 81,
    full_name: 'Piloto de ensayo', team_name: 'Equipo de ensayo', team_colour: '123ABC' }]);
  OpenF1Client.getLaps.mockResolvedValue([{
    session_key: 7782, meeting_key: 1143, driver_number: 81, lap_number: 3, lap_duration: 76.123,
  }]);
  OpenF1Client.getWeather.mockResolvedValue([
    { session_key: 7782, meeting_key: 1143, date: '2024-03-02T16:00:00+00:00',
      air_temperature: 21.7, track_temperature: 31.2, humidity: 55, wind_speed: 3.1, rainfall: 1 },
    { session_key: 7782, meeting_key: 1143, date: '2024-03-02T15:00:00+00:00',
      air_temperature: 20, track_temperature: 30, humidity: 50, wind_speed: 2, rainfall: 0 },
  ]);
  OpenF1Client.getRaceControl.mockResolvedValue([
    { session_key: 7782, meeting_key: 1143, date: '2024-03-02T16:15:00+00:00',
      category: 'SafetyCar', lap_number: 5, message: 'SAFETY CAR DEPLOYED' },
    { session_key: 7782, meeting_key: 1143, date: '2024-03-02T15:30:00+00:00',
      category: 'Flag', lap_number: 2, message: 'BANDERA VERDE' },
  ]);
});

test('RF-04 conserva columnas, tiempos, diferencias y nombres publicados, sin resultados de demostración', async () => {
  open();
  expect(screen.getByText('POS')).toBeTruthy();
  expect(screen.getByText('PILOTO')).toBeTruthy();
  expect(screen.getByText('TIEMPO')).toBeTruthy();
  expect(screen.getByText('DIF')).toBeTruthy();
  expect(await screen.findAllByText('Piloto de ensayo')).toHaveLength(2);
  expect(screen.getByText('77.565 s')).toBeTruthy();
  expect(screen.getByText('LÍDER')).toBeTruthy();
  expect(screen.getByText('Fuente: OpenF1 · sesión 7782')).toBeTruthy();
  expect(OpenF1Client.getSessionResults).toHaveBeenCalledWith(7782);
  expect(OpenF1Client.getDrivers).toHaveBeenCalledWith({ session_key: 7782 });
  expect(OpenF1Client.getLaps).toHaveBeenCalledWith({ session_key: 7782 });
  expect(OpenF1Client.getWeather).toHaveBeenCalledWith({ session_key: 7782 });
  expect(OpenF1Client.getRaceControl).toHaveBeenCalledWith({ session_key: 7782 });
  expect(await screen.findByText('1:16.123')).toBeTruthy();
  expect(screen.getByText('V3')).toBeTruthy();
  expect(await screen.findByText('Aire: 21.7 °C')).toBeTruthy();
  expect(screen.getByText('Lluvia: Sí')).toBeTruthy();
  expect(screen.getByText(/Registro: 2024-03-02 13:00 \(Santiago\)/)).toBeTruthy();
  expect(await screen.findByText('SAFETY CAR DEPLOYED')).toBeTruthy();
  expect(screen.getByText(/SafetyCar · Vuelta 5/)).toBeTruthy();
  expect(screen.queryByText(/Leclerc|1:31\.763|Tiempos y diferencias oficiales/)).toBeNull();
});

test.each([
  { source: 'jolpica', sesiones: [{ ...session, source: 'jolpica', idSesion: 'jolpica:2026:1:Race' }] },
  { sesiones: [{ ...session, session_key: undefined }] },
  { sesiones: [{ ...session, session_key: 'jolpica:2026:1' }] },
  { sesiones: [{ ...session, estado: 'Programado' }] },
])('no consulta OpenF1 sin identidad y estado compatibles: %p', overrides => {
  open({ ...meeting, ...overrides });
  expect(OpenF1Client.getSessionResults).not.toHaveBeenCalled();
  expect(OpenF1Client.getLaps).not.toHaveBeenCalled();
  expect(OpenF1Client.getWeather).not.toHaveBeenCalled();
  expect(OpenF1Client.getRaceControl).not.toHaveBeenCalled();
  expect(screen.queryByText('Fuente: OpenF1 · sesión 7782')).toBeNull();
  expect(screen.getByText(/^Resultados.*no disponibles|^El horario publicado no confirma/)).toBeTruthy();
});

test('elige la vuelta válida más rápida e ignora vueltas de salida de pits e inválidas', async () => {
  OpenF1Client.getLaps.mockResolvedValue([
    { session_key: 7782, meeting_key: 1143, driver_number: 81, lap_number: 3, lap_duration: 76.123 },
    { session_key: 7782, meeting_key: 1143, driver_number: 44, lap_number: 5, lap_duration: 75.5, is_pit_out_lap: true },
    { session_key: 7782, meeting_key: 1143, driver_number: 44, lap_number: 6, lap_duration: 75.321 },
    { session_key: 7782, meeting_key: 1143, driver_number: 63, lap_number: 7, lap_duration: null },
    { session_key: 7782, meeting_key: 1143, driver_number: 63, lap_number: 8, lap_duration: 0 },
  ]);
  OpenF1Client.getDrivers.mockResolvedValue([
    { session_key: 7782, driver_number: 44, full_name: 'Piloto más rápido', team_name: 'Equipo rápido' },
  ]);
  open();
  expect(await screen.findByText('1:15.321')).toBeTruthy();
  expect(screen.getByText('Piloto más rápido')).toBeTruthy();
  expect(screen.getByText('V6')).toBeTruthy();
});

test('no muestra la vuelta más rápida con datos de otra sesión', async () => {
  OpenF1Client.getLaps.mockResolvedValue([
    { session_key: 9999, meeting_key: 1143, driver_number: 81, lap_number: 3, lap_duration: 76.123 },
  ]);
  open();
  expect(await screen.findByText(/No se pudo cargar la vuelta más rápida: Las vueltas no corresponden/)).toBeTruthy();
  expect(screen.queryByText('1:16.123')).toBeNull();
  expect(await screen.findByText('77.565 s')).toBeTruthy();
});

test('redondea la vuelta más rápida correctamente al cambiar de minuto', async () => {
  OpenF1Client.getLaps.mockResolvedValue([
    { session_key: 7782, meeting_key: 1143, driver_number: 81, lap_number: 1, lap_duration: 59.9999 },
  ]);
  open();
  expect(await screen.findByText('1:00.000')).toBeTruthy();
});

test('la ausencia de vueltas muestra estado honesto y no afecta los resultados', async () => {
  OpenF1Client.getLaps.mockResolvedValue([]);
  open();
  expect(await screen.findByText('Vuelta más rápida no disponible en OpenF1.')).toBeTruthy();
  expect(screen.getByText('77.565 s')).toBeTruthy();
});

test('un 404 de vueltas se presenta como dato no publicado, no como fallo de conexión', async () => {
  OpenF1Client.getLaps.mockRejectedValue(Object.assign(new Error('OpenF1 Error HTTP 404'), { status: 404 }));
  open();
  expect(await screen.findByText('Vuelta más rápida no disponible en OpenF1.')).toBeTruthy();
  expect(screen.queryByText(/No se pudo cargar la vuelta más rápida/)).toBeNull();
});

test('permite reintentar la consulta de vueltas sin perder los resultados', async () => {
  OpenF1Client.getLaps
    .mockRejectedValueOnce(new Error('Sin conexión'))
    .mockResolvedValueOnce([{ session_key: 7782, meeting_key: 1143, driver_number: 81, lap_number: 3, lap_duration: 76.123 }]);
  open();
  expect(await screen.findByText(/No se pudo cargar la vuelta más rápida: Sin conexión/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText('1:16.123')).toBeTruthy();
  expect(screen.getByText('77.565 s')).toBeTruthy();
  expect(OpenF1Client.getLaps).toHaveBeenCalledTimes(2);
});

test('no mezcla observaciones meteorológicas de otra sesión', async () => {
  OpenF1Client.getWeather.mockResolvedValue([
    { session_key: 9999, meeting_key: 1143, date: '2024-03-02T16:00:00+00:00', air_temperature: 30 },
  ]);
  open();
  expect(await screen.findByText(/No se pudo cargar el clima: Las observaciones meteorológicas no corresponden/)).toBeTruthy();
  expect(screen.queryByText(/Aire: 30/)).toBeNull();
  expect(await screen.findByText('SAFETY CAR DEPLOYED')).toBeTruthy();
});

test('un 404 de clima o control se presenta como ausencia de datos publicados', async () => {
  OpenF1Client.getWeather.mockRejectedValue(Object.assign(new Error('HTTP 404'), { status: 404 }));
  OpenF1Client.getRaceControl.mockRejectedValue(Object.assign(new Error('HTTP 404'), { status: 404 }));
  open();
  expect(await screen.findByText('No hay observaciones meteorológicas publicadas para esta sesión.')).toBeTruthy();
  expect(await screen.findByText('No hay mensajes de control publicados para esta sesión.')).toBeTruthy();
  expect(screen.queryByText(/No se pudo cargar el clima|No se pudieron cargar los mensajes/)).toBeNull();
});

test.each([[result({ session_key: 9999 })], [result({ meeting_key: 9999 })], { data: [] }])(
  'rechaza resultados ajenos o una respuesta inválida: %p', async payload => {
    OpenF1Client.getSessionResults.mockResolvedValue(payload);
    open();
    expect(await screen.findByText(/Resultados no disponibles:/)).toBeTruthy();
    expect(OpenF1Client.getDrivers).not.toHaveBeenCalled();
    expect(screen.queryByText('77.565 s')).toBeNull();
  },
);

test.each([[], new Error('HTTP 404')])('una respuesta vacía o fallo no introduce filas ficticias: %p', async response => {
  if (response instanceof Error) OpenF1Client.getSessionResults.mockRejectedValue(response);
  else OpenF1Client.getSessionResults.mockResolvedValue(response);
  open();
  await waitFor(() => expect(screen.queryByText('Consultando resultados publicados...')).toBeNull());
  expect(screen.getByText(/^Resultados.*no disponibles/)).toBeTruthy();
  expect(screen.queryByText('77.565 s')).toBeNull();
});

test('conserva Q1/Q2/Q3, gaps por vueltas y desconocidos sin convertirlos en cero', async () => {
  OpenF1Client.getSessionResults.mockResolvedValue([
    result({ driver_number: 82, position: 2, duration: [78.5, null, 77.9], gap_to_leader: [0.2, null, 0.1] }),
    result({ duration: null, gap_to_leader: '+1 LAP' }),
  ]);
  OpenF1Client.getDrivers.mockRejectedValue(new Error('Metadatos no disponibles'));
  open();
  expect(await screen.findByText('78.500 s / — / 77.900 s')).toBeTruthy();
  expect(screen.getByText('+0.200 s / — / +0.100 s')).toBeTruthy();
  expect(screen.getByText('+1 LAP')).toBeTruthy();
  expect(screen.getAllByText('Piloto #81')).toHaveLength(2);
  expect(screen.getByText('Piloto #82')).toBeTruthy();
});

test('una respuesta tardía no reaparece después de cerrar la tabla', async () => {
  let resolve;
  OpenF1Client.getSessionResults.mockImplementation(() => new Promise(done => { resolve = done; }));
  open();
  fireEvent.press(screen.getByRole('button', { name: 'Cerrar información de sesión' }));
  await act(async () => { resolve([result()]); });
  expect(screen.queryByText('77.565 s')).toBeNull();
  expect(screen.queryByText('RESULTADOS: Carrera')).toBeNull();
  expect(OpenF1Client.getDrivers).not.toHaveBeenCalled();
});
