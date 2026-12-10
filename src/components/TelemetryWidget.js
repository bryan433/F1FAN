import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Type, font } from '../theme/typography';

export default function TelemetryWidget({
  driverName = 'G. RUSSELL',
  teamName = 'Mercedes',
  number = 63,
  speed = 312,
  gear = 7,
  drs = true,
  throttle = 98,
  brake = 0,
  unit = 'km/h'
}) {
  return (
    <View style={styles.container}>
      <View style={styles.topInfo}>
        <View style={styles.driverTag}>
          <View style={styles.numberBadge}>
            <Text style={styles.numberText}>{number}</Text>
          </View>
          <View>
            <Text style={styles.driverText}>{driverName}</Text>
            <Text style={styles.teamText}>{teamName}</Text>
          </View>
        </View>

        <View style={[styles.drsBadge, drs ? styles.drsActive : styles.drsInactive]}>
          <Text style={[styles.drsText, drs ? styles.drsTextActive : styles.drsTextInactive]}>
            DRS {drs ? 'ON' : 'OFF'}
          </Text>
        </View>
      </View>

      <View style={styles.metricsRow}>
        {/* Velocímetro */}
        <View style={styles.metricItem}>
          <Text style={styles.metricValue}>{speed}</Text>
          <Text style={styles.metricLabel}>{unit}</Text>
        </View>

        {/* Marcha Actual */}
        <View style={styles.gearItem}>
          <Text style={styles.gearValue}>{gear}</Text>
          <Text style={styles.metricLabel}>MARCHA</Text>
        </View>

        {/* Barras de Acelerador y Freno */}
        <View style={styles.pedalsContainer}>
          <View style={styles.pedalRow}>
            <Text style={styles.pedalLabel}>GAS</Text>
            <View style={styles.pedalTrack}>
              <View style={[styles.pedalFillGas, { width: `${throttle}%` }]} />
            </View>
            <Text style={styles.pedalPct}>{throttle}%</Text>
          </View>

          <View style={styles.pedalRow}>
            <Text style={styles.pedalLabel}>BRK</Text>
            <View style={styles.pedalTrack}>
              <View style={[styles.pedalFillBrake, { width: `${brake}%` }]} />
            </View>
            <Text style={styles.pedalPct}>{brake}%</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    padding: 14,
    marginHorizontal: 16,
    marginVertical: 10,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  topInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  driverTag: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  // Team number badge (screen 05): team color fill with dark ink.
  numberBadge: {
    backgroundColor: Colors.accentCyan,
    minWidth: 42,
    height: 42,
    paddingHorizontal: 6,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },
  numberText: {
    ...Type.badgeNumber,
    color: Colors.liveInk,
  },
  driverText: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 17,
  },
  teamText: {
    ...Type.monoMeta,
    color: Colors.textMuted,
    marginTop: 2,
  },
  drsBadge: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  drsActive: {
    backgroundColor: 'rgba(23, 232, 143, 0.12)',
    borderColor: Colors.liveBorder,
  },
  drsInactive: {
    backgroundColor: Colors.backgroundCardElevated,
    borderColor: Colors.hairline,
  },
  drsText: {
    ...font('mono', 700),
    fontSize: 12,
    letterSpacing: 1,
  },
  drsTextActive: {
    color: Colors.accentGreen,
  },
  drsTextInactive: {
    color: Colors.textMuted,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  metricItem: {
    alignItems: 'center',
    minWidth: 70,
  },
  metricValue: {
    ...Type.monoBig,
    color: Colors.textPrimary,
  },
  metricLabel: {
    ...Type.unitLabel,
    color: Colors.textMuted,
    marginTop: 2,
  },
  gearItem: {
    alignItems: 'center',
    backgroundColor: Colors.backgroundCardElevated,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  gearValue: {
    ...Type.monoBig,
    color: Colors.textPrimary,
  },
  pedalsContainer: {
    flex: 1,
    marginLeft: 14,
  },
  pedalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 3,
  },
  pedalLabel: {
    ...font('mono', 600),
    color: Colors.textMuted,
    fontSize: 12,
    width: 30,
  },
  pedalTrack: {
    flex: 1,
    height: 6,
    backgroundColor: Colors.surfaceHigh,
    borderRadius: 3,
    overflow: 'hidden',
    marginHorizontal: 6,
  },
  pedalFillGas: {
    height: '100%',
    backgroundColor: Colors.accentGreen,
  },
  pedalFillBrake: {
    height: '100%',
    backgroundColor: Colors.primaryRed,
  },
  pedalPct: {
    ...font('mono', 600),
    color: Colors.textSecondary,
    fontSize: 12,
    width: 38,
    textAlign: 'right',
  },
});
