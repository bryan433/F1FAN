import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { Type, font } from '../theme/typography';
import PressableScale from './PressableScale';
import CountryFlag from './CountryFlag';
import AnimatedTrackOutline from './AnimatedTrackOutline';
import { formatRaceDay } from '../utils/relativeTime';

const OUTLINE_WIDTH = 116;
const OUTLINE_HEIGHT = 84;

/**
 * Last Grand Prix of the summarized season: flag, name, date, winner and pole, plus the real
 * circuit outline when OpenF1 has it. Pressing it opens the GP detail.
 *
 * @param {object} race      `ultimaCarrera` from HomeOffseasonService.
 * @param {object} outline   { status: 'loading'|'ready'|'unavailable', points, meetingYear }.
 */
export default function LastGrandPrixCard({ race, outline, onPress }) {
  if (race?.disponible !== true) {
    return (
      <View style={styles.unavailable}>
        <Text style={styles.unavailableText}>Resultado del último Gran Premio no disponible.</Text>
      </View>
    );
  }
  const name = race.nombre || (race.ronda ? `Ronda ${race.ronda}` : 'Gran Premio');
  const day = formatRaceDay(race.fecha);
  const showOutline = outline?.status === 'ready' && Array.isArray(outline.points);
  const outlineYear = showOutline && Number.isInteger(outline.meetingYear) && outline.meetingYear !== race.temporada
    ? outline.meetingYear : null;
  const label = [
    `Último Gran Premio: ${name}`,
    day ? `fecha ${day}` : null,
    `ganador ${race.ganador}`,
    race.pole ? `pole ${race.pole}` : null,
  ].filter(Boolean).join(', ');

  return (
    <PressableScale
      testID="last-gp-card"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Abre el detalle del Gran Premio"
      onPress={onPress}
      style={styles.card}
    >
      <View style={styles.top}>
        <View style={styles.info}>
          {race.ronda ? <Text style={styles.eyebrow}>{`Ronda ${race.ronda}`}</Text> : null}
          <View style={styles.nameRow}>
            <CountryFlag country={race.pais} size={22} style={styles.flag} />
            <Text style={styles.name}>{name}</Text>
          </View>
          {day ? <Text style={styles.meta}>{day}</Text> : null}
          {race.circuito ? <Text style={styles.circuit} numberOfLines={2}>{race.circuito}</Text> : null}
        </View>
        {outline?.status === 'loading' && <View testID="last-gp-outline-skeleton" style={styles.outlineSkeleton} />}
        {showOutline && (
          <AnimatedTrackOutline points={outline.points} width={OUTLINE_WIDTH} height={OUTLINE_HEIGHT} color={Colors.accentCyan} />
        )}
      </View>

      <View style={styles.results}>
        <View style={styles.resultRow}>
          <Text style={styles.resultLabel}>GANADOR</Text>
          <Text style={styles.resultValue} numberOfLines={1}>{race.ganador}</Text>
        </View>
        {race.pole ? (
          <View style={styles.resultRow}>
            <Text style={styles.resultLabel}>POLE</Text>
            <Text style={styles.resultValue} numberOfLines={1}>{race.pole}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.footer}>
        {outlineYear ? <Text style={styles.caption}>{`Trazado: OpenF1 ${outlineYear}`}</Text> : <View />}
        <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.hairline,
    paddingTop: 15,
    paddingBottom: 12,
    paddingHorizontal: 15,
    marginHorizontal: 16,
    marginBottom: 4,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  info: {
    flex: 1,
    marginRight: 10,
  },
  eyebrow: {
    ...Type.eyebrow,
    color: Colors.textMuted,
    marginBottom: 6,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flag: {
    marginRight: 8,
  },
  name: {
    ...font('archivo', 800),
    flexShrink: 1,
    color: Colors.textPrimary,
    fontSize: 17,
    lineHeight: 21,
    letterSpacing: -0.2,
  },
  meta: {
    ...Type.monoMeta,
    color: Colors.textSecondary,
    marginTop: 6,
  },
  circuit: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 3,
  },
  outlineSkeleton: {
    width: OUTLINE_WIDTH,
    height: OUTLINE_HEIGHT,
    borderRadius: 10,
    backgroundColor: Colors.surfaceHigh,
  },
  results: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
    paddingTop: 8,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  resultLabel: {
    ...Type.eyebrow,
    width: 84,
    color: Colors.textMuted,
    letterSpacing: 1.2,
  },
  resultValue: {
    ...Type.rowTitle,
    flex: 1,
    color: Colors.textPrimary,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  caption: {
    ...Type.monoMeta,
    color: Colors.textMuted,
  },
  unavailable: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.hairline,
    paddingVertical: 14,
    paddingHorizontal: 15,
    marginHorizontal: 16,
    marginBottom: 4,
  },
  unavailableText: {
    ...Type.body,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
});
