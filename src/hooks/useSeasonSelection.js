import { useCallback, useEffect, useRef, useState } from 'react';
import { getSeasons, getCachedSeasonCalendar, getCachedSeasonStandings } from '../services/JolpicaService';
import LocalStorageManager from '../storage/LocalStorageManager';
import { getChileDateTimeParts } from '../utils/timezone';

/** Preferencia local por pantalla; no guarda calendarios ni clasificaciones. */
export default function useSeasonSelection(scope, routeSeason = null) {
  const [selectedSeason, setSelectedSeason] = useState(() => routeSeason
    ?? getChileDateTimeParts(Date.now())?.fechaChile.slice(0, 4) ?? null);
  const [ready, setReady] = useState(false);
  const [preferenceWarning, setPreferenceWarning] = useState(null);
  const [seasons, setSeasons] = useState(null);
  const [selectorVisible, setSelectorVisible] = useState(false);
  const [loadingSeasons, setLoadingSeasons] = useState(false);
  const [seasonsError, setSeasonsError] = useState(null);
  const [seasonsWarning, setSeasonsWarning] = useState(null);
  const mounted = useRef(false);
  const seasonsInFlight = useRef(null);
  const revision = useRef(0);
  const writeRevision = useRef(0);
  const explicitSeason = useRef(routeSeason);
  explicitSeason.current = routeSeason;

  // La restauración y la apertura del selector comparten una sola consulta.
  const loadSeasons = useCallback(() => {
    if (seasonsInFlight.current) return seasonsInFlight.current;
    setLoadingSeasons(true);
    setSeasonsError(null);
    setSeasonsWarning(null);
    const promise = getSeasons().then(result => {
      if (!Array.isArray(result.data)) throw new Error('Temporadas no válidas.');
      if (mounted.current) {
        setSeasons(result.data);
        setSeasonsWarning(result.warning);
      }
      return result.data;
    }).catch(() => {
      if (mounted.current) setSeasonsError('No se pudieron cargar las temporadas de Jolpica.');
      return null;
    }).finally(() => {
      seasonsInFlight.current = null;
      if (mounted.current) setLoadingSeasons(false);
    });
    seasonsInFlight.current = promise;
    return promise;
  }, []);

  useEffect(() => {
    mounted.current = true;
    const current = ++revision.current;
    const isCurrent = () => mounted.current && revision.current === current;
    async function restore() {
      try {
        // Una temporada explícita de navegación conserva su prioridad.
        if (explicitSeason.current) return;
        const saved = await LocalStorageManager.obtenerTemporadaSeleccionada(scope);
        if (!isCurrent() || !saved) return;
        const available = await loadSeasons();
        if (!isCurrent()) return;
        if (available?.includes(saved)) setSelectedSeason(saved);
        else if (available === null) {
          // Cada pantalla acredita el año únicamente con sus propias copias públicas validadas.
          const local = scope === 'calendario' ? await getCachedSeasonCalendar(saved)
            : scope === 'clasificacion' ? await getCachedSeasonStandings(saved) : null;
          if (!isCurrent()) return;
          if (local) {
            setSelectedSeason(saved);
            setPreferenceWarning('No se pudo cargar la lista de temporadas. Se conserva la temporada guardada con copia local.');
            return;
          }
          setPreferenceWarning('No se pudo validar la temporada guardada. Se usa el año actual; tu preferencia guardada no se ha cambiado.');
        } else {
          setPreferenceWarning('La temporada guardada no está disponible. Se usa el año actual.');
        }
      } catch {
        if (isCurrent()) setPreferenceWarning('No se pudo leer la temporada guardada. Se usa el año actual.');
      } finally {
        if (isCurrent()) setReady(true);
      }
    }
    restore();
    return () => { mounted.current = false; revision.current += 1; };
  }, [scope, loadSeasons]);

  useEffect(() => {
    if (!routeSeason) return;
    revision.current += 1;
    setSelectedSeason(routeSeason);
    setReady(true);
    setSelectorVisible(false);
  }, [routeSeason]);

  const openSeasonSelector = () => {
    setSelectorVisible(true);
    if (seasons === null) loadSeasons();
  };

  const chooseSeason = year => {
    if (!seasons?.includes(year)) return;
    // Una elección manual gana a cualquier lectura o validación tardía.
    revision.current += 1;
    const currentWrite = ++writeRevision.current;
    setSelectedSeason(year);
    setReady(true);
    setSelectorVisible(false);
    setPreferenceWarning(null);
    LocalStorageManager.guardarTemporadaSeleccionada(scope, year).catch(() => {
      if (mounted.current && writeRevision.current === currentWrite) {
        setPreferenceWarning('No se pudo guardar la temporada. La selección se conserva solo durante esta sesión.');
      }
    });
  };

  return {
    selectedSeason, ready, preferenceWarning, seasons, selectorVisible,
    loadingSeasons, seasonsError, seasonsWarning, loadSeasons,
    openSeasonSelector, closeSeasonSelector: () => setSelectorVisible(false), chooseSeason,
  };
}
