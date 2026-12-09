import { supabase } from './SupabaseClient';
import LocalStorageManager from '../storage/LocalStorageManager';

function translateAuthError(error) {
  const msg = String(error?.message || '').trim();
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'Correo o contraseña incorrectos.';
  if (lower.includes('email not confirmed')) return 'Debes confirmar tu correo electrónico antes de iniciar sesión.';
  if (lower.includes('user already registered')) return 'Este correo ya está registrado. Intenta iniciar sesión.';
  if (lower.includes('password should be at least')) return 'La contraseña debe tener al menos 6 caracteres.';
  if (lower.includes('unable to validate email') || lower.includes('invalid format')) return 'Ingresa un correo electrónico válido.';
  if (lower.includes('rate limit') || lower.includes('too many requests')) return 'Demasiados intentos seguidos. Espera unos segundos e inténtalo nuevamente.';
  if (lower.includes('failed to fetch') || lower.includes('network')) return 'No se pudo conectar con Supabase. Verifica tu conexión a internet.';
  return msg || 'No se pudo completar la autenticación.';
}

/**
 * AuthService - Servicio de Autenticación integrado con Supabase Auth
 * Administra sesión de usuario (invitado o registrado) según SD-02 y RNF-SEG-02/04.
 */
class AuthService {
  constructor() {
    this.currentUser = {
      id: 'guest_user',
      nombre: 'Aficionado',
      email: null,
      isGuest: true,
      tag: '@f1fan',
    };
    this.isAuthenticated = false;
    this.token = null;
  }

  async getCurrentUser() {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const displayName = user.user_metadata?.nombre || user.email?.split('@')[0] || 'Aficionado F1';
        const tag = `@${user.email?.split('@')[0] || 'fan'}`;
        this.currentUser = {
          id: user.id,
          nombre: displayName,
          email: user.email,
          isGuest: false,
          tag,
        };
        this.isAuthenticated = true;
        // Registrar o actualizar perfil en la tabla 'perfiles' de Supabase (PostgrestBuilder es Thenable sin .catch)
        this._upsertProfileSafe(user.id, this.currentUser.nombre, user.email);
        return this.currentUser;
      }
    } catch {
      // Si no hay conexión, conservar sesión autenticada en memoria si ya existe
      if (this.isAuthenticated && this.currentUser && !this.currentUser.isGuest && this.currentUser.email) {
        return this.currentUser;
      }
    }

    // Modo invitado / local: leer nombre personalizado si existe en AsyncStorage
    try {
      const localProfile = await LocalStorageManager.obtenerPerfil();
      if (localProfile?.nombre) {
        this.currentUser = {
          id: 'guest_user',
          nombre: localProfile.nombre,
          email: null,
          isGuest: true,
          tag: localProfile.tag || '@f1fan',
        };
      }
    } catch {}

    this.isAuthenticated = false;
    return this.currentUser;
  }

  async signUp(email, password, nombre) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const displayName = String(nombre || '').trim() || cleanEmail.split('@')[0];
    if (!cleanEmail || !password) {
      throw new Error('Debe proporcionar correo y contraseña válidos.');
    }
    if (String(password).length < 6) {
      throw new Error('La contraseña debe tener al menos 6 caracteres.');
    }
    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: { data: { nombre: displayName } }
      });
      if (error) throw new Error(translateAuthError(error));

      const hasSession = Boolean(data?.session);
      if (data?.user && hasSession) {
        const tag = `@${cleanEmail.split('@')[0]}`;
        this.currentUser = {
          id: data.user.id,
          nombre: displayName,
          email: data.user.email,
          isGuest: false,
          tag,
        };
        this.token = data.session.access_token || null;
        this.isAuthenticated = true;
        await LocalStorageManager.guardarPerfil({ nombre: displayName, tag }).catch(() => {});
        await this._upsertProfileSafe(data.user.id, displayName, data.user.email);
        await this.sincronizarFavoritosConSupabase().catch(() => {});
      }
      return { user: data?.user || null, requiresConfirmation: !hasSession };
    } catch (err) {
      const message = translateAuthError(err);
      console.warn('[AuthService] Error en signUp:', message);
      throw new Error(message);
    }
  }

  async login(email, password) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      throw new Error('Debe proporcionar correo y contraseña válidos.');
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        throw new Error(translateAuthError(error));
      }
      if (!data?.user) {
        throw new Error('No se pudo validar tu cuenta en Supabase.');
      }

      const displayName = data.user.user_metadata?.nombre || cleanEmail.split('@')[0];
      const tag = `@${cleanEmail.split('@')[0]}`;
      this.currentUser = {
        id: data.user.id,
        nombre: displayName,
        email: data.user.email,
        isGuest: false,
        tag,
      };
      this.token = data.session?.access_token || null;
      this.isAuthenticated = true;

      await LocalStorageManager.guardarPerfil({ nombre: displayName, tag }).catch(() => {});
      await this._upsertProfileSafe(data.user.id, displayName, data.user.email);
    } catch (err) {
      const message = translateAuthError(err);
      console.warn('[AuthService] Error en login:', message);
      throw new Error(message);
    }

    // Sincronizar favoritos, reseñas y ajustes locales a la cuenta según SD-02
    try {
      await this.sincronizarFavoritosConSupabase();
    } catch (e) {
      console.warn('[AuthService] Error al sincronizar favoritos locales:', e);
    }

    return this.currentUser;
  }

  async _upsertProfileSafe(id, nombre, email) {
    try {
      await supabase.from('perfiles').upsert({ id, nombre, email });
    } catch {}
  }

  async syncLocalChanges() {
    if (!this.isAuthenticated) return null;
    try {
      return await this.sincronizarFavoritosConSupabase({ replaceRemote: true });
    } catch {
      return null;
    }
  }

  /**
   * Sincroniza favoritos, carreras vistas, reseñas GP y ajustes con Supabase.
   * - replaceRemote = false (login inicial): fusiona nube y local sin perder datos de otro dispositivo.
   * - replaceRemote = true (usuario ya conectado / botón Sincronizar): replica en Supabase las bajas locales.
   */
  async sincronizarFavoritosConSupabase({ replaceRemote = false } = {}) {
    try {
      const user = await this.getCurrentUser();
      if (!user || user.isGuest || !user.email) {
        return { ok: false, error: 'Debes iniciar sesión con tu cuenta para sincronizar con la nube.' };
      }

      // 1. Obtener estado local completo
      const [driverFavs, teamFavs, watchedRaces, raceReviews, userSettings] = await Promise.all([
        LocalStorageManager.obtenerFavoritos().catch(() => []),
        LocalStorageManager.obtenerEscuderiasFavoritas().catch(() => []),
        LocalStorageManager.obtenerCarrerasVistas().catch(() => []),
        LocalStorageManager.obtenerCalificacionesCarreras?.().catch(() => ({})),
        LocalStorageManager.obtenerAjustes?.().catch(() => null),
      ]);

      // 2. Preparar filas deseadas
      const baseRows = [
        ...driverFavs.map(id => ({ usuario_id: user.id, item_id: String(id), tipo: 'piloto' })),
        ...teamFavs.map(id => ({ usuario_id: user.id, item_id: String(id), tipo: 'escuderia' })),
        ...watchedRaces.map(id => ({ usuario_id: user.id, item_id: String(id), tipo: 'carrera_vista' })),
      ];
      const reviewRows = Object.entries(raceReviews || {}).map(([meetingId, rev]) => ({
        usuario_id: user.id,
        item_id: JSON.stringify({ id: meetingId, rating: rev.rating || 0, nota: rev.nota || '', timestamp: rev.timestamp || Date.now() }),
        tipo: 'resena_gp',
      }));
      const settingsRows = userSettings
        ? [{ usuario_id: user.id, item_id: JSON.stringify(userSettings), tipo: 'ajustes_usuario' }]
        : [];
      const mutableRows = [...reviewRows, ...settingsRows];
      const allDesired = [...baseRows, ...mutableRows];

      const favTable = supabase.from('favoritos');
      const warnings = [];

      if (replaceRemote) {
        // 3a. Leer nube actual para eliminar lo quitado localmente y subir lo nuevo
        const { data: existingCloud, error: preFetchErr } = await supabase
          .from('favoritos')
          .select('item_id, tipo')
          .eq('usuario_id', user.id);
        if (preFetchErr) throw preFetchErr;

        const desiredKeys = new Set(allDesired.map(r => `${r.tipo}::${r.item_id}`));
        const staleByType = new Map();
        for (const row of existingCloud || []) {
          if (!desiredKeys.has(`${row.tipo}::${row.item_id}`)) {
            if (!staleByType.has(row.tipo)) staleByType.set(row.tipo, []);
            staleByType.get(row.tipo).push(row.item_id);
          }
        }

        if (staleByType.size > 0 && typeof favTable.delete === 'function') {
          for (const [tipo, ids] of staleByType.entries()) {
            const { error: delErr } = await favTable
              .delete()
              .eq('usuario_id', user.id)
              .eq('tipo', tipo)
              .in('item_id', ids);
            if (delErr) {
              console.warn('[AuthService] Delete en Supabase:', delErr.message);
              warnings.push(`No se pudo eliminar (${tipo}) en Supabase: ${delErr.message}`);
            }
          }
        }

        const existingKeys = new Set((existingCloud || []).map(r => `${r.tipo}::${r.item_id}`));
        const toUpsert = allDesired.filter(r => !existingKeys.has(`${r.tipo}::${r.item_id}`));
        if (toUpsert.length > 0) {
          const { error: upsertErr } = await favTable
            .upsert(toUpsert, { onConflict: 'usuario_id,item_id,tipo' });
          if (upsertErr) {
            console.warn('[AuthService] Upsert en Supabase:', upsertErr.message);
            warnings.push(`No se pudo guardar en Supabase: ${upsertErr.message}`);
          }
        }

        if (warnings.length > 0) {
          return { ok: false, error: warnings.join(' | '), count: allDesired.length };
        }
        return { ok: true, count: allDesired.length };
      }

      // Modo fusión (inicio de sesión): subir base + mutables y descargar nube
      if (baseRows.length > 0) {
        const { error: upsertErr } = await favTable
          .upsert(baseRows, { onConflict: 'usuario_id,item_id,tipo' });
        if (upsertErr) {
          console.warn('[AuthService] Upsert base en Supabase:', upsertErr.message);
          warnings.push(upsertErr.message);
        }
      }

      if (mutableRows.length > 0) {
        if (typeof favTable.delete === 'function') {
          try {
            const { error: delErr } = await favTable
              .delete()
              .eq('usuario_id', user.id)
              .in('tipo', ['resena_gp', 'ajustes_usuario']);
            if (delErr) warnings.push(delErr.message);
          } catch {}
        }
        const { error: mutErr } = await favTable
          .upsert(mutableRows, { onConflict: 'usuario_id,item_id,tipo' });
        if (mutErr) {
          console.warn('[AuthService] Upsert mutables en Supabase:', mutErr.message);
          warnings.push(mutErr.message);
        }
      }

      // Descargar todos los registros asociados al usuario desde Supabase
      const { data: cloudRecords, error: fetchErr } = await supabase
        .from('favoritos')
        .select('item_id, tipo')
        .eq('usuario_id', user.id);

      if (fetchErr) throw fetchErr;

      // Fusionar en almacenamiento local
      if (Array.isArray(cloudRecords)) {
        for (const item of cloudRecords) {
          if (item.tipo === 'piloto') {
            await LocalStorageManager.guardarFavorito(item.item_id).catch(() => {});
          } else if (item.tipo === 'escuderia') {
            const currentTeams = await LocalStorageManager.obtenerEscuderiasFavoritas().catch(() => []);
            if (!currentTeams.includes(item.item_id)) {
              await LocalStorageManager.toggleEscuderiaFavorita(item.item_id).catch(() => {});
            }
          } else if (item.tipo === 'carrera_vista') {
            const watched = await LocalStorageManager.obtenerCarrerasVistas().catch(() => []);
            if (!watched.includes(item.item_id)) {
              await LocalStorageManager.toggleCarreraVista(item.item_id).catch(() => {});
            }
          } else if (item.tipo === 'resena_gp') {
            try {
              const parsed = JSON.parse(item.item_id);
              if (parsed?.id) {
                const localRev = await LocalStorageManager.obtenerCalificacionCarrera?.(parsed.id);
                if (!localRev || (parsed.timestamp || 0) > (localRev.timestamp || 0)) {
                  await LocalStorageManager.guardarCalificacionCarrera?.(parsed.id, parsed.rating, parsed.nota);
                }
              }
            } catch {}
          } else if (item.tipo === 'ajustes_usuario') {
            try {
              const parsed = JSON.parse(item.item_id);
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                await LocalStorageManager.guardarAjustes?.(parsed);
              }
            } catch {}
          }
        }
      }

      return {
        ok: true,
        count: cloudRecords?.length || allDesired.length,
        ...(warnings.length > 0 ? { warning: warnings.join(' | ') } : {}),
      };
    } catch (err) {
      console.warn('[AuthService] Error en sincronización con Supabase:', err.message);
      return { ok: false, error: err.message };
    }
  }

  async loginAsGuest() {
    this.currentUser = {
      id: 'guest_fan',
      nombre: 'Aficionado F1',
      email: null,
      isGuest: true,
      tag: '@f1fan',
    };
    this.isAuthenticated = false;
    this.token = null;
    await LocalStorageManager.guardarPerfil({ nombre: 'Aficionado F1', tag: '@f1fan' }).catch(() => {});
    return this.currentUser;
  }

  async logout() {
    try {
      await supabase.auth.signOut();
    } catch {
      // Ignorar fallo de red en logout
    }
    this.isAuthenticated = false;
    this.token = null;
    this.currentUser = {
      id: 'guest_fan',
      nombre: 'Aficionado F1',
      email: null,
      isGuest: true,
      tag: '@f1fan',
    };
    await LocalStorageManager.guardarPerfil({ nombre: 'Aficionado F1', tag: '@f1fan' }).catch(() => {});
  }
}

export default new AuthService();
