import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors } from '../../../core/theme/colors';
import { Type, font } from '../../../core/theme/typography';
import { Ionicons } from '@expo/vector-icons';

export default function SessionCard({ session, onPress }) {
  const isLive = session.esLive === true || session.estado === 'En curso';
  const isFinished = ['Finalizado', 'Finalizada'].includes(session.estado);
  const isScheduled = ['Programado', 'Programada'].includes(session.estado);
  const hasLap = Number.isInteger(session.vueltaActual) && session.vueltaActual >= 0;
  const hasHour = typeof session.horaChile === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(session.horaChile);
  const dateLabel = session.dia || (session.date ? `${session.date} (fecha UTC)` : null);
  const timeLabel = hasHour ? `${session.horaChile} (Santiago)` : 'Hora por confirmar';
  const scheduleLabel = dateLabel ? `${dateLabel} ${timeLabel}` : hasHour ? timeLabel : 'Fecha y hora por confirmar';
  const stateLabel = isScheduled ? 'PROGRAMADA' : session.estado && session.estado !== 'Estado no confirmado'
    ? session.estado : 'ESTADO NO CONFIRMADO';

  return (
    <TouchableOpacity
      style={[styles.card, isLive && styles.liveCard]}
      onPress={onPress}
      accessibilityRole="button"
      activeOpacity={0.75}
    >
      <View style={[styles.statusBar, isLive && styles.statusBarLive]} />

      <View style={styles.leftCol}>
        <View style={styles.titleRow}>
          <Text style={styles.sessionType}>{session.tipo}</Text>
          {isLive && (
            <View style={styles.liveIndicator}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>EN VIVO</Text>
            </View>
          )}
        </View>
        <Text style={[styles.timeText, isLive && styles.timeTextLive]}>{scheduleLabel}</Text>
      </View>

      <View style={styles.rightCol}>
        {isLive ? hasLap && (
          <View style={styles.badgeLive}>
            <Text style={styles.badgeLiveText}>VUELTA {session.vueltaActual}</Text>
            <Ionicons name="chevron-forward" size={14} color={Colors.liveInk} />
          </View>
        ) : isFinished ? (
          <View style={styles.badgeFinished}>
            <Text style={styles.badgeFinishedText}>FINALIZADO</Text>
          </View>
        ) : (
          <View style={styles.badgeUpcoming}>
            <Text style={styles.badgeUpcomingText}>{stateLabel}</Text>
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 13,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginHorizontal: 16,
    marginBottom: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  liveCard: {
    borderColor: Colors.liveBorder,
  },
  // Decorative 3x26 status bar: muted by default, green while live.
  statusBar: {
    width: 3,
    height: 26,
    borderRadius: 2,
    backgroundColor: Colors.mutedBar,
    marginRight: 13,
  },
  statusBarLive: {
    backgroundColor: Colors.live,
  },
  leftCol: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3,
  },
  sessionType: {
    ...Type.rowTitle,
    color: Colors.textPrimary,
    marginRight: 8,
  },
  liveIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(23, 232, 143, 0.12)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.live,
    marginRight: 5,
  },
  liveText: {
    ...font('mono', 700),
    color: Colors.live,
    fontSize: 12,
    letterSpacing: 1,
  },
  timeText: {
    ...Type.monoMeta,
    color: Colors.textMuted,
  },
  timeTextLive: {
    color: Colors.live,
  },
  // Long state labels wrap on the right instead of squeezing the title column.
  rightCol: {
    alignItems: 'flex-end',
    marginLeft: 10,
    flexShrink: 1,
    maxWidth: '50%',
  },
  // Live pill ("ENTRAR" look): green fill with dark ink.
  badgeLive: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.live,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  badgeLiveText: {
    ...Type.pill,
    color: Colors.liveInk,
    marginRight: 3,
  },
  badgeFinished: {
    paddingVertical: 4,
  },
  badgeFinishedText: {
    ...font('mono', 600),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 0.3,
    textAlign: 'right',
  },
  badgeUpcoming: {
    paddingVertical: 4,
  },
  badgeUpcomingText: {
    ...font('mono', 600),
    color: Colors.textSecondary,
    fontSize: 12,
    letterSpacing: 0.3,
    textAlign: 'right',
  },
});
