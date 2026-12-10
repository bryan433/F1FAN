import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, Text, TouchableOpacity, TextInput } from 'react-native';
import { Colors } from '../../../core/theme/colors';
import { Type, font } from '../../../core/theme/typography';
import Header from '../../../core/components/Header';
import StandingsTable from '../components/StandingsTable';
import LoadingScreen from '../../../core/components/LoadingScreen';
import SeasonSelector from '../../../core/components/SeasonSelector';
import useSeasonSelection from '../../../core/hooks/useSeasonSelection';
import F1DataService from '../../../core/services/F1DataService';
import LocalStorageManager from '../../../core/storage/LocalStorageManager';
import AuthService from '../../../core/services/AuthService';
import { Ionicons } from '@expo/vector-icons';
import { resolveDriverFavorites } from '../../../core/utils/favorites';
import { getChileDateTimeParts } from '../../../core/utils/timezone';
import { showAlert } from '../../../core/utils/alert';
import useDriverHeadshots from '../../../core/hooks/useDriverHeadshots';
import { findDriverMedia, findHeadshot } from '../../../core/services/DriverHeadshotService';

export default function ClasificacionScreen({ navigation, route }) {
  const routeYear = String(route?.params?.season ?? '').trim();
  const routeSeason = /^\d{4}$/.test(routeYear) && Number(routeYear) >= 1950 ? routeYear : null;
  const {
    selectedSeason: season, ready, preferenceWarning, seasons, selectorVisible,
    loadingSeasons, seasonsError, seasonsWarning, loadSeasons,
    openSeasonSelector, closeSeasonSelector, chooseSeason,
  } = useSeasonSelection('clasificacion', routeSeason);
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [favoriteRecords, setFavoriteRecords] = useState([]);
  const [favoriteTeams, setFavoriteTeams] = useState([]);
  const [teamsReadError, setTeamsReadError] = useState(false);
  const [userName, setUserName] = useState(null);
  const inFlight = useRef(null);
  const mounted = useRef(true);
  const preferenceRequest = useRef(0);

  const loadPreferences = useCallback(async () => {
    const request = ++preferenceRequest.current;
    const [records, teams, profile] = await Promise.all([
      LocalStorageManager.obtenerDetalleFavoritos(),
      // Si no se pueden leer las escuderías no se inventan: se informa el fallo y la tabla sigue visible.
      LocalStorageManager.obtenerEscuderiasFavoritas().catch(() => null),
      LocalStorageManager.obtenerPerfil?.().catch(() => null),
    ]);
    if (mounted.current && request === preferenceRequest.current) {
      setFavoriteRecords(records);
      setFavoriteTeams(teams ?? []);
      setTeamsReadError(teams === null);
      if (profile?.nombre) setUserName(profile.nombre);
    }
  }, []);

  const loadStandings = useCallback((options = {}) => {
    if (!ready) return Promise.resolve();
    // El primer evento focus puede coincidir con el montaje.
    const forceRefresh = options.forceRefresh === true;
    if (inFlight.current && inFlight.current.season === season
        && (!forceRefresh || inFlight.current.forceRefresh)) return inFlight.current.promise;
    const query = forceRefresh
      ? F1DataService.getChampionshipStandings(season, { forceRefresh: true })
      : F1DataService.getChampionshipStandings(season);
    const promise = query
      .then(async result => {
        if (!mounted.current || inFlight.current?.promise !== promise) return;
        await loadPreferences();
        if (mounted.current && inFlight.current?.promise === promise) {
          setSnapshot(result);
          setError(null);
        }
      }).catch(failure => {
        if (mounted.current && inFlight.current?.promise === promise) {
          setSnapshot(null);
          setError(failure.message);
        }
      }).finally(() => {
        if (inFlight.current?.promise === promise) {
          inFlight.current = null;
          if (mounted.current) {
            setLoading(false);
            setRefreshing(false);
          }
        }
      });
    inFlight.current = { season, promise, forceRefresh };
    return promise;
  }, [season, ready, loadPreferences]);

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = LocalStorageManager.suscribirFavoritos(loadPreferences);
    return () => {
      mounted.current = false;
      inFlight.current = null;
      preferenceRequest.current += 1;
      unsubscribe();
    };
  }, [loadPreferences]);

  useEffect(() => {
    setLoading(true);
    setSnapshot(null);
    setError(null);
    setRefreshing(false);
    loadStandings();
    const unsubscribe = navigation.addListener('focus', loadStandings);
    return () => { inFlight.current = null; unsubscribe(); };
  }, [navigation, loadStandings]);

  const selectSeason = year => {
    chooseSeason(year);
    if (year === season) return;
    // Invalida la consulta anterior antes del efecto del nuevo año.
    inFlight.current = null;
    setSnapshot(null);
    setError(null);
    setLoading(true);
    setRefreshing(false);
  };

  const onRefresh = () => {
    setRefreshing(true);
    return loadStandings({ forceRefresh: true });
  };

  const handleToggleFavorite = async driver => {
    try {
      if (driver.esFavorito) {
        const selected = resolveDriverFavorites(favoriteRecords, snapshot.drivers.data).find(entry => entry.current?.driverId === driver.driverId);
        if (!await LocalStorageManager.eliminarFavorito(selected?.savedIds ?? [driver.driverId ?? driver.idPiloto])) throw new Error('No se pudo eliminar el favorito.');
        showAlert('Favorito eliminado', `${driver.obtenerNombreCompleto()} ya no es tu piloto destacado.`);
      } else {
        if (!await LocalStorageManager.guardarFavorito(driver.idPiloto, driver)) throw new Error('No se pudo guardar el favorito.');
        showAlert('Agregado a favoritos', `${driver.obtenerNombreCompleto()} guardado como tu favorito.`);
      }
      await loadPreferences();
      AuthService.syncLocalChanges?.();
    } catch (failure) {
      showAlert('No se pudo guardar el favorito', failure.message);
    }
  };

  const handleToggleTeamFavorite = async team => {
    const id = String(team.idEscuderia).trim().toLowerCase();
    try {
      // Si la escritura falla se devuelve la lista guardada sin cambios.
      const lista = await LocalStorageManager.toggleEscuderiaFavorita(team.idEscuderia);
      if (lista.includes(id) === team.esFavorito) throw new Error('Sin cambios');
      AuthService.syncLocalChanges?.();
    } catch {
      showAlert('No se pudo guardar la escudería favorita', 'Tu selección guardada no cambió. Inténtalo de nuevo.');
    }
    await loadPreferences();
  };

  const resolvedFavorites = resolveDriverFavorites(favoriteRecords, snapshot?.drivers.data ?? []);
  const drivers = snapshot?.drivers.data.map(driver => Object.assign(
    Object.create(Object.getPrototypeOf(driver)), driver,
    { esFavorito: resolvedFavorites.some(entry => entry.current === driver) },
  )) ?? [];
  const teams = snapshot?.teams.data.map(team => ({ ...team, esFavorito: favoriteTeams.includes(String(team.idEscuderia).toLowerCase()) })) ?? [];

  const query = searchQuery.trim().toLowerCase();
  const filteredDrivers = query
    ? drivers.filter(d => {
        const full = `${d.nombre || ''} ${d.apellido || ''}`.toLowerCase();
        const code = (d.codigo || '').toLowerCase();
        const team = (d.nombreEscuderia || d.teamName || '').toLowerCase();
        const num = String(d.numero || '');
        return full.includes(query) || code.includes(query) || team.includes(query) || num === query;
      })
    : drivers;

  // Photos are requested only once the table has drivers, so they never delay the standings.
  // Drivers missing from the latest OpenF1 session are looked up afterwards (bounded).
  const photoQuery = driver => ({
    code: driver.codigo, number: driver.numero, lastName: driver.apellido, firstName: driver.nombre,
  });
  const headshots = useDriverHeadshots(drivers.length > 0, drivers.map(photoQuery));
  const photoFor = driver => findHeadshot(headshots, photoQuery(driver));
  // Jolpica rows carry no team colour. For the current season the latest OpenF1 session's
  // team colour is still valid, so it fills the gap; past seasons keep the default bar.
  const isCurrentSeason = Number(season) === new Date().getFullYear();
  const teamColorFor = isCurrentSeason
    ? driver => findDriverMedia(headshots, photoQuery(driver))?.colorHex ?? null
    : null;

  const filteredTeams = query
    ? teams.filter(t => {
        const name = (t.name || t.nombre || t.idEscuderia || '').toLowerCase();
        return name.includes(query);
      })
    : teams;

  // Presentación únicamente: no altera las copias, los errores ni las consultas.
  const tables = (snapshot ? [
    { label: 'Pilotos', ...snapshot.drivers },
    { label: 'Constructores', ...snapshot.teams },
  ] : []).map(table => {
    const stored = table.storedAt ? getChileDateTimeParts(table.storedAt) : null;
    return { ...table, storedText: stored ? `${stored.fechaChile} ${stored.horaChile} (Santiago)` : null };
  });
  const originLabel = table => table.origin === 'api' ? 'API Jolpica'
    : table.origin ? table.stale ? 'copia local vencida' : 'copia local vigente' : 'sin copia local válida';
  const sameOriginAndDate = tables.length === 2 && tables[0].origin
    && originLabel(tables[0]) === originLabel(tables[1]) && tables[0].storedText === tables[1].storedText;
  const sameRound = tables.length === 2 && tables[0].round === tables[1].round;
  const roundLabel = table => table.round == null ? '' : ` · ronda ${table.round}`;
  const storedTables = tables.filter(table => table.storedText);
  // La fecha visible tiene precisión de minutos, como en Calendario.
  const sameStoredDate = storedTables.length === 2 && storedTables[0].storedText === storedTables[1].storedText;
  // Agrupa solo mensajes idénticos; un fallo parcial conserva su identificación.
  const notices = new Map();
  const notice = (table, message) => {
    if (!message) return;
    if (!notices.has(message)) notices.set(message, []);
    notices.get(message).push(table.label);
  };
  for (const table of tables) {
    if (table.error) {
      // El servicio conserva table.error para depuración; no se expone su texto.
      const hasBackup = table.persisted && ['cache', 'stale-cache'].includes(table.origin);
      notice(table, hasBackup
        ? table.data.length
          ? 'No se pudo actualizar. Se muestran los últimos datos guardados.'
          : 'No se pudo actualizar. La última copia guardada no contiene clasificaciones.'
        : 'No se pudo actualizar. Los datos no están disponibles.');
    }
    // El error junto a la procedencia local ya explica el fallback, sin repetir el párrafo.
    if (table.warning && !table.error) notice(table, table.warning);
    if (table.incomplete) notice(table, 'Información parcial: hay campos no publicados.');
    if (!table.data.length && table.origin) notice(table, 'No hay clasificación disponible para esta temporada.');
  }
  const hasLocalCopy = tables.some(table => table.origin && table.origin !== 'api');

  return (
    <View style={styles.container}>
      <Header subtitle={`CAMPEONATO MUNDIAL ${season ?? 'ACTUAL'}`}
        title="Clasificación" userName={userName} onProfilePress={() => navigation.navigate('Perfil')} />
      <View style={styles.subHeader}>
        <View style={styles.seasonControl}>
          <SeasonSelector selectedSeason={season} seasons={seasons ?? []}
            accessibilityLabel="Seleccionar temporada de clasificación" triggerStyle={styles.seasonTrigger}
            visible={selectorVisible} loading={loadingSeasons} error={seasonsError} warning={seasonsWarning}
            onOpen={openSeasonSelector} onClose={closeSeasonSelector}
            onSelect={selectSeason} onRetry={loadSeasons} />
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Comparar pilotos"
          style={styles.compareBtn}
          onPress={() => navigation.navigate('Comparador', { season })}
          activeOpacity={0.8}>
          <Ionicons name="git-compare-outline" size={15} color={Colors.textPrimary} style={{ marginRight: 6 }} />
          <Text style={styles.compareBtnText}>Comparar</Text>
        </TouchableOpacity>
      </View>

      <View testID="standings-status" style={styles.statusSummary}>
        {preferenceWarning && <Text accessibilityRole="alert" style={styles.statusText}>{preferenceWarning}</Text>}
        {snapshot && <>
          {sameOriginAndDate ? <>
            <Text style={styles.statusText}>Procedencia: {originLabel(tables[0])}{sameRound ? roundLabel(tables[0]) : ''}</Text>
            {!sameRound && <Text style={styles.statusText}>Rondas: pilotos {tables[0].round ?? 'no disponible'} · constructores {tables[1].round ?? 'no disponible'}</Text>}
          </> : tables.every(table => !table.origin)
            ? <Text style={styles.statusText}>Sin copia local válida para esta temporada.</Text>
            : tables.map(table => <Text key={table.label} style={styles.statusText}>{table.label}: {originLabel(table)}{roundLabel(table)}</Text>)}
          {sameStoredDate
            ? <Text style={styles.statusText}>Guardado local: {storedTables[0].storedText}</Text>
            : storedTables.map(table => <Text key={table.label} style={styles.statusText}>Guardado local ({table.label}): {table.storedText}</Text>)}
          {[...notices].map(([message, labels]) => <Text key={message} accessibilityRole="alert" style={styles.statusText}>{labels.length === tables.length ? '' : `${labels.join(' y ')}: `}{message}</Text>)}
          {hasLocalCopy && <Text style={styles.statusText}>La copia local no confirma cambios recientes en Jolpica.</Text>}
        </>}
        {error && <Text accessibilityRole="alert" style={styles.statusText}>Los datos de clasificación no están disponibles. Inténtalo de nuevo.</Text>}
        <TouchableOpacity style={styles.refreshButton} onPress={onRefresh} disabled={loading || refreshing || !ready}
          accessibilityRole="button" accessibilityLabel="Actualizar clasificación"
          accessibilityState={{ busy: refreshing, disabled: loading || refreshing || !ready }}>
          <Text style={styles.refreshText}>{refreshing ? 'Actualizando clasificación...' : 'Actualizar clasificación'}</Text>
        </TouchableOpacity>
      </View>

      {/* Barra de Filtro en Vivo */}
      <View style={styles.searchBarContainer}>
        <Ionicons name="search-outline" size={15} color={Colors.textSecondary} style={{ marginRight: 8 }} />
        <TextInput
          style={styles.searchInput}
          placeholder="Filtrar piloto o escudería..."
          placeholderTextColor={Colors.textMuted}
          value={searchQuery}
          onChangeText={setSearchQuery}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Filtrar tabla de clasificación"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Limpiar filtro de clasificación"
            onPress={() => setSearchQuery('')}
            style={{ padding: 4 }}
          >
            <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {loading && <LoadingScreen message="Consultando posiciones..." />}
        <ScrollView style={[styles.scrollArea, loading && styles.hidden]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primaryRed} />}>
          {snapshot && <>
            {teamsReadError && (
              <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
                <Text accessibilityRole="alert" style={styles.seasonText}>No se pudieron leer tus escuderías favoritas guardadas.</Text>
              </View>
            )}
          </>}
          {/* Permanece montada para conservar la pestaña al cambiar de temporada. */}
          <View style={!snapshot && styles.hidden}>
            <StandingsTable drivers={filteredDrivers} teams={filteredTeams} photoFor={photoFor} teamColorFor={teamColorFor}
              onDriverPress={driver => navigation.navigate('PerfilPiloto', { driverId: driver.idPiloto, driver })}
              onToggleFavorite={handleToggleFavorite} onToggleTeamFavorite={handleToggleTeamFavorite} />
          </View>
        </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  subHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 10,
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 13,
    marginHorizontal: 16,
    marginBottom: 12,
    paddingHorizontal: 13,
    height: 44,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  searchInput: {
    ...font('archivo', 500),
    flex: 1,
    color: Colors.textPrimary,
    fontSize: 14,
    paddingVertical: 0,
  },
  seasonControl: { flex: 1, marginRight: 10 },
  seasonTrigger: { marginHorizontal: 0, marginTop: 0 },
  hidden: { display: 'none' },
  seasonText: {
    ...Type.caption,
    color: Colors.textSecondary,
  },
  // Secondary pill, same height as the season chip.
  compareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  compareBtnText: {
    ...font('archivo', 600),
    color: Colors.textPrimary,
    fontSize: 13,
  },
  statusSummary: { paddingHorizontal: 16, paddingBottom: 4 },
  statusText: { ...Type.caption, color: Colors.textSecondary, lineHeight: 17, marginTop: 3, textAlign: 'center' },
  // Text link in accent red.
  refreshButton: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 999 },
  refreshText: { ...Type.sectionLink, color: Colors.primaryRed, fontSize: 13 },
  scrollArea: {
    flex: 1,
  },
});
