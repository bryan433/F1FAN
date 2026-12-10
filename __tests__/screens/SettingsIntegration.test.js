import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import LocalStorageManager from '../../src/core/storage/LocalStorageManager';
import LiveScreen from '../../src/features/telemetry/screens/LiveScreen';
import DetalleGPScreen from '../../src/features/races/screens/DetalleGPScreen';
import OpenF1Client from '../../src/core/services/OpenF1Client';
import F1DataService from '../../src/core/services/F1DataService';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return { Ionicons: ({ name }) => <Text>{name}</Text> };
});
jest.mock('../../src/core/services/OpenF1Client', () => ({
  __esModule: true,
  default: {
    getSessionResults: jest.fn(), getDrivers: jest.fn(), getLaps: jest.fn(),
    getWeather: jest.fn(), getRaceControl: jest.fn(),
  },
}));

describe('Integración de ajustes funcionales y notas en GP', () => {
  const nav = () => ({ goBack: jest.fn(), navigate: jest.fn(), addListener: jest.fn(() => jest.fn()) });

  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
    jest.spyOn(F1DataService, 'getLiveTiming').mockResolvedValue([]);
    OpenF1Client.getLaps.mockResolvedValue([]);
    OpenF1Client.getWeather.mockResolvedValue([]);
    OpenF1Client.getRaceControl.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('LiveScreen no inventa telemetría aunque haya unidades y Modo Experto configurados', async () => {
    await LocalStorageManager.guardarAjustes({ unidades: 'mph', modoExperto: true });
    render(<LiveScreen navigation={nav()} />);

    fireEvent.press(await screen.findByText('TELEMETRÍA', {}, { timeout: 5000 }));

    expect(await screen.findByText(/Telemetría no disponible/)).toBeTruthy();
    expect(screen.queryByText('mph')).toBeNull();
    expect(screen.queryByText(/MODO EXPERTO/)).toBeNull();
  });

  test('DetalleGPScreen guarda nota personal y aplica Modo Anti-Spoilers con botón revelar', async () => {
    await LocalStorageManager.guardarAjustes({ evitarSpoilers: true });
    OpenF1Client.getSessionResults.mockResolvedValue([
      { session_key: 7782, meeting_key: 1143, driver_number: 63, position: 1, duration: 77.5, gap_to_leader: 0 },
    ]);
    OpenF1Client.getDrivers.mockResolvedValue([
      { session_key: 7782, driver_number: 63, full_name: 'George Russell', team_name: 'Mercedes', team_colour: '00D2BE' },
    ]);
    OpenF1Client.getLaps.mockResolvedValue([
      { session_key: 7782, meeting_key: 1143, driver_number: 63, lap_number: 4, lap_duration: 76.123 },
    ]);
    OpenF1Client.getWeather.mockResolvedValue([
      { session_key: 7782, meeting_key: 1143, date: '2024-03-02T16:00:00+00:00', air_temperature: 21.7 },
    ]);
    OpenF1Client.getRaceControl.mockResolvedValue([
      { session_key: 7782, meeting_key: 1143, date: '2024-03-02T16:15:00+00:00',
        category: 'SafetyCar', lap_number: 5, message: 'SAFETY CAR DEPLOYED' },
    ]);
    const meeting = {
      source: 'openf1',
      meeting_key: 1143,
      idMeeting: '2026:5',
      nombreCorto: 'GP de prueba',
      sesiones: [{ idSesion: 7782, session_key: 7782, tipo: 'Carrera', estado: 'Finalizado', source: 'openf1' }],
    };

    render(<DetalleGPScreen route={{ params: { meeting } }} navigation={nav()} />);

    // Guardar nota personal
    fireEvent.changeText(screen.getByLabelText('Nota personal del Gran Premio'), 'Gran estrategia a una parada');
    fireEvent.press(screen.getByLabelText('Guardar nota del Gran Premio'));
    await waitFor(async () => {
      const saved = await LocalStorageManager.obtenerCalificacionCarrera('2026:5');
      expect(saved?.nota).toBe('Gran estrategia a una parada');
    });

    // Abrir resultados con Anti-Spoilers activo
    fireEvent.press(screen.getByText('Carrera'));
    expect(await screen.findByText('Modo Anti-Spoilers activo')).toBeTruthy();
    expect(screen.queryByText('George Russell')).toBeNull();
    expect(screen.queryByText('SAFETY CAR DEPLOYED')).toBeNull();

    // Revelar resultados
    fireEvent.press(screen.getByText('Revelar resultados'));
    expect(await screen.findAllByText('George Russell')).toHaveLength(2);
    expect(await screen.findByText('SAFETY CAR DEPLOYED')).toBeTruthy();
  });
});
