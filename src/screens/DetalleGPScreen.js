import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Colors, withAlpha } from '../theme/colors';
import { font, Type } from '../theme/typography';
import SessionCard from '../components/SessionCard';
import OfflineBanner from '../components/OfflineBanner';
import { Ionicons } from '@expo/vector-icons';
import { isValidCalendarDate } from '../utils/timezone';
import OpenF1Client from '../services/OpenF1Client';
import { getTrackOutlineForRace } from '../services/TrackOutlineService';
import CountryFlag from '../components/CountryFlag';
import TrackOutline from '../components/TrackOutline';
import { TRACK_CANVAS } from '../utils/trackGeometry';

const OUTLINE_MAX_WIDTH = 280;

const finished = session => ['Finalizado', 'Finalizada', 'Resultados disponibles'].includes(session?.estado);
const positiveInteger = value => /^(?:[1-9]\d*)$/.test(String(value)) && Number.isSafeInteger(Number(value));

// Conserva los segmentos Q1/Q2/Q3 y los gaps por vueltas publicados por OpenF1.
function resultValue(value, gap = false) {
  if (Array.isArray(value)) return value.map(part => resultValue(part, gap)).join(' / ');
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return `${gap && value > 0 ? '+' : ''}${value.toFixed(3)} s`;
  }
  return gap && typeof value === 'string' && /^\+\d+ LAPS?$/.test(value) ? value : '—';
}

export default function DetalleGPScreen({ route, navigation }) {
  const meeting = route?.params?.meeting;
  const circuito = meeting?.circuito || {};
  const sesiones = Array.isArray(meeting?.sesiones)
    ? meeting.sesiones.filter(session => session && typeof session === 'object') : [];
  const raceSession = sesiones.find(session => session.sourceKey === 'Race'
    || ['race', 'carrera'].includes(session.tipo?.toLowerCase()));
  const [selectedSession, setSelectedSession] = useState(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [results, setResults] = useState({ session: null, loading: false, rows: [], error: null });
  const [outline, setOutline] = useState({ status: 'idle' });
  const { width: windowWidth } = useWindowDimensions();

  useEffect(() => {
    setSelectedSession(null);
    setIsFollowing(false);
  }, [meeting]);

  // Real circuit outline (OpenF1), requested once when the GP opens. Never blocks the screen.
  useEffect(() => {
    if (!meeting) {
      setOutline({ status: 'idle' });
      return undefined;
    }
    let active = true;
    const place = meeting.circuito || {};
    setOutline({ status: 'loading' });
    Promise.resolve().then(() => getTrackOutlineForRace({
      year: meeting.season ?? meeting.temporada,
      circuitName: place.nombreCircuito,
      locality: place.ciudad,
      country: place.pais ?? meeting.pais,
    })).catch(() => ({ disponible: false })).then(result => {
      if (!active) return;
      setOutline(result?.disponible === true && Array.isArray(result.points)
        ? { status: 'ready', points: result.points, meetingYear: result.meetingYear }
        : { status: 'unavailable' });
    });
    return () => { active = false; };
  }, [meeting]);

  useEffect(() => {
    let active = true;
    const empty = { session: selectedSession, loading: false, rows: [], error: null };
    // Nunca se infiere una clave OpenF1 desde idSesion, temporada o ronda Jolpica.
    const isOpenF1 = meeting?.source !== 'jolpica' && selectedSession?.source !== 'jolpica'
      && (selectedSession?.source ?? meeting?.source) === 'openf1';
    const key = selectedSession?.session_key;
    if (!finished(selectedSession) || !isOpenF1 || !positiveInteger(key)) {
      setResults(empty);
      return () => { active = false; };
    }
    setResults({ ...empty, loading: true });
    (async () => {
      try {
        const rows = await OpenF1Client.getSessionResults(Number(key));
        if (!active) return;
        if (!Array.isArray(rows) || rows.some(row => !row
          || String(row.session_key) !== String(key) || !positiveInteger(row.driver_number)
          || (meeting?.meeting_key != null && String(row.meeting_key) !== String(meeting.meeting_key)))) {
          throw new Error('Los resultados no corresponden a la sesión seleccionada.');
        }
        // Los nombres son opcionales: un fallo de metadatos no descarta resultados válidos.
        let drivers = [];
        if (rows.length) {
          try { drivers = await OpenF1Client.getDrivers({ session_key: Number(key) }); }
          catch { /* Se muestra el dorsal publicado sin inventar un nombre. */ }
        }
        if (!active) return;
        const data = rows.map(row => {
          const driver = Array.isArray(drivers) && drivers.find(item => item
            && String(item.session_key) === String(key) && item.driver_number === row.driver_number);
          const status = row.dsq === true ? 'DSQ' : row.dns === true ? 'DNS' : row.dnf === true ? 'DNF' : null;
          return {
            number: row.driver_number, position: positiveInteger(row.position) ? Number(row.position) : null,
            driver: driver?.full_name || `Piloto #${row.driver_number}`, team: driver?.team_name || 'Escudería no disponible',
            color: /^[0-9a-f]{6}$/i.test(driver?.team_colour) ? `#${driver.team_colour}` : Colors.textMuted,
            time: status || resultValue(row.duration),
            gap: row.position === 1 && row.gap_to_leader === 0 ? 'LÍDER' : resultValue(row.gap_to_leader, true),
          };
        }).sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity));
        setResults({ ...empty, rows: data });
      } catch (error) {
        if (active) setResults({ ...empty, error: error.message });
      }
    })();
    return () => { active = false; };
  }, [selectedSession, meeting]);

  const displayedResults = results.session === selectedSession ? results : { rows: [], loading: false, error: null };

  const toggleFollow = () => setIsFollowing(prev => !prev);
  const season = meeting?.season ?? meeting?.temporada;
  const location = [circuito.ciudad, circuito.pais].filter(Boolean).join(', ');
  const raceDate = raceSession?.fechaChile || meeting?.dateRange
    || (isValidCalendarDate(meeting?.date) ? `${meeting.date} (fecha UTC)` : 'Fecha por confirmar');
  const raceHour = raceSession?.horaChile ? `${raceSession.horaChile} (Santiago)`
    : meeting?.localChileHour || 'Hora por confirmar';
  const positiveNumber = value => typeof value === 'number' && value > 0 && Number.isFinite(value);
  const stats = [
    ['LONGITUD', positiveNumber(circuito.longitudKm) ? `${circuito.longitudKm} km` : null],
    ['VUELTAS', positiveNumber(circuito.numeroVueltas) ? circuito.numeroVueltas : null],
    ['CURVAS', positiveNumber(circuito.numeroCurvas) ? circuito.numeroCurvas : null],
    ['RÉCORD VUELTA', circuito.recordVuelta],
  ];

  const outlineWidth = Math.max(0, Math.min(OUTLINE_MAX_WIDTH, Math.round(windowWidth - 72)));
  const outlineHeight = Math.round((outlineWidth * TRACK_CANVAS.height) / TRACK_CANVAS.width);
  const outlineReady = outline.status === 'ready';

  const handleSessionPress = session => {
    if (session.esLive === true || session.estado === 'En curso') {
      // Detalle es una pantalla del Stack; En Vivo pertenece a MainTabs.
      navigation.navigate('MainTabs', { screen: 'En Vivo' });
    } else {
      setSelectedSession(session);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.navBar}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Volver" style={styles.backButton} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.navTitleRow}>
          {meeting ? <CountryFlag country={circuito.pais ?? meeting.pais} size={20} style={styles.navFlag} /> : null}
          <Text style={styles.navTitle}>{meeting?.nombreCorto || meeting?.nombreOficial || meeting?.name || 'Gran Premio'}</Text>
        </View>
        <TouchableOpacity accessibilityRole="button" disabled={!meeting} style={styles.followBtn} onPress={toggleFollow}>
          <Ionicons name={isFollowing ? 'notifications' : 'notifications-outline'} size={18} color={isFollowing ? Colors.star : Colors.textPrimary} />
          <Text style={[styles.followBtnText, isFollowing && styles.followBtnTextActive]}>
            {isFollowing ? 'SIGUIENDO' : 'SEGUIR'}
          </Text>
        </TouchableOpacity>
      </View>

      <OfflineBanner visible={Boolean(meeting?.warning)} message={meeting?.warning || ''} />
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {!meeting ? (
          <View style={styles.statsCard}>
            <Text style={styles.unavailableTitle}>Información del Gran Premio no disponible</Text>
            <Text style={styles.circuitLocation}>Selecciona un GP desde Inicio o Calendario.</Text>
          </View>
        ) : (
          <>
            <View style={styles.headerInfo}>
              <Text style={styles.circuitTitle}>{circuito.nombreCircuito || 'Circuito: información no disponible'}</Text>
              <Text style={styles.heroLocation}>{location || 'Ubicación: información no disponible'}</Text>
              <Text style={styles.heroMeta}>Temporada {season ?? 'Información no disponible'} • Ronda {meeting.round ?? 'Información no disponible'}</Text>
              <Text style={styles.heroMeta}>{raceDate}</Text>
              <Text style={styles.heroMeta}>{raceHour}</Text>
              {outlineReady && (
                <TrackOutline
                  points={outline.points}
                  width={outlineWidth}
                  height={outlineHeight}
                  label={`Trazado del circuito según OpenF1 ${outline.meetingYear ?? ''}`.trim()}
                  style={styles.heroOutline}
                />
              )}
            </View>

            <TouchableOpacity accessibilityRole="button" style={styles.arBanner} onPress={() => navigation.navigate('RealidadAumentada')} activeOpacity={0.8}>
              <Ionicons name="cube" size={20} color={Colors.accentCyan} />
              <Text style={styles.arBannerText}>VER DEMOSTRACIÓN EN REALIDAD AUMENTADA</Text>
            </TouchableOpacity>
            <Text style={styles.arNote}>La demostración no representa el circuito ni la telemetría de este GP.</Text>

            <View style={styles.statsCard}>
              <Text style={styles.cardSectionTitle}>MAPA Y TELEMETRÍA</Text>
              {outlineReady ? (
                <Text style={styles.circuitLocation}>
                  {`Trazado de referencia: OpenF1${outline.meetingYear ? ` ${outline.meetingYear}` : ''}. Telemetría no disponible para este GP.`}
                </Text>
              ) : (
                <Text style={styles.circuitLocation}>Mapa y telemetría no disponibles para este GP.</Text>
              )}
            </View>

            <View style={styles.statsSection}>
              <Text style={styles.cardSectionTitle}>FICHA TÉCNICA DEL TRAZADO</Text>
              <View style={styles.statsGrid}>
                {stats.map(([label, value]) => (
                  <View style={styles.statBox} key={label}>
                    <Text style={styles.statLbl}>{label}</Text>
                    <Text style={styles.statVal}>{value || 'Información no disponible'}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.weatherCard}>
              <Text style={styles.cardSectionTitle}>CONDICIONES METEOROLÓGICAS</Text>
              <Text style={styles.circuitLocation}>Información no disponible en el calendario de Jolpica.</Text>
            </View>

            <View style={styles.sessionsHeader}>
              <Text style={styles.sessionsTitle}>SESIONES DEL FIN DE SEMANA</Text>
              <Text style={styles.cltNotice}>HORA DE SANTIAGO</Text>
            </View>
            {sesiones.length === 0 && (
              <Text style={styles.emptyNote}>No hay sesiones publicadas para este GP.</Text>
            )}
            {sesiones.map((session, index) => (
              <SessionCard key={session.idSesion ?? index} session={session} onPress={() => handleSessionPress(session)} />
            ))}

            {selectedSession && (
              <View style={styles.resultsModalCard}>
                <View style={styles.resultsHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.resultsTitle}>RESULTADOS: {selectedSession.tipo || 'Sesión: información no disponible'}</Text>
                    {displayedResults.rows.length > 0 && <Text style={styles.resultsSubtitle}>Fuente: OpenF1 · sesión {selectedSession.session_key}</Text>}
                  </View>
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cerrar información de sesión" onPress={() => setSelectedSession(null)} style={styles.closeResultsBtn}>
                    <Ionicons name="close-circle" size={24} color={Colors.textSecondary} />
                  </TouchableOpacity>
                </View>
                <View style={styles.resultsTableHead}>
                  <Text style={[styles.thText, styles.thPos]}>POS</Text>
                  <Text style={[styles.thText, styles.thDriver]}>PILOTO</Text>
                  <Text style={[styles.thText, styles.thTime]}>TIEMPO</Text>
                  <Text style={[styles.thText, styles.thGap]}>DIF</Text>
                </View>
                {displayedResults.loading && <Text accessibilityRole="alert" style={styles.circuitLocation}>Consultando resultados publicados...</Text>}
                {displayedResults.error && <Text accessibilityRole="alert" style={styles.circuitLocation}>Resultados no disponibles: {displayedResults.error}</Text>}
                {!displayedResults.loading && !displayedResults.error && displayedResults.rows.length === 0 && <Text style={styles.circuitLocation}>
                  {finished(selectedSession)
                    ? meeting.source === 'jolpica'
                    ? 'Resultados oficiales no disponibles en el calendario de Jolpica.'
                    : 'Resultados confirmados no disponibles para esta sesión.'
                    : 'El horario publicado no confirma el estado real de la sesión.'}
                </Text>}
                {displayedResults.rows.map(row => (
                  <View key={row.number} style={styles.resultRow}>
                    <Text style={styles.resultPos}>{row.position ?? '—'}</Text>
                    <View style={[styles.teamDot, { backgroundColor: row.color }]} />
                    <View style={styles.pilotInfo}>
                      <Text style={styles.resultDriver}>{row.driver}</Text>
                      <Text style={styles.resultTeam}>{row.team}</Text>
                    </View>
                    <Text style={styles.resultTime}>{row.time}</Text>
                    <Text style={[styles.resultGap, row.gap === 'LÍDER' && styles.gapLeader]}>{row.gap}</Text>
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 8,
    backgroundColor: Colors.background,
    borderBottomWidth: 1,
    borderBottomColor: Colors.hairline,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  navFlag: {
    marginLeft: 6,
  },
  navTitle: {
    ...font('archivo', 800),
    flex: 1,
    marginHorizontal: 6,
    color: Colors.textPrimary,
    fontSize: 16,
    letterSpacing: -0.2,
  },
  // Secondary pill (design: "★ SEGUIR").
  followBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 14,
    marginRight: 4,
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  followBtnText: {
    ...Type.pill,
    color: Colors.textPrimary,
    letterSpacing: 1.2,
    marginLeft: 6,
  },
  followBtnTextActive: {
    color: Colors.star,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 33,
  },
  // Hero (screen 11): circuit name over the dark red tint with the accent border.
  headerInfo: {
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 4,
    padding: 20,
    borderRadius: 22,
    backgroundColor: Colors.heroTint,
    borderWidth: 1,
    borderColor: Colors.heroBorder,
  },
  circuitTitle: {
    ...Type.display,
    color: Colors.textPrimary,
    fontSize: 30,
    lineHeight: 32,
    marginBottom: 10,
  },
  heroLocation: {
    ...Type.body,
    color: Colors.textSecondary,
    fontSize: 15,
    marginBottom: 10,
  },
  heroMeta: {
    ...Type.monoMeta,
    color: Colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
  },
  heroOutline: {
    alignSelf: 'center',
    marginTop: 16,
  },
  unavailableTitle: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 17,
    letterSpacing: -0.2,
  },
  circuitLocation: {
    ...Type.body,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginTop: 4,
  },
  // Highlight row: cyan-tinted surface for the AR demo entry (design: "VER EN AR").
  arBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 6,
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderRadius: 15,
    backgroundColor: withAlpha(Colors.accentCyan, 0.1),
    borderWidth: 1,
    borderColor: withAlpha(Colors.accentCyan, 0.35),
    gap: 12,
  },
  arBannerText: {
    ...font('archivo', 700),
    flex: 1,
    color: Colors.accentCyan,
    fontSize: 13,
    letterSpacing: 0.8,
  },
  arNote: {
    ...Type.caption,
    color: Colors.textMuted,
    lineHeight: 17,
    marginHorizontal: 16,
  },
  statsCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 15,
    marginHorizontal: 16,
    marginTop: 12,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  cardSectionTitle: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
    marginBottom: 8,
  },
  // Track facts: 2x2 surface tiles with a mono eyebrow over a mono value.
  statsSection: {
    marginHorizontal: 16,
    marginTop: 22,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 9,
    marginTop: 2,
  },
  statBox: {
    width: '48.6%',
    backgroundColor: Colors.backgroundCard,
    paddingVertical: 12,
    paddingHorizontal: 13,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  statVal: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 18,
    lineHeight: 22,
    marginTop: 6,
  },
  statLbl: {
    ...font('mono', 500),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1.1,
  },
  weatherCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 15,
    marginHorizontal: 16,
    marginTop: 12,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  weatherRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  weatherItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  weatherText: {
    ...font('archivo', 600),
    color: Colors.textPrimary,
    fontSize: 13,
  },
  sessionsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginTop: 24,
    marginBottom: 10,
    gap: 10,
  },
  sessionsTitle: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
    flexShrink: 1,
  },
  cltNotice: {
    ...font('mono', 600),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1,
  },
  emptyNote: {
    ...Type.body,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginHorizontal: 16,
  },
  // Results panel in the standings-table language (screen 08).
  resultsModalCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    marginHorizontal: 16,
    marginTop: 14,
    paddingTop: 8,
    paddingBottom: 6,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  resultsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  resultsTitle: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 16,
    letterSpacing: -0.2,
  },
  resultsSubtitle: {
    ...Type.monoMeta,
    color: Colors.textMuted,
    marginTop: 3,
  },
  closeResultsBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -10,
  },
  resultsTableHead: {
    flexDirection: 'row',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  thText: {
    ...font('mono', 600),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1.2,
  },
  thPos: {
    width: 30,
  },
  // Offsets the 3px team bar plus its margin so the header lines up with the driver names.
  thDriver: {
    flex: 1,
    marginLeft: 11,
  },
  thTime: {
    width: 78,
    textAlign: 'right',
  },
  thGap: {
    width: 70,
    textAlign: 'right',
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  resultPos: {
    ...font('mono', 700),
    width: 30,
    color: Colors.textPrimary,
    fontSize: 16,
  },
  // 3x26 team-color bar.
  teamDot: {
    width: 3,
    height: 26,
    borderRadius: 2,
    marginRight: 8,
  },
  pilotInfo: {
    flex: 1,
    marginRight: 6,
  },
  resultDriver: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 15,
  },
  resultTeam: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 2,
  },
  resultTime: {
    ...font('mono', 600),
    width: 78,
    textAlign: 'right',
    color: Colors.textPrimary,
    fontSize: 12,
  },
  resultGap: {
    ...font('mono', 600),
    width: 70,
    textAlign: 'right',
    color: Colors.textSecondary,
    fontSize: 12,
  },
  gapLeader: {
    ...font('mono', 700),
    color: Colors.star,
  },
});
