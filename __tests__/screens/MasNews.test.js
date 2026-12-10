import React from 'react';
import { Linking } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';
import MasScreen from '../../src/features/home/screens/MasScreen';
import { getLatestNews } from '../../src/core/services/NewsService';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

jest.mock('../../src/core/services/NewsService', () => ({
  getLatestNews: jest.fn(),
  NEWS_SOURCE_LABEL: 'Motorsport.com',
}));
jest.mock('../../src/core/services/AuthService', () => ({
  __esModule: true,
  default: { getCurrentUser: jest.fn(() => Promise.resolve(null)) },
}));

const now = Date.parse('2026-12-10T15:00:00Z');
const item = n => ({
  id: `n${n}`,
  title: `Noticia ${n}`,
  link: `https://es.motorsport.com/f1/news/noticia-${n}/`,
  publishedAt: new Date(now - 30 * 60 * 1000).toISOString(),
  imageUrl: n === 2 ? null : `https://cdn.example.test/${n}.jpg`,
  source: 'Motorsport.com',
});

function openMas() {
  return render(<MasScreen navigation={{ navigate: jest.fn() }} />);
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(now);
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  getLatestNews.mockReset().mockResolvedValue({
    disponible: true, items: [1, 2, 3, 4, 5].map(item), origen: 'api', guardadoEn: null,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('replaces the sample articles with real headlines and thumbnails', async () => {
  openMas();
  expect(screen.getByLabelText('Cargando noticias')).toBeTruthy();
  expect(await screen.findByText('Noticia 1')).toBeTruthy();
  expect(screen.getAllByRole('link')).toHaveLength(5);
  // A headline without an image keeps its row, without an empty thumbnail.
  expect(screen.getAllByTestId('news-row-image')).toHaveLength(4);
  expect(screen.getAllByText('Motorsport.com · hace 30 min')).toHaveLength(5);
  expect(screen.getByText('Fuente: Motorsport.com')).toBeTruthy();
  expect(screen.getByText('ARTÍCULOS Y ANÁLISIS TÉCNICO')).toBeTruthy();
  expect(screen.getByText('¿Cómo funciona el DRS y el Undercut?')).toBeTruthy();
  expect(getLatestNews).toHaveBeenCalledWith({ limit: 5, forceRefresh: false });
});

test('pressing a headline opens the article', async () => {
  openMas();
  fireEvent.press(await screen.findByRole('link', { name: 'Noticia 4. Motorsport.com, hace 30 min' }));
  expect(Linking.openURL).toHaveBeenCalledWith('https://es.motorsport.com/f1/news/noticia-4/');
});

test('a saved copy says when it was saved', async () => {
  getLatestNews.mockResolvedValue({
    disponible: true, items: [item(1)], origen: 'cache', guardadoEn: '2026-12-10T12:30:00Z',
  });
  openMas();
  expect(await screen.findByText(/^Guardado \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)).toBeTruthy();
});

test.each([
  ['sin-servidor', 'Las noticias necesitan el servidor de F1Fan, que no está configurado.', false],
  ['sin-conexion', 'Sin conexión. Las noticias aparecerán cuando vuelvas a estar en línea.', true],
  ['error', 'No se pudieron cargar las noticias.', true],
])('unavailable (%s) shows its copy and keeps the rest of Más', async (motivo, copy, retry) => {
  getLatestNews.mockResolvedValue({ disponible: false, motivo });
  openMas();
  expect(await screen.findByText(copy)).toBeTruthy();
  expect(Boolean(screen.queryByRole('button', { name: 'Volver a cargar noticias' }))).toBe(retry);
  expect(screen.getByText('Favoritos')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
});

test('retry asks for fresh headlines', async () => {
  getLatestNews.mockResolvedValueOnce({ disponible: false, motivo: 'sin-conexion' });
  openMas();
  fireEvent.press(await screen.findByRole('button', { name: 'Volver a cargar noticias' }));
  expect(await screen.findByText('Noticia 1')).toBeTruthy();
  expect(getLatestNews).toHaveBeenLastCalledWith({ limit: 5, forceRefresh: true });
});
