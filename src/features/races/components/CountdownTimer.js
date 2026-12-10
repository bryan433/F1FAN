import React, { useState, useEffect, useRef } from 'react';
import { Animated, Easing, View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors } from '../../../core/theme/colors';
import { Type, font } from '../../../core/theme/typography';
import { calculateTimeRemaining } from '../../../core/utils/timezone';
import { Ionicons } from '@expo/vector-icons';
import { USE_NATIVE_DRIVER } from '../../../core/utils/motion';
import useReduceMotion from '../../../core/hooks/useReduceMotion';

/**
 * Timing-board number: when the value changes, the new value rises 6 px into place and fades
 * in (180 ms). The text itself updates at once; the first render and reduce motion are static.
 */
function TickNumber({ value, style }) {
  const reduceMotion = useReduceMotion();
  const progress = useRef(new Animated.Value(1)).current;
  const previous = useRef(value);

  useEffect(() => {
    if (previous.current === value) return undefined;
    previous.current = value;
    if (reduceMotion) return undefined;
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    // Finished or interrupted: always end fully visible.
    animation.start(() => progress.setValue(1));
    return () => animation.stop();
  }, [value, reduceMotion, progress]);

  return (
    <Animated.Text
      style={[style, {
        opacity: progress,
        transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }],
      }]}
    >
      {value}
    </Animated.Text>
  );
}

export default function CountdownTimer({ targetDate, onCalendarPress, round, totalRounds, location, country, title = 'Próximo Gran Premio' }) {
  const [timeRemaining, setTimeRemaining] = useState(calculateTimeRemaining(targetDate));
  const hasTarget = Boolean(targetDate) && Number.isFinite(new Date(targetDate).getTime());

  useEffect(() => {
    setTimeRemaining(calculateTimeRemaining(targetDate));
    if (!hasTarget || new Date(targetDate).getTime() <= Date.now()) return;
    const timer = setInterval(() => {
      const remaining = calculateTimeRemaining(targetDate);
      setTimeRemaining(remaining);
      if (remaining.isPassed) clearInterval(timer);
    }, 1000);

    return () => clearInterval(timer);
  }, [targetDate, hasTarget]);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.badgeRow}>
          {country ? <Text style={styles.badgeText}>{country}</Text> : null}
          {country && location ? <Text style={styles.dotSeparator}>•</Text> : null}
          {location ? <Text style={styles.locationText}>{location}</Text> : null}
        </View>
        {round != null && (
          <Text style={styles.roundText}>Round {round}{totalRounds != null ? ` de ${totalRounds}` : ''}</Text>
        )}
      </View>

      <Text style={styles.title}>{title}</Text>

      {hasTarget && !timeRemaining.isPassed ? (
      <View style={styles.timerRow} accessibilityLabel="Cuenta regresiva para la carrera">
        <View style={styles.timeBox}>
          <TickNumber style={styles.timeNumber} value={String(timeRemaining.days).padStart(2, '0')} />
          <Text style={styles.timeUnit}>días</Text>
        </View>

        <Text style={styles.colon}>:</Text>

        <View style={styles.timeBox}>
          <TickNumber style={styles.timeNumber} value={String(timeRemaining.hours).padStart(2, '0')} />
          <Text style={styles.timeUnit}>horas</Text>
        </View>

        <Text style={styles.colon}>:</Text>

        <View style={styles.timeBox}>
          <TickNumber style={styles.timeNumber} value={String(timeRemaining.minutes).padStart(2, '0')} />
          <Text style={styles.timeUnit}>min</Text>
        </View>

      </View>
      ) : (
        <Text style={styles.statusText}>
          {hasTarget ? 'Inicio programado alcanzado. Estado real sin confirmar.' : 'Fecha y hora por confirmar.'}
        </Text>
      )}

      <View style={styles.timerRow}>
        <TouchableOpacity accessibilityRole="button" style={styles.calendarBtn} onPress={onCalendarPress} activeOpacity={0.8}>
          <Ionicons name="calendar-outline" size={16} color={Colors.textPrimary} style={{ marginRight: 4 }} />
          <Text style={styles.calendarBtnText}>+ Calendario</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Hero card: solid dark red tint + red hairline stand in for the design's gradient.
  card: {
    backgroundColor: Colors.heroTint,
    borderRadius: 22,
    padding: 20,
    marginHorizontal: 16,
    marginVertical: 10,
    borderWidth: 1,
    borderColor: Colors.heroBorder,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 9,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    flexShrink: 1,
    marginRight: 10,
  },
  badgeText: {
    ...Type.eyebrow,
    color: Colors.accentSoft,
    letterSpacing: 1.2,
  },
  dotSeparator: {
    ...font('mono', 700),
    color: Colors.accentSoft,
    fontSize: 12,
    marginHorizontal: 6,
  },
  locationText: {
    ...Type.eyebrow,
    color: Colors.accentSoft,
    letterSpacing: 1.2,
  },
  statusText: {
    ...Type.monoMeta,
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  roundText: {
    ...Type.monoMeta,
    color: Colors.textMuted,
  },
  title: {
    ...Type.display,
    lineHeight: 37,
    color: Colors.textPrimary,
    marginBottom: 18,
  },
  timerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
  },
  timeBox: {
    alignItems: 'flex-start',
  },
  timeNumber: {
    ...Type.monoBig,
    color: Colors.textPrimary,
  },
  timeUnit: {
    ...Type.unitLabel,
    color: Colors.textMuted,
    marginTop: 3,
  },
  // Faint separators aligned with the digits' line box.
  colon: {
    ...font('mono', 400),
    color: Colors.textFaint,
    fontSize: 25,
    lineHeight: 32,
    marginHorizontal: 12,
  },
  // Secondary pill ("+ Calendario").
  calendarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.pillBackground,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    marginLeft: 'auto',
    marginTop: 14,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  calendarBtnText: {
    ...font('archivo', 600),
    color: Colors.textPrimary,
    fontSize: 12,
  },
});
