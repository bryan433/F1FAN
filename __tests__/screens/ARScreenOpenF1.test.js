import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import ARScreen from '../../src/features/telemetry/screens/ARScreen';
import { getTrackOutline, TRACK_ERROR_MESSAGES } from '../../src/core/services/OpenF1TrackService';
import { meetingOpenF1 } from '../fixtures/openf1';
import { diferido } from '../integridad-usabilidad/helpers/entorno';

jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return { Ionicons: ({ name }) => <Text>{name}</Text> };
});

jest.mock('../../src/core/services/OpenF1TrackService', () => ({
  ...jest.requireActual('../../src/core/services/OpenF1TrackService'),
  getTrackOutline: jest.fn(),
}));

const meeting = meetingOpenF1();
const outline = {
  points: Array.from({ length: 40 }, (_, i) => ({
    x: 140 + 100 * Math.cos(i / 6.4),
    y: 100 + 70 * Math.sin(i / 6.4),
  })),
  sessionKey: 9472,
  sessionName: 'Race',
  driverNumber: 1,
  lapNumber: 2,
  rawPointCount: 40,
  source: 'openf1',
};
const navigation = { goBack: jest.fn() };
const open = route => render(<ARScreen navigation={navigation} route={route} />);

beforeEach(() => {
  jest.clearAllMocks();
  getTrackOutline.mockReset();
});

test('sin GP OpenF1 presenta ausencia explícita y no inventa un circuito', () => {
  open({ params: { meeting: { nombreCorto: 'GP sin OpenF1' } } });
  expect(screen.getByRole('header', { name: 'TRAZADO NO DISPONIBLE' })).toBeTruthy();
  expect(screen.getByText('Selecciona un Gran Premio de OpenF1 desde Buscar carrera para consultar su geometría real.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'VER TRAZADO' }).props.accessibilityState.disabled).toBe(true);
  expect(screen.queryByText(/MARINA BAY|RUSSELL|294\\.06|DEMO|SIMULACIÓN/)).toBeNull();
  expect(getTrackOutline).not.toHaveBeenCalled();
});

test('con un meeting válido muestra solo la geometría consultada a OpenF1', async () => {
  const query = diferido();
  getTrackOutline.mockReturnValue(query.promesa);
  open({ params: { meeting } });

  expect(screen.getByLabelText('Cargando trazado de OpenF1')).toBeTruthy();
  expect(screen.queryByText(/posiciones actuales|simulad/i)).toBeNull();
  await act(async () => { query.resolver(outline); });

  expect(screen.getByText(/Geometría real de OpenF1, obtenida de la vuelta 2/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'VER TRAZADO' }));
  expect(screen.getByText('OPENF1')).toBeTruthy();
  expect(screen.getByText('Geometría de pista · OpenF1')).toBeTruthy();
  expect(screen.queryByText(/NOR #4|RUS #63|VUELTA SIMULADA|ANIMACIÓN DEMO/)).toBeNull();
});

test('si OpenF1 no encuentra el trazado permite reintentar sin mostrar una alternativa simulada', async () => {
  getTrackOutline
    .mockRejectedValueOnce(Object.assign(new Error(TRACK_ERROR_MESSAGES.NOT_STARTED), { code: 'NOT_STARTED' }))
    .mockResolvedValueOnce(outline);
  open({ params: { meeting } });

  expect(await screen.findByText(TRACK_ERROR_MESSAGES.NOT_STARTED)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'VER TRAZADO' }).props.accessibilityState.disabled).toBe(true);
  fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText(/Geometría real de OpenF1/)).toBeTruthy();
  expect(getTrackOutline).toHaveBeenCalledTimes(2);
});
