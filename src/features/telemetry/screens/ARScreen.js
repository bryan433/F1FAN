import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { Colors, withAlpha } from '../../../core/theme/colors';
import { font, Type } from '../../../core/theme/typography';
import { Ionicons } from '@expo/vector-icons';
import TrackMap from '../components/TrackMap';
import PressableScale from '../../../core/components/PressableScale';
import { getTrackOutline, TRACK_PROGRESS } from '../../../core/services/OpenF1TrackService';

// Pasos visibles mientras se arma el trazado real (los informa getTrackOutline con onProgress).
export const PASOS_TRAZADO = [
  { clave: TRACK_PROGRESS.SESSION, texto: 'Buscando la carrera' },
  { clave: TRACK_PROGRESS.LAP, texto: 'Eligiendo una vuelta' },
  { clave: TRACK_PROGRESS.OUTLINE, texto: 'Dibujando el trazado' },
];

/**
 * Solo un Gran Premio de OpenF1 (con meeting_key) permite consultar un trazado.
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
  const realMeeting = meetingOpenF1(route);
  const track = useTrackOutline(realMeeting);
  const meetingName = realMeeting ? (realMeeting.meeting_name || realMeeting.meeting_official_name || 'Gran Premio') : null;
  const Pulsable = PressableScale;

  const handlePlaceCircuit = () => {
    setArStep('table');
  };

  return (
    <View style={styles.container}>
      {realMeeting ? (
        <View style={styles.trackStatusBanner}>
          <Text accessibilityRole="header" style={styles.trackStatusTitle}>{`TRAZADO DE ${meetingName.toUpperCase()}`}</Text>
          {track.status === 'loading' && <PasosDeCarga pasoActual={track.paso} />}
          {track.status === 'error' && (
            <View>
              <Text accessibilityRole="alert" style={styles.trackStatusText}>{track.error}</Text>
              <PressableScale accessibilityRole="button" accessibilityLabel="Reintentar" style={styles.retryBtn} onPress={track.retry}>
                <Ionicons name="refresh" size={16} color={Colors.background} style={{ marginRight: 6 }} />
                <Text style={styles.retryBtnText}>Reintentar</Text>
              </PressableScale>
            </View>
          )}
          {track.status === 'ready' && (
            <Text style={styles.trackStatusText}>
              {`Geometría real de OpenF1, obtenida de la vuelta ${track.outline.lapNumber}. No representa posiciones actuales.`}
            </Text>
          )}
        </View>
      ) : (
        <View style={styles.trackStatusBanner}>
          <Text accessibilityRole="header" style={styles.trackStatusTitle}>TRAZADO NO DISPONIBLE</Text>
          <Text style={styles.trackStatusText}>Selecciona un Gran Premio de OpenF1 desde Buscar carrera para consultar su geometría real.</Text>
        </View>
      )}
      {arStep === 'scan' ? (
        <View style={styles.scanContainer}>
          <View style={styles.arHeader}>
            <Pulsable accessibilityRole="button" accessibilityLabel="Volver" style={[styles.closeBtn, styles.realCloseBtn]} onPress={() => navigation.goBack()}>
              <Ionicons name="close" size={24} color={Colors.textPrimary} />
            </Pulsable>
            <Text style={styles.headerTitle}>Circuito</Text>
            <View style={{ width: 44 }} />
          </View>

          <View style={styles.cameraViewport}>
            <Text style={styles.instructionText}>
              Esta versión muestra la geometría 2D real del circuito. No incluye cámara ni realidad aumentada.
            </Text>
          </View>

          <Pulsable
            accessibilityRole="button"
            disabled={!realMeeting || track.status !== 'ready'}
            style={[styles.placeBtn, styles.realPlaceBtn, (!realMeeting || track.status !== 'ready') && styles.disabledButton]}
            onPress={handlePlaceCircuit}
          >
            <Text style={styles.placeBtnText}>VER TRAZADO</Text>
          </Pulsable>
        </View>
      ) : (
        <View style={styles.tableContainer}>
          <View style={styles.tableHeader}>
            <Pulsable accessibilityRole="button" accessibilityLabel="Volver" style={[styles.closeBtn, styles.realCloseBtn]} onPress={() => setArStep('scan')}>
              <Ionicons name="arrow-back" size={20} color={Colors.textPrimary} />
            </Pulsable>
            <Text style={styles.arLiveText} numberOfLines={1}>{meetingName?.toUpperCase() || 'SIN GRAN PREMIO'}</Text>
            <Pulsable accessibilityRole="button" accessibilityLabel="Cerrar" style={[styles.closeBtn, styles.realCloseBtn]} onPress={() => navigation.goBack()}>
              <Ionicons name="close" size={22} color={Colors.textPrimary} />
            </Pulsable>
          </View>

          <View style={styles.tableTrackCanvas}>
            {realMeeting && track.status === 'ready' && (
              <TrackMap
                circuitName={`${String(realMeeting.circuit_short_name || meetingName).toUpperCase()} • OPENF1`}
                points={track.outline.points}
              />
            )}
            {(!realMeeting || track.status !== 'ready') && (
              <Text style={styles.trackPlaceholder}>
                {!realMeeting
                  ? 'Selecciona un Gran Premio de OpenF1 para consultar su trazado.'
                  : track.status === 'loading'
                    ? 'Esperando el trazado de OpenF1…'
                    : track.status === 'error'
                      ? 'Trazado no disponible.'
                      : 'Trazado no disponible.'}
              </Text>
            )}
          </View>

          <Text style={styles.trackFootnote}>Solo geometría del circuito; no muestra telemetría ni posiciones de pilotos.</Text>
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
  trackStatusBanner: {
    backgroundColor: withAlpha(Colors.star, 0.1),
    borderBottomWidth: 1,
    borderBottomColor: withAlpha(Colors.star, 0.3),
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  trackStatusTitle: {
    ...Type.eyebrow,
    color: Colors.star,
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  trackStatusText: {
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
  trackFootnote: {
    ...Type.monoMeta,
    color: Colors.textMuted,
    textAlign: 'center',
    paddingHorizontal: 24,
    marginBottom: 16,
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
