/**
 * Panels of the "En Vivo" tab when it shows the latest OpenF1 session (LatestSessionService):
 * classification, circuit, team radio with race control, and fastest-lap telemetry.
 *
 * Everything here is historical OpenF1 data; no panel claims real time. Panels hold no
 * ScrollView (the screen owns the single vertical one) and run no animation loop.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Linking, Alert, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, withAlpha } from '../theme/colors';
import { Type, font } from '../theme/typography';
import DriverPhoto from './DriverPhoto';
import TrackOutline from './TrackOutline';
import CountryFlag from './CountryFlag';
import SkeletonCard from './SkeletonCard';
import PressableScale from './PressableScale';
import useRadioPlayer from '../hooks/useRadioPlayer';
import useReduceMotion from '../hooks/useReduceMotion';
import {
  getFastestLapTelemetry, getSessionTrackOutline, raceControlChip, downsampleSpeeds,
} from '../services/LatestSessionService';
import { getChileDateTimeParts } from '../utils/timezone';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
export const RACE_CONTROL_PAGE = 30;
export const TELEMETRY_DRIVERS = 10;
const TRACE_BARS = 60;
const TRACE_HEIGHT = 96;
const OUTLINE_ASPECT = 200 / 280;

/** Theme colour of a status or chip tone. */
export const TONE_COLORS = {
  verde: Colors.live,
  amarillo: Colors.star,
  rojo: Colors.primaryRed,
  azul: Colors.accentBlue,
  claro: Colors.textPrimary,
  neutro: Colors.textSecondary,
  finalizada: Colors.textSecondary,
};

// ---- Text helpers --------------------------------------------------------------------------

/** Day of a session in Santiago time ('2026-12-06T13:00:00Z' -> '6 dic'), or null. */
export function formatSessionDay(iso) {
  const parts = getChileDateTimeParts(iso);
  const match = parts && /^(\d{4})-(\d{2})-(\d{2})$/.exec(parts.fechaChile);
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]}` : null;
}

/** Clock time in Santiago ('14:36'), the time zone the rest of the app uses. */
export function formatClock(iso) {
  return getChileDateTimeParts(iso)?.horaChile ?? '--:--';
}

/** Header subtitle: 'ÚLTIMA SESIÓN • YAS MARINA'. */
export function headerSubtitle(sesion) {
  const place = sesion?.localidad || (sesion?.circuito || '').replace(/\s+circuit$/i, '');
  return place ? `ÚLTIMA SESIÓN • ${place.toUpperCase()}` : 'ÚLTIMA SESIÓN';
}

/** Honest source notice: which session this is and that it is not a live broadcast. */
export function buildSessionNotice(sesion) {
  const gp = sesion?.gpNombre || sesion?.circuito || sesion?.localidad || 'Gran Premio';
  const year = sesion?.anio && !gp.includes(String(sesion.anio)) ? ` ${sesion.anio}` : '';
  const day = formatSessionDay(sesion?.inicio);
  return `Datos de la última sesión disponible en OpenF1: ${sesion?.nombre || 'Sesión'} · ${gp}${year}${day ? `, ${day}.` : '.'} No es una transmisión en vivo.`;
}

const fullName = row => [row?.nombre, row?.apellido].filter(Boolean).join(' ');
const driverName = row => fullName(row) || row?.codigo || (row?.numero != null ? `#${row.numero}` : 'Piloto');
const STATUS_WORDS = { dnf: 'no terminó', dns: 'no tomó la salida', dsq: 'descalificado' };

/** Screen reader text of a classification row. */
export function classificationLabel(row) {
  const parts = [
    row.posicion != null ? `P${row.posicion}` : 'Sin posición',
    driverName(row),
    row.equipo,
    row.gap,
    row.vueltas != null ? `${row.vueltas} vueltas` : null,
    ...['dnf', 'dns', 'dsq'].filter(flag => row[flag]).map(flag => STATUS_WORDS[flag]),
  ];
  return parts.filter(Boolean).join(', ');
}

/**
 * Opens a team radio recording outside the app (browser or system player). Only used when the
 * in-app player cannot play it; a failure is reported, not ignored.
 */
export function openRadioRecording(url) {
  const fail = () => {
    Alert.alert('No se pudo abrir la radio', 'Inténtalo de nuevo en unos minutos.');
  };
  try {
    return Promise.resolve(Linking.openURL(url)).catch(fail);
  } catch {
    fail();
    return Promise.resolve();
  }
}

// ---- Shared pieces -------------------------------------------------------------------------

/** Pill button (≥ 44 pt target). `secondary` draws it outlined, for a less prominent action. */
export function Pill({
  label, accessibilityLabel, accessibilityHint, accessibilityState, disabled, icon, onPress, testID, style, secondary = false,
}) {
  return (
    <PressableScale
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityHint={accessibilityHint}
      accessibilityState={accessibilityState ?? (disabled ? { disabled: true } : undefined)}
      hitSlop={4}
      style={[styles.pill, secondary && styles.pillSecondary, style]}
    >
      {icon ? <Ionicons name={icon} size={14} color={Colors.textPrimary} style={styles.pillIcon} /> : null}
      <Text style={styles.pillText}>{label}</Text>
    </PressableScale>
  );
}

function SectionTitle({ children }) {
  return <Text accessibilityRole="header" style={styles.sectionTitle}>{children}</Text>;
}

function StatusChip({ label }) {
  return (
    <View style={styles.statusChip}>
      <Text style={styles.statusChipText}>{label}</Text>
    </View>
  );
}

// ---- Classification ------------------------------------------------------------------------

function ClassificationRow({ row }) {
  const chips = ['dnf', 'dns', 'dsq'].filter(flag => row[flag]);
  return (
    <View testID={`latest-row-${row.numero}`} accessible accessibilityLabel={classificationLabel(row)} style={styles.row}>
      <Text style={styles.pos}>{row.posicion ?? '—'}</Text>
      <DriverPhoto uri={row.headshotUrl} name={fullName(row)} code={row.codigo} teamColor={row.colorHex} size={28} decorative />
      <View style={[styles.teamBar, { backgroundColor: row.colorHex || Colors.mutedBar }]} />
      <View style={styles.driverCol}>
        <View style={styles.codeLine}>
          <Text style={styles.code}>{row.codigo || `#${row.numero}`}</Text>
          {chips.map(flag => <StatusChip key={flag} label={flag.toUpperCase()} />)}
        </View>
        <Text style={styles.subline} numberOfLines={1}>{[fullName(row), row.equipo].filter(Boolean).join(' · ')}</Text>
      </View>
      <Text style={styles.gap} numberOfLines={1}>{row.gap}</Text>
      <Text style={styles.laps}>{row.vueltas ?? '—'}</Text>
    </View>
  );
}

export function ClassificationPanel({ clasificacion }) {
  const rows = Array.isArray(clasificacion) ? clasificacion : [];
  if (rows.length === 0) {
    return <Text style={styles.empty}>OpenF1 aún no publica la clasificación de esta sesión.</Text>;
  }
  return (
    <View testID="latest-classification" style={styles.table}>
      <View style={styles.tableHeader} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={[styles.th, styles.posHead]}>POS</Text>
        <Text style={[styles.th, styles.driverHead]}>PILOTO</Text>
        <Text style={[styles.th, styles.gapHead]}>GAP</Text>
        <Text style={[styles.th, styles.lapsHead]}>VLT</Text>
      </View>
      {rows.map(row => <ClassificationRow key={row.numero} row={row} />)}
    </View>
  );
}

// ---- Circuit -------------------------------------------------------------------------------

function PodiumStep({ row }) {
  return (
    <View accessible accessibilityLabel={classificationLabel(row)} style={styles.podiumStep}>
      <DriverPhoto uri={row.headshotUrl} name={fullName(row)} code={row.codigo} teamColor={row.colorHex} size={56} decorative />
      <Text style={styles.podiumPos}>P{row.posicion}</Text>
      <Text style={styles.code}>{row.codigo || `#${row.numero}`}</Text>
      <Text style={styles.podiumTeam} numberOfLines={1}>{row.equipo || ' '}</Text>
      <Text style={styles.podiumGap} numberOfLines={1}>{row.gap}</Text>
    </View>
  );
}

function WeatherLine({ clima }) {
  if (!clima) return null;
  const parts = [
    clima.temperaturaPista != null ? `Pista ${Math.round(clima.temperaturaPista)} °C` : null,
    clima.temperaturaAire != null ? `Aire ${Math.round(clima.temperaturaAire)} °C` : null,
    clima.humedad != null ? `Humedad ${Math.round(clima.humedad)} %` : null,
    clima.viento != null ? `Viento ${clima.viento} m/s` : null,
    clima.lluvia == null ? null : clima.lluvia ? 'Con lluvia' : 'Sin lluvia',
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <Text style={styles.meta}>Último registro de clima: {parts.join(' · ')}</Text>;
}

export function CircuitPanel({ sesion, clasificacion, clima }) {
  const { width: windowWidth } = useWindowDimensions();
  const outlineWidth = Math.max(160, Math.min(320, (windowWidth || 375) - 64));
  const [outline, setOutline] = useState({ estado: 'cargando' });
  const [attempt, setAttempt] = useState(0);
  const meetingKey = sesion?.meetingKey;

  useEffect(() => {
    let active = true;
    setOutline({ estado: 'cargando' });
    getSessionTrackOutline({ meetingKey }).then(result => {
      if (!active) return;
      setOutline(result?.disponible ? { estado: 'listo', points: result.points } : { estado: 'error', mensaje: result?.mensaje ?? null });
    });
    return () => { active = false; };
  }, [meetingKey, attempt]);

  const circuitName = sesion?.circuito || sesion?.localidad || 'Circuito';
  const podium = (Array.isArray(clasificacion) ? clasificacion : []).filter(row => row.posicion != null).slice(0, 3);

  return (
    <View>
      <View style={styles.card}>
        <View style={styles.circuitHead}>
          <CountryFlag country={sesion?.pais} size={24} style={styles.flag} />
          <View style={styles.flexOne}>
            <Text style={styles.cardTitle}>{circuitName}</Text>
            <Text style={styles.meta}>{[sesion?.localidad, sesion?.pais].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
        {outline.estado === 'cargando' && (
          <View
            testID="latest-outline-loading"
            accessible
            accessibilityLabel="Cargando el trazado del circuito"
            accessibilityState={{ busy: true }}
            style={[styles.outlinePlaceholder, { width: outlineWidth, height: Math.round(outlineWidth * OUTLINE_ASPECT) }]}
          />
        )}
        {outline.estado === 'listo' && (
          <View style={styles.outlineBox}>
            <TrackOutline
              points={outline.points}
              width={outlineWidth}
              height={Math.round(outlineWidth * OUTLINE_ASPECT)}
              color={Colors.accentCyan}
              label={`Trazado de ${circuitName}`}
            />
          </View>
        )}
        {outline.estado === 'error' && (
          <View style={styles.inlineError}>
            <Text style={styles.empty}>{outline.mensaje || 'No se pudo cargar el trazado del circuito.'}</Text>
            <Pill label="Reintentar" accessibilityLabel="Reintentar trazado del circuito" onPress={() => setAttempt(n => n + 1)} />
          </View>
        )}
        <WeatherLine clima={clima} />
      </View>

      <SectionTitle>{sesion?.tipo === 'Race' ? 'PODIO' : 'TOP 3'}</SectionTitle>
      {podium.length > 0 ? (
        <View style={styles.podium}>
          {podium.map(row => <PodiumStep key={row.numero} row={row} />)}
        </View>
      ) : (
        <Text style={styles.empty}>OpenF1 aún no publica la clasificación de esta sesión.</Text>
      )}
    </View>
  );
}

// ---- Radio and race control ----------------------------------------------------------------

function RaceControlRow({ message }) {
  const chip = raceControlChip(message);
  const color = TONE_COLORS[chip.tono] ?? Colors.textSecondary;
  const when = [message.vuelta != null ? `Vuelta ${message.vuelta}` : null, message.fecha ? formatClock(message.fecha) : null]
    .filter(Boolean).join(' · ');
  return (
    <View style={styles.rcRow} accessible accessibilityLabel={`${chip.etiqueta}. ${when}. ${message.mensaje}`}>
      <View style={[styles.flagChip, { backgroundColor: withAlpha(color, 0.16), borderColor: withAlpha(color, 0.55) }]}>
        <View style={[styles.flagDot, { backgroundColor: color }]} />
        <Text style={styles.flagChipText}>{chip.etiqueta}</Text>
      </View>
      <View style={styles.flexOne}>
        <Text style={styles.rcMeta}>{when || '—'}</Text>
        <Text style={styles.rcMessage}>{message.mensaje}</Text>
      </View>
    </View>
  );
}

/** Clip time as m:ss ('0:04'); '--:--' while unknown. */
export function formatClipTime(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '--:--';
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Primary control of a radio row for each player state. */
function radioAction(estado, code, time, url, player) {
  switch (estado) {
    case 'cargando':
      return { label: 'Cargando…', a11y: `Cargando radio de ${code}`, busy: true };
    case 'reproduciendo':
      return { label: 'Pausar', icon: 'pause', a11y: `Pausar radio de ${code}`, onPress: player.pausar };
    case 'pausado':
      return { label: 'Reanudar', icon: 'play', a11y: `Reanudar radio de ${code}`, onPress: player.reanudar };
    default:
      // Idle, or failed (pressing again retries).
      return { label: 'Escuchar', icon: 'play', a11y: `Escuchar radio de ${code}, ${time}`, onPress: () => player.reproducir(url) };
  }
}

function RadioRow({ radio, driver, player }) {
  const code = radio.codigo || driver?.codigo || `#${radio.numero}`;
  const time = formatClock(radio.fecha);
  const { estado, posicionMs, duracionMs } = player.estadoDe(radio.url);
  const action = radioAction(estado, code, time, radio.url, player);
  const showProgress = estado === 'reproduciendo' || estado === 'pausado';
  const ratio = duracionMs > 0 ? Math.min(1, Math.max(0, posicionMs / duracionMs)) : 0;
  const elapsed = formatClipTime(posicionMs);
  const total = formatClipTime(duracionMs);

  return (
    <View testID="latest-radio-row" style={styles.radioRow}>
      <View style={styles.radioMain}>
        <DriverPhoto uri={driver?.headshotUrl} name={fullName(driver)} code={code} teamColor={driver?.colorHex} size={36} decorative />
        <View style={styles.flexOne}>
          <Text style={styles.code}>{code}</Text>
          <Text style={styles.subline} numberOfLines={1}>{[driver?.equipo, `${time} (hora de Chile)`].filter(Boolean).join(' · ')}</Text>
        </View>
        <Pill
          label={action.label}
          icon={action.icon}
          accessibilityLabel={action.a11y}
          accessibilityState={action.busy ? { busy: true, disabled: true } : undefined}
          disabled={action.busy}
          onPress={action.onPress}
          style={styles.radioPill}
        />
      </View>
      {showProgress && (
        <View
          testID="latest-radio-progress"
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Radio de ${code}: ${elapsed} de ${total}`}
          accessibilityValue={{ min: 0, max: Math.round((duracionMs || 0) / 1000), now: Math.round((posicionMs || 0) / 1000) }}
          style={styles.radioProgress}
        >
          <Text style={styles.radioClock}>{`${elapsed} / ${total}`}</Text>
          {/* Plain width from the playback status: no tween or animation loop. */}
          <View style={styles.progressTrack}>
            <View testID="latest-radio-progress-fill" style={[styles.progressFill, { width: `${Math.round(ratio * 1000) / 10}%` }]} />
          </View>
        </View>
      )}
      {estado === 'error' && (
        <View style={styles.radioError}>
          <Text accessibilityLiveRegion="polite" style={styles.radioErrorText}>No se pudo reproducir este audio.</Text>
          <Pill
            secondary
            label="Abrir en el navegador"
            icon="open-outline"
            accessibilityLabel={`Abrir radio de ${code} en el navegador`}
            onPress={() => openRadioRecording(radio.url)}
          />
        </View>
      )}
    </View>
  );
}

export function RadioPanel({ radios, controlCarrera, clasificacion, navigation }) {
  const reduceMotion = useReduceMotion();
  // Mounted only while the radio sub-tab is open: leaving it unloads the sound.
  const player = useRadioPlayer({ navigation, reduceMotion });
  const [visible, setVisible] = useState(RACE_CONTROL_PAGE);
  const drivers = useMemo(() => new Map((Array.isArray(clasificacion) ? clasificacion : []).map(row => [row.numero, row])), [clasificacion]);
  const list = Array.isArray(radios) ? radios : [];
  const messages = Array.isArray(controlCarrera) ? controlCarrera : [];
  const remaining = Math.max(0, messages.length - visible);

  return (
    <View>
      <SectionTitle>RADIOS DE EQUIPO</SectionTitle>
      {list.length === 0 && <Text style={styles.empty}>OpenF1 no publicó radios de equipo para esta sesión.</Text>}
      {list.map((radio, index) => (
        <RadioRow key={`${radio.url}-${index}`} radio={radio} driver={drivers.get(radio.numero)} player={player} />
      ))}

      <SectionTitle>DIRECCIÓN DE CARRERA</SectionTitle>
      {messages.length === 0 && <Text style={styles.empty}>OpenF1 no publicó mensajes de dirección de carrera para esta sesión.</Text>}
      {messages.length > 0 && (
        <View style={styles.card}>
          {messages.slice(0, visible).map((message, index) => (
            <RaceControlRow key={`${message.fecha}-${index}`} message={message} />
          ))}
        </View>
      )}
      {remaining > 0 && (
        <Pill
          label="Ver más"
          accessibilityLabel={`Ver más mensajes de dirección de carrera, quedan ${remaining}`}
          onPress={() => setVisible(count => count + RACE_CONTROL_PAGE)}
          style={styles.moreButton}
        />
      )}
    </View>
  );
}

// ---- Telemetry -----------------------------------------------------------------------------

const percentText = value => (value == null ? '—' : `${value} %`);

function Stat({ label, value }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

function SpeedTrace({ muestras, color }) {
  const speeds = useMemo(() => downsampleSpeeds(muestras, TRACE_BARS), [muestras]);
  if (speeds.length === 0) return null;
  const min = Math.min(...speeds);
  const max = Math.max(...speeds);
  const range = max - min || 1;
  return (
    <View
      testID="latest-speed-trace"
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Traza de velocidad de la vuelta: entre ${Math.round(min)} y ${Math.round(max)} km/h`}
      style={styles.trace}
    >
      {speeds.map((speed, index) => (
        <View
          key={index}
          style={[styles.traceBar, { height: 6 + Math.round(((speed - min) / range) * (TRACE_HEIGHT - 6)), backgroundColor: color }]}
        />
      ))}
    </View>
  );
}

function GearDistribution({ distribucion, color }) {
  return (
    <View>
      {(Array.isArray(distribucion) ? distribucion : []).map(gear => (
        <View key={gear.marcha} style={styles.gearRow} accessible accessibilityLabel={`Marcha ${gear.marcha}: ${gear.porcentaje} % de la vuelta`}>
          <Text style={styles.gearLabel}>{gear.marcha}ª</Text>
          <View style={styles.gearTrack}>
            <View style={[styles.gearFill, { width: `${gear.porcentaje}%`, backgroundColor: color }]} />
          </View>
          <Text style={styles.gearValue}>{gear.porcentaje} %</Text>
        </View>
      ))}
    </View>
  );
}

const TELEMETRY_ERRORS = {
  'sin-datos': code => `OpenF1 no tiene una vuelta válida con telemetría de ${code} en esta sesión.`,
  'sin-conexion': code => `No se pudo conectar con OpenF1 para cargar la telemetría de ${code}.`,
  error: code => `No se pudo cargar la telemetría de ${code}.`,
};

export function TelemetryPanel({ sesion, clasificacion }) {
  const candidates = useMemo(
    () => (Array.isArray(clasificacion) ? clasificacion : []).filter(row => row.posicion != null).slice(0, TELEMETRY_DRIVERS),
    [clasificacion],
  );
  const [selected, setSelected] = useState(candidates[0]?.numero ?? null);
  const [attempt, setAttempt] = useState(0);
  const [telemetry, setTelemetry] = useState({ estado: 'cargando' });
  const sessionKey = sesion?.sessionKey;
  const current = candidates.find(row => row.numero === selected) ?? candidates[0] ?? null;
  const driverNumber = current?.numero ?? null;

  useEffect(() => {
    if (driverNumber == null || sessionKey == null) return undefined;
    let active = true;
    setTelemetry({ estado: 'cargando' });
    getFastestLapTelemetry({ sessionKey, driverNumber }).then(result => {
      if (!active) return;
      setTelemetry(result?.disponible ? { estado: 'listo', datos: result } : { estado: 'error', motivo: result?.motivo ?? 'error' });
    });
    return () => { active = false; };
  }, [sessionKey, driverNumber, attempt]);

  if (!current) {
    return <Text style={styles.empty}>OpenF1 aún no publica la clasificación: no hay pilotos para elegir.</Text>;
  }
  const code = current.codigo || `#${current.numero}`;
  const color = current.colorHex || Colors.accentCyan;
  const datos = telemetry.datos;

  return (
    <View>
      <SectionTitle>VUELTA MÁS RÁPIDA</SectionTitle>
      <View accessibilityRole="radiogroup" style={styles.chips}>
        {candidates.map(row => {
          const active = row.numero === current.numero;
          return (
            <PressableScale
              key={row.numero}
              onPress={() => setSelected(row.numero)}
              accessibilityRole="radio"
              accessibilityState={{ checked: active, selected: active }}
              accessibilityLabel={`P${row.posicion} ${driverName(row)}`}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{row.codigo || `#${row.numero}`}</Text>
            </PressableScale>
          );
        })}
      </View>

      {telemetry.estado === 'cargando' && (
        <SkeletonCard testID="latest-telemetry-loading" label={`Cargando telemetría de ${code}`} lines={3} />
      )}
      {telemetry.estado === 'error' && (
        <View style={styles.card}>
          <Text style={styles.emptyInCard}>{(TELEMETRY_ERRORS[telemetry.motivo] ?? TELEMETRY_ERRORS.error)(code)}</Text>
          {telemetry.motivo !== 'sin-datos' && (
            <Pill label="Reintentar" accessibilityLabel={`Reintentar telemetría de ${code}`} onPress={() => setAttempt(n => n + 1)} />
          )}
        </View>
      )}
      {telemetry.estado === 'listo' && datos && (
        <View>
          <View style={styles.card}>
            <Text style={styles.eyebrow}>{code} · {datos.vuelta != null ? `VUELTA ${datos.vuelta}` : 'VUELTA MÁS RÁPIDA'}</Text>
            <Text style={styles.lapTime} accessibilityLabel={`Tiempo de vuelta ${datos.tiempo}`}>{datos.tiempo}</Text>
            <View style={styles.statGrid}>
              <Stat label="Velocidad máxima" value={`${datos.velocidadMax} km/h`} />
              <Stat label="Velocidad media" value={`${datos.velocidadMedia} km/h`} />
              <Stat label="Acelerador a fondo" value={percentText(datos.aceleradorPleno)} />
              <Stat label="Frenada" value={percentText(datos.frenada)} />
            </View>
          </View>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Traza de velocidad</Text>
            <SpeedTrace muestras={datos.muestras} color={color} />
            <View style={styles.traceAxis}>
              <Text style={styles.meta}>Inicio de vuelta</Text>
              <Text style={styles.meta}>Meta</Text>
            </View>
            <Text style={styles.meta}>{datos.muestras.length} muestras de OpenF1 (unas 3,7 por segundo), resumidas en {Math.min(TRACE_BARS, datos.muestras.length)} barras.</Text>
          </View>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Uso de marchas</Text>
            <GearDistribution distribucion={datos.distribucionMarchas} color={color} />
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flexOne: {
    flex: 1,
  },
  card: {
    marginHorizontal: 16,
    marginTop: 10,
    padding: 14,
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  cardTitle: {
    ...Type.cardTitle,
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  sectionTitle: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
    marginHorizontal: 16,
    marginTop: 18,
    marginBottom: 2,
  },
  meta: {
    ...Type.caption,
    color: Colors.textSecondary,
    lineHeight: 17,
    marginTop: 6,
  },
  empty: {
    ...Type.body,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginHorizontal: 16,
    marginTop: 12,
  },
  emptyInCard: {
    ...Type.body,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginBottom: 10,
  },
  pill: {
    minHeight: 44,
    minWidth: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  pillSecondary: {
    backgroundColor: Colors.backgroundCard,
    borderColor: Colors.hairline,
  },
  pillIcon: {
    marginRight: 6,
  },
  pillText: {
    ...font('archivo', 600),
    color: Colors.textPrimary,
    fontSize: 13,
  },
  moreButton: {
    marginHorizontal: 16,
    marginTop: 10,
  },
  // Classification table.
  table: {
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
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.hairline,
  },
  th: {
    ...font('mono', 600),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1,
  },
  posHead: {
    width: 30,
  },
  driverHead: {
    flex: 1,
    marginLeft: 47,
  },
  gapHead: {
    width: 86,
    textAlign: 'right',
  },
  lapsHead: {
    width: 34,
    textAlign: 'right',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  pos: {
    ...font('mono', 700),
    width: 30,
    color: Colors.textPrimary,
    fontSize: 14,
  },
  // Decorative 3 x 26 team-colour bar.
  teamBar: {
    width: 3,
    height: 26,
    borderRadius: 2,
    marginLeft: 8,
    marginRight: 8,
  },
  driverCol: {
    flex: 1,
    minWidth: 0,
  },
  codeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  code: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 14,
    letterSpacing: 0.3,
  },
  subline: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 2,
  },
  gap: {
    ...font('mono', 600),
    width: 86,
    textAlign: 'right',
    color: Colors.textSecondary,
    fontSize: 12,
  },
  laps: {
    ...font('mono', 600),
    width: 34,
    textAlign: 'right',
    color: Colors.textPrimary,
    fontSize: 12,
  },
  statusChip: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: withAlpha(Colors.primaryRed, 0.16),
    borderWidth: 1,
    borderColor: withAlpha(Colors.primaryRed, 0.5),
  },
  statusChipText: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 12,
  },
  // Circuit.
  circuitHead: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  flag: {
    marginRight: 10,
  },
  outlineBox: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  outlinePlaceholder: {
    alignSelf: 'center',
    borderRadius: 12,
    backgroundColor: Colors.surfaceHigh,
  },
  inlineError: {
    gap: 10,
  },
  podium: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 10,
  },
  podiumStep: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  podiumPos: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 16,
    marginTop: 8,
  },
  podiumTeam: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 2,
  },
  podiumGap: {
    ...font('mono', 600),
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 4,
  },
  // Radio and race control.
  radioRow: {
    marginHorizontal: 16,
    marginTop: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  radioMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  radioPill: {
    minWidth: 112,
  },
  radioProgress: {
    marginTop: 8,
  },
  radioClock: {
    ...Type.monoMeta,
    color: Colors.textSecondary,
  },
  progressTrack: {
    height: 3,
    marginTop: 6,
    borderRadius: 2,
    backgroundColor: Colors.surfaceHigh,
    overflow: 'hidden',
  },
  progressFill: {
    height: 3,
    borderRadius: 2,
    backgroundColor: Colors.textPrimary,
  },
  radioError: {
    marginTop: 8,
    gap: 8,
  },
  radioErrorText: {
    ...Type.caption,
    color: Colors.textSecondary,
    lineHeight: 17,
  },
  rcRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  flagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 132,
  },
  flagDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 5,
  },
  flagChipText: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 12,
    flexShrink: 1,
  },
  rcMeta: {
    ...Type.monoMeta,
    color: Colors.textMuted,
  },
  rcMessage: {
    ...font('archivo', 500),
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  // Telemetry.
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 2,
  },
  chip: {
    minHeight: 44,
    minWidth: 56,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: Colors.backgroundCard,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  chipActive: {
    backgroundColor: Colors.textPrimary,
    borderColor: Colors.textPrimary,
  },
  chipText: {
    ...font('mono', 700),
    color: Colors.textSecondary,
    fontSize: 13,
  },
  chipTextActive: {
    color: Colors.background,
  },
  eyebrow: {
    ...Type.eyebrow,
    color: Colors.textMuted,
  },
  lapTime: {
    ...Type.monoBig,
    color: Colors.textPrimary,
    marginTop: 6,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 12,
  },
  stat: {
    width: '47%',
    flexGrow: 1,
    backgroundColor: Colors.backgroundDark,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  statLabel: {
    ...Type.caption,
    color: Colors.textMuted,
  },
  statValue: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 18,
    lineHeight: 22,
    marginTop: 6,
  },
  trace: {
    height: TRACE_HEIGHT,
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginTop: 10,
  },
  traceBar: {
    flex: 1,
    marginHorizontal: 0.5,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  traceAxis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  gearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  gearLabel: {
    ...font('mono', 700),
    width: 30,
    color: Colors.textPrimary,
    fontSize: 13,
  },
  gearTrack: {
    flex: 1,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.surfaceHigh,
    overflow: 'hidden',
  },
  gearFill: {
    height: 10,
    borderRadius: 5,
  },
  gearValue: {
    ...font('mono', 600),
    width: 48,
    textAlign: 'right',
    color: Colors.textSecondary,
    fontSize: 12,
  },
});
