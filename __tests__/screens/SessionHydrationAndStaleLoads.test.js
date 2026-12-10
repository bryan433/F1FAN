import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, act } from '@testing-library/react-native';
import App from '../../App';
import PerfilScreen from '../../src/features/user/screens/PerfilScreen';
import HomeScreen from '../../src/features/home/screens/HomeScreen';
import AuthService from '../../src/core/services/AuthService';
import LocalStorageManager from '../../src/core/storage/LocalStorageManager';
import F1DataService from '../../src/core/services/F1DataService';

// App waits for its custom fonts before rendering; treat them as loaded so the session gate is what gets tested.
jest.mock('@expo-google-fonts/archivo', () => ({ useFonts: () => [true, null] }));

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return { Ionicons: ({ name }) => <Text>{name}</Text> };
});
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children, style }) => {
    const React = require('react');
    const { View } = require('react-native');
    return <View style={style}>{children}</View>;
  },
  SafeAreaView: ({ children, style }) => {
    const React = require('react');
    const { View } = require('react-native');
    return <View style={style}>{children}</View>;
  },
}));
jest.mock('../../src/navigation/AppNavigator', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return function MockNavigator() {
    return <Text>NAV_READY</Text>;
  };
});

describe('Hidratación de sesión y protección ante respuestas obsoletas en pantallas', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('App libera LoadingScreen al vencer el timeout si getCurrentUser() nunca resuelve', async () => {
    jest.useFakeTimers();
    let resolveHydration;
    jest.spyOn(AuthService, 'getCurrentUser').mockImplementation(
      () => new Promise((resolve) => { resolveHydration = resolve; })
    );

    const app = render(<App />);
    try {
      expect(screen.getByText('Recuperando sesión...')).toBeTruthy();
      expect(screen.queryByText('NAV_READY')).toBeNull();

      act(() => {
        jest.advanceTimersByTime(4000);
      });

      expect(screen.getByText('NAV_READY')).toBeTruthy();
    } finally {
      await act(async () => {
        resolveHydration?.({
          id: 'guest_user',
          nombre: 'Aficionado',
          email: null,
          isGuest: true,
          tag: '@f1fan',
        });
        await Promise.resolve();
      });
      app.unmount();
    }
  });

  test('PerfilScreen descarta resultados de loadData() obsoletos cuando cambia el usuario', async () => {
    let resolveUserA;
    let resolveUserB;
    let callIdx = 0;
    let focusHandler;

    jest.spyOn(AuthService, 'getCurrentUser').mockImplementation(() => {
      callIdx += 1;
      if (callIdx === 1) return new Promise((resolve) => { resolveUserA = resolve; });
      return new Promise((resolve) => { resolveUserB = resolve; });
    });

    const navigation = {
      goBack: jest.fn(),
      navigate: jest.fn(),
      addListener: jest.fn((evt, cb) => {
        if (evt === 'focus') focusHandler = cb;
        return jest.fn();
      }),
    };

    render(<PerfilScreen navigation={navigation} />);

    await act(async () => {
      focusHandler();
      await Promise.resolve();
    });

    await act(async () => {
      resolveUserB({ id: 'uid-B', nombre: 'Usuario B', email: 'b@f1fan.cl', isGuest: false, tag: '@b' });
      await Promise.resolve();
    });
    expect(await screen.findByText('Usuario B')).toBeTruthy();

    await act(async () => {
      resolveUserA({ id: 'uid-A', nombre: 'Usuario A', email: 'a@f1fan.cl', isGuest: false, tag: '@a' });
      await Promise.resolve();
    });
    expect(screen.getByText('Usuario B')).toBeTruthy();
    expect(screen.queryByText('Usuario A')).toBeNull();
  });

  test('HomeScreen descarta un perfil obsoleto si loadUser() antiguo resuelve después del nuevo', async () => {
    let resolveProfileA;
    let resolveProfileB;
    let callIdx = 0;
    let focusHandler;

    jest.spyOn(F1DataService, 'getNextRace').mockResolvedValue({ disponible: false, estadoConsulta: 'sin_proxima' });
    jest.spyOn(F1DataService, 'subscribeConnectionChange').mockReturnValue(jest.fn());
    jest.spyOn(LocalStorageManager, 'obtenerPerfil').mockImplementation(() => {
      callIdx += 1;
      if (callIdx === 1) return new Promise((resolve) => { resolveProfileA = resolve; });
      return new Promise((resolve) => { resolveProfileB = resolve; });
    });

    const navigation = {
      navigate: jest.fn(),
      addListener: jest.fn((evt, cb) => {
        if (evt === 'focus') focusHandler = cb;
        return jest.fn();
      }),
    };

    render(<HomeScreen navigation={navigation} />);

    await act(async () => {
      focusHandler();
      await Promise.resolve();
    });

    await act(async () => {
      resolveProfileB({ nombre: 'Carlos B', tag: '@b' });
      await Promise.resolve();
    });
    expect(await screen.findByText('Hola, Carlos B')).toBeTruthy();

    await act(async () => {
      resolveProfileA({ nombre: 'Ana A', tag: '@a' });
      await Promise.resolve();
    });
    expect(screen.getByText('Hola, Carlos B')).toBeTruthy();
    expect(screen.queryByText('Hola, Ana A')).toBeNull();
  });
});
