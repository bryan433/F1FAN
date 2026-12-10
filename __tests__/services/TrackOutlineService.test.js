import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getTrackOutlineForRace, matchMeeting, candidateYears, circuitCacheKey,
} from '../../src/core/services/TrackOutlineService';
import { MEETINGS_2026, meetingOpenF1, sessionOpenF1, lapOpenF1, locationLoop } from '../fixtures/openf1';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const NOW = Date.parse('2026-12-10T12:00:00Z');

// Jolpica-style race descriptions (circuit name, locality and country as Jolpica publishes them).
const ABU_DHABI = { year: 2026, circuitName: 'Yas Marina Circuit', locality: 'Abu Dhabi', country: 'UAE' };
const LAS_VEGAS = { year: 2026, circuitName: 'Las Vegas Strip Street Circuit', locality: 'Las Vegas', country: 'USA' };
const BAHRAIN = { circuitName: 'Bahrain International Circuit', locality: 'Sakhir', country: 'Bahrain' };

const MIAMI_2026 = meetingOpenF1({ meeting_key: 1281, meeting_name: 'Miami Grand Prix', location: 'Miami', country_name: 'United States', circuit_short_name: 'Miami', date_start: '2026-05-01T16:30:00+00:00', year: 2026 });
const BAHRAIN_2026 = meetingOpenF1({ meeting_key: 1279, date_start: '2026-04-10T11:30:00+00:00', year: 2026 });
const TESTING_2026 = meetingOpenF1({ meeting_key: 1270, meeting_name: 'Pre-Season Testing', meeting_official_name: 'FORMULA 1 PRE-SEASON TESTING 2026', date_start: '2026-02-11T07:00:00+00:00', year: 2026 });
const BAHRAIN_2027 = meetingOpenF1({ meeting_key: 1400, date_start: '2027-04-09T11:30:00+00:00', year: 2027 });

/** Fake OpenF1 client: meetings per year and one drivable session for every meeting. */
function fakeClient(meetingsByYear) {
  return {
    getMeetings: jest.fn(async year => meetingsByYear[year] ?? []),
    getSessions: jest.fn(async meetingKey => [sessionOpenF1({
      session_key: meetingKey * 10, meeting_key: meetingKey, date_start: '2026-11-01T15:00:00+00:00',
    })]),
    getLaps: jest.fn(async ({ session_key }) => [lapOpenF1({ session_key, date_start: '2026-11-01T15:05:20.099000+00:00' })]),
    getLocation: jest.fn(async sessionKey => locationLoop(60, { inicio: '2026-11-01T15:05:20.300Z', session_key: sessionKey })),
  };
}

// First argument of each call (the season or meeting key); the options are checked separately.
const firstArgs = fn => fn.mock.calls.map(([first]) => first);

beforeEach(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await AsyncStorage.clear();
});

afterEach(() => jest.restoreAllMocks());

describe('matchMeeting', () => {
  test('matches by circuit name or locality, case- and accent-insensitively', () => {
    expect(matchMeeting(MEETINGS_2026, ABU_DHABI, NOW).meeting_key).toBe(1302);
    expect(matchMeeting([...MEETINGS_2026, MIAMI_2026], LAS_VEGAS, NOW).meeting_key).toBe(1300);
    expect(matchMeeting(MEETINGS_2026, { circuitName: 'Autódromo José Carlos Pace', locality: 'SAO PAULO', country: 'Brazil' }, NOW)
      .meeting_key).toBe(1299);
  });

  test('accepts a country match only when it is unique', () => {
    const qatar = meetingOpenF1({ meeting_key: 1301, meeting_name: 'Qatar Grand Prix', location: 'Lusail', country_name: 'Qatar', circuit_short_name: 'Lusail', date_start: '2026-11-27T13:30:00+00:00', year: 2026 });
    expect(matchMeeting([...MEETINGS_2026, qatar], { circuitName: 'Losail International Circuit', locality: 'Al Daayen', country: 'Qatar' }, NOW)
      .meeting_key).toBe(1301);
    // Two races in the United States: the country alone is not enough.
    expect(matchMeeting([...MEETINGS_2026, MIAMI_2026], { circuitName: 'Unknown', locality: 'Unknown', country: 'USA' }, NOW)).toBeNull();
  });

  test('ignores cancelled meetings, testing and meetings that have not started', () => {
    expect(matchMeeting(MEETINGS_2026, { circuitName: 'Jeddah Corniche Circuit', locality: 'Jeddah', country: 'Saudi Arabia' }, NOW)).toBeNull();
    expect(matchMeeting([TESTING_2026], BAHRAIN, NOW)).toBeNull();
    expect(matchMeeting([BAHRAIN_2027], BAHRAIN, NOW)).toBeNull();
    expect(matchMeeting([TESTING_2026, BAHRAIN_2026], BAHRAIN, NOW).meeting_key).toBe(1279);
  });
});

test('candidateYears tries the requested season and one prior OpenF1 season', () => {
  expect(candidateYears(2026, NOW)).toEqual([2026, 2025]);
  expect(candidateYears(2023, NOW)).toEqual([2023]);
  expect(candidateYears(2021, NOW)).toEqual([2025]);
  expect(candidateYears(undefined, NOW)).toEqual([2025]);
});

test('draws the outline of the matching meeting with one outline fetch', async () => {
  const client = fakeClient({ 2026: MEETINGS_2026 });

  const result = await getTrackOutlineForRace(ABU_DHABI, { client, now: NOW });

  expect(result).toMatchObject({ disponible: true, meetingName: 'Abu Dhabi Grand Prix', meetingYear: 2026 });
  expect(result.points.length).toBeGreaterThan(20);
  result.points.forEach(point => {
    expect(Number.isFinite(point.x)).toBe(true);
    expect(Number.isFinite(point.y)).toBe(true);
  });
  expect(firstArgs(client.getMeetings)).toEqual([2026]);
  expect(firstArgs(client.getSessions)).toEqual([1302]);
  expect(client.getLocation).toHaveBeenCalledTimes(1);
  // Every OpenF1 request of the outline waits up to 12 s instead of the client default of 4 s.
  [client.getMeetings, client.getSessions, client.getLaps, client.getLocation].forEach(fn => {
    fn.mock.calls.forEach(call => expect(call[call.length - 1]).toEqual({ timeoutMs: 12000 }));
  });
});

test('falls back once to the previous season when the requested one has no held match', async () => {
  const client = fakeClient({ 2027: [BAHRAIN_2027], 2026: [TESTING_2026, BAHRAIN_2026] });

  const result = await getTrackOutlineForRace({ ...BAHRAIN, year: 2027 }, { client, now: NOW });

  expect(result).toMatchObject({ disponible: true, meetingYear: 2026, meetingName: 'Bahrain Grand Prix' });
  expect(firstArgs(client.getMeetings)).toEqual([2027, 2026]);
  expect(firstArgs(client.getSessions)).toEqual([1279]);
});

test('for seasons before 2023 it queries only the most recent complete OpenF1 season', async () => {
  const client = fakeClient({ 2025: [meetingOpenF1({ meeting_key: 1250, date_start: '2025-04-11T11:30:00+00:00', year: 2025 })] });

  const result = await getTrackOutlineForRace({ ...BAHRAIN, year: 2008 }, { client, now: NOW });

  expect(result).toMatchObject({ disponible: true, meetingYear: 2025 });
  expect(firstArgs(client.getMeetings)).toEqual([2025]);
});

test('reports unavailable without inventing an outline when nothing matches', async () => {
  const client = fakeClient({ 2026: MEETINGS_2026, 2025: [] });
  await expect(getTrackOutlineForRace({ year: 2026, circuitName: 'Circuito inexistente', locality: 'Nowhere', country: 'Atlantis' }, { client, now: NOW }))
    .resolves.toEqual({ disponible: false });
  expect(firstArgs(client.getMeetings)).toEqual([2026, 2025]);
  expect(client.getSessions).not.toHaveBeenCalled();
});

test('does not try another meeting when the outline fetch fails', async () => {
  const client = fakeClient({ 2026: MEETINGS_2026 });
  client.getSessions.mockResolvedValue([]);
  await expect(getTrackOutlineForRace(ABU_DHABI, { client, now: NOW })).resolves.toEqual({ disponible: false });
  expect(client.getSessions).toHaveBeenCalledTimes(1);
  expect(client.getMeetings).toHaveBeenCalledTimes(1);
});

test('stops on network errors and never throws', async () => {
  const client = fakeClient({});
  client.getMeetings.mockRejectedValue(new TypeError('Network request failed'));
  await expect(getTrackOutlineForRace(ABU_DHABI, { client, now: NOW })).resolves.toEqual({ disponible: false });
  expect(client.getMeetings).toHaveBeenCalledTimes(1);
  await expect(getTrackOutlineForRace({}, { client, now: NOW })).resolves.toEqual({ disponible: false });
});

test('caches the outline per circuit without TTL', async () => {
  const client = fakeClient({ 2026: MEETINGS_2026 });
  const first = await getTrackOutlineForRace(ABU_DHABI, { client, now: NOW });
  const stored = JSON.parse(await AsyncStorage.getItem(`@f1fan_cache_${circuitCacheKey(ABU_DHABI)}`));
  expect(stored.data).toEqual({ points: first.points, meetingName: 'Abu Dhabi Grand Prix', meetingYear: 2026 });

  const otherClient = fakeClient({});
  const second = await getTrackOutlineForRace({ ...ABU_DHABI, year: 2030 }, { client: otherClient, now: NOW + 400 * 24 * 3600 * 1000 });
  expect(second).toEqual(first);
  expect(otherClient.getMeetings).not.toHaveBeenCalled();
  expect(circuitCacheKey(ABU_DHABI)).toBe('openf1_v1_track_outline_yas_marina_circuit');
});
