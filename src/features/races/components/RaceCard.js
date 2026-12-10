import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors } from '../../../core/theme/colors';
import { Type, font } from '../../../core/theme/typography';
import { Ionicons } from '@expo/vector-icons';
import CountryFlag from '../../../core/components/CountryFlag';

export default function RaceCard({ race, onPress, onLivePress }) {
  const isLive = race.isLive === true || race.estado === 'En curso';
  const isNext = Boolean(race.isNext);
  const isFinished = race.estado === 'Finalizado' || race.status === 'Finalizado';

  return (
    <TouchableOpacity
      style={[
        styles.card,
        isNext && styles.cardNext,
        isLive && styles.cardLive
      ]}
      onPress={onPress}
      accessibilityRole="button"
      activeOpacity={0.8}
    >
      <View style={styles.topRow}>
        <View style={styles.countryInfo}>
          {race.flag ? (
            <Text style={styles.flag}>{race.flag || '🏁'}</Text>
          ) : (
            // Calendar data has no emoji flag: show the country's flag image, or 🏁 when unknown.
            <CountryFlag
              country={race.country || race.pais || race.circuito?.pais}
              size={24}
              style={styles.flagImage}
              fallback={<Text style={styles.flag}>{race.flag || '🏁'}</Text>}
            />
          )}
          <View>
            <Text style={styles.country}>{race.country || race.pais || 'País no disponible'}</Text>
            <Text style={styles.round}>{race.round != null ? `ROUND ${race.round}` : 'Ronda no disponible'}</Text>
          </View>
        </View>

        {race.isWatched && (
          <View style={styles.watchedBadge}>
            <Ionicons name="checkmark-circle" size={12} color={Colors.accentCyan} style={{ marginRight: 4 }} />
            <Text style={styles.watchedText}>VISTA</Text>
          </View>
        )}

        {isLive ? (
          <TouchableOpacity accessibilityRole="button" style={styles.liveButton} onPress={onLivePress}>
            <View style={styles.pulseDot} />
            <Text style={styles.liveBtnText}>ENTRAR AL LIVE</Text>
          </TouchableOpacity>
        ) : isFinished ? (
          <View style={styles.winnerBadge}>
            <Text style={styles.winnerText}>{race.winner ? `Ganador: ${race.winner}` : 'Resultado no disponible'}</Text>
          </View>
        ) : (
          <View style={styles.upcomingBadge}>
            <Text style={styles.upcomingText}>{race.localChileHour || 'Hora por confirmar'}</Text>
          </View>
        )}
      </View>

      <Text style={styles.raceName}>{race.name || race.nombreOficial || race.nombreCorto || 'Nombre del GP no disponible'}</Text>
      <Text style={styles.circuitName}>{race.circuit || race.circuito?.nombreCircuito || 'Circuito no disponible'}</Text>

      <View style={styles.footerRow}>
        <View style={styles.dateRow}>
          <Ionicons name="calendar-outline" size={13} color={Colors.textMuted} style={{ marginRight: 6 }} />
          <Text style={styles.dateText}>{race.dateRange || 'Fecha por confirmar'}</Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    padding: 14,
    marginHorizontal: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  // Next race: dark red tint and red hairline (screen 14 highlighted round).
  cardNext: {
    backgroundColor: Colors.heroTint,
    borderColor: Colors.heroBorder,
  },
  cardLive: {
    borderColor: Colors.liveBorder,
    backgroundColor: Colors.backgroundCard,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  countryInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    marginRight: 10,
  },
  flag: {
    fontSize: 22,
    marginRight: 10,
  },
  flagImage: {
    marginRight: 10,
  },
  country: {
    ...Type.cardTitle,
    color: Colors.textPrimary,
  },
  round: {
    ...font('mono', 700),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1.5,
    marginTop: 1,
  },
  // Primary action: white CTA with dark ink (screen 14 "ENTRAR AL LIVE").
  liveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.textPrimary,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    borderRadius: 10,
  },
  pulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.primaryRed,
    marginRight: 6,
  },
  liveBtnText: {
    ...font('archivo', 700),
    color: Colors.background,
    fontSize: 12,
    letterSpacing: 0.7,
  },
  winnerBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  winnerText: {
    ...font('archivo', 700),
    color: Colors.accentYellow,
    fontSize: 12,
  },
  upcomingBadge: {
    paddingVertical: 4,
  },
  upcomingText: {
    ...font('mono', 600),
    color: Colors.textSecondary,
    fontSize: 12,
  },
  // "Carrera vista" marker: cyan hairline pill.
  watchedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 210, 190, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(0, 210, 190, 0.3)',
    marginRight: 6,
  },
  watchedText: {
    ...font('mono', 700),
    color: Colors.accentCyan,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  raceName: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 18,
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  circuitName: {
    ...Type.monoMeta,
    color: Colors.textSecondary,
    marginBottom: 12,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
    paddingTop: 10,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateText: {
    ...Type.monoMeta,
    color: Colors.textSecondary,
  },
});
