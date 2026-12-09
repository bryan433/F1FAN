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
        // Registrar o actualizar perfil en la tabla 'perfiles' de Supabase
        supabase.from('perfiles').upsert({
          id: user.id,
          nombre: this.currentUser.nombre,
          email: user.email,
        }).catch(() => {});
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
        await supabase.from('perfiles').upsert({
          id: data.user.id,
          nombre: displayName,
          email: data.user.email,
        }).catch(() => {});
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
      await supabase.from('perfiles').upsert({
        id: data.user.id,
        nombre: displayName,
        email: data.user.email,
      }).catch(() => {});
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

  /**
   * Sincroniza bidireccionalmente favoritos, carreras vistas, reseñas GP y ajustes con Supabase
   */
  async sincronizarFavoritosConSupabase() {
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

      // 2. Subir favoritos base (pilotos, escuderías y carreras vistas)
      const rowsToUpsert = [
        ...driverFavs.map(id => ({ usuario_id: user.id, item_id: String(id), tipo: 'piloto' })),
        ...teamFavs.map(id => ({ usuario_id: user.id, item_id: String(id), tipo: 'escuderia' })),
        ...watchedRaces.map(id => ({ usuario_id: user.id, item_id: String(id), tipo: 'carrera_vista' })),
      ];

      const favTable = supabase.from('favoritos');
      if (rowsToUpsert.length > 0) {
        const { error: upsertErr } = await favTable
          .upsert(rowsToUpsert, { onConflict: 'usuario_id,item_id,tipo' });
        if (upsertErr) console.warn('[AuthService] Upsert en Supabase:', upsertErr.message);
      }

      // 2b. Sincronizar reseñas de GP y ajustes reemplazando filas mutables previas
      const reviewRows = Object.entries(raceReviews || {}).map(([meetingId, rev]) => ({
        usuario_id: user.id,
        item_id: JSON.stringify({ id: meetingId, rating: rev.rating || 0, nota: rev.nota || '', timestamp: rev.timestamp || Date.now() }),
        tipo: 'resena_gp',
      }));
      const settingsRows = userSettings
        ? [{ usuario_id: user.id, item_id: JSON.stringify(userSettings), tipo: 'ajustes_usuario' }]
        : [];
      const mutableRows = [...reviewRows, ...settingsRows];
      if (mutableRows.length > 0 && typeof favTable.delete === 'function') {
        try {
          await favTable.delete().eq('usuario_id', user.id).in('tipo', ['resena_gp', 'ajustes_usuario']);
          await favTable.upsert(mutableRows, { onConflict: 'usuario_id,item_id,tipo' });
        } catch {}
      }

      // 3. Descargar todos los registros asociados al usuario desde Supabase
      const { data: cloudRecords, error: fetchErr } = await supabase
        .from('favoritos')
        .select('item_id, tipo')
        .eq('usuario_id', user.id);

      if (fetchErr) throw fetchErr;

      // 4. Fusionar en almacenamiento local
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

      return { ok: true, count: cloudRecords?.length || (rowsToUpsert.length + mutableRows.length) };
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
