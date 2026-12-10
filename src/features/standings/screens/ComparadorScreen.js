import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Colors, withAlpha } from '../../../core/theme/colors';
import { font, Type } from '../../../core/theme/typography';
import F1DataService from '../../../core/services/F1DataService';
import LoadingScreen from '../../../core/components/LoadingScreen';
import DriverPhoto from '../../../core/components/DriverPhoto';
import useDriverHeadshots from '../../../core/hooks/useDriverHeadshots';
import { findHeadshot } from '../../../core/services/DriverHeadshotService';
import { Ionicons } from '@expo/vector-icons';

function friendlyError(msg) {
  const text = String(msg || '').trim();
  if (/network request failed|failed to fetch|timeout|aborted|unexpected token/i.test(text)) {
    return 'No se pudo conectar con el servidor.';
  }
  return text || 'Error al consultar datos.';
}

export default function ComparadorScreen({ navigation, route }) {
  const season = route?.params?.season;
  const [table, setTable] = useState(null);
  const [selectedSeason, setSelectedSeason] = useState(season);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [indexA, setIndexA] = useState(0);
  const [indexB, setIndexB] = useState(1);
  const [selectionSide, setSelectionSide] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    F1DataService.getChampionshipStandings(season).then(result => {
      if (active) {
        setTable(result.drivers);
        setSelectedSeason(result.season);
        setError(null);
        setIndexA(0);
        setIndexB(1);
        setSelectionSide(null);
      }
    }).catch(failure => {
      if (active) { setTable(null); setError(failure.message); }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [season, attempt]);

  const drivers = table?.data ?? [];
  // Photos are requested only after the standings arrived, so they never delay the comparison.
  const headshots = useDriverHeadshots(drivers.length > 0);
  const driverA = drivers[indexA];
  const driverB = drivers[indexB];
  const sameDriver = (first, second) => (first.driverId ?? first.idPiloto) === (second.driverId ?? second.idPiloto);
  const swapDrivers = () => {
    setIndexA(indexB);
    setIndexB(indexA);
    setSelectionSide(null);
  };
  const selectDriver = index => {
    const candidate = drivers[index];
    const other = selectionSide === 'left' ? driverB : driverA;
    if (!candidate || sameDriver(candidate, other)) return;
    if (selectionSide === 'left') setIndexA(index);
    else setIndexB(index);
    setSelectionSide(null);
  };
  const display = value => value ?? 'No disponible';
  const renderComparisonBar = (label, valA, valB, numeric = true) => {
    const sum = valA + valB;
    const comparable = numeric && Number.isFinite(valA) && Number.isFinite(valB)
      && valA >= 0 && valB >= 0 && Number.isFinite(sum) && sum > 0;
    const aWins = comparable && valA > valB;
    const bWins = comparable && valB > valA;
    return (
      <View style={styles.metricRow} key={label}>
        <View style={styles.metricLabels}>
          <Text style={styles.metricTitle}>{label.toUpperCase()}</Text>
          <Text style={[styles.valText, styles.valLeft, aWins && styles.valWinning, valA == null && styles.valUnavailable]}>{display(valA)}</Text>
          <Text style={[styles.valText, styles.valRight, bWins && styles.valWinning, valB == null && styles.valUnavailable]}>{display(valB)}</Text>
        </View>
        {comparable && (
          <View style={styles.barTrack}>
            <View style={[styles.barLeft, { flex: valA / sum }]} />
            <View style={styles.barDivider} />
            <View style={[styles.barRight, { flex: valB / sum }]} />
          </View>
        )}
      </View>
    );
  };

  const driverHeading = (driver, side) => (
    <View style={[styles.driverCol, side === 'left' ? styles.driverColLeft : styles.driverColRight]}>
      <DriverPhoto
        uri={findHeadshot(headshots, {
          code: driver.codigo, number: driver.numero, lastName: driver.apellido, firstName: driver.nombre,
        })}
        name={[driver.nombre, driver.apellido].filter(Boolean).join(' ')}
        code={driver.codigo}
        teamColor={side === 'left' ? Colors.accentCyan : Colors.accentOrange}
        size={64}
        decorative
        style={styles.headingPhoto}
      />
      <View style={styles.numberPill}>
        <View style={[styles.teamBar, { backgroundColor: side === 'left' ? Colors.accentCyan : Colors.accentOrange }]} />
        <Text style={styles.pillNumber}>{display(driver.numero)}</Text>
      </View>
      <Text style={styles.driverNameBig}>{(driver.apellido || driver.nombre || driver.codigo).toUpperCase()}</Text>
      <Text style={[styles.teamLine, { color: side === 'left' ? Colors.accentCyan : Colors.accentOrange }]}>{driver.nombreEscuderia || 'No disponible'}</Text>
      <TouchableOpacity accessibilityRole="button"
        accessibilityLabel={`Seleccionar piloto ${side === 'left' ? 'izquierdo' : 'derecho'}`}
        style={styles.selectButton} onPress={() => setSelectionSide(side)}>
        <Text style={styles.selectButtonText}>ELEGIR PILOTO</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.navBar}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Volver" style={styles.backButton} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text accessibilityRole="header" style={styles.navTitle}>Comparador Estadístico</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Intercambiar pilotos" disabled={loading || !driverA || !driverB} style={styles.swapBtn} onPress={swapDrivers}>
          <Ionicons name="swap-horizontal" size={18} color={Colors.textPrimary} />
        </TouchableOpacity>
      </View>
      {loading ? <LoadingScreen message="Cargando comparación..." /> : (
        <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
          <Text style={styles.cardHeader}>TEMPORADA {selectedSeason ?? season ?? 'ACTUAL'} • CARA A CARA</Text>
          {table?.origin && <Text style={styles.sourceLine}>Fuente: Jolpica · {table.origin === 'api' ? 'API' : table.origin === 'cache' ? 'caché local' : 'última copia guardada'} · ronda {table.round ?? 'no disponible'}</Text>}
          {table?.warning && <Text style={styles.notice}>{table.warning}</Text>}
          {(error || table?.error) && <Text accessibilityRole="alert" style={styles.notice}>No se pudo actualizar la comparación: {friendlyError(error || table.error)}</Text>}
          {driverA && driverB ? <>
            <View style={styles.versusContainer}>
              {driverHeading(driverA, 'left')}
              <View style={styles.vsBadge}><Text style={styles.vsText}>VS</Text></View>
              {driverHeading(driverB, 'right')}
            </View>
            {selectionSide && <View style={styles.statsCard}>
              <Text style={styles.selectionTitle}>ELEGIR PILOTO {selectionSide === 'left' ? 'IZQUIERDO' : 'DERECHO'}</Text>
              <Text style={styles.selectionHint}>El piloto del otro lado no se puede seleccionar.</Text>
              {drivers.map((driver, index) => {
                const isOther = sameDriver(driver, selectionSide === 'left' ? driverB : driverA);
                const isSelected = sameDriver(driver, selectionSide === 'left' ? driverA : driverB);
                const name = [driver.nombre, driver.apellido].filter(Boolean).join(' ') || driver.codigo;
                return <TouchableOpacity key={driver.driverId ?? driver.idPiloto}
                  accessibilityRole="button" accessibilityLabel={`Elegir a ${name}`}
                  accessibilityState={{ disabled: isOther, selected: isSelected }} disabled={isOther}
                  style={[styles.driverOption, isSelected && styles.driverOptionSelected, isOther && styles.driverOptionDisabled]}
                  onPress={() => selectDriver(index)}>
                  <Text style={styles.optionName}>{name}</Text>
                  {isOther && <Text style={styles.optionNote}>Seleccionado en el otro lado</Text>}
                </TouchableOpacity>;
              })}
              <TouchableOpacity accessibilityRole="button" onPress={() => setSelectionSide(null)} style={styles.selectButton}>
                <Text style={styles.selectButtonText}>Cancelar selección</Text>
              </TouchableOpacity>
            </View>}
            <View style={styles.statsCard}>
              {renderComparisonBar('Puntos Totales', driverA.puntos, driverB.puntos)}
              {renderComparisonBar('Victorias', driverA.victorias, driverB.victorias)}
              {renderComparisonBar('Pole Positions', driverA.poles, driverB.poles)}
              {renderComparisonBar('Podios', driverA.podios, driverB.podios)}
              {renderComparisonBar('Posición publicada', driverA.positionText || driverA.posicionCampeonato, driverB.positionText || driverB.posicionCampeonato, false)}
            </View>
            <View style={styles.chartCard}>
              <Text style={styles.chartTitle}>DELTA DE RITMO EN CARRERA</Text>
              <Text style={styles.unavailableChip}>No disponible</Text>
              <Text style={styles.chartNote}>Jolpica no proporciona ritmo de carrera, poles ni podios en esta consulta.</Text>
            </View>
            <TouchableOpacity accessibilityRole="button" style={styles.changeBtn} onPress={swapDrivers}>
              <Text style={styles.changeBtnText}>INTERCAMBIAR PILOTOS</Text>
            </TouchableOpacity>
          </> : <Text style={styles.notice}>Se necesitan al menos dos pilotos con clasificación disponible para comparar.</Text>}
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Reintentar" style={styles.secondaryBtn} onPress={() => setAttempt(value => value + 1)}>
            <Text style={styles.secondaryBtnText}>Reintentar / Actualizar</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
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
  navTitle: {
    ...font('archivo', 800),
    flex: 1,
    textAlign: 'center',
    marginHorizontal: 6,
    color: Colors.textPrimary,
    fontSize: 16,
    letterSpacing: -0.2,
  },
  swapBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 33,
  },
  // Head-to-head header (screen 09): two halves tinted with each side's color.
  versusContainer: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 12,
    backgroundColor: Colors.backgroundCard,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.hairline,
    overflow: 'hidden',
  },
  driverCol: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 18,
    paddingBottom: 16,
    paddingHorizontal: 12,
  },
  // The inner padding keeps names clear of the centered VS badge.
  driverColLeft: {
    paddingRight: 24,
    backgroundColor: withAlpha(Colors.accentCyan, 0.1),
  },
  driverColRight: {
    paddingLeft: 24,
    backgroundColor: withAlpha(Colors.accentOrange, 0.1),
  },
  selectButton: {
    minHeight: 44,
    marginTop: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  selectButtonText: {
    ...Type.pill,
    color: Colors.textPrimary,
    letterSpacing: 0.8,
    textAlign: 'center',
  },
  driverOption: {
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    minHeight: 44,
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
    borderRadius: 10,
  },
  driverOptionSelected: {
    backgroundColor: Colors.surfaceHigh,
  },
  driverOptionDisabled: {
    opacity: 0.35,
  },
  optionName: {
    ...Type.rowTitle,
    color: Colors.textPrimary,
    fontSize: 14,
  },
  optionNote: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 2,
  },
  headingPhoto: {
    marginBottom: 8,
  },
  // Side number with its 3x26 team bar.
  numberPill: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  teamBar: {
    width: 3,
    height: 26,
    borderRadius: 2,
    marginRight: 8,
  },
  pillNumber: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 28,
    lineHeight: 32,
  },
  driverNameBig: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 18,
    letterSpacing: -0.2,
    textAlign: 'center',
  },
  teamLine: {
    ...font('archivo', 500),
    fontSize: 12,
    marginTop: 3,
    textAlign: 'center',
  },
  notice: {
    ...Type.body,
    color: Colors.textSecondary,
    lineHeight: 20,
    textAlign: 'center',
    paddingHorizontal: 16,
    marginTop: 8,
  },
  vsBadge: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 38,
    height: 38,
    marginTop: -19,
    marginLeft: -19,
    borderRadius: 19,
    backgroundColor: Colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderLeftColor: Colors.accentCyan,
    borderRightColor: Colors.accentOrange,
    borderTopColor: Colors.hairline,
    borderBottomColor: Colors.hairline,
    zIndex: 2,
  },
  vsText: {
    ...font('mono', 700),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1,
  },
  statsCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    padding: 16,
    marginHorizontal: 16,
    marginTop: 12,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  cardHeader: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
    textAlign: 'center',
    paddingHorizontal: 16,
    marginTop: 18,
    marginBottom: 4,
  },
  sourceLine: {
    ...Type.monoMeta,
    color: Colors.textMuted,
    textAlign: 'center',
    paddingHorizontal: 16,
  },
  selectionTitle: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
    marginBottom: 4,
  },
  selectionHint: {
    ...Type.caption,
    color: Colors.textMuted,
    marginBottom: 8,
  },
  metricRow: {
    marginBottom: 14,
  },
  metricLabels: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 7,
  },
  // Mono values, mirrored left/right; the larger value is highlighted.
  valText: {
    ...font('mono', 700),
    maxWidth: '48%',
    flexShrink: 1,
    fontSize: 15,
    lineHeight: 20,
  },
  valWinning: {
    color: Colors.textPrimary,
    fontSize: 17,
  },
  valLeft: {
    color: Colors.textSecondary,
    textAlign: 'left',
  },
  valRight: {
    color: Colors.textSecondary,
    textAlign: 'right',
  },
  // Quiet chip for "No disponible".
  valUnavailable: {
    ...font('archivo', 600),
    fontSize: 12,
    lineHeight: 16,
    color: Colors.textMuted,
    backgroundColor: Colors.surfaceHigh,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  metricTitle: {
    ...font('archivo', 600),
    width: '100%',
    textAlign: 'center',
    marginBottom: 4,
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1.4,
  },
  // Mirrored bars: each side grows from the center gap in its own color.
  barTrack: {
    height: 6,
    flexDirection: 'row',
  },
  barDivider: {
    width: 3,
    height: '100%',
  },
  barLeft: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: Colors.accentCyan,
  },
  barRight: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: Colors.accentOrange,
  },
  chartCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    padding: 16,
    marginHorizontal: 16,
    marginTop: 12,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  chartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  chartTitle: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
    marginBottom: 10,
  },
  chartSub: {
    ...font('mono', 700),
    color: Colors.accentGreen,
    fontSize: 13,
  },
  unavailableChip: {
    ...font('archivo', 600),
    alignSelf: 'flex-start',
    fontSize: 12,
    lineHeight: 16,
    color: Colors.textMuted,
    backgroundColor: Colors.surfaceHigh,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
    marginBottom: 8,
  },
  chartNote: {
    ...Type.caption,
    color: Colors.textMuted,
    lineHeight: 17,
  },
  mockWaveContainer: {
    height: 60,
    justifyContent: 'center',
    position: 'relative',
    marginVertical: 8,
  },
  waveLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 20,
    borderBottomWidth: 3,
    borderRadius: 10,
  },
  waveLine2: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 35,
    borderBottomWidth: 3,
    borderRadius: 10,
    opacity: 0.7,
  },
  chartLegend: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    marginTop: 8,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  legendText: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 12,
  },
  // Primary CTA: white with dark ink.
  changeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    backgroundColor: Colors.textPrimary,
    marginHorizontal: 16,
    marginTop: 16,
    paddingHorizontal: 18,
    borderRadius: 999,
  },
  changeBtnText: {
    ...font('archivo', 700),
    color: Colors.background,
    fontSize: 13,
    letterSpacing: 0.8,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  secondaryBtnText: {
    ...font('archivo', 600),
    color: Colors.textPrimary,
    fontSize: 13,
  },
});
