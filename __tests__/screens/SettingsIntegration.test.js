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
  default: { getSessionResults: jest.fn(), getDrivers: jest.fn() },
}));

describe('Integración de ajustes funcionales y notas en GP', () => {
  const nav = () => ({ goBack: jest.fn(), navigate: jest.fn(), addListener: jest.fn(() => jest.fn()) });

  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
    jest.spyOn(F1DataService, 'getLiveTiming').mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('LiveScreen aplica unidades mph y Modo Experto desde LocalStorageManager', async () => {
    await LocalStorageManager.guardarAjustes({ unidades: 'mph', modoExperto: true });
    render(<LiveScreen navigation={nav()} />);

    fireEvent.press(screen.getByText('TELEMETRIA'));

    expect(await screen.findByText('mph')).toBeTruthy();
    expect(screen.getByText('194')).toBeTruthy(); // 312 km/h -> 194 mph
    expect(screen.getByText('MICRO-SECTORES Y ANÁLISIS (MODO EXPERTO)')).toBeTruthy();
  });

  test('DetalleGPScreen guarda nota personal y aplica Modo Anti-Spoilers con botón revelar', async () => {
    await LocalStorageManager.guardarAjustes({ evitarSpoilers: true });
    OpenF1Client.getSessionResults.mockResolvedValue([
      { session_key: 7782, meeting_key: 1143, driver_number: 63, position: 1, duration: 77.5, gap_to_leader: 0 },
    ]);
    OpenF1Client.getDrivers.mockResolvedValue([
      { session_key: 7782, driver_number: 63, full_name: 'George Russell', team_name: 'Mercedes', team_colour: '00D2BE' },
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

    // Revelar resultados
    fireEvent.press(screen.getByText('Revelar resultados'));
    expect(await screen.findByText('George Russell')).toBeTruthy();
  });
});
