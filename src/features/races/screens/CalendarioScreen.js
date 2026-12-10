import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, TextInput } from 'react-native';
import { Colors } from '../../../core/theme/colors';
import { Type, font } from '../../../core/theme/typography';
import Header from '../../../core/components/Header';
import RaceCard from '../components/RaceCard';
import OfflineBanner from '../../../core/components/OfflineBanner';
import LoadingScreen from '../../../core/components/LoadingScreen';
import SeasonSelector from '../../../core/components/SeasonSelector';
import useSeasonSelection from '../../../core/hooks/useSeasonSelection';
import LocalStorageManager from '../../../core/storage/LocalStorageManager';
import F1DataService from '../../../core/services/F1DataService';
import { getChileDateTimeParts, isValidCalendarDate } from '../../../core/utils/timezone';
import { Ionicons } from '@expo/vector-icons';

export default function CalendarioScreen({ navigation }) {
  const [filterTab, setFilterTab] = useState('todo'); // 'todo' | 'proximas' | 'anteriores'
  const [searchQuery, setSearchQuery] = useState('');
  const {
    selectedSeason, ready, preferenceWarning, seasons, selectorVisible,
    loadingSeasons, seasonsError, seasonsWarning, loadSeasons,
    openSeasonSelector, closeSeasonSelector, chooseSeason,
  } = useSeasonSelection('calendario');
  const [calendar, setCalendar] = useState([]);
  const [watchedRaces, setWatchedRaces] = useState([]);
  const [userName, setUserName] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [warning, setWarning] = useState(null);
  const [metadata, setMetadata] = useState(null);
  const [errorDetail, setErrorDetail] = useState(null);
  const mounted = useRef(false);
  const request = useRef(0);

  const loadPreferences = useCallback(async () => {
    try {
      const [watched, profile] = await Promise.all([
        LocalStorageManager.obtenerCarrerasVistas?.().catch(() => []),
        LocalStorageManager.obtenerPerfil?.().catch(() => null),
      ]);
      if (mounted.current) {
        if (Array.isArray(watched)) setWatchedRaces(watched);
        if (profile?.nombre) setUserName(profile.nombre);
      }
    } catch {}
  }, []);

  const loadCalendar = useCallback(async (options = {}) => {
    if (!ready) return;
    const currentRequest = ++request.current;
    setLoading(true);
    setError(null);
    setWarning(null);
    setMetadata(null);
    setErrorDetail(null);
    setCalendar([]);
    try {
      await loadPreferences();
      // El año se elige en pantalla; el servicio mantiene transformación y caché.
      const result = options.forceRefresh
        ? await F1DataService.getCalendarSnapshot(selectedSeason, { forceRefresh: true })
        : await F1DataService.getCalendarSnapshot(selectedSeason);
      const data = result.data;
      if (!Array.isArray(data)) throw new Error('Calendario no válido.');
      if (!mounted.current || currentRequest !== request.current) return;
      setCalendar(data);
      setMetadata(result);
      setWarning(result.warning);
    } catch (e) {
      if (!mounted.current || currentRequest !== request.current) return;
      setError('No se pudo cargar el calendario.');
      if (e.code === 'CALENDAR_UNAVAILABLE') setErrorDetail('No se pudo consultar Jolpica y no hay una copia local válida de esta temporada.');
    } finally {
      if (mounted.current && currentRequest === request.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [selectedSeason, ready, loadPreferences]);

  useEffect(() => {
    mounted.current = true;
    loadCalendar();
    const unsubscribe = LocalStorageManager.suscribirFavoritos?.(loadPreferences);
    const unsubscribeFocus = navigation.addListener?.('focus', loadPreferences);
    return () => {
      mounted.current = false;
      request.current += 1;
      unsubscribe?.();
      unsubscribeFocus?.();
    };
  }, [loadCalendar, loadPreferences, navigation]);

  const selectSeason = year => {
    chooseSeason(year);
    if (year === selectedSeason) return;
    // Invalida de inmediato la consulta anterior, incluso antes del próximo efecto.
    request.current += 1;
    setCalendar([]);
    setLoading(true);
    setRefreshing(false);
    setError(null);
    setWarning(null);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadCalendar({ forceRefresh: true });
  };

  const now = Date.now();
  const todayUTC = new Date(now).toISOString().slice(0, 10);
  const season = selectedSeason;
  const stored = metadata?.storedAt ? getChileDateTimeParts(metadata.storedAt) : null;

  const filteredRaces = calendar.filter((race) => {
    // 1. Filtro por pestañas de tiempo (programadas)
    if (filterTab !== 'todo') {
      const instant = race.fechaCarreraUTC ? new Date(race.fechaCarreraUTC).getTime() : NaN;
      if (Number.isFinite(instant)) {
        if (filterTab === 'proximas' && instant <= now) return false;
        if (filterTab === 'anteriores' && instant > now) return false;
      } else if (!isValidCalendarDate(race.date)) {
        return false;
      } else {
        if (filterTab === 'proximas' && race.date <= todayUTC) return false;
        if (filterTab === 'anteriores' && race.date >= todayUTC) return false;
      }
    }

    // 2. Filtro en tiempo real por búsqueda de texto
    const query = searchQuery.trim().toLowerCase();
    if (query) {
      const name = String(race.name || race.nombreOficial || race.nombreCorto || race.nombreCarrera || '').toLowerCase();
      const circuitName = String(race.circuit || race.circuito?.nombreCircuito || (typeof race.circuito === 'string' ? race.circuito : '')).toLowerCase();
      const country = String(race.country || race.pais || race.circuito?.pais || '').toLowerCase();
      const roundStr = String(race.round || '').toLowerCase();
      const matches = name.includes(query)
        || circuitName.includes(query)
        || country.includes(query)
        || roundStr === query
        || `round ${roundStr}`.includes(query)
        || `ronda ${roundStr}`.includes(query);
      if (!matches) return false;
    }

    return true;
  });

  return (
    <View style={styles.container}>
      <Header
        subtitle={season ? `TEMPORADA ${season} • HORA DE SANTIAGO` : 'CALENDARIO • HORA DE SANTIAGO'}
        title="Calendario"
        userName={userName}
        onProfilePress={() => navigation.navigate('Perfil')}
      />

      <OfflineBanner visible={Boolean(warning)} message={warning || ''} />
      <SeasonSelector selectedSeason={selectedSeason} seasons={seasons ?? []}
        visible={selectorVisible} loading={loadingSeasons} error={seasonsError} warning={seasonsWarning}
        onOpen={openSeasonSelector} onClose={closeSeasonSelector}
        onSelect={selectSeason} onRetry={loadSeasons} />
      {preferenceWarning && <Text accessibilityRole="alert" style={styles.filterNotice}>{preferenceWarning}</Text>}

      <View style={styles.metaBlock}>
        {metadata && <>
          <Text style={styles.historySub}>Procedencia: {metadata.origin === 'api' ? 'API Jolpica' : metadata.stale ? 'copia local vencida' : 'copia local vigente'}</Text>
          {metadata.origin !== 'api' && stored && <Text style={styles.historySub}>Guardado local: {stored.fechaChile} {stored.horaChile} (Santiago)</Text>}
          {metadata.origin !== 'api' && <Text style={styles.historySub}>El plazo de caché no confirma cambios recientes en Jolpica.</Text>}
          {metadata.origin === 'api' && metadata.persisted && <Text style={styles.historySub}>Respuesta guardada para consulta local.</Text>}
          {metadata.incomplete && <Text style={styles.historySub}>Información parcial: algunos datos u horarios no están publicados.</Text>}
        </>}
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Actualizar calendario"
          disabled={loading || !ready} accessibilityState={{ disabled: loading || !ready }}
          onPress={() => loadCalendar({ forceRefresh: true })} style={styles.linkButton}>
          <Text style={styles.linkText}>Actualizar calendario</Text>
        </TouchableOpacity>
      </View>

      {/* Barra de Búsqueda en Vivo */}
      <View style={styles.searchBarContainer}>
        <Ionicons name="search-outline" size={17} color={Colors.textSecondary} style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Buscar carrera, circuito o país..."
          placeholderTextColor={Colors.textMuted}
          value={searchQuery}
          onChangeText={setSearchQuery}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Buscar carrera en el calendario"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Limpiar búsqueda"
            onPress={() => setSearchQuery('')}
            style={styles.clearSearchBtn}
          >
            <Ionicons name="close-circle" size={18} color={Colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {/* Tabs de Filtro según Mockup 14 */}
      <View style={styles.tabsContainer}>
        {[
          { key: 'todo', label: 'TODO' },
          { key: 'proximas', label: 'PRÓXIMAS' },
          { key: 'anteriores', label: 'ANTERIORES' }
        ].map(tab => (
          <TouchableOpacity
            key={tab.key}
            accessibilityRole="button"
            accessibilityState={{ selected: filterTab === tab.key }}
            style={[styles.tabButton, filterTab === tab.key && styles.tabButtonActive]}
            onPress={() => setFilterTab(tab.key)}
          >
            <Text style={[styles.tabText, filterTab === tab.key && styles.tabTextActive]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.filterNotice}>Los filtros comparan fechas programadas; no confirman resultados. Fechas desconocidas: consulta TODO.</Text>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primaryRed} />
        }
      >
        {loading && <LoadingScreen message="Cargando calendario de carreras..." />}
        {!loading && error && (
          <View style={styles.historyCard}>
            <Text accessibilityRole="alert" style={styles.historyTitle}>{error}</Text>
            {errorDetail && <Text style={styles.historySub}>{errorDetail}</Text>}
            <TouchableOpacity accessibilityRole="button" onPress={loadCalendar} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Reintentar</Text>
            </TouchableOpacity>
          </View>
        )}
        {!loading && !error && filteredRaces.length === 0 && (
          <View style={styles.historyCard}>
            <Text style={styles.historyTitle}>
              {calendar.length === 0
                ? 'No hay Grandes Premios publicados para esta temporada.'
                : searchQuery.trim()
                  ? `No se encontraron carreras para "${searchQuery.trim()}".`
                  : 'No hay Grandes Premios para este filtro.'}
            </Text>
            {searchQuery.trim() ? (
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setSearchQuery('')}
                style={styles.clearResultButton}
              >
                <Text style={styles.secondaryButtonText}>Limpiar búsqueda</Text>
              </TouchableOpacity>
            ) : calendar.length === 0 ? (
              <TouchableOpacity accessibilityRole="button" onPress={loadCalendar} style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Volver a consultar</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}
        {!loading && !error && filteredRaces.map((race) => {
          const raceKey = String(race.idMeeting || race.id || `${race.season}:${race.round}`).trim();
          const isWatched = watchedRaces.includes(raceKey);
          return (
            <RaceCard
              key={raceKey}
              race={{ ...race, isWatched }}
              onPress={() => navigation.navigate('DetalleGP', { meeting: race })}
              onLivePress={() => navigation.navigate('En Vivo')}
            />
          );
        })}

        {/* Registro Histórico Footer Mockup 14 */}
        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.historyCard, styles.historyFooter]}
          onPress={() => navigation.navigate('HistorialWeb')}
          activeOpacity={0.8}
        >
          <Ionicons name="time-outline" size={18} color={Colors.textMuted} style={styles.footerIcon} />
          <View style={styles.footerText}>
            <Text style={styles.footerTitle}>Registro Histórico</Text>
            <Text style={styles.footerSub}>Explora las temporadas y los resultados disponibles</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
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
  metaBlock: {
    paddingHorizontal: 16,
    paddingTop: 6,
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 13,
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 4,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: Colors.hairline,
    height: 44,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    ...font('archivo', 500),
    flex: 1,
    color: Colors.textPrimary,
    fontSize: 14,
    paddingVertical: 0,
  },
  clearSearchBtn: {
    padding: 4,
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Secondary pill.
  clearResultButton: {
    minHeight: 44,
    marginTop: 12,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  secondaryButtonText: {
    ...font('archivo', 600),
    color: Colors.textPrimary,
    fontSize: 13,
  },
  // Primary action: white CTA with dark ink.
  primaryButton: {
    minHeight: 44,
    marginTop: 12,
    paddingHorizontal: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: Colors.textPrimary,
  },
  primaryButtonText: {
    ...font('archivo', 700),
    color: Colors.background,
    fontSize: 13,
    letterSpacing: 0.3,
  },
  // Text link in accent red.
  linkButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: {
    ...Type.sectionLink,
    color: Colors.primaryRed,
    fontSize: 13,
  },
  // Filter chips (screen 14): content-sized pills, the active one white with dark ink.
  tabsContainer: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 8,
  },
  filterNotice: {
    ...Type.caption,
    color: Colors.textMuted,
    lineHeight: 16,
    marginHorizontal: 16,
    marginBottom: 10,
  },
  tabButton: {
    minHeight: 44,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: Colors.backgroundCard,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  tabButtonActive: {
    backgroundColor: Colors.textPrimary,
    borderColor: Colors.textPrimary,
  },
  tabText: {
    ...font('archivo', 700),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1,
  },
  tabTextActive: {
    color: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 26,
  },
  historyCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    padding: 16,
    marginHorizontal: 16,
    marginTop: 10,
    borderWidth: 1,
    borderColor: Colors.hairline,
    alignItems: 'center',
  },
  historyTitle: {
    ...Type.cardTitle,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  historySub: {
    ...Type.caption,
    color: Colors.textSecondary,
    lineHeight: 17,
    marginTop: 4,
    textAlign: 'center',
  },
  // "Registro histórico" footer row (screen 14).
  historyFooter: {
    flexDirection: 'row',
    paddingVertical: 13,
    paddingHorizontal: 14,
    marginTop: 16,
  },
  footerIcon: {
    marginRight: 13,
  },
  footerText: {
    flex: 1,
    marginRight: 8,
  },
  footerTitle: {
    ...Type.cardTitle,
    color: Colors.textPrimary,
    fontSize: 14,
  },
  footerSub: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 3,
  },
});
