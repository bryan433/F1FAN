/**
 * In-app playback of team radio clips with expo-av (`Audio.Sound`).
 *
 * - Nothing plays until the user asks for it (no autoplay).
 * - One clip at a time: starting another one stops and unloads the previous sound.
 * - The sound is unloaded when the owner unmounts (e.g. the user leaves the radio sub-tab) and
 *   when the screen loses focus (navigation `blur`).
 * - A clip that fails to load or play is remembered as failed so its row can offer the
 *   external link instead; pressing play again retries it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Audio } from 'expo-av';

/** Progress updates while playing; fewer, coarser steps when the user prefers reduced motion. */
export const PROGRESS_INTERVAL_MS = 250;
export const REDUCED_PROGRESS_INTERVAL_MS = 1000;

let audioModeRequest = null;

/** Lets clips play with the iOS silent switch on. Requested once per app run; never rejects. */
export function ensureAudioMode() {
  if (!audioModeRequest) {
    audioModeRequest = Promise.resolve()
      .then(() => Audio.setAudioModeAsync({ playsInSilentModeIOS: true }))
      .catch(error => {
        // Playback still works with the default audio mode (only the silent switch applies).
        console.warn('[useRadioPlayer] Could not set the audio mode', error);
      });
  }
  return audioModeRequest;
}

const IDLE = { estado: 'inactivo', posicionMs: 0, duracionMs: null };

/**
 * @param {{ navigation?: { addListener?: Function }, reduceMotion?: boolean }} options
 * @returns {{
 *   estadoDe: (url: string) => { estado: 'inactivo'|'cargando'|'reproduciendo'|'pausado'|'error', posicionMs: number, duracionMs: number|null },
 *   reproducir: (url: string) => Promise<void>, pausar: () => Promise<void>, reanudar: () => Promise<void>, detener: () => void,
 * }}
 */
export default function useRadioPlayer({ navigation, reduceMotion = false } = {}) {
  const [actual, setActual] = useState(null); // { url, estado, posicionMs, duracionMs }
  const [fallidos, setFallidos] = useState(() => new Set());
  const mounted = useRef(true);
  const soundRef = useRef(null);
  const urlRef = useRef(null);
  // Every start or stop invalidates the answers still pending from the previous clip.
  const tokenRef = useRef(0);

  const release = useCallback(() => {
    tokenRef.current += 1;
    const sound = soundRef.current;
    soundRef.current = null;
    urlRef.current = null;
    if (sound) {
      try {
        sound.setOnPlaybackStatusUpdate?.(null);
      } catch {
        // Ignored: the sound is being discarded.
      }
      Promise.resolve().then(() => sound.unloadAsync()).catch(() => {});
    }
  }, []);

  const detener = useCallback(() => {
    release();
    if (mounted.current) setActual(null);
  }, [release]);

  const fail = useCallback(url => {
    release();
    if (!mounted.current) return;
    setActual(null);
    setFallidos(previous => new Set(previous).add(url));
  }, [release]);

  const handleStatus = useCallback((token, url, status) => {
    if (token !== tokenRef.current || !mounted.current || !status) return;
    if (!status.isLoaded) {
      if (status.error) fail(url);
      return;
    }
    if (status.didJustFinish && !status.isLooping) {
      detener();
      return;
    }
    setActual(previous => {
      if (!previous || previous.url !== url) return previous;
      const playing = Boolean(status.isPlaying || (status.shouldPlay && status.isBuffering));
      return {
        ...previous,
        // While loading, the explicit play call decides when the row starts "playing".
        estado: previous.estado === 'cargando' ? 'cargando' : playing ? 'reproduciendo' : 'pausado',
        posicionMs: Number.isFinite(status.positionMillis) ? status.positionMillis : previous.posicionMs,
        duracionMs: Number.isFinite(status.durationMillis) ? status.durationMillis : previous.duracionMs,
      };
    });
  }, [detener, fail]);

  const reproducir = useCallback(async url => {
    release();
    const token = tokenRef.current;
    urlRef.current = url;
    setFallidos(previous => {
      if (!previous.has(url)) return previous;
      const next = new Set(previous);
      next.delete(url);
      return next;
    });
    setActual({ url, estado: 'cargando', posicionMs: 0, duracionMs: null });
    try {
      await ensureAudioMode();
      if (token !== tokenRef.current) return;
      const { sound } = await Audio.Sound.createAsync(
        { uri: url },
        { shouldPlay: false, progressUpdateIntervalMillis: reduceMotion ? REDUCED_PROGRESS_INTERVAL_MS : PROGRESS_INTERVAL_MS },
        status => handleStatus(token, url, status),
      );
      if (token !== tokenRef.current) {
        // Another clip was started (or the screen was left) while this one loaded.
        Promise.resolve().then(() => sound.unloadAsync()).catch(() => {});
        return;
      }
      soundRef.current = sound;
      await sound.playAsync();
      if (token !== tokenRef.current || !mounted.current) return;
      setActual(previous => (previous && previous.url === url ? { ...previous, estado: 'reproduciendo' } : previous));
    } catch {
      if (token === tokenRef.current) fail(url);
    }
  }, [release, handleStatus, fail, reduceMotion]);

  const change = useCallback(async (method, estado) => {
    const sound = soundRef.current;
    const url = urlRef.current;
    const token = tokenRef.current;
    if (!sound) return;
    try {
      await sound[method]();
      if (token !== tokenRef.current || !mounted.current) return;
      setActual(previous => (previous && previous.url === url ? { ...previous, estado } : previous));
    } catch {
      if (token === tokenRef.current) fail(url);
    }
  }, [fail]);

  const pausar = useCallback(() => change('pauseAsync', 'pausado'), [change]);
  const reanudar = useCallback(() => change('playAsync', 'reproduciendo'), [change]);

  // Unload on unmount.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      release();
    };
  }, [release]);

  // Unload when the screen loses focus (another tab or a pushed screen).
  useEffect(() => {
    if (typeof navigation?.addListener !== 'function') return undefined;
    const unsubscribe = navigation.addListener('blur', detener);
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [navigation, detener]);

  const estadoDe = useCallback(url => {
    if (actual && actual.url === url) return actual;
    return fallidos.has(url) ? { ...IDLE, estado: 'error' } : IDLE;
  }, [actual, fallidos]);

  return { estadoDe, reproducir, pausar, reanudar, detener };
}
