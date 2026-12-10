import React from 'react';
import { render, screen } from '@testing-library/react-native';
import TrackMap from '../../src/features/telemetry/components/TrackMap';

const oval = count => Array.from({ length: count }, (_, index) => ({
  x: 140 + 100 * Math.cos((2 * Math.PI * index) / count),
  y: 100 + 70 * Math.sin((2 * Math.PI * index) / count),
}));

test('sin coordenadas muestra no disponible sin dibujar un trazado de ejemplo', () => {
  render(<TrackMap />);
  expect(screen.getByRole('alert').props.children).toContain('Trazado no disponible');
  expect(screen.queryByText(/MARINA BAY|RUSSELL|NORRIS|DEMO|EN VIVO/)).toBeNull();
});

test('dibuja geometría de OpenF1 y no representa posiciones simuladas', () => {
  render(<TrackMap circuitName="Circuito real" points={oval(40)} />);
  expect(screen.getByText('Circuito real')).toBeTruthy();
  expect(screen.getByText('OPENF1')).toBeTruthy();
  expect(screen.getByText('Geometría de pista · OpenF1')).toBeTruthy();
  expect(screen.queryByTestId('track-reference-marker')).toBeNull();
  expect(screen.queryByText(/animación|piloto|posición/i)).toBeNull();
});

test('rechaza una colección sin suficientes coordenadas válidas', () => {
  render(<TrackMap points={[{ x: 0, y: 0 }, { x: NaN, y: 4 }]} />);
  expect(screen.getByRole('alert').props.children).toContain('Trazado no disponible');
});
