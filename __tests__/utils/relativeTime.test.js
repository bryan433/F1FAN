import { formatRaceDay, formatRelativeTime } from '../../src/core/utils/relativeTime';

const now = Date.parse('2026-12-10T15:00:00Z');
const ago = ms => new Date(now - ms).toISOString();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

test.each([
  [ago(20 * 1000), 'hace un momento'],
  [ago(5 * MIN), 'hace 5 min'],
  [ago(2 * HOUR), 'hace 2 h'],
  [ago(1 * DAY), 'hace 1 día'],
  [ago(3 * DAY), 'hace 3 días'],
  ['2026-11-04T10:00:00Z', '4 nov'],
  ['2025-12-04T10:00:00Z', '4 dic 2025'],
  // A feed clock slightly ahead never reads as the future.
  [new Date(now + 3 * MIN).toISOString(), 'hace un momento'],
])('formatRelativeTime(%s) -> %s', (value, expected) => {
  expect(formatRelativeTime(value, now)).toBe(expected);
});

test('invalid or missing dates give null', () => {
  expect(formatRelativeTime(null, now)).toBeNull();
  expect(formatRelativeTime('no es una fecha', now)).toBeNull();
});

test('formatRaceDay formats calendar days and keeps other text', () => {
  expect(formatRaceDay('2025-12-07')).toBe('7 dic 2025');
  expect(formatRaceDay('Fecha por confirmar')).toBe('Fecha por confirmar');
  expect(formatRaceDay(null)).toBeNull();
});
