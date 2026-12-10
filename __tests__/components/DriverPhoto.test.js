import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import DriverPhoto, { driverInitials } from '../../src/core/components/DriverPhoto';

const URL = 'https://media.example.test/ana.png';
const hidden = { includeHiddenElements: true };

test('shows the photo with an explicit size and announces it by name', () => {
  render(<DriverPhoto uri={URL} name="Ana Prueba" code="APR" size={48} />);
  const image = screen.getByTestId('driver-photo-image');
  expect(image.props.source).toEqual({ uri: URL });
  expect(image.props.style).toEqual(expect.objectContaining({ width: 44, height: 44 }));
  expect(screen.getByLabelText('Foto de Ana Prueba')).toBeTruthy();
  expect(screen.queryByTestId('driver-photo-initials')).toBeNull();
});

test('falls back to the initials when there is no photo', () => {
  render(<DriverPhoto uri={null} name="Ana Prueba" code="APR" />);
  expect(screen.queryByTestId('driver-photo-image')).toBeNull();
  expect(screen.getByText('AP')).toBeTruthy();
});

test('falls back to the initials when the photo fails to load', () => {
  render(<DriverPhoto uri={URL} name="Ana Prueba" code="APR" />);
  fireEvent(screen.getByTestId('driver-photo-image'), 'error');
  expect(screen.queryByTestId('driver-photo-image')).toBeNull();
  expect(screen.getByTestId('driver-photo-initials').props.children).toBe('AP');
});

test('a new photo URL is tried again after a failure', () => {
  const { rerender } = render(<DriverPhoto uri={URL} name="Ana Prueba" />);
  fireEvent(screen.getByTestId('driver-photo-image'), 'error');
  rerender(<DriverPhoto uri="https://media.example.test/ana-2.png" name="Ana Prueba" />);
  expect(screen.getByTestId('driver-photo-image').props.source).toEqual({ uri: 'https://media.example.test/ana-2.png' });
});

test('a decorative photo is hidden from assistive technology', () => {
  render(<DriverPhoto uri={null} name="Ana Prueba" decorative />);
  expect(screen.queryByText('AP')).toBeNull();
  expect(screen.queryByLabelText('Foto de Ana Prueba')).toBeNull();
  expect(screen.getByText('AP', hidden)).toBeTruthy();
});

test('initials use first and last name, then the code', () => {
  expect(driverInitials('Ana María Prueba', 'APR')).toBe('AP');
  expect(driverInitials('', 'apr')).toBe('APR');
  expect(driverInitials(null, null)).toBe('');
});
