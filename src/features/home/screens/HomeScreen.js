import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl } from 'react-native';
import { Colors, withAlpha } from '../../../core/theme/colors';
import { Type, font } from '../../../core/theme/typography';
import Header from '../../../core/components/Header';
import CountdownTimer from '../../races/components/CountdownTimer';
import SessionCard from '../../races/components/SessionCard';
import OfflineBanner from '../../../core/components/OfflineBanner';
import LoadingScreen from '../../../core/components/LoadingScreen';
import NewsSection from '../../../core/components/NewsSection';
import SkeletonCard from '../../../core/components/SkeletonCard';
import StandingsHero from '../../../core/components/StandingsHero';
import LastGrandPrixCard from '../../../core/components/LastGrandPrixCard';
import NextSeasonCard from '../../../core/components/NextSeasonCard';
import F1DataService from '../../../core/services/F1DataService';
import { getOffseasonSummary, resolveOffseasonYear } from '../../../core/services/HomeOffseasonService';
import { getTrackOutlineForRace } from '../../../core/services/TrackOutlineService';
import { NEWS_SOURCE_LABEL } from '../../../core/services/NewsService';
import useLatestNews from '../../../core/hooks/useLatestNews';
import LocalStorageManager from '../../../core/storage/LocalStorageManager';
import { Ionicons } from '@expo/vector-icons';
import { showAlert } from '../../../core/utils/alert';

// Headlines in the Inicio carousel.
const NEWS_LIMIT = 8;
const OFFSEASON_IDLE = { status: 'idle' };
const OUTLINE_IDLE = { status: 'idle' };

/** Summary used when the offseason request fails unexpectedly: every section says so. */
const unavailableSummary = year => ({
  temporada: year,
  standings: { disponible: false },
  ultimaCarrera: { disponible: false },
  proximaTemporada: { disponible: false, temporada: year + 1 },
});

/**
 * DetalleGP needs a meeting like the calendar's. Prefer the published calendar entry for the
 * round (it carries the sessions); otherwise build one from the summary.
 */
async function meetingForLastRace(race) {
  try {
    const snapshot = await F1DataService.getCalendarSnapshot(race.temporada);
    const found = (Array.isArray(snapshot?.data) ? snapshot.data : [])
      .find(item => Number(item?.round) === Number(race.ronda));
    if (found) return found;
  } catch {
    // Fall through to the meeting built from the summary.
  }
  return {
    source: 'jolpica',
    season: race.temporada,
    temporada: race.temporada,
    round: race.ronda,
    nombreOficial: race.nombre,
    nombreCorto: race.nombre,
    name: race.nombre,
    pais: race.pais,
    country: race.pais,
    date: race.fecha,
    fechaCarreraUTC: race.fechaCarreraUTC,
    circuito: { nombreCircuito: race.circuito, ciudad: race.localidad, pais: race.pais },
    sesiones: [],
  };
}

export default function HomeScreen({ navigation }) {
  const [nextRace, setNextRace] = useState(null);
  const [userName, setUserName] = useState(null);
  const [isWatched, setIsWatched] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [offseason, setOffseason] = useState(OFFSEASON_IDLE);
  const [outline, setOutline] = useState(OUTLINE_IDLE);
  const { state: news, load: loadNews, reset: resetNews } = useLatestNews({ limit: NEWS_LIMIT });
  const mounted = useRef(false);
  const request = useRef(0);
  const offseasonRequest = useRef(0);
  const openingLastRace = useRef(false);
  const previousOffline = useRef(false);
  const userRequest = useRef(0);
  const watchedRequest = useRef(0);
  const nextRaceRef = useRef(null);

  const loadUser = useCallback(async () => {
    const reqId = ++userRequest.current;
    try {
      const p = await LocalStorageManager.obtenerPerfil();
      if (mounted.current && reqId === userRequest.current && p?.nombre) {
        setUserName(p.nombre);
      }
    } catch {}
  }, []);

  const checkWatched = useCallback(async (race) => {
    const reqId = ++watchedRequest.current;
    try {
      const target = race || nextRaceRef.current;
      const id = target?.idMeeting || target?.id;
      if (id) {
        const watched = await LocalStorageManager.esCarreraVista(id);
        if (mounted.current && reqId === watchedRequest.current) setIsWatched(watched);
      }
    } catch {}
  }, []);

  // Off-season content: standings, last Grand Prix and next season, then the circuit outline.
  const loadOffseason = useCallback(async race => {
    const current = ++offseasonRequest.current;
    const isCurrent = () => mounted.current && current === offseasonRequest.current;
    setOffseason({ status: 'loading' });
    setOutline(OUTLINE_IDLE);
    const year = resolveOffseasonYear(race);
    let summary;
    try {
      summary = await getOffseasonSummary({ year });
    } catch {
      summary = unavailableSummary(year);
    }
    if (!isCurrent()) return;
    setOffseason({ status: 'ready', data: summary || unavailableSummary(year) });

    const last = summary?.ultimaCarrera;
    if (last?.disponible !== true) return;
    setOutline({ status: 'loading' });
    let result;
    try {
      result = await getTrackOutlineForRace({
        year: last.temporada, circuitName: last.circuito, locality: last.localidad, country: last.pais,
      });
    } catch {
      result = { disponible: false };
    }
    if (!isCurrent()) return;
    setOutline(result?.disponible === true && Array.isArray(result.points)
      ? { status: 'ready', points: result.points, meetingYear: result.meetingYear }
      : { status: 'unavailable' });
  }, []);

  const loadData = useCallback(async options => {
    const forceRefresh = options?.forceRefresh === true;
    const currentRequest = ++request.current;
    offseasonRequest.current += 1;
    setLoading(true);
    setError(null);
    setNextRace(null);
    setOffseason(OFFSEASON_IDLE);
    setOutline(OUTLINE_IDLE);
    resetNews();
    nextRaceRef.current = null;
    try {
      const race = await F1DataService.getNextRace();
      if (!race || typeof race.disponible !== 'boolean') throw new Error('Respuesta de calendario no válida.');
      if (!mounted.current || currentRequest !== request.current) return;
      nextRaceRef.current = race;
      setNextRace(race);
      setIsOffline(F1DataService.isOfflineMode);
      // Secondary sections start once the main request settled, so they never compete with it.
      loadNews({ forceRefresh });
      if (race.disponible === false) loadOffseason(race);
      checkWatched(race);
    } catch (cause) {
      if (!mounted.current || currentRequest !== request.current) return;
      setIsOffline(true);
      setError('No se pudo consultar el próximo Gran Premio.');
    } finally {
      if (mounted.current && currentRequest === request.current) setLoading(false);
    }
  }, [loadNews, loadOffseason, resetNews, checkWatched]);

  useEffect(() => {
    mounted.current = true;
    loadUser();
    const unsubscribe = F1DataService.subscribeConnectionChange(status => {
      if (mounted.current) setIsOffline(status);
    });
    const unsubscribePrefs = LocalStorageManager.suscribirFavoritos?.(() => {
      loadUser();
      checkWatched();
    });
    const unsubscribeFocus = navigation.addListener?.('focus', () => {
      loadUser();
      checkWatched();
    });
    loadData();
    return () => {
      mounted.current = false;
      request.current += 1;
      userRequest.current += 1;
      watchedRequest.current += 1;
      unsubscribe();
      unsubscribePrefs?.();
      unsubscribeFocus?.();
    };
  }, [loadData, loadUser, checkWatched, navigation]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData({ forceRefresh: true });
    if (mounted.current) setRefreshing(false);
  };

  // When the connection comes back, headlines that failed for lack of connection load again.
  useEffect(() => {
    const cameBack = previousOffline.current && !isOffline;
    previousOffline.current = isOffline;
    if (cameBack && news.status === 'unavailable' && news.motivo === 'sin-conexion') loadNews();
  }, [isOffline]); // eslint-disable-line react-hooks/exhaustive-deps

  const openLastRace = async race => {
    if (openingLastRace.current) return;
    openingLastRace.current = true;
    try {
      const meeting = await meetingForLastRace(race);
      if (mounted.current) navigation.navigate('DetalleGP', { meeting });
    } finally {
      openingLastRace.current = false;
    }
  };

  const hasRace = nextRace?.disponible === true;
  const sessions = hasRace && Array.isArray(nextRace.sesiones) ? nextRace.sesiones : [];
  const liveSession = sessions.find(session => session.esLive === true || session.estado === 'En curso');
  const hasRaceTime = hasRace && typeof nextRace.fechaCarreraUTC === 'string'
    && nextRace.fechaCarreraUTC.includes('T') && Number.isFinite(new Date(nextRace.fechaCarreraUTC).getTime());
  const season = hasRace ? nextRace.season ?? nextRace.temporada : null;
  const raceTitle = nextRace?.nombreOficial || nextRace?.nombreCorto || 'Gran Premio por confirmar';
  const warning = nextRace?.warning;
  const showNews = !loading && !error && Boolean(nextRace);
  const summary = offseason.status === 'ready' ? offseason.data : null;

  return (
    <View style={styles.container}>
      <Header
        subtitle={season != null ? `TEMPORADA ${season}` : 'CALENDARIO DE FÓRMULA 1'}
        title={userName ? `Hola, ${userName}` : 'Bienvenido'}
        userName={userName}
        onProfilePress={() => navigation.navigate('Perfil')}
      />

      <OfflineBanner
        visible={Boolean(warning) || (isOffline && hasRace)}
        message={warning || 'No se ha podido verificar la conexión. Los horarios pueden estar desactualizados.'}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primaryRed} />
        }
      >
        {loading && <LoadingScreen message="Consultando próximo Gran Premio..." />}

        {!loading && error && (
          <View style={styles.liveBanner}>
            <Text accessibilityRole="alert" style={styles.liveTitle}>{error}</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.liveButton} onPress={loadData}>
              <Text style={styles.liveButtonText}>Reintentar</Text>
            </TouchableOpacity>
          </View>
        )}

        {!loading && !error && nextRace?.disponible === false && (
          <>
            <View style={styles.statusCard}>
              <View style={styles.statusBar} />
              <View style={styles.statusBody}>
                <Text style={styles.statusTitle}>
                  {nextRace.estadoConsulta === 'calendario_incompleto' ? 'Calendario incompleto' : 'Sin próxima carrera publicada'}
                </Text>
                <Text style={styles.statusSub}>
                  {nextRace.estadoConsulta === 'calendario_incompleto'
                    ? 'Faltan fechas u horarios para identificar con seguridad el próximo Gran Premio.'
                    : 'Vuelve a consultar cuando se publique una próxima carrera.'}
                </Text>
                <TouchableOpacity accessibilityRole="button" style={styles.statusButton} onPress={loadData}>
                  <Text style={styles.detailButtonText}>Volver a consultar</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{summary ? `CAMPEONATO ${summary.temporada}` : 'CAMPEONATO'}</Text>
            </View>
            {summary ? (
              <StandingsHero standings={summary.standings} temporada={summary.temporada} />
            ) : (
              <SkeletonCard testID="standings-skeleton" label="Cargando clasificación" avatar tinted lines={3} />
            )}

            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>ÚLTIMO GRAN PREMIO</Text>
            </View>
            {summary ? (
              <LastGrandPrixCard
                race={summary.ultimaCarrera}
                outline={outline}
                onPress={() => openLastRace(summary.ultimaCarrera)}
              />
            ) : (
              <SkeletonCard testID="last-gp-skeleton" label="Cargando último Gran Premio" lines={3} />
            )}

            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>PRÓXIMA TEMPORADA</Text>
            </View>
            {summary ? (
              <NextSeasonCard next={summary.proximaTemporada} />
            ) : (
              <SkeletonCard testID="next-season-skeleton" label="Cargando próxima temporada" lines={2} />
            )}
          </>
        )}

        {hasRace && (
          <>
            {hasRaceTime ? (
              <CountdownTimer
                targetDate={nextRace.fechaCarreraUTC}
                title={raceTitle}
                country={nextRace.pais}
                location={nextRace.circuito?.nombreCircuito}
                round={nextRace.round}
                totalRounds={nextRace.totalRounds}
                onCalendarPress={() => navigation.navigate('Calendario')}
              />
            ) : (
              <View style={[styles.liveBanner, styles.heroFallback]}>
                <Text style={styles.heroTitle}>{raceTitle}</Text>
                {nextRace.circuito?.nombreCircuito ? <Text style={styles.liveSub}>{nextRace.circuito.nombreCircuito}</Text> : null}
                <Text style={styles.liveSub}>Hora de carrera por confirmar. Cuenta regresiva no disponible.</Text>
                {nextRace.date ? <Text style={styles.liveSub}>Fecha publicada: {nextRace.date} (UTC)</Text> : null}
              </View>
            )}

            <View style={styles.actionButtonsRow}>
              <TouchableOpacity
                accessibilityRole="button"
                style={styles.detailButton}
                onPress={() => navigation.navigate('DetalleGP', { meeting: nextRace })}
              >
                <Text style={styles.detailButtonText}>Ver detalle del GP</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={isWatched ? 'Marcar carrera como no vista' : 'Marcar carrera como vista'}
                style={[styles.watchedActionBtn, isWatched && styles.watchedActionBtnActive]}
                onPress={async () => {
                  const id = nextRace?.idMeeting || nextRace?.id;
                  if (id) {
                    try {
                      const list = await LocalStorageManager.toggleCarreraVista(id);
                      setIsWatched(list.includes(String(id).trim()));
                    } catch (failure) {
                      showAlert('No se pudo actualizar la carrera', failure.message || 'Inténtalo de nuevo.');
                    }
                  }
                }}
                activeOpacity={0.8}
              >
                <Ionicons
                  name={isWatched ? 'checkmark-circle' : 'eye-outline'}
                  size={16}
                  color={isWatched ? Colors.textPrimary : Colors.accentCyan}
                  style={{ marginRight: 6 }}
                />
                <Text style={[styles.watchedActionText, isWatched && styles.watchedActionTextActive]}>
                  {isWatched ? 'Vista ✓' : 'Marcar vista'}
                </Text>
              </TouchableOpacity>
            </View>

            {liveSession && (
              <TouchableOpacity accessibilityRole="button" style={[styles.liveBanner, styles.liveRow]} onPress={() => navigation.navigate('En Vivo')}>
                <View style={styles.liveStatusBar} />
                <View style={styles.liveInfo}>
                  <Text style={styles.liveTagText}>SESIÓN CONFIRMADA EN CURSO</Text>
                  <Text style={styles.liveRowTitle}>{liveSession.tipo}</Text>
                </View>
                <View style={styles.livePill}>
                  <Text style={styles.livePillText}>ABRIR EN VIVO</Text>
                </View>
              </TouchableOpacity>
            )}

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>SESIONES DEL FIN DE SEMANA</Text>
              <Text style={styles.sectionSub}>HORA DE SANTIAGO</Text>
            </View>
            {sessions.length === 0 && <Text style={styles.emptySessions}>No hay sesiones publicadas para este GP.</Text>}
            {sessions.map(session => (
              <SessionCard
                key={session.idSesion}
                session={session}
                onPress={() => {
                  if (session.esLive === true || session.estado === 'En curso') {
                    navigation.navigate('En Vivo');
                  } else {
                    navigation.navigate('DetalleGP', { meeting: nextRace });
                  }
                }}
              />
            ))}
          </>
        )}

        {showNews && (
          <NewsSection
            state={news}
            variant="featured"
            maxRows={NEWS_LIMIT - 1}
            sourceLabel={NEWS_SOURCE_LABEL}
            offline={isOffline}
            onRetry={() => loadNews({ forceRefresh: true })}
          />
        )}

        <View style={styles.quickAccessRow}>
          <TouchableOpacity accessibilityRole="button" style={styles.quickCard} onPress={() => navigation.navigate('BuscarCarrera')} activeOpacity={0.8}>
            <Ionicons name="map-outline" size={20} color={Colors.accentCyan} />
            <Text style={styles.quickTitle}>Explorar trazado OpenF1</Text>
            <Text style={styles.quickSub}>Buscar una sesión disponible</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" style={styles.quickCard} onPress={() => navigation.navigate('Comparador')} activeOpacity={0.8}>
            <Ionicons name="stats-chart" size={20} color={Colors.accentOrange} />
            <Text style={styles.quickTitle}>Comparador</Text>
            <Text style={styles.quickSub}>Estadísticas de pilotos</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.trackSearchCard}
          onPress={() => navigation.navigate('BuscarCarrera')}
          activeOpacity={0.8}
        >
          <Ionicons name="map-outline" size={20} color={Colors.accentCyan} style={{ marginRight: 12 }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.newsTitle}>Trazado Real de Circuitos (OpenF1)</Text>
            <Text style={styles.newsSubtitle}>Busca un GP y proyecta su trazado real en RA</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
        </TouchableOpacity>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>GUÍAS Y RECURSOS DE F1</Text>
        </View>
        <TouchableOpacity accessibilityRole="button" style={styles.newsCard} onPress={() => navigation.navigate('Más')} activeOpacity={0.8}>
          <View style={styles.newsBar} />
          <View style={styles.newsContent}>
            <Text style={styles.newsTitle}>Explora los recursos de F1Fan</Text>
            <Text style={styles.newsSubtitle}>Consulta las guías y opciones disponibles.</Text>
          </View>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 33,
  },
  // Neutral surface card for status, error and live rows.
  liveBanner: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    marginHorizontal: 16,
    marginBottom: 14,
    paddingVertical: 15,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  // Hero stand-in when the race time is unknown: same tint and border as CountdownTimer.
  heroFallback: {
    backgroundColor: Colors.heroTint,
    borderColor: Colors.heroBorder,
    borderRadius: 22,
    padding: 20,
    marginTop: 10,
  },
  heroTitle: {
    ...Type.display,
    lineHeight: 37,
    color: Colors.textPrimary,
    marginBottom: 12,
  },
  // Live session row: green hairline, 3x26 green status bar and an "ENTRAR"-style pill.
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderColor: Colors.liveBorder,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  liveStatusBar: {
    width: 3,
    height: 26,
    borderRadius: 2,
    backgroundColor: Colors.live,
    marginRight: 13,
  },
  liveInfo: {
    flex: 1,
    marginRight: 10,
  },
  liveTagText: {
    ...Type.eyebrow,
    color: Colors.live,
    letterSpacing: 1,
    marginBottom: 3,
  },
  liveRowTitle: {
    ...Type.rowTitle,
    color: Colors.textPrimary,
  },
  livePill: {
    backgroundColor: Colors.live,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  livePillText: {
    ...Type.pill,
    color: Colors.liveInk,
  },
  liveTitle: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 17,
    letterSpacing: -0.2,
    marginBottom: 6,
  },
  liveSub: {
    ...Type.caption,
    color: Colors.textSecondary,
    lineHeight: 17,
    marginBottom: 12,
  },
  // Primary action: white CTA with dark ink.
  liveButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    backgroundColor: Colors.textPrimary,
    borderRadius: 999,
  },
  liveButtonText: {
    ...font('archivo', 700),
    color: Colors.background,
    fontSize: 13,
    letterSpacing: 0.3,
  },
  // Actions under the hero: detail pill and the "carrera vista" toggle pill.
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 4,
  },
  // Secondary pill under the hero.
  detailButton: {
    flex: 1.2,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    backgroundColor: Colors.pillBackground,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  detailButtonText: {
    ...font('archivo', 600),
    color: Colors.textPrimary,
    fontSize: 13,
  },
  watchedActionBtn: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    backgroundColor: Colors.pillBackground,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  watchedActionBtnActive: {
    backgroundColor: withAlpha(Colors.accentCyan, 0.2),
    borderColor: Colors.accentCyan,
  },
  watchedActionText: {
    ...font('archivo', 600),
    color: Colors.textSecondary,
    fontSize: 13,
  },
  watchedActionTextActive: {
    color: Colors.accentCyan,
  },
  // Section header: muted uppercase title; the mono meta wraps below it on narrow phones.
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    columnGap: 10,
    rowGap: 4,
    marginHorizontal: 16,
    marginTop: 22,
    marginBottom: 11,
  },
  sectionTitle: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
    flexShrink: 1,
  },
  sectionSub: {
    ...Type.monoMeta,
    color: Colors.textMuted,
    letterSpacing: 0.6,
  },
  emptySessions: {
    ...Type.caption,
    color: Colors.textSecondary,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  // Compact status card for the no-race state: 3x26 muted bar, title, copy and a secondary pill.
  statusCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.hairline,
    paddingVertical: 14,
    paddingHorizontal: 15,
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 2,
  },
  statusBar: {
    width: 3,
    height: 26,
    borderRadius: 2,
    backgroundColor: Colors.mutedBar,
    marginRight: 13,
  },
  statusBody: {
    flex: 1,
  },
  statusTitle: {
    ...Type.cardTitle,
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  statusSub: {
    ...Type.caption,
    color: Colors.textSecondary,
    lineHeight: 17,
  },
  statusButton: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 10,
    backgroundColor: Colors.pillBackground,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  // Hub tiles (screen 15 language): surface cards with hairline borders.
  quickAccessRow: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 14,
    gap: 10,
  },
  quickCard: {
    flex: 1,
    backgroundColor: Colors.backgroundCard,
    paddingVertical: 15,
    paddingHorizontal: 14,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  quickTitle: {
    ...Type.cardTitle,
    color: Colors.textPrimary,
    fontSize: 14,
    marginTop: 11,
  },
  quickSub: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 3,
  },
  // Highlight row: cyan-tinted surface for the OpenF1 track explorer.
  trackSearchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: withAlpha(Colors.accentCyan, 0.1),
    borderRadius: 15,
    paddingVertical: 13,
    paddingHorizontal: 15,
    marginHorizontal: 16,
    marginTop: 10,
    borderWidth: 1,
    borderColor: withAlpha(Colors.accentCyan, 0.35),
  },
  newsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 13,
    paddingVertical: 13,
    paddingHorizontal: 14,
    marginHorizontal: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  // Decorative 3x26 muted status bar.
  newsBar: {
    width: 3,
    height: 26,
    borderRadius: 2,
    backgroundColor: Colors.mutedBar,
    marginRight: 13,
  },
  newsContent: {
    flex: 1,
  },
  newsTitle: {
    ...Type.cardTitle,
    color: Colors.textPrimary,
    fontSize: 14,
    lineHeight: 19,
    marginBottom: 3,
  },
  newsSubtitle: {
    ...Type.caption,
    color: Colors.textMuted,
    lineHeight: 16,
  },
});
