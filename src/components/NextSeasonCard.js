import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Type, font } from '../theme/typography';
import CountryFlag from './CountryFlag';
import { formatRaceDay } from '../utils/relativeTime';

/**
 * First race of the next season, or an honest "not published yet" state.
 * @param {object} next `proximaTemporada` from HomeOffseasonService.
 */
export default function NextSeasonCard({ next }) {
  const temporada = next?.temporada;
  if (next?.disponible !== true) {
    return (
      <View testID="next-season-card" style={styles.card}>
        <View style={styles.bar} />
        <View style={styles.body}>
          <Text style={styles.title}>{`Calendario ${temporada ?? 'de la próxima temporada'} aún no publicado`}</Text>
          <Text style={styles.sub}>La primera carrera aparecerá aquí cuando se publique.</Text>
        </View>
      </View>
    );
  }
  const name = next.nombre || (next.ronda ? `Ronda ${next.ronda}` : 'Primera carrera');

  return (
    <View testID="next-season-card" style={styles.card}>
      <View style={[styles.bar, styles.barActive]} />
      <View style={styles.body}>
        <Text style={styles.eyebrow}>{`Temporada ${temporada} · primera carrera`}</Text>
        <View style={styles.nameRow}>
          <CountryFlag country={next.pais} size={22} style={styles.flag} />
          <Text style={styles.title}>{name}</Text>
        </View>
        {next.fecha ? <Text style={styles.date}>{formatRaceDay(next.fecha)}</Text> : null}
        {next.circuito ? <Text style={styles.sub}>{next.circuito}</Text> : null}
        {Number.isInteger(next.totalRondas) && next.totalRondas > 0 ? (
          <Text style={styles.sub}>{`${next.totalRondas} ${next.totalRondas === 1 ? 'carrera publicada' : 'carreras publicadas'}`}</Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.hairline,
    paddingVertical: 14,
    paddingHorizontal: 15,
    marginHorizontal: 16,
    marginBottom: 4,
  },
  // 3x26 status bar: muted until a calendar is published.
  bar: {
    width: 3,
    height: 26,
    borderRadius: 2,
    backgroundColor: Colors.mutedBar,
    marginRight: 13,
  },
  barActive: {
    backgroundColor: Colors.statusUpcoming,
  },
  body: {
    flex: 1,
  },
  eyebrow: {
    ...Type.eyebrow,
    color: Colors.textMuted,
    letterSpacing: 1.2,
    marginBottom: 6,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flag: {
    marginRight: 8,
  },
  title: {
    ...font('archivo', 700),
    flexShrink: 1,
    color: Colors.textPrimary,
    fontSize: 15,
    lineHeight: 20,
  },
  date: {
    ...Type.monoValue,
    color: Colors.textPrimary,
    marginTop: 6,
  },
  sub: {
    ...Type.caption,
    color: Colors.textMuted,
    lineHeight: 17,
    marginTop: 3,
  },
});
