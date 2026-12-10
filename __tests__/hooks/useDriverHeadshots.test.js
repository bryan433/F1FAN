import React from 'react';
import { Text } from 'react-native';
import { render, screen, act, waitFor } from '@testing-library/react-native';
import useDriverHeadshots, { resetDriverHeadshotsMemo } from '../../src/core/hooks/useDriverHeadshots';
import {
  buildHeadshotMaps, findHeadshot, getDriverHeadshots, getFallbackDriverMedia,
} from '../../src/core/services/DriverHeadshotService';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
// OpenF1 answers are fakes; the maps and the name matching are the real ones.
jest.mock('../../src/core/services/DriverHeadshotService', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/core/services/DriverHeadshotService'),
  getDriverHeadshots: jest.fn(),
  getFallbackDriverMedia: jest.fn(),
}));

// Synthetic drivers and photo URLs (test values).
const VER = { code: 'VER', number: 3, lastName: 'Verstappen', firstName: 'Max' };
const OCO = { code: 'OCO', number: 31, lastName: 'Ocon', firstName: 'Esteban' };
const TSU = { code: 'TSU', number: 22, lastName: 'Tsunoda', firstName: 'Yuki' };
const LATEST = buildHeadshotMaps([
  { driver_number: 3, name_acronym: 'VER', first_name: 'Max', last_name: 'Verstappen', team_colour: '4781D7', headshot_url: 'https://media.example.test/ver.png' },
  // Number 22 now belongs to another driver.
  { driver_number: 22, name_acronym: 'OTR', first_name: 'Otro', last_name: 'Piloto', team_colour: '6692FF', headshot_url: 'https://media.example.test/otr.png' },
]);

function Photos({ drivers }) {
  const maps = useDriverHeadshots(true, drivers);
  return drivers.map(driver => (
    <Text key={driver.code} testID={`photo-${driver.code}`}>{findHeadshot(maps, driver) ?? 'sin foto'}</Text>
  ));
}
const photo = code => screen.getByTestId(`photo-${code}`).props.children;
const askedFor = () => getFallbackDriverMedia.mock.calls.map(([query]) => query.code);

beforeEach(() => {
  resetDriverHeadshotsMemo();
  getDriverHeadshots.mockReset();
  getFallbackDriverMedia.mockReset().mockResolvedValue(null);
});

test('drivers missing from the latest session are looked up one at a time after the main photos are shown', async () => {
  let answerOcon;
  getDriverHeadshots.mockResolvedValue(LATEST);
  getFallbackDriverMedia.mockImplementation(query => (query.code === 'OCO'
    ? new Promise(resolve => { answerOcon = resolve; })
    : Promise.resolve(null)));

  render(<Photos drivers={[VER, OCO, TSU]} />);

  // The main photos do not wait for the extra lookups.
  await waitFor(() => expect(photo('VER')).toBe('https://media.example.test/ver.png'));
  expect(photo('OCO')).toBe('sin foto');
  expect(askedFor()).toEqual(['OCO']);

  await act(async () => {
    answerOcon({
      headshotUrl: 'https://media.example.test/oco.png', colorHex: null, teamName: null,
      code: 'OCO', number: '31', lastName: 'ocon', firstName: 'esteban',
    });
  });

  expect(photo('OCO')).toBe('https://media.example.test/oco.png');
  // Asked only after Ocon answered; the other driver with number 22 is never used for Tsunoda.
  expect(askedFor()).toEqual(['OCO', 'TSU']);
  expect(photo('TSU')).toBe('sin foto');
  expect(photo('VER')).toBe('https://media.example.test/ver.png');
});

test('makes no extra lookups while the main photos are unavailable', async () => {
  getDriverHeadshots.mockResolvedValue({ byCode: {}, byNumber: {}, byLastName: {} });
  render(<Photos drivers={[OCO]} />);
  await act(async () => {});
  expect(photo('OCO')).toBe('sin foto');
  expect(getFallbackDriverMedia).not.toHaveBeenCalled();
});
