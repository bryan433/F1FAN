import React from 'react';
import { Alert, Platform } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import AlertModalHost from '../../src/core/components/AlertModal';
import { showAlert } from '../../src/core/utils/alert';

jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return { Ionicons: ({ name }) => <Text>{name}</Text> };
});

describe('showAlert y AlertModalHost', () => {
  const originalOS = Platform.OS;

  afterEach(() => {
    Platform.OS = originalOS;
    jest.restoreAllMocks();
  });

  test('en plataformas nativas delega en Alert.alert', () => {
    Platform.OS = 'ios';
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    showAlert('Título nativo', 'Mensaje de prueba');
    expect(spy).toHaveBeenCalledWith('Título nativo', 'Mensaje de prueba');
  });

  test('en web muestra AlertModalHost y permite cerrar el diálogo', () => {
    Platform.OS = 'web';
    render(<AlertModalHost />);
    act(() => {
      showAlert('F1 Básico', 'Guía rápida de DRS');
    });
    expect(screen.getByText('F1 Básico')).toBeTruthy();
    expect(screen.getByText('Guía rápida de DRS')).toBeTruthy();

    fireEvent.press(screen.getByText('Aceptar'));
    expect(screen.queryByText('F1 Básico')).toBeNull();
  });
});
