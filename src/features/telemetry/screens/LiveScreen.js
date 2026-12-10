import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Colors, withAlpha } from '../../../core/theme/colors';
import { Type, font } from '../../../core/theme/typography';
import Header from '../../../core/components/Header';
import SkeletonCard from '../../../core/components/SkeletonCard';
import PressableScale from '../../../core/components/PressableScale';
import {
  ClassificationPanel, CircuitPanel, RadioPanel, TelemetryPanel, Pill, TONE_COLORS,
  buildSessionNotice, headerSubtitle,
} from '../../../core/components/LatestSessionPanels';
import { getLatestSessionSnapshot, describeTrackStatus } from '../../../core/services/LatestSessionService';
import LocalStorageManager from '../../../core/storage/LocalStorageManager';
import TrackMap from '../components/TrackMap';

const SESSION_TABS = [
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

// Honest empty states used when the latest session cannot be loaded (no demo data is ever shown).
const UNAVAILABLE_SUBTITLE = 'OPENF1 • ÚLTIMA SESIÓN DISPONIBLE';
const UNAVAILABLE_DETAIL = {
  'sin-conexion': 'No se pudo consultar OpenF1. Revisa la conexión e inténtalo más tarde.',
  default: 'OpenF1 no tiene resultados de sesión disponibles en este momento.',
};
const UNAVAILABLE_TELEMETRY = 'Telemetría no disponible: esta aplicación no tiene acceso a una fuente de telemetría para esta sesión.';
const UNAVAILABLE_RADIO = 'Radio de equipo no disponible: no hay mensajes reales publicados para esta vista.';

/** Chip selector shared by the real session and the unavailable state. */
function SessionTabs({ activeTab, onChange }) {
  return (
    <View accessibilityRole="tablist" style={styles.subTabsContainer}>
      {SESSION_TABS.map(tab => {
        const active = activeTab === tab.id;
        return (
          <PressableScale
            key={tab.id}
            accessibilityRole="tab"
            accessibilityLabel={tab.nombre}
            accessibilityState={{ selected: active }}
            onPress={() => onChange(tab.id)}
            style={[styles.subTabButton, active && styles.subTabActive]}
          >
            <Text style={[styles.subTabText, active && styles.subTabTextActive]}>{tab.etiqueta}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

/** Card shown when the latest session could not be loaded, with a retry. */
function FallbackCard({ onRetry }) {
  return (
    <View testID="live-fallback-card" style={styles.fallbackCard}>
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.fallbackText}>No se pudo cargar la última sesión de OpenF1.</Text>
      <Pill label="Reintentar" onPress={onRetry} />
    </View>
  );
}

/**
 * The latest OpenF1 session could not be loaded: an honest card with a retry and the same tabs,
 * each one saying what is missing. Nothing is simulated.
 */
function UnavailableLive({ navigation, userName, motivo, onRetry }) {
  const [activeTab, setActiveTab] = useState('timing');
  const detail = UNAVAILABLE_DETAIL[motivo] ?? UNAVAILABLE_DETAIL.default;

  return (
    <View style={styles.container}>
      <Header
        subtitle={UNAVAILABLE_SUBTITLE}
        title="En Vivo"
        userName={userName}
        onProfilePress={() => navigation.navigate('Perfil')}
      />
      <FallbackCard onRetry={onRetry} />
      <SessionTabs activeTab={activeTab} onChange={setActiveTab} />

      <ScrollView style={styles.scrollArea} contentContainerStyle={styles.scrollContent}>
        {activeTab === 'timing' && <Text accessibilityRole="alert" style={styles.unavailableText}>{detail}</Text>}
        {activeTab === 'mapa' && <TrackMap points={[]} />}
        {activeTab === 'telemetria' && <Text accessibilityRole="alert" style={styles.unavailableText}>{UNAVAILABLE_TELEMETRY}</Text>}
        {activeTab === 'radio' && <Text accessibilityRole="alert" style={styles.unavailableText}>{UNAVAILABLE_RADIO}</Text>}
      </ScrollView>
    </View>
  );
}

const LOADING_SECTIONS = ['Cargando clasificación', 'Cargando radios de equipo', 'Cargando dirección de carrera'];

function LoadingLive({ navigation, userName }) {
  return (
    <View style={styles.container}>
      <Header
        subtitle="ÚLTIMA SESIÓN • CARGANDO"
        title="En Vivo"
        userName={userName}
        onProfilePress={() => navigation.navigate('Perfil')}
      />
      <Text style={styles.loadingNotice}>Consultando la última sesión disponible en OpenF1. La primera carga puede tardar hasta medio minuto; después se guarda en este dispositivo.</Text>
      <View testID="live-loading">
        <SkeletonCard label="Cargando estado de pista" lines={1} />
        {LOADING_SECTIONS.map(label => <SkeletonCard key={label} label={label} avatar lines={2} />)}
      </View>
    </View>
  );
}

/** The latest OpenF1 session: notice, track status, tabs and pull-to-refresh. */
function RealLive({ navigation, userName, snapshot, refreshing, refreshFailed, onRefresh }) {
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
        userName={userName}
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

      <SessionTabs activeTab={activeTab} onChange={setActiveTab} />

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
 * broadcast). While it loads, skeletons; when it cannot be loaded, an honest card with a retry
 * and no demo data.
 */
export default function LiveScreen({ navigation }) {
  const [view, setView] = useState({ modo: 'cargando', snapshot: null, motivo: null }); // 'cargando' | 'real' | 'sin-datos'
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [userName, setUserName] = useState(null);
  const mounted = useRef(false);
  const latestRequest = useRef(0);

  const loadProfile = useCallback(async () => {
    try {
      const profile = await LocalStorageManager.obtenerPerfil?.();
      if (mounted.current) setUserName(profile?.nombre || null);
    } catch {}
  }, []);

  const load = useCallback(async ({ forceRefresh = false } = {}) => {
    const request = ++latestRequest.current;
    setView(previous => (previous.modo === 'cargando' ? previous : { modo: 'cargando', snapshot: null, motivo: null }));
    setRefreshing(false);
    setRefreshFailed(false);
    const result = await getLatestSessionSnapshot({ forceRefresh });
    if (!mounted.current || request !== latestRequest.current) return;
    setView(result?.disponible
      ? { modo: 'real', snapshot: result, motivo: null }
      : { modo: 'sin-datos', snapshot: null, motivo: result?.motivo ?? 'error' });
  }, []);

  // Pull-to-refresh keeps the current data on screen; a failure only adds a notice.
  const refresh = useCallback(async () => {
    const request = ++latestRequest.current;
    setRefreshing(true);
    const result = await getLatestSessionSnapshot({ forceRefresh: true });
    if (!mounted.current || request !== latestRequest.current) return;
    setRefreshing(false);
    if (result?.disponible) {
      setView({ modo: 'real', snapshot: result, motivo: null });
      setRefreshFailed(false);
    } else {
      setRefreshFailed(true);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    load();
    loadProfile();
    const unsubscribeFocus = navigation?.addListener?.('focus', loadProfile);
    return () => {
      mounted.current = false;
      latestRequest.current += 1;
      if (typeof unsubscribeFocus === 'function') unsubscribeFocus();
    };
  }, [load, loadProfile, navigation]);

  const retry = useCallback(() => load({ forceRefresh: true }), [load]);

  if (view.modo === 'real') {
    return (
      <RealLive
        navigation={navigation}
        userName={userName}
        snapshot={view.snapshot}
        refreshing={refreshing}
        refreshFailed={refreshFailed}
        onRefresh={refresh}
      />
    );
  }
  if (view.modo === 'sin-datos') {
    return <UnavailableLive navigation={navigation} userName={userName} motivo={view.motivo} onRetry={retry} />;
  }
  return <LoadingLive navigation={navigation} userName={userName} />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  loadingNotice: {
    ...Type.caption,
    color: Colors.textSecondary,
    lineHeight: 17,
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 12,
  },
  // Track status block (screen 04 top): pill badge with the tone of the latest flag.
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
  // Pill-style status badge.
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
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
  // Unavailable state: card with the retry, then an honest message per tab.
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
  unavailableText: {
    ...Type.body,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 16,
    textAlign: 'center',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.hairline,
    overflow: 'hidden',
  },
});
