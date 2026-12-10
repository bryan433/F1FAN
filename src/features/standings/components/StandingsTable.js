import React, { useState } from 'react';
import { Animated, View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Colors } from '../../../core/theme/colors';
import { Type, font } from '../../../core/theme/typography';
import { Ionicons } from '@expo/vector-icons';
import DriverCard from './DriverCard';
import useEntrance, { wipeInStyle } from '../../../core/hooks/useEntrance';

// Rows that wipe in on the first load; later rows are below the fold and appear at once.
const ANIMATED_ROWS = 10;

export default function StandingsTable({
  drivers = [],
  teams = [],
  onDriverPress,
  onTeamPress,
  onToggleFavorite,
  onToggleTeamFavorite,
  // Optional driver -> photo URL lookup; when given, each driver row shows a small photo.
  photoFor = null,
  // Optional driver -> team colour lookup, used only when a row has no colorHex of its own.
  teamColorFor = null,
}) {
  const [activeTab, setActiveTab] = useState('pilotos'); // 'pilotos' | 'constructores'
  // Timing-screen style entrance: the first rows wipe in from the left once, on first data.
  const rowsIn = useEntrance(ANIMATED_ROWS, drivers.length > 0, { stagger: 30 });

  // Datos para la comparativa rápida de los dos punteros
  const leader1 = drivers[0];
  const leader2 = drivers[1];
  const hasLeaders = Boolean(leader1 && leader2);
  const hasValidPoints = hasLeaders
    && Number.isFinite(leader1.puntos) && leader1.puntos >= 0
    && Number.isFinite(leader2.puntos) && leader2.puntos >= 0;
  const totalPoints = hasValidPoints ? leader1.puntos + leader2.puntos : 0;
  const canCompare = hasValidPoints && Number.isFinite(totalPoints) && totalPoints > 0;
  const pct1 = canCompare ? Math.round((leader1.puntos / totalPoints) * 100) : null;
  const pct2 = canCompare ? 100 - pct1 : null;

  return (
    <View style={styles.container}>
      {/* Tabs Selector */}
      <View style={styles.tabContainer}>
        <TouchableOpacity
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'pilotos' }}
          style={[styles.tabButton, activeTab === 'pilotos' && styles.tabButtonActive]}
          onPress={() => setActiveTab('pilotos')}
          activeOpacity={0.8}
        >
          <Text style={[styles.tabText, activeTab === 'pilotos' && styles.tabTextActive]}>
            PILOTOS
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'constructores' }}
          style={[styles.tabButton, activeTab === 'constructores' && styles.tabButtonActive]}
          onPress={() => setActiveTab('constructores')}
          activeOpacity={0.8}
        >
          <Text style={[styles.tabText, activeTab === 'constructores' && styles.tabTextActive]}>
            CONSTRUCTORES
          </Text>
        </TouchableOpacity>
      </View>

      {/* Lista de Clasificación */}
      {activeTab === 'pilotos' ? (
        <View style={styles.listContainer}>
          {drivers.map((driver, index) => (
            <Animated.View key={driver.idPiloto || index} style={index < ANIMATED_ROWS ? wipeInStyle(rowsIn[index]) : null}>
              <DriverCard
                driver={driver}
                position={driver.source === 'jolpica' ? driver.positionText || driver.posicionCampeonato || '—' : index + 1}
                onPress={() => onDriverPress && onDriverPress(driver)}
                onToggleFavorite={onToggleFavorite}
                showPhoto={typeof photoFor === 'function'}
                photoUri={typeof photoFor === 'function' ? photoFor(driver) : null}
                teamColor={!driver.colorHex && typeof teamColorFor === 'function' ? teamColorFor(driver) : null}
              />
            </Animated.View>
          ))}

          {/* Gráfico Comparativo Inferior según mockup 08 */}
          <View style={styles.comparisonBox}>
            <Text style={styles.compTitle}>Duelo por el Campeonato Mundial</Text>
            {canCompare ? (
              <>
                <View style={styles.compBar}>
                  <View style={[styles.barHalf, { flex: pct1, backgroundColor: leader1.colorHex }]} />
                  <View style={[styles.barHalf, { flex: pct2, backgroundColor: leader2.colorHex }]} />
                </View>
                <View style={styles.compLabels}>
                  <Text style={[styles.compLabelText, { color: leader1.colorHex }]}>
                    {leader1.codigo} • {leader1.puntos} PTS ({pct1}%)
                  </Text>
                  <Text style={[styles.compLabelText, { color: leader2.colorHex }]}>
                    {leader2.codigo} • {leader2.puntos} PTS ({pct2}%)
                  </Text>
                </View>
              </>
            ) : (
              <Text style={styles.comparisonNotice}>
                {!hasLeaders
                  ? 'Se necesitan al menos dos pilotos para comparar.'
                  : hasValidPoints && totalPoints === 0
                    ? 'No hay puntos para calcular porcentajes.'
                    : 'No hay puntuaciones válidas para comparar.'}
              </Text>
            )}
          </View>
        </View>
      ) : (
        <View style={styles.listContainer}>
          {teams.map((team, index) => (
            <View key={team.idEscuderia ?? team.id ?? index} style={styles.teamCard}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Escudería ${team.nombre || team.name || team.fullName || 'sin nombre'}`}
                style={styles.teamMainTouchable}
                onPress={() => onTeamPress && onTeamPress(team)}
                activeOpacity={0.8}
              >
                <Text style={styles.teamPos}>{team.source === 'jolpica' ? team.positionText || team.posicionCampeonato || '—' : index + 1}</Text>
                <View style={[styles.teamColor, { backgroundColor: team.colorHex }]} />
                <View style={styles.teamInfo}>
                  <Text style={styles.teamName}>{team.nombre || team.name || team.fullName || 'Nombre de escudería no disponible'}</Text>
                </View>
                <View style={styles.teamPointsBox}>
                  <Text style={styles.teamPoints}>{team.puntos ?? team.points ?? (team.source === 'jolpica' ? 'No disponible' : 0)}</Text>
                  <Text style={styles.teamPointsUnit}>PTS</Text>
                </View>
              </TouchableOpacity>
              {onToggleTeamFavorite && <TouchableOpacity accessibilityRole="button"
                accessibilityLabel={`${team.esFavorito ? 'Quitar' : 'Marcar'} escudería favorita ${team.nombre || team.name || team.fullName}`}
                onPress={() => onToggleTeamFavorite(team)}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                style={{ padding: 8, marginLeft: 8 }}>
                <Ionicons name={team.esFavorito ? 'star' : 'star-outline'} size={18}
                  color={team.esFavorito ? Colors.accentYellow : Colors.textMuted} />
              </TouchableOpacity>}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  // Two-chip selector (screen 08): active chip is white with dark ink.
  tabContainer: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: 16,
    marginBottom: 14,
  },
  tabButton: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: Colors.backgroundCard,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  tabButtonActive: {
    backgroundColor: Colors.textPrimary,
    borderColor: Colors.textPrimary,
  },
  tabText: {
    ...font('archivo', 700),
    color: Colors.textMuted,
    fontSize: 13,
    letterSpacing: 1,
  },
  tabTextActive: {
    color: Colors.background,
  },
  listContainer: {
    paddingBottom: 24,
  },
  teamCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginHorizontal: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  teamMainTouchable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
  },
  teamPos: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 17,
    width: 28,
  },
  // Decorative 3x26 team-color status bar.
  teamColor: {
    width: 3,
    height: 26,
    borderRadius: 2,
    marginRight: 12,
  },
  teamInfo: {
    flex: 1,
  },
  teamName: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 16,
  },
  teamPointsBox: {
    alignItems: 'flex-end',
  },
  teamPoints: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 17,
  },
  teamPointsUnit: {
    ...font('mono', 600),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1,
  },
  comparisonBox: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    paddingVertical: 13,
    paddingHorizontal: 14,
    marginHorizontal: 16,
    marginTop: 10,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  compTitle: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1.7,
    marginBottom: 10,
  },
  comparisonNotice: {
    ...Type.caption,
    color: Colors.textMuted,
  },
  compBar: {
    height: 8,
    borderRadius: 4,
    flexDirection: 'row',
    overflow: 'hidden',
    marginBottom: 9,
    backgroundColor: Colors.surfaceHigh,
  },
  barHalf: {
    height: '100%',
  },
  compLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  compLabelText: {
    ...font('mono', 700),
    fontSize: 13,
  },
});
