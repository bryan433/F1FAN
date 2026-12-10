import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { Colors, withAlpha } from '../theme/colors';
import { font, Type } from '../theme/typography';
import { Ionicons } from '@expo/vector-icons';
import TrackMap from '../components/TrackMap';
import PressableScale from '../components/PressableScale';
import { getTrackOutline, TRACK_PROGRESS } from '../services/OpenF1TrackService';

// Pasos visibles mientras se arma el trazado real (los informa getTrackOutline con onProgress).
export const PASOS_TRAZADO = [
  { clave: TRACK_PROGRESS.SESSION, texto: 'Buscando la carrera' },
  { clave: TRACK_PROGRESS.LAP, texto: 'Eligiendo una vuelta' },
  { clave: TRACK_PROGRESS.OUTLINE, texto: 'Dibujando el trazado' },
];

/**
 * Solo un Gran Premio de OpenF1 (con meeting_key) tiene trazado real. Sin parámetros, o con
 * un Gran Premio de otra fuente (p. ej. Jolpica), se mantiene la demostración de Marina Bay.
 */
function meetingOpenF1(route) {
  const meeting = route?.params?.meeting;
  const clave = Number(meeting?.meeting_key);
  return meeting && Number.isInteger(clave) && clave > 0 ? meeting : null;
}

/** Carga el trazado real de OpenF1 con estados de carga (y su paso actual), error y reintento. */
function useTrackOutline(meeting) {
  const [estado, setEstado] = useState({ status: meeting ? 'loading' : 'idle', outline: null, error: null });
  const [paso, setPaso] = useState(null);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    if (!meeting) return undefined;
    let activo = true;
    setEstado({ status: 'loading', outline: null, error: null });
    setPaso(null);
    const onProgress = siguiente => { if (activo) setPaso(siguiente); };
    getTrackOutline(meeting, { onProgress })
      .then(outline => { if (activo) setEstado({ status: 'ready', outline, error: null }); })
      .catch(error => {
        if (!activo) return;
        // El servicio entrega mensajes en español con `code`; cualquier otro error se resume.
        const mensaje = error?.code ? error.message : 'No se pudo cargar el trazado real desde OpenF1.';
        setEstado({ status: 'error', outline: null, error: mensaje });
      });
    return () => { activo = false; };
  }, [meeting, intento]);

  return { ...estado, paso, retry: () => setIntento(valor => valor + 1) };
}

/** Estado de carga paso a paso (en lugar de un indicador sin contexto). */
function PasosDeCarga({ pasoActual }) {
  const indiceActual = Math.max(0, PASOS_TRAZADO.findIndex(paso => paso.clave === pasoActual));
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Cargando trazado de OpenF1" accessibilityLiveRegion="polite" style={styles.pasos}>
      {PASOS_TRAZADO.map((paso, indice) => {
        const situacion = indice < indiceActual ? 'listo' : indice === indiceActual ? 'en curso' : 'pendiente';
        return (
          <View key={paso.clave} style={styles.paso} accessible accessibilityLabel={`${paso.texto}, ${situacion}`}>
            <View style={styles.pasoIcono}>
              {situacion === 'listo' && <Ionicons name="checkmark-circle" size={18} color={Colors.accentGreen} />}
              {situacion === 'en curso' && <ActivityIndicator size="small" color={Colors.accentYellow} />}
              {situacion === 'pendiente' && <View style={styles.pasoPendiente} />}
            </View>
            <Text style={[styles.pasoTexto, situacion === 'en curso' && styles.pasoTextoActual]}>{paso.texto}</Text>
          </View>
        );
      })}
    </View>
  );
}

export default function ARScreen({ navigation, route }) {
  const [arStep, setArStep] = useState('scan'); // 'scan' | 'table'
  const [scale, setScale] = useState('1:100');
  const [arMode, setArMode] = useState('realtime'); // 'realtime' | 'replay' | 'gaps'
  const [isRecording, setIsRecording] = useState(false);
  const recordTimer = useRef(null);
  const realMeeting = meetingOpenF1(route);
  const track = useTrackOutline(realMeeting);
  const meetingName = realMeeting ? (realMeeting.meeting_name || realMeeting.meeting_official_name || 'Gran Premio') : null;
  // Solo el modo con trazado real usa controles que responden al instante de tocarlos (y de
  // 44 pt o más); la demostración de Marina Bay conserva sus controles originales.
  const Pulsable = realMeeting ? PressableScale : TouchableOpacity;

  // Evita que la grabación simulada actualice el estado tras cerrar la pantalla.
  useEffect(() => () => clearTimeout(recordTimer.current), []);

  const handlePlaceCircuit = () => {
    setArStep('table');
  };

  const handleRecordClip = () => {
    setIsRecording(!isRecording);
    if (!isRecording) {
      Alert.alert('Grabación simulada', 'Demostración de grabación: no se genera ni guarda un video real.');
      recordTimer.current = setTimeout(() => {
        setIsRecording(false);
        Alert.alert('Simulación finalizada', 'La demostración no ha grabado ni guardado archivos.');
      }, 3000);
    }
  };

  return (
    <View style={styles.container}>
      {realMeeting ? (
        <View style={styles.demoBanner}>
          <Text accessibilityRole="header" style={styles.demoTitle}>{`SIMULACIÓN AR — ${meetingName.toUpperCase()}`}</Text>
          {track.status === 'loading' && <PasosDeCarga pasoActual={track.paso} />}
          {track.status === 'error' && (
            <View>
              <Text accessibilityRole="alert" style={styles.demoText}>{track.error}</Text>
              <PressableScale accessibilityRole="button" accessibilityLabel="Reintentar" style={styles.retryBtn} onPress={track.retry}>
                <Ionicons name="refresh" size={16} color={Colors.background} style={{ marginRight: 6 }} />
                <Text style={styles.retryBtnText}>Reintentar</Text>
              </PressableScale>
            </View>
          )}
          {track.status === 'ready' && (
            <Text style={styles.demoText}>
              {`Trazado real de OpenF1 (vuelta ${track.outline.lapNumber}, auto #${track.outline.driverNumber}). Animación y telemetría simuladas.`}
            </Text>
          )}
        </View>
      ) : (
        <View style={styles.demoBanner}>
          <Text accessibilityRole="header" style={styles.demoTitle}>SIMULACIÓN AR — DATOS DE DEMOSTRACIÓN</Text>
          <Text style={styles.demoText}>Marina Bay es un circuito de demostración independiente del GP seleccionado. Pilotos, vueltas, posiciones y velocidades son simulados; no son datos oficiales.</Text>
        </View>
      )}
      {/* MODO 1: ESCANEO Y ESCALA (Mockup 07) */}
      {arStep === 'scan' ? (
        <View style={styles.scanContainer}>
          {/* Header */}
          <View style={styles.arHeader}>
            <Pulsable accessibilityRole="button" accessibilityLabel="Cerrar simulación AR" style={[styles.closeBtn, realMeeting && styles.realCloseBtn]} onPress={() => navigation.goBack()}>
              <Ionicons name="close" size={24} color={Colors.textPrimary} />
            </Pulsable>
            <Text style={styles.headerTitle}>Calibración AR</Text>
            <View style={{ width: 44 }} />
          </View>

          {/* Área de Cámara / Detección de Superficie */}
          <View style={styles.cameraViewport}>
            <View style={styles.scanReticle}>
              <View style={[styles.corner, styles.cornerTL]} />
              <View style={[styles.corner, styles.cornerTR]} />
              <View style={[styles.corner, styles.cornerBL]} />
              <View style={[styles.corner, styles.cornerBR]} />
              <Ionicons name="scan-outline" size={48} color={Colors.accentCyan} />
            </View>
            <Text style={styles.instructionText}>
              Simula la colocación del circuito sobre una mesa o superficie plana
            </Text>
          </View>

          {/* Selector de Escala (Mockup 07) */}
          <View style={styles.scaleCard}>
            <Text style={[styles.scaleLabel, realMeeting && styles.realScaleLabel]}>ESCALA DEL CIRCUITO</Text>
            <View style={styles.scaleOptions}>
              {['1:50', '1:100', '1:200'].map((sc) => (
                <Pulsable
                  key={sc}
                  accessibilityRole="button"
                  accessibilityState={{ selected: scale === sc }}
                  style={[styles.scalePill, realMeeting && styles.realScalePill, scale === sc && styles.scalePillActive]}
                  onPress={() => setScale(sc)}
                >
                  <Text style={[styles.scalePillText, scale === sc && styles.scalePillTextActive]}>
                    {sc}
                  </Text>
                </Pulsable>
              ))}
            </View>

            {/* Botón Colocar Circuito */}
            <Pulsable accessibilityRole="button" style={[styles.placeBtn, realMeeting && styles.realPlaceBtn]} onPress={handlePlaceCircuit} activeOpacity={0.8}>
              <Text style={styles.placeBtnText}>COLOCAR CIRCUITO</Text>
            </Pulsable>
          </View>
        </View>
      ) : (
        /* MODO 2: CIRCUITO EN LA MESA CON TELEMETRÍA (Mockup 06) */
        <View style={styles.tableContainer}>
          {/* Header con Indicador de Sesión */}
          <View style={styles.tableHeader}>
            <Pulsable accessibilityRole="button" accessibilityLabel="Volver a colocar el circuito" style={[styles.closeBtn, realMeeting && styles.realCloseBtn]} onPress={() => setArStep('scan')}>
              <Ionicons name="scan" size={20} color={Colors.textPrimary} />
            </Pulsable>
            <View style={[styles.arLiveTag, realMeeting && styles.arRealTag]}>
              {realMeeting ? (
                <Text style={[styles.arLiveText, styles.arRealTagText]} numberOfLines={1}>{`AR • ${meetingName.toUpperCase()}`}</Text>
              ) : (
                <Text style={styles.arLiveText}>DEMO AR • MARINA BAY</Text>
              )}
            </View>
            <Pulsable accessibilityRole="button" accessibilityLabel="Cerrar simulación AR" style={[styles.closeBtn, realMeeting && styles.realCloseBtn]} onPress={() => navigation.goBack()}>
              <Ionicons name="close" size={22} color={Colors.textPrimary} />
            </Pulsable>
          </View>

          {/* Torre pequeña de líderes AR (Mockup 06): solo en la demostración; con un GP real
              no se muestran posiciones inventadas. */}
          {!realMeeting && (
            <View style={styles.miniTower}>
              <Text style={styles.miniTitle}>CLASIFICACIÓN SIMULADA</Text>
              <Text style={styles.miniGap}>VUELTA SIMULADA 24/62</Text>
              <Text style={styles.miniTowerRow}>1. VER <Text style={styles.miniGap}>LÍDER</Text></Text>
              <Text style={styles.miniTowerRow}>2. NOR <Text style={styles.miniGap}>+1.2s</Text></Text>
              <Text style={[styles.miniTowerRow, { color: Colors.accentCyan }]}>
                3. RUS ★ <Text style={styles.miniGap}>+1.8s</Text>
              </Text>
            </View>
          )}

          {/* Renderizado 3D / Trazado sobre la mesa */}
          <View style={styles.tableTrackCanvas}>
            {!realMeeting && <TrackMap circuitName="MARINA BAY • DEMOSTRACIÓN" isLive={true} isDemo={true} />}
            {realMeeting && track.status === 'ready' && (
              <TrackMap
                circuitName={`${String(realMeeting.circuit_short_name || meetingName).toUpperCase()} • OPENF1`}
                isLive={true}
                isDemo={true}
                points={track.outline.points}
                markerLabel={`#${track.outline.driverNumber}`}
              />
            )}
            {realMeeting && track.status !== 'ready' && (
              <Text style={styles.trackPlaceholder}>
                {track.status === 'loading' ? 'Esperando el trazado de OpenF1…' : 'Trazado no disponible.'}
              </Text>
            )}
            {/* HUD flotante del modo real: capa translúcida sobre el trazado, con texto de alto contraste. */}
            {realMeeting && track.status === 'ready' && (
              <View style={styles.realHud} pointerEvents="none">
                <View style={styles.realHudIcon}>
                  <Ionicons name="speedometer-outline" size={18} color={Colors.accentCyan} />
                </View>
                <View style={styles.realHudTexts}>
                  <Text style={styles.realHudTitle}>{`AUTO #${track.outline.driverNumber} · VUELTA ${track.outline.lapNumber}`}</Text>
                  <Text style={styles.realHudNote}>{`Sesión: ${track.outline.sessionName || 'sin nombre'}`}</Text>
                </View>
              </View>
            )}
          </View>

          {/* HUD de Telemetría Flotante (Mockup 06): solo en la demostración. */}
          {!realMeeting && (
            <View style={styles.arHud}>
              <View style={styles.arDriverPill}>
                <View style={styles.favStarBadge}>
                  <Ionicons name="star" size={12} color={Colors.liveInk} />
                </View>
                <Text style={styles.arDriverName}>RUSSELL #63 · DEMO</Text>
              </View>
              <View style={styles.arSpeedRow}>
                <Text style={styles.arSpeedVal}>294.06</Text>
                <Text style={styles.arSpeedUnit}>KM/H SIMULADOS</Text>
              </View>
            </View>
          )}

          {/* Barra de Controles Inferior (Mockup 06) */}
          <View style={styles.bottomControls}>
            <View style={styles.modeTabs}>
              {[
                { key: 'realtime', label: 'ANIMACIÓN DEMO' },
                { key: 'replay', label: 'REPLAY DEMO' },
                { key: 'gaps', label: 'GAPS 3D DEMO' }
              ].map(mode => (
                <Pulsable
                  key={mode.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: arMode === mode.key }}
                  style={[styles.modeTab, realMeeting && styles.realModeTab, arMode === mode.key && styles.modeTabActive]}
                  onPress={() => setArMode(mode.key)}
                >
                  <Text style={[styles.modeTabText, realMeeting && styles.realModeTabText, arMode === mode.key && styles.modeTabTextActive]}>
                    {mode.label}
                  </Text>
                </Pulsable>
              ))}
            </View>

            <Pulsable
              accessibilityRole="button"
              style={[styles.recordBtn, realMeeting && styles.realRecordBtn, isRecording && styles.recordBtnActive]}
              onPress={handleRecordClip}
              activeOpacity={0.8}
            >
              <View style={styles.recordDot}>
                <Ionicons name={isRecording ? 'stop-circle' : 'videocam'} size={18} color={Colors.textPrimary} />
              </View>
              <Text style={styles.recordBtnText}>
                {isRecording ? 'SIMULANDO...' : 'Simular clip AR'}
              </Text>
            </Pulsable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Dark camera-like canvas (screens 06 and 07).
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  demoBanner: {
    backgroundColor: withAlpha(Colors.star, 0.1),
    borderBottomWidth: 1,
    borderBottomColor: withAlpha(Colors.star, 0.3),
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  demoTitle: {
    ...Type.eyebrow,
    color: Colors.star,
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  demoText: {
    ...font('archivo', 500),
    color: Colors.textPrimary,
    fontSize: 13,
    lineHeight: 18,
  },
  // ---- Real track mode (OpenF1) ----
  pasos: {
    marginTop: 2,
  },
  paso: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 26,
  },
  pasoIcono: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  pasoPendiente: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.mutedBar,
  },
  pasoTexto: {
    ...font('archivo', 500),
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  pasoTextoActual: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
  },
  // Primary CTA: white with dark ink.
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    marginTop: 8,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: Colors.textPrimary,
  },
  retryBtnText: {
    ...font('archivo', 700),
    color: Colors.background,
    fontSize: 13,
  },
  realCloseBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
  },
  realScaleLabel: {
    color: Colors.textSecondary,
    fontSize: 12,
  },
  realScalePill: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 999,
  },
  realPlaceBtn: {
    minHeight: 52,
    justifyContent: 'center',
    borderRadius: 999,
  },
  realModeTab: {
    minHeight: 44,
    justifyContent: 'center',
  },
  realModeTabText: {
    color: Colors.textSecondary,
    fontSize: 12,
  },
  realRecordBtn: {
    minHeight: 52,
    borderRadius: 999,
  },
  // Floating translucent layer over the track; hairline instead of a drop shadow.
  realHud: {
    position: 'absolute',
    top: 8,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: withAlpha(Colors.backgroundCard, 0.82),
    borderWidth: 1,
    borderColor: Colors.pillBorder,
    zIndex: 30,
  },
  realHudIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    backgroundColor: withAlpha(Colors.accentCyan, 0.16),
  },
  realHudTexts: {
    flex: 1,
  },
  realHudTitle: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 15,
    lineHeight: 19,
    letterSpacing: 0.3,
  },
  realHudNote: {
    // On translucent material: keep a high-contrast ink.
    ...font('archivo', 600),
    color: withAlpha(Colors.textPrimary, 0.86),
    fontSize: 13,
    lineHeight: 17,
    marginTop: 1,
  },
  arRealTag: {
    flexShrink: 1,
    marginHorizontal: 8,
  },
  arRealTagText: {
    fontSize: 12,
  },
  trackPlaceholder: {
    ...font('archivo', 500),
    color: Colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  scanContainer: {
    flex: 1,
    justifyContent: 'space-between',
  },
  arHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  // Round pill control.
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  headerTitle: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 16,
    letterSpacing: -0.2,
  },
  cameraViewport: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  scanReticle: {
    width: 220,
    height: 220,
    borderWidth: 1,
    borderColor: withAlpha(Colors.accentCyan, 0.25),
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
    marginBottom: 22,
  },
  corner: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderColor: Colors.accentCyan,
  },
  cornerTL: { top: -1, left: -1, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 24 },
  cornerTR: { top: -1, right: -1, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 24 },
  cornerBL: { bottom: -1, left: -1, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 24 },
  cornerBR: { bottom: -1, right: -1, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 24 },
  instructionText: {
    ...font('archivo', 500),
    color: Colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  // Floating control card.
  scaleCard: {
    backgroundColor: Colors.backgroundCard,
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 18,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  scaleLabel: {
    ...Type.eyebrow,
    color: Colors.textMuted,
    marginBottom: 12,
    textAlign: 'center',
  },
  scaleOptions: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 16,
  },
  // Scale pills: the selected one is white with dark ink.
  scalePill: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: Colors.pillBackground,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  scalePillActive: {
    backgroundColor: Colors.textPrimary,
    borderColor: Colors.textPrimary,
  },
  scalePillText: {
    ...font('mono', 600),
    color: Colors.textSecondary,
    fontSize: 14,
  },
  scalePillTextActive: {
    color: Colors.background,
  },
  // The screen's single red primary action; dark ink keeps AA contrast on red.
  placeBtn: {
    backgroundColor: Colors.primaryRed,
    minHeight: 52,
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 999,
    alignItems: 'center',
  },
  placeBtnText: {
    ...font('archivo', 800),
    color: Colors.background,
    fontSize: 14,
    letterSpacing: 1,
  },
  tableContainer: {
    flex: 1,
    justifyContent: 'space-between',
  },
  tableHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  arLiveTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: withAlpha(Colors.background, 0.7),
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.primaryRed,
    marginRight: 6,
  },
  arLiveText: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 12,
    letterSpacing: 1,
  },
  miniTower: {
    position: 'absolute',
    top: 64,
    left: 16,
    backgroundColor: withAlpha(Colors.background, 0.82),
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: withAlpha(Colors.accentCyan, 0.35),
    zIndex: 10,
  },
  miniTitle: {
    ...Type.eyebrow,
    color: Colors.accentCyan,
    letterSpacing: 1.2,
    marginBottom: 2,
  },
  miniTowerRow: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 12,
    marginTop: 3,
  },
  miniGap: {
    ...font('mono', 500),
    color: Colors.textSecondary,
    fontSize: 12,
  },
  tableTrackCanvas: {
    flex: 1,
    justifyContent: 'center',
  },
  // Telemetry HUD: driver pill over a big mono speed readout.
  arHud: {
    backgroundColor: withAlpha(Colors.backgroundCard, 0.88),
    marginHorizontal: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: withAlpha(Colors.accentCyan, 0.35),
    alignItems: 'flex-start',
    gap: 6,
    marginBottom: 10,
  },
  arDriverPill: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  favStarBadge: {
    backgroundColor: Colors.star,
    width: 20,
    height: 20,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  arDriverName: {
    ...font('archivo', 700),
    flexShrink: 1,
    color: Colors.textPrimary,
    fontSize: 14,
    letterSpacing: 0.3,
  },
  arSpeedRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
  },
  arSpeedVal: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 26,
    lineHeight: 30,
    marginRight: 6,
  },
  arSpeedUnit: {
    ...Type.unitLabel,
    color: Colors.textMuted,
  },
  // Floating control card for the table step.
  bottomControls: {
    backgroundColor: Colors.backgroundCard,
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  modeTabs: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 12,
  },
  // Mode pills: the selected one is white with dark ink.
  modeTab: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  modeTabActive: {
    backgroundColor: Colors.textPrimary,
    borderColor: Colors.textPrimary,
  },
  modeTabText: {
    ...font('archivo', 700),
    color: Colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
  },
  modeTabTextActive: {
    color: Colors.background,
  },
  recordBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  recordBtnActive: {
    backgroundColor: withAlpha(Colors.primaryRed, 0.18),
    borderColor: Colors.primaryRed,
  },
  // Red record dot behind the camera icon.
  recordDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primaryRed,
    marginRight: 10,
  },
  recordBtnText: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 14,
    letterSpacing: 0.3,
  },
});
