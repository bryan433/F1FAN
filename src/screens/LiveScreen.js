import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl } from 'react-native';
import { Colors, withAlpha } from '../theme/colors';
import { Type, font } from '../theme/typography';
import Header from '../components/Header';
import TrackMap from '../components/TrackMap';
import TelemetryWidget from '../components/TelemetryWidget';
import SkeletonCard from '../components/SkeletonCard';
import PressableScale from '../components/PressableScale';
import {
  ClassificationPanel, CircuitPanel, RadioPanel, TelemetryPanel, Pill, TONE_COLORS,
  buildSessionNotice, headerSubtitle,
} from '../components/LatestSessionPanels';
import { getLatestSessionSnapshot, describeTrackStatus } from '../services/LatestSessionService';
import { LIVE_TIMING_DATA, TELEMETRY_SAMPLE } from '../data/mockData';
import { Ionicons } from '@expo/vector-icons';

// Favorite-row tint from the team color (design: team color at ~8%); neutral surface when the color is not hex.
const teamTint = color => {
  const tinted = withAlpha(color, 0.08);
  return tinted && tinted !== color ? tinted : Colors.surfaceHigh;
};

/**
 * Demo mode, kept as it was before real data: simulated timing, radio and telemetry with the
 * demo notice and the "Simular SC" toggle. Shown only when the latest OpenF1 session cannot be
 * loaded; `aviso` is the card that explains why, placed under the header.
 */
function DemoLive({ navigation, aviso }) {
  const [activeTab, setActiveTab] = useState('timing'); // 'timing' | 'mapa' | 'radio' | 'telemetria'
  const timingData = LIVE_TIMING_DATA;
  const telemetry = TELEMETRY_SAMPLE;
  const [safetyCar, setSafetyCar] = useState(false);

  return (
    <View style={styles.container}>
      <Header
        subtitle="DEMOSTRACIÓN • MARINA BAY"
        title="En Vivo"
        onProfilePress={() => navigation.navigate('Perfil')}
      />

      {aviso}
      <Text accessibilityRole="alert" style={styles.demoNotice}>DATOS DE DEMOSTRACIÓN: tiempos, posiciones, telemetría y radio simulados; no son resultados oficiales ni una transmisión en vivo.</Text>

      {/* Banner de Estado de Pista */}
      <View style={styles.trackStatusBanner}>
        <View style={[styles.statusRow, safetyCar ? styles.scBanner : styles.greenBanner]}>
          <View style={[styles.statusDot, { backgroundColor: safetyCar ? Colors.star : Colors.live }]} />
          <Text style={[styles.statusTitle, { color: safetyCar ? Colors.star : Colors.live }]}>
            {safetyCar ? 'SAFETY CAR DESPLEGADO • L12/25' : 'PISTA VERDE • CONDICIONES ÓPTIMAS'}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.scToggle}
          onPress={() => setSafetyCar(!safetyCar)}
        >
          <Text style={styles.scToggleText}>{safetyCar ? 'Quitar SC' : 'Simular SC'}</Text>
        </TouchableOpacity>
      </View>

      {/* Sub-Tabs de navegación interna según mockups 02, 04 y 05 */}
      <View style={styles.subTabsContainer}>
        {['timing', 'mapa', 'telemetria', 'radio'].map((tab) => (
          <TouchableOpacity
            key={tab}
            style={[styles.subTabButton, activeTab === tab && styles.subTabActive]}
            onPress={() => setActiveTab(tab)}
          >
            <Text style={[styles.subTabText, activeTab === tab && styles.subTabTextActive]}>
              {tab.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView style={styles.scrollArea} contentContainerStyle={styles.scrollContent}>
        {/* VISTA 1: TORRE DE TIEMPOS (TIMING TOWER - Mockup 04) */}
        {activeTab === 'timing' && (
          <View style={styles.timingTower}>
            <View style={styles.tableHeader}>
              <Text style={[styles.thText, { width: 28 }]}>POS</Text>
              <Text style={[styles.thText, { flex: 1, marginLeft: 8 }]}>PILOTO</Text>
              <Text style={[styles.thText, { width: 65, textAlign: 'right' }]}>GAP</Text>
              <Text style={[styles.thText, { width: 70, textAlign: 'right' }]}>TIEMPO</Text>
              <Text style={[styles.thText, { width: 28, textAlign: 'center' }]}>TY</Text>
            </View>

            {timingData.map((row, index) => {
              const isFav = row.isFavorite;
              return (
                <TouchableOpacity
                  key={row.driverNumber || index}
                  style={[styles.timingRow, isFav && { backgroundColor: teamTint(row.color) }]}
                  onPress={() => navigation.navigate('PerfilPiloto', { driverId: row.driverNumber })}
                  activeOpacity={0.7}
                >
                  <Text style={styles.posCell}>{row.position}</Text>
                  <View style={[styles.teamBar, { backgroundColor: row.color }]} />
                  <View style={styles.driverCell}>
                    <Text style={styles.driverCodeText}>{row.driverCode}</Text>
                    {isFav && <Ionicons name="star" size={12} color={Colors.accentYellow} style={{ marginLeft: 4 }} />}
                  </View>
                  <Text style={styles.gapCell}>{row.gap}</Text>
                  <Text style={styles.timeCell}>{row.time}</Text>
                  <View style={[
                    styles.tyreBadge,
                    row.tyre === 'S' ? styles.tyreSoft : row.tyre === 'M' ? styles.tyreMedium : styles.tyreHard
                  ]}>
                    <Text style={[
                      styles.tyreText,
                      row.tyre === 'S' ? styles.tyreTextSoft : row.tyre === 'M' ? styles.tyreTextMedium : styles.tyreTextHard
                    ]}>{row.tyre}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* VISTA 2: MAPA EN VIVO DEL CIRCUITO (Mockup 05) */}
        {activeTab === 'mapa' && (
          <View>
            <TrackMap circuitName="MARINA BAY STREET CIRCUIT" isLive={true} isDemo={true} />
            <TelemetryWidget
              driverName="G. RUSSELL"
              teamName="Mercedes"
              number={63}
              speed={telemetry.speed}
              gear={telemetry.gear}
              drs={telemetry.drs}
              throttle={telemetry.throttle}
              brake={telemetry.brake}
            />
          </View>
        )}

        {/* VISTA 3: TELEMETRÍA DETALLADA (Mockup 05) */}
        {activeTab === 'telemetria' && (
          <View>
            <TelemetryWidget
              driverName="G. RUSSELL"
              teamName="Mercedes"
              number={63}
              speed={telemetry.speed}
              gear={telemetry.gear}
              drs={telemetry.drs}
              throttle={telemetry.throttle}
              brake={telemetry.brake}
            />
            <View style={styles.telemetryCard}>
              <Text style={styles.cardHeader}>Métricas del Vehículo Mercedes W15</Text>
              <View style={styles.metricGrid}>
                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>RPM Motor</Text>
                  <Text style={styles.gridVal}>11,840</Text>
                </View>
                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>Carga de Batería (ERS)</Text>
                  <Text style={styles.gridVal}>84%</Text>
                </View>
                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>Temp. Frenos Delanteros</Text>
                  <Text style={styles.gridVal}>520°C</Text>
                </View>
                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>Desgaste Neumático</Text>
                  <Text style={styles.gridVal}>11 vueltas (Medio)</Text>
                </View>
              </View>
            </View>
          </View>
        )}

        {/* VISTA 4: RADIOS DE EQUIPO (TEAM RADIO) */}
        {activeTab === 'radio' && (
          <View style={styles.radioList}>
            <View style={styles.radioItem}>
              <View style={styles.radioBadgeRow}>
                <Text style={styles.radioTeam}>MERCEDES • RUSSELL #63 (FAVORITO)</Text>
                <Text style={styles.radioTime}>Vuelta 11</Text>
              </View>
              <Text style={styles.radioMsg}>"El balance en el sector medio es excelente. Podemos empujar más en la curva 14."</Text>
            </View>

            <View style={styles.radioItem}>
              <View style={styles.radioBadgeRow}>
                <Text style={[styles.radioTeam, { color: Colors.teams.red_bull }]}>RED BULL • VERSTAPPEN #1</Text>
                <Text style={styles.radioTime}>Vuelta 10</Text>
              </View>
              <Text style={styles.radioMsg}>"The front wing feels light on turn-in, check the telemetry please."</Text>
            </View>

            <View style={styles.radioItem}>
              <View style={styles.radioBadgeRow}>
                <Text style={[styles.radioTeam, { color: Colors.accentOrange }]}>MCLAREN • NORRIS #4</Text>
                <Text style={styles.radioTime}>Vuelta 9</Text>
              </View>
              <Text style={styles.radioMsg}>"Modo ataque listo para la simulación de clasificación."</Text>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

/** Card above the demo: real data could not be loaded, with a retry. */
function FallbackCard({ onRetry }) {
  return (
    <View testID="live-fallback-card" style={styles.fallbackCard}>
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.fallbackText}>No se pudo cargar la última sesión de OpenF1. Mostrando datos de demostración.</Text>
      <Pill label="Reintentar" onPress={onRetry} />
    </View>
  );
}

const LOADING_SECTIONS = ['Cargando clasificación', 'Cargando radios de equipo', 'Cargando dirección de carrera'];

function LoadingLive({ navigation }) {
  return (
    <View style={styles.container}>
      <Header
        subtitle="ÚLTIMA SESIÓN • CARGANDO"
        title="En Vivo"
        onProfilePress={() => navigation.navigate('Perfil')}
      />
      <Text style={styles.demoNotice}>Consultando la última sesión disponible en OpenF1. La primera carga puede tardar hasta medio minuto; después se guarda en este dispositivo.</Text>
      <View testID="live-loading">
        <SkeletonCard label="Cargando estado de pista" lines={1} />
        {LOADING_SECTIONS.map(label => <SkeletonCard key={label} label={label} avatar lines={2} />)}
      </View>
    </View>
  );
}

const REAL_TABS = [
  { id: 'timing', etiqueta: 'TIEMPOS', nombre: 'Tiempos' },
  { id: 'mapa', etiqueta: 'MAPA', nombre: 'Mapa' },
  { id: 'telemetria', etiqueta: 'TELEMETRÍA', nombre: 'Telemetría' },
  { id: 'radio', etiqueta: 'RADIO', nombre: 'Radio' },
];

const SECTION_NAMES = {
  gp: 'datos del Gran Premio',
  pilotos: 'pilotos',
  clasificacion: 'clasificación',
  controlCarrera: 'dirección de carrera',
  radios: 'radios de equipo',
  clima: 'clima',
};

/** The latest OpenF1 session: notice, track status, tabs and pull-to-refresh. */
function RealLive({ navigation, snapshot, refreshing, refreshFailed, onRefresh }) {
  const [activeTab, setActiveTab] = useState('timing'); // 'timing' | 'mapa' | 'telemetria' | 'radio'
  const { sesion } = snapshot;
  const status = describeTrackStatus(snapshot);
  const toneColor = TONE_COLORS[status.tono] ?? Colors.textSecondary;
  const missing = (snapshot.seccionesFallidas || []).map(name => SECTION_NAMES[name]).filter(Boolean);

  return (
    <View style={styles.container}>
      <Header
        subtitle={headerSubtitle(sesion)}
        title="En Vivo"
        onProfilePress={() => navigation.navigate('Perfil')}
      />
      <View style={styles.noticeBlock}>
        <Text accessibilityRole="alert" style={styles.realNotice}>{buildSessionNotice(sesion)}</Text>
        {sesion.enCurso ? <Text style={styles.inProgressNotice}>Sesión en curso: los datos pueden estar incompletos.</Text> : null}
      </View>

      <View style={styles.trackStatusBanner}>
        <View
          testID="live-track-status"
          accessible
          accessibilityLabel={`Estado de pista: ${status.titulo}`}
          style={[styles.statusRow, { backgroundColor: withAlpha(toneColor, 0.1), borderColor: withAlpha(toneColor, 0.4) }]}
        >
          <View style={[styles.statusDot, { backgroundColor: toneColor }]} />
          <Text style={[styles.statusTitle, { color: toneColor }]}>{status.titulo}</Text>
        </View>
      </View>

      <View accessibilityRole="tablist" style={styles.subTabsContainer}>
        {REAL_TABS.map(tab => {
          const active = activeTab === tab.id;
          return (
            <PressableScale
              key={tab.id}
              accessibilityRole="tab"
              accessibilityLabel={tab.nombre}
              accessibilityState={{ selected: active }}
              onPress={() => setActiveTab(tab.id)}
              style={[styles.subTabButton, active && styles.subTabActive]}
            >
              <Text style={[styles.subTabText, active && styles.subTabTextActive]}>{tab.etiqueta}</Text>
            </PressableScale>
          );
        })}
      </View>

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.textPrimary}
            colors={[Colors.primaryRed]}
            progressBackgroundColor={Colors.backgroundCard}
          />
        )}
      >
        {refreshFailed ? <Text accessibilityRole="alert" style={styles.inlineNotice}>No se pudo actualizar con OpenF1. Se mantiene la información anterior.</Text> : null}
        {missing.length > 0 ? <Text style={styles.inlineNotice}>OpenF1 no entregó: {missing.join(', ')}. Desliza hacia abajo para reintentar.</Text> : null}
        {activeTab === 'timing' && <ClassificationPanel clasificacion={snapshot.clasificacion} />}
        {activeTab === 'mapa' && <CircuitPanel sesion={sesion} clasificacion={snapshot.clasificacion} clima={snapshot.clima} />}
        {activeTab === 'telemetria' && <TelemetryPanel sesion={sesion} clasificacion={snapshot.clasificacion} />}
        {activeTab === 'radio' && <RadioPanel radios={snapshot.radios} controlCarrera={snapshot.controlCarrera} clasificacion={snapshot.clasificacion} navigation={navigation} />}
      </ScrollView>
    </View>
  );
}

/**
 * "En Vivo" tab. Shows the latest session OpenF1 has published (historical data, never a live
 * broadcast). While it loads, skeletons; when it cannot be loaded, the demo mode with a card
 * that explains it and offers a retry.
 */
export default function LiveScreen({ navigation }) {
  const [view, setView] = useState({ modo: 'cargando', snapshot: null }); // 'cargando' | 'real' | 'demo'
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const mounted = useRef(false);
  const latestRequest = useRef(0);

  const load = useCallback(async ({ forceRefresh = false } = {}) => {
    const request = ++latestRequest.current;
    setView(previous => (previous.modo === 'cargando' ? previous : { modo: 'cargando', snapshot: null }));
    setRefreshing(false);
    setRefreshFailed(false);
    const result = await getLatestSessionSnapshot({ forceRefresh });
    if (!mounted.current || request !== latestRequest.current) return;
    setView(result?.disponible ? { modo: 'real', snapshot: result } : { modo: 'demo', snapshot: null });
  }, []);

  // Pull-to-refresh keeps the current data on screen; a failure only adds a notice.
  const refresh = useCallback(async () => {
    const request = ++latestRequest.current;
    setRefreshing(true);
    const result = await getLatestSessionSnapshot({ forceRefresh: true });
    if (!mounted.current || request !== latestRequest.current) return;
    setRefreshing(false);
    if (result?.disponible) {
      setView({ modo: 'real', snapshot: result });
      setRefreshFailed(false);
    } else {
      setRefreshFailed(true);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
      latestRequest.current += 1;
    };
  }, [load]);

  const retry = useCallback(() => load({ forceRefresh: true }), [load]);

  if (view.modo === 'real') {
    return (
      <RealLive
        navigation={navigation}
        snapshot={view.snapshot}
        refreshing={refreshing}
        refreshFailed={refreshFailed}
        onRefresh={refresh}
      />
    );
  }
  if (view.modo === 'demo') return <DemoLive navigation={navigation} aviso={<FallbackCard onRetry={retry} />} />;
  return <LoadingLive navigation={navigation} />;
}
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  demoNotice: {
    ...Type.caption,
    color: Colors.textSecondary,
    lineHeight: 17,
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 12,
  },
  // Track status block (screen 04 top): pill badge on the left, SC toggle pushed to the right.
  // On narrow phones the toggle wraps below the badge instead of squeezing it.
  trackStatusBanner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.hairline,
  },
  // Pill-style live badge.
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
  },
  greenBanner: {
    backgroundColor: withAlpha(Colors.live, 0.1),
    borderColor: Colors.liveBorder,
  },
  scBanner: {
    backgroundColor: withAlpha(Colors.star, 0.12),
    borderColor: withAlpha(Colors.star, 0.4),
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 8,
  },
  statusTitle: {
    ...font('mono', 700),
    fontSize: 12,
    letterSpacing: 0.4,
    flexShrink: 1,
  },
  // Secondary pill.
  scToggle: {
    minHeight: 44,
    marginLeft: 'auto',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  scToggleText: {
    ...font('archivo', 600),
    color: Colors.textPrimary,
    fontSize: 12,
  },
  // Chip selector (same language as the standings tabs): active chip is white with dark ink.
  subTabsContainer: {
    flexDirection: 'row',
    gap: 6,
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
  },
  subTabButton: {
    flexGrow: 1,
    minHeight: 44,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: Colors.backgroundCard,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  subTabActive: {
    backgroundColor: Colors.textPrimary,
    borderColor: Colors.textPrimary,
  },
  subTabText: {
    ...font('archivo', 700),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 0.3,
  },
  subTabTextActive: {
    color: Colors.background,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 33,
  },
  // Timing tower (screen 04).
  timingTower: {
    marginHorizontal: 16,
    marginTop: 10,
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.hairline,
    overflow: 'hidden',
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundDark,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.hairline,
  },
  thText: {
    ...font('mono', 600),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1,
  },
  timingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  posCell: {
    ...font('mono', 700),
    width: 28,
    color: Colors.textPrimary,
    fontSize: 14,
  },
  // Decorative 3px team-color bar.
  teamBar: {
    width: 3,
    height: 18,
    borderRadius: 2,
    marginRight: 8,
  },
  driverCell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  driverCodeText: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 14,
    letterSpacing: 0.3,
  },
  gapCell: {
    ...font('mono', 600),
    width: 65,
    textAlign: 'right',
    color: Colors.textSecondary,
    fontSize: 12,
  },
  timeCell: {
    ...font('mono', 600),
    width: 70,
    textAlign: 'right',
    color: Colors.textPrimary,
    fontSize: 13,
  },
  // Tyre compound: colored ring and letter.
  tyreBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 6,
  },
  tyreSoft: {
    borderColor: Colors.primaryRed,
  },
  tyreMedium: {
    borderColor: Colors.star,
  },
  tyreHard: {
    borderColor: Colors.textPrimary,
  },
  tyreText: {
    ...font('mono', 700),
    fontSize: 12,
  },
  tyreTextSoft: {
    color: Colors.primaryRed,
  },
  tyreTextMedium: {
    color: Colors.star,
  },
  tyreTextHard: {
    color: Colors.textPrimary,
  },
  // Vehicle metrics (screen 05 tiles).
  telemetryCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    marginHorizontal: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  cardHeader: {
    ...Type.cardTitle,
    color: Colors.textPrimary,
    marginBottom: 12,
  },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  gridItem: {
    width: '47%',
    flexGrow: 1,
    backgroundColor: Colors.backgroundDark,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  gridLabel: {
    ...Type.caption,
    color: Colors.textMuted,
  },
  gridVal: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 18,
    lineHeight: 22,
    marginTop: 6,
  },
  // Team radio cards.
  radioList: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  radioItem: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    paddingVertical: 13,
    paddingHorizontal: 15,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  radioBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  radioTeam: {
    ...font('archivo', 700),
    color: Colors.accentCyan,
    fontSize: 13,
    letterSpacing: 0.3,
    flexShrink: 1,
    marginRight: 10,
  },
  radioTime: {
    ...Type.monoMeta,
    color: Colors.textMuted,
  },
  radioMsg: {
    ...font('archivo', 500),
    color: Colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  // Real mode (latest OpenF1 session).
  noticeBlock: {
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 12,
  },
  realNotice: {
    ...Type.caption,
    color: Colors.textSecondary,
    lineHeight: 17,
  },
  inProgressNotice: {
    ...Type.caption,
    ...font('archivo', 700),
    color: Colors.star,
    lineHeight: 17,
    marginTop: 4,
  },
  inlineNotice: {
    ...Type.caption,
    color: Colors.textSecondary,
    lineHeight: 17,
    marginHorizontal: 16,
    marginTop: 10,
  },
  // Fallback card above the demo.
  fallbackCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 14,
    gap: 10,
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  fallbackText: {
    ...Type.body,
    color: Colors.textPrimary,
    lineHeight: 20,
  },
});
