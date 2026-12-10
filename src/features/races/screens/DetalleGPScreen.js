import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, useWindowDimensions } from 'react-native';
import { Colors, withAlpha } from '../../../core/theme/colors';
import { font, Type } from '../../../core/theme/typography';
import SessionCard from '../components/SessionCard';
import OfflineBanner from '../../../core/components/OfflineBanner';
import { Ionicons } from '@expo/vector-icons';
import { getChileDateTimeParts, isValidCalendarDate } from '../../../core/utils/timezone';
import OpenF1Client from '../../../core/services/OpenF1Client';
import LocalStorageManager from '../../../core/storage/LocalStorageManager';
import AuthService from '../../../core/services/AuthService';
import { showAlert } from '../../../core/utils/alert';
import { getTrackOutlineForRace } from '../../../core/services/TrackOutlineService';
import CountryFlag from '../../../core/components/CountryFlag';
import TrackOutline from '../../../core/components/TrackOutline';
import { TRACK_CANVAS } from '../../../core/utils/trackGeometry';

const OUTLINE_MAX_WIDTH = 280;

const finished = session => ['Finalizado', 'Finalizada', 'Resultados disponibles'].includes(session?.estado);
const positiveInteger = value => /^(?:[1-9]\d*)$/.test(String(value)) && Number.isSafeInteger(Number(value));
const isRaceSession = session => ['race', 'carrera'].includes(String(session?.tipo || '').toLowerCase())
  || session?.sourceKey === 'Race';

// Conserva los segmentos Q1/Q2/Q3 y los gaps por vueltas publicados por OpenF1.
function resultValue(value, gap = false) {
  if (Array.isArray(value)) return value.map(part => resultValue(part, gap)).join(' / ');
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return `${gap && value > 0 ? '+' : ''}${value.toFixed(3)} s`;
  }
  return gap && typeof value === 'string' && /^\+\d+ LAPS?$/.test(value) ? value : '—';
}

function formatLapTime(value) {
  const milliseconds = Math.round(value * 1000);
  const minutes = Math.floor(milliseconds / 60000);
  const seconds = ((milliseconds % 60000) / 1000).toFixed(3).padStart(6, '0');
  return `${minutes}:${seconds}`;
}

function requestErrorMessage(error) {
  const message = String(error?.message || '');
  return /network request failed|failed to fetch|timeout|aborted/i.test(message)
    ? 'No se pudo conectar con OpenF1.'
    : message || 'Error inesperado al consultar OpenF1.';
}

function formatWeatherValue(value, unit, decimals = 1) {
  return typeof value === 'number' && Number.isFinite(value)
    ? `${value.toFixed(decimals)}${unit}`
    : 'No disponible';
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
  const [raceSummary, setRaceSummary] = useState({ session: null, loading: false, fastestLap: null, error: null });
  const [raceInsights, setRaceInsights] = useState({
    session: null, weatherLoading: false, weather: null, weatherError: null,
    controlLoading: false, controlEvents: [], controlError: null,
  });

  const meetingId = meeting?.idMeeting || meeting?.id || (meeting?.season && meeting?.round ? `${meeting.season}:${meeting.round}` : null);
  const [isWatched, setIsWatched] = useState(false);
  const [userRating, setUserRating] = useState(0);
  const [userNote, setUserNote] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);
  const [avoidSpoilers, setAvoidSpoilers] = useState(false);
  const [spoilersRevealed, setSpoilersRevealed] = useState(false);
  const [resultsAttempt, setResultsAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    LocalStorageManager.obtenerAjustes?.()
      .then(s => { if (active) setAvoidSpoilers(Boolean(s?.evitarSpoilers)); })
      .catch(() => {});
    if (meetingId) {
      LocalStorageManager.esCarreraVista(meetingId).then(w => {
        if (active) setIsWatched(w);
      });
      LocalStorageManager.obtenerCalificacionCarrera(meetingId).then(rev => {
        if (active && rev) {
          if (rev.rating) setUserRating(rev.rating);
          if (rev.nota) setUserNote(rev.nota);
        }
      });
    }
    return () => { active = false; };
  }, [meetingId]);

  const handleToggleWatched = async () => {
    if (!meetingId) return;
    try {
      const list = await LocalStorageManager.toggleCarreraVista(meetingId);
      setIsWatched(list.includes(String(meetingId).trim()));
      AuthService.syncLocalChanges?.();
    } catch (error) {
      showAlert('No se pudo actualizar la carrera', error.message || 'Inténtalo de nuevo.');
    }
  };

  const handleRate = async (stars) => {
    if (!meetingId) return;
    const previousRating = userRating;
    setUserRating(stars);
    try {
      const saved = await LocalStorageManager.guardarCalificacionCarrera(meetingId, stars, userNote);
      if (!saved) throw new Error('No se pudo guardar la calificación.');
      AuthService.syncLocalChanges?.();
    } catch (error) {
      setUserRating(previousRating);
      showAlert('No se pudo guardar la calificación', error.message || 'Inténtalo de nuevo.');
    }
  };

  const handleSaveNote = async () => {
    if (!meetingId) return;
    try {
      const saved = await LocalStorageManager.guardarCalificacionCarrera(meetingId, userRating, userNote);
      if (!saved) throw new Error('No se pudo guardar la nota.');
      const syncRes = await AuthService.syncLocalChanges?.();
      if (syncRes && !syncRes.ok && syncRes.error) {
        showAlert('Nota guardada localmente', `No se pudo subir la reseña a Supabase: ${syncRes.error}`);
      }
      setNoteSaved(true);
      setTimeout(() => setNoteSaved(false), 2000);
    } catch (error) {
      showAlert('No se pudo guardar la nota', error.message || 'Inténtalo de nuevo.');
    }
  };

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
    const emptySummary = { session: selectedSession, loading: false, fastestLap: null, error: null };
    const emptyInsights = {
      session: selectedSession, weatherLoading: false, weather: null, weatherError: null,
      controlLoading: false, controlEvents: [], controlError: null,
    };
    // Nunca se infiere una clave OpenF1 desde idSesion, temporada o ronda Jolpica.
    const isOpenF1 = meeting?.source !== 'jolpica' && selectedSession?.source !== 'jolpica'
      && (selectedSession?.source ?? meeting?.source) === 'openf1';
    const key = selectedSession?.session_key;
    if (!finished(selectedSession) || !isOpenF1 || !positiveInteger(key)) {
      setResults(empty);
      setRaceSummary(emptySummary);
      setRaceInsights(emptyInsights);
      return () => { active = false; };
    }
    setResults({ ...empty, loading: true });
    const isRace = isRaceSession(selectedSession);
    setRaceSummary(isRace ? { ...emptySummary, loading: true } : emptySummary);
    setRaceInsights(isRace ? {
      ...emptyInsights, weatherLoading: true, controlLoading: true,
    } : emptyInsights);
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

        if (isRace && rows.length) {
          try {
            const laps = await OpenF1Client.getLaps({ session_key: Number(key) });
            if (!active) return;
            if (!Array.isArray(laps) || laps.some(lap => !lap
              || String(lap.session_key) !== String(key)
              || (meeting?.meeting_key != null && String(lap.meeting_key) !== String(meeting.meeting_key)))) {
              throw new Error('Las vueltas no corresponden a la sesión seleccionada.');
            }
            const fastestLap = laps
              .filter(lap => positiveInteger(lap.driver_number)
                && Number.isFinite(lap.lap_number) && lap.lap_number > 0
                && Number.isFinite(lap.lap_duration) && lap.lap_duration > 0
                && lap.is_pit_out_lap !== true)
              .sort((a, b) => a.lap_duration - b.lap_duration)[0];
            const fastestDriver = fastestLap && Array.isArray(drivers)
              ? drivers.find(item => String(item?.session_key) === String(key)
                && String(item?.driver_number) === String(fastestLap.driver_number))
              : null;
            setRaceSummary({
              ...emptySummary,
              fastestLap: fastestLap ? {
                driver: fastestDriver?.full_name || `Piloto #${fastestLap.driver_number}`,
                team: fastestDriver?.team_name || null,
                lapNumber: fastestLap.lap_number,
                duration: formatLapTime(fastestLap.lap_duration),
              } : null,
            });
          } catch (error) {
            if (active) {
              setRaceSummary(error?.status === 404
                ? emptySummary
                : { ...emptySummary, error: requestErrorMessage(error) });
            }
          }

          try {
            const observations = await OpenF1Client.getWeather({ session_key: Number(key) });
            if (!active) return;
            if (!Array.isArray(observations) || observations.some(row => !row
              || String(row.session_key) !== String(key)
              || (meeting?.meeting_key != null && String(row.meeting_key) !== String(meeting.meeting_key)))) {
              throw new Error('Las observaciones meteorológicas no corresponden a la sesión seleccionada.');
            }
            const latestObservation = observations
              .filter(row => Number.isFinite(Date.parse(row.date)))
              .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))[0];
            const localDateTime = latestObservation ? getChileDateTimeParts(latestObservation.date) : null;
            const rainfall = latestObservation?.rainfall;
            setRaceInsights(current => current.session === selectedSession ? {
              ...current,
              weatherLoading: false,
              weather: latestObservation ? {
                airTemperature: latestObservation.air_temperature,
                trackTemperature: latestObservation.track_temperature,
                humidity: latestObservation.humidity,
                windSpeed: latestObservation.wind_speed,
                rainfall: typeof rainfall === 'boolean' ? rainfall
                  : typeof rainfall === 'number' && Number.isFinite(rainfall) ? rainfall > 0 : null,
                observedAt: localDateTime ? `${localDateTime.fechaChile} ${localDateTime.horaChile} (Santiago)` : null,
              } : null,
            } : current);
          } catch (error) {
            if (!active) return;
            setRaceInsights(current => current.session === selectedSession ? {
              ...current,
              weatherLoading: false,
              weatherError: error?.status === 404 ? null : requestErrorMessage(error),
            } : current);
          }

          try {
            const messages = await OpenF1Client.getRaceControl({ session_key: Number(key) });
            if (!active) return;
            if (!Array.isArray(messages) || messages.some(row => !row
              || String(row.session_key) !== String(key)
              || (meeting?.meeting_key != null && String(row.meeting_key) !== String(meeting.meeting_key)))) {
              throw new Error('Los mensajes de control no corresponden a la sesión seleccionada.');
            }
            const controlEvents = messages
              .filter(row => typeof row.message === 'string' && row.message.trim()
                && Number.isFinite(Date.parse(row.date)))
              .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
              .slice(0, 6)
              .map(row => {
                const localDateTime = getChileDateTimeParts(row.date);
                return {
                  message: row.message.trim(),
                  category: typeof row.category === 'string' ? row.category : null,
                  lapNumber: positiveInteger(row.lap_number) ? Number(row.lap_number) : null,
                  occurredAt: localDateTime ? `${localDateTime.fechaChile} ${localDateTime.horaChile} (Santiago)` : null,
                };
              });
            setRaceInsights(current => current.session === selectedSession ? {
              ...current, controlLoading: false, controlEvents,
            } : current);
          } catch (error) {
            if (!active) return;
            setRaceInsights(current => current.session === selectedSession ? {
              ...current,
              controlLoading: false,
              controlError: error?.status === 404 ? null : requestErrorMessage(error),
            } : current);
          }
        } else {
          setRaceSummary(emptySummary);
          setRaceInsights(emptyInsights);
        }
      } catch (error) {
        const msg = requestErrorMessage(error);
        if (active) {
          setResults({ ...empty, error: msg });
          setRaceSummary(emptySummary);
          setRaceInsights(emptyInsights);
        }
      }
    })();
    return () => { active = false; };
  }, [selectedSession, meeting, resultsAttempt]);

  const displayedResults = results.session === selectedSession ? results : { rows: [], loading: false, error: null };
  const displayedRaceSummary = raceSummary.session === selectedSession
    ? raceSummary : { loading: false, fastestLap: null, error: null };
  const displayedRaceInsights = raceInsights.session === selectedSession
    ? raceInsights : {
      weatherLoading: false, weather: null, weatherError: null,
      controlLoading: false, controlEvents: [], controlError: null,
    };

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
      setSpoilersRevealed(false);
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
          <Text accessibilityRole="header" style={styles.navTitle}>{meeting?.nombreCorto || meeting?.nombreOficial || meeting?.name || 'Gran Premio'}</Text>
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

            {/* Tarjeta de Gestión de Carrera por el Usuario */}
            <View style={styles.userTrackerCard}>
              <View style={styles.trackerHeaderRow}>
                <Text style={styles.cardSectionTitle}>MI SEGUIMIENTO</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={isWatched ? 'Quitar de carreras vistas' : 'Marcar carrera como vista'}
                  style={[styles.watchedToggleBtn, isWatched && styles.watchedToggleBtnActive]}
                  onPress={handleToggleWatched}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={isWatched ? 'checkmark-circle' : 'eye-outline'}
                    size={15}
                    color={isWatched ? Colors.textPrimary : Colors.accentCyan}
                    style={{ marginRight: 6 }}
                  />
                  <Text style={[styles.watchedToggleText, isWatched && styles.watchedToggleTextActive]}>
                    {isWatched ? 'Carrera vista ✓' : 'Marcar como vista'}
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.ratingRow}>
                <Text style={styles.ratingLabel}>Calificación de la carrera:</Text>
                <View style={styles.starsRow}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <TouchableOpacity
                      key={star}
                      accessibilityRole="button"
                      accessibilityLabel={`Calificar con ${star} estrellas`}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      onPress={() => handleRate(star)}
                      style={styles.starTouch}
                    >
                      <Ionicons
                        name={star <= userRating ? 'star' : 'star-outline'}
                        size={22}
                        color={star <= userRating ? Colors.accentYellow : Colors.textMuted}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.noteRow}>
                <TextInput
                  style={styles.noteInput}
                  placeholder="Agrega una nota personal sobre este GP..."
                  placeholderTextColor={Colors.textMuted}
                  value={userNote}
                  onChangeText={setUserNote}
                  accessibilityLabel="Nota personal del Gran Premio"
                />
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Guardar nota del Gran Premio"
                  style={styles.saveNoteBtn}
                  onPress={handleSaveNote}
                  activeOpacity={0.8}
                >
                  <Text style={styles.saveNoteText}>{noteSaved ? 'Guardado ✓' : 'Guardar'}</Text>
                </TouchableOpacity>
              </View>
            </View>

            <TouchableOpacity
              accessibilityRole="button"
              style={styles.openf1TrackBanner}
              onPress={() => navigation.navigate('BuscarCarrera')}
              activeOpacity={0.8}
            >
              <Ionicons name="map-outline" size={17} color={Colors.accentCyan} />
              <Text style={styles.openf1TrackBannerText}>EXPLORAR TRAZADO REAL EN OPENF1</Text>
            </TouchableOpacity>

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
              <Text style={styles.circuitLocation}>Las observaciones de OpenF1 se muestran al consultar una carrera finalizada.</Text>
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
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Cerrar información de sesión"
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    onPress={() => setSelectedSession(null)}
                    style={styles.closeResultsBtn}
                  >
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
                {displayedResults.error && (
                  <View>
                    <Text accessibilityRole="alert" style={styles.circuitLocation}>Resultados no disponibles: {displayedResults.error}</Text>
                    <TouchableOpacity
                      accessibilityRole="button"
                      style={[styles.revealBtn, { alignSelf: 'flex-start', marginBottom: 8 }]}
                      onPress={() => setResultsAttempt(a => a + 1)}
                    >
                      <Text style={styles.revealBtnText}>Reintentar</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {!displayedResults.loading && !displayedResults.error && displayedResults.rows.length === 0 && <Text style={styles.circuitLocation}>
                  {finished(selectedSession)
                    ? meeting.source === 'jolpica'
                    ? 'Resultados oficiales no disponibles en el calendario de Jolpica.'
                    : 'Resultados confirmados no disponibles para esta sesión.'
                    : 'El horario publicado no confirma el estado real de la sesión.'}
                </Text>}
                {!displayedResults.loading && !displayedResults.error && displayedResults.rows.length > 0 && avoidSpoilers && !spoilersRevealed ? (
                  <View style={styles.spoilerShield}>
                    <Ionicons name="eye-off-outline" size={24} color={Colors.accentCyan} />
                    <Text style={styles.spoilerTitle}>Modo Anti-Spoilers activo</Text>
                    <Text style={styles.circuitLocation}>Los tiempos y posiciones están ocultos para evitar spoilers.</Text>
                    <TouchableOpacity
                      accessibilityRole="button"
                      style={styles.revealBtn}
                      onPress={() => setSpoilersRevealed(true)}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.revealBtnText}>Revelar resultados</Text>
                    </TouchableOpacity>
                  </View>
                ) : displayedResults.rows.map(row => (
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
                {isRaceSession(selectedSession) && !displayedResults.loading && !displayedResults.error
                  && displayedResults.rows.length > 0 && (!avoidSpoilers || spoilersRevealed) && (
                    <View style={styles.raceSummary}>
                      <Text style={styles.cardSectionTitle}>RESUMEN DE CARRERA</Text>
                      <Text style={styles.summaryLabel}>VUELTA MÁS RÁPIDA</Text>
                      {displayedRaceSummary.loading ? (
                        <Text style={styles.circuitLocation}>Consultando vueltas publicadas...</Text>
                      ) : displayedRaceSummary.error ? (
                        <View>
                          <Text accessibilityRole="alert" style={styles.circuitLocation}>
                            No se pudo cargar la vuelta más rápida: {displayedRaceSummary.error}
                          </Text>
                          <TouchableOpacity
                            accessibilityRole="button"
                            style={[styles.revealBtn, { alignSelf: 'flex-start', marginBottom: 8 }]}
                            onPress={() => setResultsAttempt(attempt => attempt + 1)}
                          >
                            <Text style={styles.revealBtnText}>Reintentar</Text>
                          </TouchableOpacity>
                        </View>
                      ) : displayedRaceSummary.fastestLap ? (
                        <View style={styles.fastestLapRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.summaryDriver}>{displayedRaceSummary.fastestLap.driver}</Text>
                            {displayedRaceSummary.fastestLap.team && (
                              <Text style={styles.resultTeam}>{displayedRaceSummary.fastestLap.team}</Text>
                            )}
                          </View>
                          <Text style={styles.resultTime}>{displayedRaceSummary.fastestLap.duration}</Text>
                          <Text style={styles.summaryLap}>V{displayedRaceSummary.fastestLap.lapNumber}</Text>
                        </View>
                      ) : (
                        <Text style={styles.circuitLocation}>Vuelta más rápida no disponible en OpenF1.</Text>
                      )}
                      <View style={styles.insightSection}>
                        <Text style={styles.summaryLabel}>CLIMA · ÚLTIMA OBSERVACIÓN</Text>
                        {displayedRaceInsights.weatherLoading ? (
                          <Text style={styles.circuitLocation}>Consultando observaciones meteorológicas...</Text>
                        ) : displayedRaceInsights.weatherError ? (
                          <View>
                            <Text accessibilityRole="alert" style={styles.circuitLocation}>
                              No se pudo cargar el clima: {displayedRaceInsights.weatherError}
                            </Text>
                            <TouchableOpacity
                              accessibilityRole="button"
                              style={[styles.revealBtn, { alignSelf: 'flex-start', marginBottom: 8 }]}
                              onPress={() => setResultsAttempt(attempt => attempt + 1)}
                            >
                              <Text style={styles.revealBtnText}>Reintentar</Text>
                            </TouchableOpacity>
                          </View>
                        ) : displayedRaceInsights.weather ? (
                          <View>
                            <View style={styles.insightMetrics}>
                              <Text style={styles.weatherText}>Aire: {formatWeatherValue(displayedRaceInsights.weather.airTemperature, ' °C')}</Text>
                              <Text style={styles.weatherText}>Pista: {formatWeatherValue(displayedRaceInsights.weather.trackTemperature, ' °C')}</Text>
                              <Text style={styles.weatherText}>Humedad: {formatWeatherValue(displayedRaceInsights.weather.humidity, '%', 0)}</Text>
                              <Text style={styles.weatherText}>Viento: {formatWeatherValue(displayedRaceInsights.weather.windSpeed, ' m/s')}</Text>
                              <Text style={styles.weatherText}>
                                Lluvia: {displayedRaceInsights.weather.rainfall === null
                                  ? 'No disponible' : displayedRaceInsights.weather.rainfall ? 'Sí' : 'No'}
                              </Text>
                            </View>
                            {displayedRaceInsights.weather.observedAt && (
                              <Text style={styles.resultTeam}>
                                Registro: {displayedRaceInsights.weather.observedAt}
                              </Text>
                            )}
                          </View>
                        ) : (
                          <Text style={styles.circuitLocation}>No hay observaciones meteorológicas publicadas para esta sesión.</Text>
                        )}
                      </View>
                      <View style={styles.insightSection}>
                        <Text style={styles.summaryLabel}>CONTROL DE CARRERA · MENSAJES RECIENTES</Text>
                        {displayedRaceInsights.controlLoading ? (
                          <Text style={styles.circuitLocation}>Consultando mensajes de control de carrera...</Text>
                        ) : displayedRaceInsights.controlError ? (
                          <View>
                            <Text accessibilityRole="alert" style={styles.circuitLocation}>
                              No se pudieron cargar los mensajes: {displayedRaceInsights.controlError}
                            </Text>
                            <TouchableOpacity
                              accessibilityRole="button"
                              style={[styles.revealBtn, { alignSelf: 'flex-start', marginBottom: 8 }]}
                              onPress={() => setResultsAttempt(attempt => attempt + 1)}
                            >
                              <Text style={styles.revealBtnText}>Reintentar</Text>
                            </TouchableOpacity>
                          </View>
                        ) : displayedRaceInsights.controlEvents.length ? (
                          displayedRaceInsights.controlEvents.map((event, index) => (
                            <View style={styles.controlEvent} key={`${event.occurredAt || 'evento'}-${index}`}>
                              <Text style={styles.resultTeam}>
                                {[event.occurredAt, event.category, event.lapNumber ? `Vuelta ${event.lapNumber}` : null]
                                  .filter(Boolean).join(' · ')}
                              </Text>
                              <Text style={styles.controlMessage}>{event.message}</Text>
                            </View>
                          ))
                        ) : (
                          <Text style={styles.circuitLocation}>No hay mensajes de control publicados para esta sesión.</Text>
                        )}
                      </View>
                    </View>
                  )}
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
    justifyContent: 'center',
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
  // "Mi seguimiento": surface card with the watched pill, stars and a personal note.
  userTrackerCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 15,
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  trackerHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  watchedToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.pillBackground,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  watchedToggleBtnActive: {
    backgroundColor: withAlpha(Colors.accentCyan, 0.2),
    borderColor: Colors.accentCyan,
  },
  watchedToggleText: {
    ...Type.pill,
    color: Colors.textSecondary,
  },
  watchedToggleTextActive: {
    color: Colors.accentCyan,
  },
  ratingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  ratingLabel: {
    ...Type.caption,
    color: Colors.textSecondary,
  },
  starsRow: {
    flexDirection: 'row',
    gap: 4,
  },
  starTouch: {
    padding: 3,
  },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    gap: 8,
  },
  noteInput: {
    ...font('archivo', 500),
    flex: 1,
    minHeight: 44,
    backgroundColor: Colors.backgroundDark,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.hairline,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: Colors.textPrimary,
    fontSize: 13,
  },
  saveNoteBtn: {
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.accentCyan,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
  },
  saveNoteText: {
    ...Type.pill,
    color: Colors.accentCyan,
  },
  // Highlight row: cyan-tinted surface for the OpenF1 track explorer entry.
  openf1TrackBanner: {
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
  openf1TrackBannerText: {
    ...font('archivo', 700),
    flex: 1,
    color: Colors.accentCyan,
    fontSize: 13,
    letterSpacing: 0.8,
  },
  spoilerShield: {
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 12,
  },
  spoilerTitle: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 15,
    marginTop: 8,
  },
  revealBtn: {
    marginTop: 12,
    backgroundColor: Colors.accentCyan,
    paddingHorizontal: 16,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 999,
  },
  revealBtnText: {
    ...Type.pill,
    color: Colors.liveInk,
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
  raceSummary: {
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  summaryLabel: {
    ...font('mono', 700),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1.1,
  },
  fastestLapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
  },
  summaryDriver: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 15,
  },
  summaryLap: {
    ...font('mono', 700),
    color: Colors.accentCyan,
    fontSize: 12,
    minWidth: 28,
    textAlign: 'right',
  },
  insightSection: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  insightMetrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
    marginBottom: 6,
  },
  controlEvent: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  controlMessage: {
    ...font('archivo', 500),
    color: Colors.textPrimary,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 3,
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
