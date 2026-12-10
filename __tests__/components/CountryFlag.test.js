import React from 'react';
import { Text } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';
import CountryFlag, { resolveFlagIso } from '../../src/core/components/CountryFlag';

const hidden = { includeHiddenElements: true };

test('renders nothing without an ISO code', () => {
  const { toJSON } = render(<CountryFlag country="País de prueba" />);
  expect(toJSON()).toBeNull();
  render(<CountryFlag />);
  expect(screen.queryByTestId('country-flag', hidden)).toBeNull();
});

test('renders a decorative flagcdn image with an explicit size', () => {
  render(<CountryFlag iso2="CL" size={20} />);
  const flag = screen.getByTestId('country-flag', hidden);
  expect(flag.props.source.uri).toMatch(/^https:\/\/flagcdn\.com\/w\d+\/cl\.png$/);
  expect(flag.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ width: 20, height: 14 })]));
  // Decorative: the country name is always shown as text next to it.
  expect(screen.queryByTestId('country-flag')).toBeNull();
});

test('resolves country names and nationalities', () => {
  expect(resolveFlagIso(null, 'Brasil', null)).toBe('br');
  expect(resolveFlagIso(null, null, 'British')).toBe('gb');
  expect(resolveFlagIso(null, 'País de prueba', null)).toBeNull();
});

test('shows the fallback when there is no ISO code or the image fails', () => {
  const { rerender } = render(<CountryFlag country="País de prueba" fallback={<Text>🏁</Text>} />);
  expect(screen.getByText('🏁')).toBeTruthy();
  rerender(<CountryFlag iso2="cl" fallback={<Text>🏁</Text>} />);
  expect(screen.queryByText('🏁')).toBeNull();
  fireEvent(screen.getByTestId('country-flag', hidden), 'error');
  expect(screen.getByText('🏁')).toBeTruthy();
});
