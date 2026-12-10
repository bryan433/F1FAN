import AsyncStorage from '@react-native-async-storage/async-storage';
import OpenF1Client from '../../src/core/services/OpenF1Client';
import {
  getDriverHeadshots, findHeadshot, findDriverMedia, buildHeadshotMaps, HEADSHOTS_TTL_MS,
  firstNamesAgree, pickFallbackMedia, getFallbackDriverMedia, resetFallbackBudget, MAX_FALLBACK_REQUESTS,
} from '../../src/core/services/DriverHeadshotService';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../src/core/services/OpenF1Client', () => ({ __esModule: true, SLOW_TIMEOUT_MS: 12000, default: { getDrivers: jest.fn() } }));

const NOW = Date.parse('2026-12-10T12:00:00Z');
const photo = name => `https://media.formula1.com/d_driver_fallback_image.png/content/dam/fom-website/drivers/${name}.png`;

// Rows with the shape of OpenF1 /drivers (synthetic test values).
const DRIVERS = [
  { driver_number: 1, name_acronym: 'UNO', first_name: 'Piloto', last_name: 'Uno', team_name: 'Equipo A', team_colour: 'f47600', headshot_url: photo('uno') },
  { driver_number: 7, name_acronym: 'SIE', first_name: 'Ana', last_name: 'Siete', team_name: 'Equipo B', team_colour: '4781D7', headshot_url: photo('siete') },
  { driver_number: 11, name_acronym: 'ONC', first_name: 'Sergio', last_name: 'Pérez', team_name: 'Equipo C', team_colour: 'AAAAAA', headshot_url: 'http://insecure.example.test/perez.png' },
  { driver_number: 27, name_acronym: 'HUL', first_name: 'Nico', last_name: 'Hülkenberg', team_name: null, team_colour: null, headshot_url: null },
];

beforeEach(async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(NOW));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await AsyncStorage.clear();
  OpenF1Client.getDrivers.mockReset();
  resetFallbackBudget();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('maps OpenF1 drivers by acronym, number and accent-insensitive last name', async () => {
  OpenF1Client.getDrivers.mockResolvedValue(DRIVERS);

  const maps = await getDriverHeadshots();

  // Waits up to 12 s: OpenF1 often needs more than the client default of 4 s for this list.
  expect(OpenF1Client.getDrivers).toHaveBeenCalledWith({ session_key: 'latest' }, { timeoutMs: 12000 });
  expect(maps.byCode.UNO).toEqual({
    headshotUrl: photo('uno'), colorHex: '#F47600', teamName: 'Equipo A', code: 'UNO', number: '1', lastName: 'uno', firstName: 'piloto',
  });
  expect(maps.byNumber['7'].headshotUrl).toBe(photo('siete'));
  expect(maps.byLastName.siete.code).toBe('SIE');
  // Non-https photos are dropped; the team colour is still published.
  expect(maps.byLastName.perez).toMatchObject({ headshotUrl: null, colorHex: '#AAAAAA' });
  // Neither photo nor colour: no entry at all.
  expect(maps.byCode.HUL).toBeUndefined();
  expect(maps.byLastName.hulkenberg).toBeUndefined();
});

test('findHeadshot prefers the acronym, then last name, then number, and rejects name mismatches', () => {
  const maps = buildHeadshotMaps(DRIVERS);

  expect(findHeadshot(maps, { code: 'uno' })).toBe(photo('uno'));
  expect(findHeadshot(maps, { lastName: 'SIETE' })).toBe(photo('siete'));
  expect(findHeadshot(maps, { number: '7' })).toBe(photo('siete'));
  expect(findHeadshot(maps, { lastName: 'Pérez' })).toBeNull();
  // A code that is not three letters (e.g. a Jolpica driverId) falls through to the last name.
  expect(findHeadshot(maps, { code: 'ana_siete', lastName: 'Siete' })).toBe(photo('siete'));
  // A reused race number never maps to another driver when the last name disagrees.
  expect(findHeadshot(maps, { number: 1, lastName: 'Otro' })).toBeNull();
  expect(findHeadshot(maps, { code: 'UNO', firstName: 'Distinto' })).toBeNull();
  expect(findDriverMedia(maps, { number: 1, lastName: 'Uno' })).toMatchObject({ code: 'UNO' });
  expect(findHeadshot(maps, {})).toBeNull();
  expect(findHeadshot(null, { code: 'UNO' })).toBeNull();
});

test('drops ambiguous last names instead of picking one', () => {
  const maps = buildHeadshotMaps([
    { driver_number: 47, name_acronym: 'MSA', first_name: 'A', last_name: 'Igual', headshot_url: photo('a') },
    { driver_number: 48, name_acronym: 'MSB', first_name: 'B', last_name: 'Igual', headshot_url: photo('b') },
  ]);
  expect(maps.byLastName.igual).toBeUndefined();
  expect(findHeadshot(maps, { code: 'MSB', lastName: 'Igual' })).toBe(photo('b'));
});

test('caches the maps for 24 hours', async () => {
  OpenF1Client.getDrivers.mockResolvedValue(DRIVERS);
  await getDriverHeadshots();
  jest.setSystemTime(new Date(NOW + HEADSHOTS_TTL_MS - 1000));
  await expect(getDriverHeadshots()).resolves.toMatchObject({ byCode: { UNO: { code: 'UNO' } } });
  expect(OpenF1Client.getDrivers).toHaveBeenCalledTimes(1);

  jest.setSystemTime(new Date(NOW + HEADSHOTS_TTL_MS + 1000));
  await getDriverHeadshots();
  expect(OpenF1Client.getDrivers).toHaveBeenCalledTimes(2);
});

test('shares one request between concurrent callers', async () => {
  OpenF1Client.getDrivers.mockResolvedValue(DRIVERS);
  const [a, b] = await Promise.all([getDriverHeadshots(), getDriverHeadshots()]);
  expect(a).toBe(b);
  expect(OpenF1Client.getDrivers).toHaveBeenCalledTimes(1);
});

test('returns empty maps when OpenF1 fails and nothing was saved', async () => {
  OpenF1Client.getDrivers.mockRejectedValue(Object.assign(new Error('OpenF1 Error HTTP 500'), { status: 500 }));
  await expect(getDriverHeadshots()).resolves.toEqual({ byCode: {}, byNumber: {}, byLastName: {} });

  OpenF1Client.getDrivers.mockResolvedValue([]);
  await expect(getDriverHeadshots()).resolves.toEqual({ byCode: {}, byNumber: {}, byLastName: {} });
});

test('keeps the last saved copy when a refresh fails', async () => {
  OpenF1Client.getDrivers.mockResolvedValueOnce(DRIVERS);
  await getDriverHeadshots();
  jest.setSystemTime(new Date(NOW + 2 * HEADSHOTS_TTL_MS));
  OpenF1Client.getDrivers.mockRejectedValueOnce(new TypeError('Network request failed'));

  const maps = await getDriverHeadshots();
  expect(findHeadshot(maps, { code: 'SIE' })).toBe(photo('siete'));
  expect(OpenF1Client.getDrivers).toHaveBeenCalledTimes(2);
});

// Latest-session rows (OpenF1 spelling) matched with the names Jolpica publishes for the season.
const LATEST = [
  { driver_number: 12, name_acronym: 'ANT', first_name: 'Kimi', last_name: 'Antonelli', team_colour: '00D7B6', headshot_url: photo('ant') },
  { driver_number: 27, name_acronym: 'HUL', first_name: 'Nico', last_name: 'Hulkenberg', team_colour: 'F50537', headshot_url: photo('hul') },
  { driver_number: 11, name_acronym: 'PER', first_name: 'Sergio', last_name: 'Perez', team_colour: 'AAAAAA', headshot_url: photo('per') },
  { driver_number: 3, name_acronym: 'VER', first_name: 'Max', last_name: 'Verstappen', team_colour: '4781D7', headshot_url: photo('ver') },
];

test('matches first names that differ by extra words, accents or case, and still rejects another person', () => {
  const maps = buildHeadshotMaps(LATEST);

  // Jolpica: "Andrea Kimi" Antonelli, Nico "Hülkenberg", Sergio "Pérez".
  expect(findHeadshot(maps, { code: 'ANT', number: 12, firstName: 'Andrea Kimi', lastName: 'Antonelli' })).toBe(photo('ant'));
  expect(findHeadshot(maps, { code: 'HUL', number: 27, firstName: 'Nico', lastName: 'Hülkenberg' })).toBe(photo('hul'));
  expect(findHeadshot(maps, { code: 'PER', number: 11, firstName: 'Sergio', lastName: 'Pérez' })).toBe(photo('per'));
  // Without the code, the last name and then the race number find the same entry.
  expect(findHeadshot(maps, { firstName: 'Andrea Kimi', lastName: 'Antonelli' })).toBe(photo('ant'));
  expect(findHeadshot(maps, { number: '12', firstName: 'ANDREA KIMI' })).toBe(photo('ant'));

  // Same last name, code and number but a different first name: another person.
  expect(findHeadshot(maps, { code: 'VER', number: 3, firstName: 'Jos', lastName: 'Verstappen' })).toBeNull();
  // A reused number with a different last name stays rejected.
  expect(findHeadshot(maps, { number: 12, firstName: 'Kimi', lastName: 'Rossi' })).toBeNull();

  expect(firstNamesAgree('Andrea Kimi', 'Kimi')).toBe(true);
  expect(firstNamesAgree('Kimi', 'Andrea Kimi')).toBe(true);
  expect(firstNamesAgree('Jean-Éric', 'Jean Eric')).toBe(true);
  expect(firstNamesAgree('Max', 'Jos')).toBe(false);
  expect(firstNamesAgree('Kimi', 'Kimberly')).toBe(false);
  expect(firstNamesAgree('Andrea Kimi', 'Andrea Luca')).toBe(false);
});

// /drivers?driver_number=31 rows: the same driver in several sessions, plus another driver who
// used the number. Rows are not ordered; the newest session wins.
const NUMBER_31 = [
  { session_key: 9900, driver_number: 31, name_acronym: 'OCO', first_name: 'Esteban', last_name: 'Ocon', team_name: 'Equipo B', team_colour: '9C9FA2', headshot_url: photo('oco-new') },
  { session_key: 9100, driver_number: 31, name_acronym: 'OCO', first_name: 'Esteban', last_name: 'Ocon', team_name: 'Equipo A', team_colour: '2293D1', headshot_url: photo('oco-old') },
  { session_key: 9950, driver_number: 31, name_acronym: 'OCO', first_name: 'Esteban', last_name: 'Ocon', team_colour: '9C9FA2', headshot_url: null },
  { session_key: 9990, driver_number: 31, name_acronym: 'SHI', first_name: 'Piloto', last_name: 'Reserva', team_colour: '9C9FA2', headshot_url: photo('reserva') },
];
const OCON = { code: 'OCO', number: 31, lastName: 'Ocon', firstName: 'Esteban' };

test('the fallback takes the newest row with a photo of the same driver, never another driver with that number', () => {
  expect(pickFallbackMedia(NUMBER_31, OCON)).toEqual({
    headshotUrl: photo('oco-new'), colorHex: null, teamName: null, code: 'OCO', number: '31', lastName: 'ocon', firstName: 'esteban',
  });
  expect(pickFallbackMedia(NUMBER_31, { lastName: 'Ocon' })).toMatchObject({ headshotUrl: photo('oco-new') });
  expect(pickFallbackMedia(NUMBER_31, { code: 'TSU', lastName: 'Ocon' })).toBeNull();
  expect(pickFallbackMedia(NUMBER_31, { code: 'OCO', firstName: 'Otro' })).toBeNull();
  // Without a code or last name the number alone cannot tell drivers apart.
  expect(pickFallbackMedia(NUMBER_31, { firstName: 'Esteban' })).toBeNull();
});

test('the fallback asks OpenF1 by race number with the 12 s timeout and saves the answer for 24 hours', async () => {
  OpenF1Client.getDrivers.mockResolvedValue(NUMBER_31);

  await expect(getFallbackDriverMedia(OCON)).resolves.toMatchObject({ code: 'OCO', headshotUrl: photo('oco-new') });
  expect(OpenF1Client.getDrivers).toHaveBeenCalledWith({ driver_number: 31 }, { timeoutMs: 12000 });

  // A later app run within 24 hours reads the saved answer.
  resetFallbackBudget();
  jest.setSystemTime(new Date(NOW + HEADSHOTS_TTL_MS - 1000));
  await expect(getFallbackDriverMedia(OCON)).resolves.toMatchObject({ headshotUrl: photo('oco-new') });
  expect(OpenF1Client.getDrivers).toHaveBeenCalledTimes(1);

  jest.setSystemTime(new Date(NOW + HEADSHOTS_TTL_MS + 1000));
  await getFallbackDriverMedia(OCON);
  expect(OpenF1Client.getDrivers).toHaveBeenCalledTimes(2);
});

test('the fallback makes at most three requests per app run, one at a time, and saves "no photo" too', async () => {
  let running = 0;
  let maxRunning = 0;
  OpenF1Client.getDrivers.mockImplementation(async () => {
    running += 1;
    maxRunning = Math.max(maxRunning, running);
    await Promise.resolve();
    running -= 1;
    return [];
  });
  const queries = [['AAA', 1, 'Uno'], ['BBB', 2, 'Dos'], ['CCC', 3, 'Tres'], ['DDD', 4, 'Cuatro']]
    .map(([code, number, lastName]) => ({ code, number, lastName }));

  await expect(Promise.all(queries.map(query => getFallbackDriverMedia(query)))).resolves.toEqual([null, null, null, null]);
  expect(MAX_FALLBACK_REQUESTS).toBe(3);
  expect(OpenF1Client.getDrivers).toHaveBeenCalledTimes(3);
  expect(maxRunning).toBe(1);

  // The three answers (no photo) are saved: asking again costs nothing.
  resetFallbackBudget();
  await Promise.all(queries.slice(0, 3).map(query => getFallbackDriverMedia(query)));
  expect(OpenF1Client.getDrivers).toHaveBeenCalledTimes(3);
});

test('the fallback does not save network failures and needs a number plus a code or last name', async () => {
  OpenF1Client.getDrivers.mockRejectedValueOnce(new TypeError('Network request failed'));
  await expect(getFallbackDriverMedia(OCON)).resolves.toBeNull();

  OpenF1Client.getDrivers.mockResolvedValueOnce(NUMBER_31);
  await expect(getFallbackDriverMedia(OCON)).resolves.toMatchObject({ headshotUrl: photo('oco-new') });

  await expect(getFallbackDriverMedia({ code: 'OCO', lastName: 'Ocon' })).resolves.toBeNull();
  await expect(getFallbackDriverMedia({ number: 31 })).resolves.toBeNull();
  expect(OpenF1Client.getDrivers).toHaveBeenCalledTimes(2);
});
