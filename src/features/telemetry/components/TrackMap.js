import React, { useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Easing } from 'react-native';
import { Colors } from '../../../core/theme/colors';
import { font } from '../../../core/theme/typography';
import { MAX_TRACK_SEGMENTS, TRACK_CANVAS, esPuntoValido, samplePoints } from '../../../core/utils/trackGeometry';
import { USE_NATIVE_DRIVER } from '../../../core/utils/motion';
import useReduceMotion from '../../../core/hooks/useReduceMotion';

// Duración de la aparición progresiva del trazado real ("se dibuja" en el sentido de la vuelta).
export const TRACK_REVEAL_MS = 600;
const REAL_SEGMENT_THICKNESS = 4;

/**
 * Posición, largo y ángulo de un segmento rotado entre dos puntos.
 */
function geometriaSegmento(pt, next) {
  const midX = (pt.x + next.x) / 2;
  const midY = (pt.y + next.y) / 2;
  const length = Math.hypot(next.x - pt.x, next.y - pt.y);
  const angle = Math.atan2(next.y - pt.y, next.x - pt.x) * (180 / Math.PI);
  return {
    left: midX - length / 2,
    top: midY - REAL_SEGMENT_THICKNESS / 2,
    width: length,
    transform: [{ rotate: `${angle}deg` }],
  };
}

/**
 * Dibuja únicamente coordenadas reales de OpenF1 normalizadas al lienzo TRACK_CANVAS.
 * La falta de datos no se sustituye por un trazado o posiciones de demostración.
 */
export default function TrackMap({ circuitName = 'Circuito no disponible', points }) {
  const realTrack = useMemo(() => {
    const validos = Array.isArray(points) ? points.filter(esPuntoValido) : [];
    return validos.length >= 2 ? samplePoints(validos, MAX_TRACK_SEGMENTS) : null;
  }, [points]);
  // Un trazado distinto se vuelve a dibujar desde cero.
  const claveTrazado = useMemo(() => (realTrack ? realTrack.map(p => `${p.x},${p.y}`).join(';') : ''), [realTrack]);

  if (realTrack) {
    return <TrazadoReal key={claveTrazado} trazado={realTrack} circuitName={circuitName} />;
  }
  return (
    <View style={styles.container}>
      <Text accessibilityRole="alert" style={styles.unavailableText}>Trazado no disponible: no hay coordenadas reales para mostrar.</Text>
    </View>
  );
}

/**
 * Trazado real de OpenF1. Al aparecer se dibuja segmento a segmento.
 * Con "Reducir movimiento" el trazado aparece completo de inmediato.
 */
function TrazadoReal({ trazado, circuitName }) {
  const reducir = useReduceMotion();
  const ultimo = trazado.length - 1; // índice del último punto = cantidad de segmentos
  const revelado = useRef(new Animated.Value(reducir ? ultimo : 0)).current; // segmentos visibles

  useEffect(() => {
    if (reducir) return undefined;
    const aparicion = Animated.timing(revelado, {
      toValue: ultimo,
      duration: TRACK_REVEAL_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    aparicion.start();
    return () => aparicion.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Si la preferencia de movimiento reducido llega después de montar, el trazado se completa ya.
  useEffect(() => {
    if (!reducir) return;
    revelado.stopAnimation();
    revelado.setValue(ultimo);
  }, [reducir]); // eslint-disable-line react-hooks/exhaustive-deps

  // Los segmentos solo cambian con el trazado.
  const segmentos = useMemo(() => trazado.slice(0, -1).map((pt, indice) => (
    <Animated.View
      key={indice}
      style={[
        styles.realTrackSegment,
        geometriaSegmento(pt, trazado[indice + 1]),
        { opacity: revelado.interpolate({ inputRange: [indice, indice + 1], outputRange: [0, 1], extrapolate: 'clamp' }) },
      ]}
    />
  )), [trazado, revelado]);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.trackName}>{circuitName}</Text>
        <View style={styles.statusBadge}>
          <Text style={styles.statusText}>OPENF1</Text>
        </View>
      </View>

      <View style={[styles.mapCanvas, styles.realCanvas]}>
        {segmentos}
      </View>

      <View style={[styles.legendRow, styles.realLegendRow]}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: Colors.accentCyan }]} />
          <Text style={styles.legendText}>Geometría de pista · OpenF1</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    padding: 16,
    marginHorizontal: 16,
    marginVertical: 10,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  trackName: {
    ...font('mono', 700),
    color: Colors.textSecondary,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  statusBadge: {
    backgroundColor: 'rgba(255, 42, 0, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  statusText: {
    ...font('mono', 700),
    color: Colors.primaryRed,
    fontSize: 12,
    letterSpacing: 0.6,
  },
  mapCanvas: {
    height: 210,
    position: 'relative',
    marginVertical: 8,
    justifyContent: 'center',
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
    paddingTop: 10,
    marginTop: 6,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 5,
  },
  legendText: {
    ...font('archivo', 600),
    color: Colors.textSecondary,
    fontSize: 12,
  },
  // ---- Trazado real (OpenF1) ----
  realCanvas: {
    width: TRACK_CANVAS.width,
    height: TRACK_CANVAS.height,
    alignSelf: 'center',
  },
  realTrackSegment: {
    position: 'absolute',
    height: REAL_SEGMENT_THICKNESS,
    backgroundColor: 'rgba(0, 215, 182, 0.75)',
    borderRadius: REAL_SEGMENT_THICKNESS / 2,
  },
  realLegendRow: {
    flexWrap: 'wrap',
    gap: 8,
  },
  unavailableText: {
    ...font('archivo', 500),
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    padding: 18,
    textAlign: 'center',
  },
});

