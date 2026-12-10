import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Modal, ActivityIndicator } from 'react-native';
import { Colors, withAlpha } from '../../../core/theme/colors';
import { Type, font } from '../../../core/theme/typography';
import { Ionicons } from '@expo/vector-icons';
import { filterHistoricalRaces, getSeasons, getSeasonHistory } from '../../../core/services/JolpicaService';
import LocalStorageManager from '../../../core/storage/LocalStorageManager';

export default function HistorialWebScreen({ navigation }) {
  const [seasons, setSeasons] = useState([]);
  const [selectedSeason, setSelectedSeason] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [races, setRaces] = useState([]);
  const [selectorVisible, setSelectorVisible] = useState(false);
  const [loadingSeasons, setLoadingSeasons] = useState(true);
  const [loadingRaces, setLoadingRaces] = useState(false);
  const [seasonsError, setSeasonsError] = useState(null);
  const [racesError, setRacesError] = useState(null);
  const [seasonsWarning, setSeasonsWarning] = useState(null);
  const [racesWarning, setRacesWarning] = useState(null);
  const [seasonsAttempt, setSeasonsAttempt] = useState(0);
  const [racesAttempt, setRacesAttempt] = useState(0);
  const [preferenceWarning, setPreferenceWarning] = useState(null);
  const [avoidSpoilers, setAvoidSpoilers] = useState(false);
  const [spoilersRevealed, setSpoilersRevealed] = useState(false);
  const savedSeasonRead = useRef(null);
  const mounted = useRef(false);
  const saveRequest = useRef(0);

  useEffect(() => {
    mounted.current = true;
    const syncSettings = () => {
      LocalStorageManager.obtenerAjustes?.()
        .then(s => { if (mounted.current) setAvoidSpoilers(Boolean(s?.evitarSpoilers)); })
        .catch(() => {});
    };
    syncSettings();
    const unsub = LocalStorageManager.suscribirFavoritos?.(syncSettings);
    const unsubFocus = navigation?.addListener?.('focus', syncSettings);
    return () => {
      mounted.current = false;
      saveRequest.current += 1;
      unsub?.();
      unsubFocus?.();
    };
  }, [navigation]);

  useEffect(() => {
    let active = true;
    setLoadingSeasons(true);
    setSeasonsError(null);
    // Una lectura por montaje; reintentar Jolpica no vuelve a leer preferencias.
    if (!savedSeasonRead.current) {
      savedSeasonRead.current = LocalStorageManager.obtenerTemporadaSeleccionada('historico')
        .then(year => ({ year, warning: null }), () => ({
          year: null,
          warning: 'No se pudo leer la temporada guardada. Se muestra la más reciente publicada.',
        }));
    }
    // Esperar ambas evita consultar primero el año predeterminado y después el guardado.
    Promise.all([getSeasons(), savedSeasonRead.current])
      .then(([{ data, warning }, saved]) => {
        if (!active) return;
        setSeasons(data);
        setSeasonsWarning(warning);
        if (saveRequest.current === 0) setPreferenceWarning(saved.warning);
        // Una selección manual todavía disponible prevalece al reintentar la lista.
        setSelectedSeason(previous => data.includes(previous) ? previous
          : data.includes(saved.year) ? saved.year : data[0] || null);
      })
      .catch(() => {
        if (active) setSeasonsError('No se pudieron cargar las temporadas de Jolpica.');
      })
      .finally(() => {
        if (active) setLoadingSeasons(false);
      });
    return () => { active = false; };
  }, [seasonsAttempt]);

  useEffect(() => {
    if (!selectedSeason) return;
    let active = true;
    setLoadingRaces(true);
    setRaces([]);
    setRacesError(null);
    setRacesWarning(null);
    getSeasonHistory(selectedSeason)
      .then(({ data, warning }) => {
        if (!active) return;
        setRaces(data);
        setRacesWarning(warning);
      })
      .catch(() => {
        if (active) setRacesError(`No se pudieron cargar las carreras de ${selectedSeason}.`);
      })
      .finally(() => {
        if (active) setLoadingRaces(false);
      });
    // Una respuesta anterior no debe reemplazar la temporada seleccionada después.
    return () => { active = false; };
  }, [selectedSeason, racesAttempt]);

  const selectSeason = year => {
    if (!seasons.includes(year)) return;
    setSelectorVisible(false);
    setPreferenceWarning(null);
    const currentSave = ++saveRequest.current;
    // También guarda una elección explícita del año ya visible, sin recargar carreras.
    LocalStorageManager.guardarTemporadaSeleccionada('historico', year).catch(() => {
      if (mounted.current && saveRequest.current === currentSave) {
        setPreferenceWarning('No se pudo guardar la temporada. La selección se conserva solo durante esta sesión.');
      }
    });
    if (year === selectedSeason) return;
    setRaces([]);
    setRacesError(null);
    setRacesWarning(null);
    setLoadingRaces(true);
    setSelectedSeason(year);
  };

  const filteredRaces = filterHistoricalRaces(races, searchQuery);

  return (
    <View style={styles.container}>
      <View style={styles.navBar}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Volver" style={styles.backButton} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text accessibilityRole="header" style={styles.navTitle}>Historial Multiplataforma (Web & Móvil)</Text>
        <View style={styles.navSpacer} />
      </View>

      {/* Selector de Temporada y Buscador en el Cliente (SD-08) */}
      <View style={styles.controlBar}>
        <View style={styles.seasonRow}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Seleccionar temporada"
            accessibilityState={{ expanded: selectorVisible, disabled: loadingSeasons || seasons.length === 0 }}
            style={[styles.yearPill, styles.yearPillActive, styles.seasonSelector]}
            disabled={loadingSeasons || seasons.length === 0}
            onPress={() => setSelectorVisible(true)}
          >
            <Text style={[styles.yearText, styles.yearTextActive]}>
              {selectedSeason ? `Temporada ${selectedSeason}` : 'Seleccionar temporada'}
            </Text>
            <Ionicons name="chevron-down" size={16} color={Colors.textMuted} />
          </TouchableOpacity>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color={Colors.textMuted} style={{ marginRight: 8 }} />
          <TextInput
            accessibilityLabel="Buscar en el historial"
            style={styles.searchInput}
            placeholder="Buscar por piloto, Gran Premio o circuito..."
            placeholderTextColor={Colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery ? (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Limpiar búsqueda" onPress={() => setSearchQuery('')} style={styles.clearButton}>
              <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <Modal
        visible={selectorVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectorVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.seasonModal} accessibilityViewIsModal>
            <View style={styles.modalHeaderRow}>
              <View style={styles.modalTitleBlock}>
                <Ionicons name="time" size={16} color={Colors.textMuted} style={{ marginRight: 8 }} />
                <Text accessibilityRole="header" style={styles.modalTitle}>Selecciona una temporada</Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Cerrar selector"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                onPress={() => setSelectorVisible(false)}
                style={styles.modalCloseCircle}
              >
                <Ionicons name="close" size={18} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView accessibilityLabel="Temporadas disponibles" showsVerticalScrollIndicator={false}>
              {seasons.map(year => (
                <TouchableOpacity
                  key={year}
                  accessibilityRole="button"
                  accessibilityLabel={`Temporada ${year}`}
                  accessibilityState={{ selected: year === selectedSeason }}
                  style={[styles.seasonOption, year === selectedSeason && styles.yearPillActive]}
                  onPress={() => selectSeason(year)}
                >
                  <Text style={[styles.yearText, year === selectedSeason && styles.yearTextActive]}>
                    Temporada {year}
                  </Text>
                  {year === selectedSeason && (
                    <Ionicons name="checkmark-circle" size={16} color={Colors.textPrimary} />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity accessibilityRole="button" style={[styles.yearPill, styles.modalCloseBtn]} onPress={() => setSelectorVisible(false)}>
              <Text style={styles.yearText}>Cerrar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {(loadingSeasons || loadingRaces) && (
          <View style={styles.emptyState}>
            <ActivityIndicator accessibilityLabel="Cargando historial" color={Colors.primaryRed} />
            <Text style={styles.emptyText}>
              {loadingSeasons ? 'Cargando temporadas...' : `Cargando carreras de ${selectedSeason}...`}
            </Text>
          </View>
        )}
        {preferenceWarning && (
          <View style={styles.emptyState}>
            <Text accessibilityRole="alert" style={styles.emptyText}>{preferenceWarning}</Text>
          </View>
        )}
        {(seasonsError || racesError) && (
          <View style={styles.emptyState}>
            <Text accessibilityRole="alert" style={styles.emptyText}>{seasonsError || racesError}</Text>
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.yearPill}
              onPress={() => seasonsError ? setSeasonsAttempt(value => value + 1) : setRacesAttempt(value => value + 1)}
            >
              <Text style={styles.yearText}>Reintentar</Text>
            </TouchableOpacity>
          </View>
        )}
        {(seasonsWarning || racesWarning) && (
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>{[seasonsWarning, racesWarning].filter(Boolean).join(' ')}</Text>
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.yearPill}
              onPress={() => {
                if (seasonsWarning) setSeasonsAttempt(value => value + 1);
                if (racesWarning) setRacesAttempt(value => value + 1);
              }}
            >
              <Text style={styles.yearText}>Reintentar actualización</Text>
            </TouchableOpacity>
          </View>
        )}
        <Text style={styles.dataNotice}>Clasif. P1: primera posición de clasificación informada por Jolpica. — indica datos no disponibles.</Text>
        {avoidSpoilers && !spoilersRevealed && filteredRaces.length > 0 && (
          <View style={styles.spoilerBar}>
            <Text style={styles.spoilerBarText}>Anti-Spoilers activo: ganadores ocultos.</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.spoilerRevealBtn} onPress={() => setSpoilersRevealed(true)}>
              <Text style={styles.spoilerRevealText}>Mostrar resultados</Text>
            </TouchableOpacity>
          </View>
        )}
        <View style={styles.tableHeader}>
          <Text style={[styles.th, { width: 32 }]}>RND</Text>
          <Text style={[styles.th, { flex: 1.2 }]}>GRAN PREMIO</Text>
          <Text style={[styles.th, { flex: 1.5 }]}>GANADOR</Text>
          <Text style={[styles.th, { flex: 1.2, textAlign: 'right' }]}>CLASIF. P1</Text>
        </View>

        {!loadingSeasons && !loadingRaces && !seasonsError && !racesError && (filteredRaces.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>
              {seasons.length === 0
                ? 'No hay temporadas disponibles.'
                : races.length === 0
                  ? 'No hay carreras disponibles para esta temporada.'
                  : 'No se encontraron carreras con ese filtro.'}
            </Text>
          </View>
        ) : (
          filteredRaces.map((race) => {
            const hideSpoilers = avoidSpoilers && !spoilersRevealed;
            return (
              <View key={race.round} style={styles.row}>
                <Text style={styles.rndCol}>{race.round}</Text>
                <View style={styles.gpCol}>
                  <Text style={styles.gpName}>{race.gp}</Text>
                  <Text style={styles.circuitName}>{race.circuit}</Text>
                </View>
                <View style={styles.winnerCol}>
                  {!hideSpoilers && race.winner && <Ionicons name="trophy" size={12} color={Colors.accentYellow} style={{ marginRight: 4 }} />}
                  <Text style={styles.winnerName}>{hideSpoilers ? 'Oculto' : (race.winner || '—')}</Text>
                </View>
                <Text style={styles.poleCol}>{hideSpoilers ? 'Oculto' : (race.qualifyingFirst || '—')}</Text>
              </View>
            );
          })
        ))}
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
    paddingHorizontal: 10,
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
  // Long title: wraps centered between the back button and the spacer.
  navTitle: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 16,
    letterSpacing: -0.2,
    textAlign: 'center',
    flexShrink: 1,
    marginHorizontal: 6,
  },
  navSpacer: {
    width: 44,
  },
  controlBar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: Colors.background,
    borderBottomWidth: 1,
    borderBottomColor: Colors.hairline,
  },
  seasonRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  // Secondary pill: season chip, retry and close actions.
  yearPill: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  // Selected season (chip and modal option): raised surface, no accent fill.
  yearPillActive: {
    backgroundColor: Colors.surfaceHigh,
    borderColor: Colors.pillBorder,
  },
  yearText: {
    ...font('archivo', 600),
    color: Colors.textPrimary,
    fontSize: 13,
  },
  yearTextActive: {
    color: Colors.textPrimary,
  },
  seasonSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: withAlpha(Colors.background, 0.85),
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  seasonModal: {
    width: '100%',
    maxWidth: 380,
    height: '72%',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
    position: 'relative',
    overflow: 'hidden',
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitleBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  modalTitle: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 18,
    letterSpacing: -0.4,
    flexShrink: 1,
  },
  modalCloseCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seasonOption: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: Colors.background,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  modalCloseBtn: {
    marginTop: 12,
  },
  dataNotice: {
    ...Type.caption,
    color: Colors.textMuted,
    lineHeight: 17,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 4,
  },
  spoilerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: withAlpha(Colors.accentCyan, 0.12),
    borderWidth: 1,
    borderColor: withAlpha(Colors.accentCyan, 0.35),
    borderRadius: 13,
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  spoilerBarText: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 12,
    flex: 1,
    marginRight: 8,
  },
  spoilerRevealBtn: {
    backgroundColor: Colors.accentCyan,
    paddingHorizontal: 12,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 999,
  },
  spoilerRevealText: {
    ...Type.pill,
    color: Colors.liveInk,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 13,
    paddingHorizontal: 13,
    minHeight: 44,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  searchInput: {
    ...font('archivo', 500),
    flex: 1,
    color: Colors.textPrimary,
    fontSize: 14,
    paddingVertical: 10,
  },
  // 44pt target around the 16pt icon, pulled back to the box edge.
  clearButton: {
    padding: 14,
    marginRight: -13,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 33,
  },
  // Results table (screen 08 language): mono header, hairline-separated rows.
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
  },
  th: {
    ...font('mono', 600),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  rndCol: {
    ...font('mono', 700),
    width: 32,
    color: Colors.textPrimary,
    fontSize: 15,
  },
  gpCol: {
    flex: 1.2,
    paddingRight: 8,
  },
  gpName: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 14,
  },
  circuitName: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 2,
  },
  winnerCol: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 8,
  },
  winnerName: {
    ...font('archivo', 600),
    color: Colors.accentYellow,
    fontSize: 13,
    flexShrink: 1,
  },
  poleCol: {
    ...font('archivo', 500),
    flex: 1.2,
    textAlign: 'right',
    color: Colors.textSecondary,
    fontSize: 12,
  },
  emptyState: {
    padding: 30,
    alignItems: 'center',
    gap: 12,
  },
  emptyText: {
    ...Type.body,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
});
