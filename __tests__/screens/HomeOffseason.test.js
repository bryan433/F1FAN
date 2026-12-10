import React from 'react';
import { Animated, Linking, ScrollView } from 'react-native';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';
import HomeScreen from '../../src/features/home/screens/HomeScreen';
import F1DataService from '../../src/core/services/F1DataService';
import { getLatestNews } from '../../src/core/services/NewsService';
import { getOffseasonSummary, resolveOffseasonYear } from '../../src/core/services/HomeOffseasonService';
import { getTrackOutlineForRace } from '../../src/core/services/TrackOutlineService';
import { adaptSeasonCalendar, unavailableNextRace } from '../../src/core/services/JolpicaCalendarAdapter';
import { calendarRace } from '../fixtures/calendar';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

jest.mock('../../src/core/services/F1DataService', () => ({
  getNextRace: jest.fn(),
  getCalendarSnapshot: jest.fn(),
  subscribeConnectionChange: jest.fn(),
  isOfflineMode: false,
}));
jest.mock('../../src/core/services/NewsService', () => ({
  getLatestNews: jest.fn(),
  NEWS_SOURCE_LABEL: 'Motorsport.com',
}));
jest.mock('../../src/core/services/HomeOffseasonService', () => ({
  getOffseasonSummary: jest.fn(),
  resolveOffseasonYear: jest.fn(),
}));
jest.mock('../../src/core/services/TrackOutlineService', () => ({
  getTrackOutlineForRace: jest.fn(),
}));

const now = Date.parse('2026-12-10T15:00:00Z');
const HOUR = 60 * 60 * 1000;
const hidden = { includeHiddenElements: true };

const driver = (posicion, nombre, apellido, puntos, extra = {}) => ({
  posicion, nombre, apellido, codigo: apellido.slice(0, 3).toUpperCase(), numero: posicion * 10,
  equipo: `Equipo ${posicion}`, colorHex: null, puntos, victorias: 4 - posicion, nacionalidad: null,
  headshotUrl: null, ...extra,
});

function summary(overrides = {}) {
  return {
    temporada: 2025,
    temporadaSolicitada: 2025,
    standings: {
      disponible: true, temporada: 2025, ronda: 24, totalRondas: 24, temporadaTerminada: true,
      origen: 'api', guardadoEn: null, aviso: null,
      top3: [
        driver(1, 'Ana', 'Prueba', 410, { headshotUrl: 'https://media.example.test/ana.png' }),
        driver(2, 'Bruno', 'Ensayo', 395),
        driver(3, 'Carla', 'Control', 300),
      ],
    },
    ultimaCarrera: {
      disponible: true, temporada: 2025, ronda: 24, nombre: 'GP de cierre', circuito: 'Circuito de cierre',
      localidad: 'Ciudad de cierre', pais: 'Brasil', fecha: '2025-12-07', fechaCarreraUTC: '2025-12-07T13:00:00Z',
      ganador: 'Ana Prueba', pole: 'Bruno Ensayo',
    },
    proximaTemporada: { disponible: false, temporada: 2026 },
    ...overrides,
  };
}

const newsItem = (n, extra = {}) => ({
  id: `n${n}`,
  title: `Titular ${n}`,
  link: `https://es.motorsport.com/f1/news/titular-${n}/`,
  publishedAt: new Date(now - 2 * HOUR).toISOString(),
  imageUrl: `https://cdn.example.test/${n}.jpg`,
  source: 'Motorsport.com',
  ...extra,
});
const newsReady = (extra = {}) => ({
  disponible: true, items: [1, 2, 3, 4, 5].map(n => newsItem(n)), origen: 'api', guardadoEn: null, ...extra,
});

function openHome() {
  const navigation = { navigate: jest.fn() };
  return { ...render(<HomeScreen navigation={navigation} />), navigation };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(now);
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  jest.spyOn(Animated, 'timing').mockImplementation(
    jest.requireActual('react-native/Libraries/Animated/AnimatedMock').default.timing,
  );
  // The news carousel snaps with a spring: it lands at once in these screen tests.
  jest.spyOn(Animated, 'spring').mockImplementation(
    jest.requireActual('react-native/Libraries/Animated/AnimatedMock').default.spring,
  );
  F1DataService.getNextRace.mockReset().mockResolvedValue(unavailableNextRace('sin_proxima_carrera', 2026));
  F1DataService.getCalendarSnapshot.mockReset().mockRejectedValue(new Error('sin calendario'));
  F1DataService.subscribeConnectionChange.mockReturnValue(jest.fn());
  F1DataService.isOfflineMode = false;
  resolveOffseasonYear.mockReturnValue(2025);
  getOffseasonSummary.mockReset().mockResolvedValue(summary());
  getTrackOutlineForRace.mockReset().mockResolvedValue({ disponible: false });
  getLatestNews.mockReset().mockResolvedValue(newsReady());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Inicio sin próxima carrera', () => {
  test('keeps the status and its retry, then shows the champion with photo, team and points', async () => {
    openHome();
    expect(await screen.findByText('Campeón 2025')).toBeTruthy();
    expect(screen.getByText('Sin próxima carrera publicada')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Volver a consultar' })).toBeTruthy();
    expect(screen.getByText('PRUEBA')).toBeTruthy();
    expect(screen.getByText('Equipo 1')).toBeTruthy();
    expect(screen.getByText('410')).toBeTruthy();
    expect(screen.getByLabelText('Posición 2: Bruno Ensayo, Equipo 2, 395 puntos')).toBeTruthy();
    expect(screen.getByLabelText('Posición 3: Carla Control, Equipo 3, 300 puntos')).toBeTruthy();
    const photos = screen.getAllByTestId('driver-photo-image', hidden);
    expect(photos[0].props.source).toEqual({ uri: 'https://media.example.test/ana.png' });
    expect(getOffseasonSummary).toHaveBeenCalledWith({ year: 2025 });
  });

  test('says "Líder" after a round, never "Campeón", while the season is still open', async () => {
    getOffseasonSummary.mockResolvedValue(summary({
      standings: { ...summary().standings, ronda: 20, temporadaTerminada: false },
    }));
    openHome();
    expect(await screen.findByText('Líder · tras la ronda 20')).toBeTruthy();
    expect(screen.queryByText(/Campeón/)).toBeNull();
    expect(screen.getByLabelText(/^Líder del campeonato tras la ronda 20: Ana Prueba/)).toBeTruthy();
  });

  test('the last Grand Prix shows flag, date, winner, pole and the outline with its source year', async () => {
    getTrackOutlineForRace.mockResolvedValue({
      disponible: true, meetingYear: 2024, meetingName: 'GP de cierre',
      points: [{ x: 10, y: 10 }, { x: 200, y: 10 }, { x: 200, y: 150 }, { x: 10, y: 150 }],
    });
    openHome();
    expect(await screen.findByText('GP de cierre')).toBeTruthy();
    expect(screen.getByText('7 dic 2025')).toBeTruthy();
    expect(screen.getByText('Ana Prueba')).toBeTruthy();
    expect(screen.getByText('GANADOR')).toBeTruthy();
    expect(screen.getByText('POLE')).toBeTruthy();
    expect(screen.getAllByText('Bruno Ensayo').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId('country-flag', hidden).props.source.uri).toMatch(/\/br\.png$/);
    expect(await screen.findByText('Trazado: OpenF1 2024')).toBeTruthy();
    expect(screen.getByTestId('track-outline', hidden)).toBeTruthy();
    expect(getTrackOutlineForRace).toHaveBeenCalledWith({
      year: 2025, circuitName: 'Circuito de cierre', locality: 'Ciudad de cierre', country: 'Brasil',
    });
  });

  test('pressing the last Grand Prix opens DetalleGP with the published calendar entry', async () => {
    const entry = adaptSeasonCalendar([calendarRace({ season: '2025', round: '24', raceName: 'GP de cierre' })], '2025', now)[0];
    F1DataService.getCalendarSnapshot.mockResolvedValue({ data: [entry] });
    const { navigation } = openHome();
    fireEvent.press(await screen.findByRole('button', { name: /^Último Gran Premio: GP de cierre/ }));
    await waitFor(() => expect(navigation.navigate).toHaveBeenCalledWith('DetalleGP', { meeting: entry }));
    expect(F1DataService.getCalendarSnapshot).toHaveBeenCalledWith(2025);
  });

  test('without the calendar entry DetalleGP still gets the circuit, round and date', async () => {
    const { navigation } = openHome();
    fireEvent.press(await screen.findByRole('button', { name: /^Último Gran Premio/ }));
    await waitFor(() => expect(navigation.navigate).toHaveBeenCalledTimes(1));
    const [route, { meeting }] = navigation.navigate.mock.calls[0];
    expect(route).toBe('DetalleGP');
    expect(meeting).toEqual(expect.objectContaining({
      season: 2025, round: 24, nombreOficial: 'GP de cierre', date: '2025-12-07', sesiones: [],
      circuito: { nombreCircuito: 'Circuito de cierre', ciudad: 'Ciudad de cierre', pais: 'Brasil' },
    }));
  });

  test('the next season shows its first race, or says the calendar is not published', async () => {
    getOffseasonSummary.mockResolvedValue(summary({
      proximaTemporada: {
        disponible: true, temporada: 2026, ronda: 1, totalRondas: 24, nombre: 'GP inaugural',
        circuito: 'Circuito inaugural', localidad: null, pais: 'Brasil', fecha: '2026-03-08', fechaCarreraUTC: null,
      },
    }));
    const view = openHome();
    expect(await screen.findByText('GP inaugural')).toBeTruthy();
    expect(screen.getByText('8 mar 2026')).toBeTruthy();
    view.unmount();

    getOffseasonSummary.mockResolvedValue(summary());
    openHome();
    expect(await screen.findByText('Calendario 2026 aún no publicado')).toBeTruthy();
  });

  test('a failing section does not hide the others', async () => {
    getOffseasonSummary.mockResolvedValue(summary({ standings: { disponible: false } }));
    getLatestNews.mockResolvedValue({ disponible: false, motivo: 'error' });
    openHome();
    expect(await screen.findByText('La clasificación de 2025 no está disponible en este momento.')).toBeTruthy();
    expect(screen.getByText('GP de cierre')).toBeTruthy();
    expect(screen.getByText('Calendario 2026 aún no publicado')).toBeTruthy();
    expect(await screen.findByText('No se pudieron cargar las noticias.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Volver a consultar' })).toBeTruthy();
  });

  test('news load even when the off-season summary is still loading', async () => {
    getOffseasonSummary.mockImplementation(() => new Promise(() => {}));
    openHome();
    expect(await screen.findByText('Titular 1')).toBeTruthy();
    expect(screen.getByLabelText('Cargando clasificación')).toBeTruthy();
    expect(screen.getByLabelText('Cargando último Gran Premio')).toBeTruthy();
  });
});

describe('Noticias en Inicio', () => {
  test('a carousel of up to eight headline cards with the source and the age, inside the only scroll view', async () => {
    getLatestNews.mockResolvedValue(newsReady({ items: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => newsItem(n)) }));
    openHome();
    expect(await screen.findByText('Noticias')).toBeTruthy();
    expect(await screen.findByText('Titular 1')).toBeTruthy();
    expect(screen.getAllByTestId('news-carousel-card', hidden)).toHaveLength(8);
    // Only the card on screen is exposed; the others are reached with the controls.
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Titular 1. Motorsport.com, hace 2 h' })).toBeTruthy();
    expect(screen.getByTestId('news-card-image').props.source).toEqual({ uri: 'https://cdn.example.test/1.jpg' });
    expect(screen.queryAllByTestId('news-row-image', hidden)).toHaveLength(0);
    expect(screen.getByText('Motorsport.com · hace 2 h')).toBeTruthy();
    expect(screen.getByText('1 / 8')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Noticia siguiente' })).toBeTruthy();
    expect(screen.getByText('Fuente: Motorsport.com')).toBeTruthy();
    expect(screen.queryByText(/^Guardado/)).toBeNull();
    expect(screen.UNSAFE_getAllByType(ScrollView)).toHaveLength(1);
    expect(getLatestNews).toHaveBeenCalledWith({ limit: 8, forceRefresh: false });
  });

  test('pressing a headline opens the article', async () => {
    openHome();
    fireEvent.press(await screen.findByRole('button', { name: 'Noticia siguiente' }));
    fireEvent.press(screen.getByRole('button', { name: 'Noticia siguiente' }));
    expect(screen.getByText('3 / 5')).toBeTruthy();
    fireEvent.press(screen.getByRole('link', { name: 'Titular 3. Motorsport.com, hace 2 h' }));
    expect(Linking.openURL).toHaveBeenCalledWith('https://es.motorsport.com/f1/news/titular-3/');
  });

  test('a broken image is removed instead of leaving an empty box', async () => {
    openHome();
    fireEvent(await screen.findByTestId('news-card-image'), 'error');
    expect(screen.queryByTestId('news-card-image')).toBeNull();
    expect(screen.getByText('Titular 1')).toBeTruthy();
  });

  test('a saved copy says when it was saved', async () => {
    getLatestNews.mockResolvedValue(newsReady({ origen: 'cache', guardadoEn: '2026-12-10T12:30:00Z' }));
    openHome();
    expect(await screen.findByText(/^Guardado \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)).toBeTruthy();
  });

  test.each([
    ['sin-servidor', false, 'Las noticias necesitan el servidor de F1Fan, que no está configurado.', false],
    ['sin-conexion', true, 'Sin conexión. Las noticias aparecerán cuando vuelvas a estar en línea.', true],
    ['error', false, 'No se pudieron cargar las noticias.', true],
  ])('unavailable (%s) shows its copy', async (motivo, offline, copy, retry) => {
    F1DataService.isOfflineMode = offline;
    getLatestNews.mockResolvedValue({ disponible: false, motivo });
    openHome();
    expect(await screen.findByText(copy)).toBeTruthy();
    expect(Boolean(screen.queryByRole('button', { name: 'Volver a cargar noticias' }))).toBe(retry);
  });

  test('a network failure while the calendar just answered is reported as a load error', async () => {
    getLatestNews.mockResolvedValue({ disponible: false, motivo: 'sin-conexion' });
    openHome();
    expect(await screen.findByText('No se pudieron cargar las noticias.')).toBeTruthy();
    expect(screen.queryByText(/Sin conexión/)).toBeNull();
  });

  test('retry asks for fresh headlines', async () => {
    getLatestNews.mockResolvedValueOnce({ disponible: false, motivo: 'error' });
    openHome();
    fireEvent.press(await screen.findByRole('button', { name: 'Volver a cargar noticias' }));
    expect(await screen.findByText('Titular 1')).toBeTruthy();
    expect(getLatestNews).toHaveBeenLastCalledWith({ limit: 8, forceRefresh: true });
  });

  test('also appear below the race when a Grand Prix is upcoming', async () => {
    F1DataService.getNextRace.mockResolvedValue(adaptSeasonCalendar([calendarRace()], '2026', Date.parse('2026-11-01T12:00:00Z'))[0]);
    openHome();
    expect(await screen.findByText('Titular 1')).toBeTruthy();
    expect(screen.getByText('SESIONES DEL FIN DE SEMANA')).toBeTruthy();
    expect(getOffseasonSummary).not.toHaveBeenCalled();
  });

  test('are not shown while Inicio reports an error', async () => {
    F1DataService.getNextRace.mockRejectedValue(new Error('sin red'));
    openHome();
    expect(await screen.findByText('No se pudo consultar el próximo Gran Premio.')).toBeTruthy();
    expect(screen.queryByText('Noticias')).toBeNull();
    expect(getLatestNews).not.toHaveBeenCalled();
  });

  test('pull to refresh reloads everything and forces fresh headlines', async () => {
    openHome();
    expect(await screen.findByText('Titular 1')).toBeTruthy();
    await act(async () => {
      await screen.UNSAFE_getByType(ScrollView).props.refreshControl.props.onRefresh();
    });
    expect(F1DataService.getNextRace).toHaveBeenCalledTimes(2);
    expect(getOffseasonSummary).toHaveBeenCalledTimes(2);
    expect(getLatestNews).toHaveBeenLastCalledWith({ limit: 8, forceRefresh: true });
    expect(await screen.findByText('Titular 1')).toBeTruthy();
  });
});
