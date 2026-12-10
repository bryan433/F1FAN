import { useCallback, useEffect, useRef, useState } from 'react';
import { getLatestNews } from '../services/NewsService';

export const NEWS_IDLE = { status: 'idle' };

/**
 * Latest headlines for a screen. `load({ forceRefresh })` starts a request; only the newest
 * request may update the state, and nothing is set after unmount.
 *
 * state.status: 'idle' | 'loading' | 'ready' | 'unavailable'
 *   ready       -> { items, origen, guardadoEn }
 *   unavailable -> { motivo: 'sin-servidor' | 'sin-conexion' | 'error' }
 *
 * @param {{limit?: number, auto?: boolean}} [options] `auto` loads once on mount.
 */
export default function useLatestNews({ limit = 5, auto = false } = {}) {
  const [state, setState] = useState(auto ? { status: 'loading' } : NEWS_IDLE);
  const request = useRef(0);
  const mounted = useRef(false);

  const load = useCallback(async ({ forceRefresh = false } = {}) => {
    const current = ++request.current;
    setState({ status: 'loading' });
    let result;
    try {
      result = await getLatestNews({ limit, forceRefresh });
    } catch {
      // The service never rejects; this only guards against an unexpected failure.
      result = { disponible: false, motivo: 'error' };
    }
    if (!mounted.current || current !== request.current) return;
    if (result?.disponible === true && Array.isArray(result.items) && result.items.length > 0) {
      setState({ status: 'ready', items: result.items, origen: result.origen, guardadoEn: result.guardadoEn });
    } else {
      const motivo = ['sin-servidor', 'sin-conexion'].includes(result?.motivo) ? result.motivo : 'error';
      setState({ status: 'unavailable', motivo });
    }
  }, [limit]);

  /** Forgets the current result (e.g. while the screen shows an error instead of news). */
  const reset = useCallback(() => {
    request.current += 1;
    setState(NEWS_IDLE);
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (auto) load();
    return () => {
      mounted.current = false;
      request.current += 1;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return { state, load, reset };
}
