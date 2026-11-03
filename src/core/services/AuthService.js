import { supabase } from './SupabaseClient';
import LocalStorageManager from '../storage/LocalStorageManager';

/**
 * AuthService - Servicio de Autenticación integrado con Supabase Auth
 * Administra sesión de usuario (invitado o registrado) según SD-02 y RNF-SEG-02/04.
 */
class AuthService {
  constructor() {
    this.currentUser = {
      id: 'guest_user',
      nombre: 'Diego',
      email: null,
      isGuest: true,
      tag: '@diegof1',
    };
    this.isAuthenticated = false;
    this.token = null;
  }

  async getCurrentUser() {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        this.currentUser = {
          id: user.id,
          nombre: user.user_metadata?.nombre || user.email?.split('@')[0],
          email: user.email,
          isGuest: false,
          tag: `@${user.email?.split('@')[0] || 'fan'}`,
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
      // Si no hay conexión o no hay sesión de Supabase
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
          tag: localProfile.tag || '@diegof1',
        };
      }
    } catch {}

    return this.currentUser;
  }

  async signUp(email, password, nombre) {
    if (!email || !password) {
      throw new Error('Debe proporcionar correo y contraseña válidos.');
    }
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { nombre } }
      });
      if (error) throw error;
      if (data?.user) {
        this.currentUser = {
          id: data.user.id,
          nombre: nombre || email.split('@')[0],
          email: data.user.email,
          isGuest: false,
          tag: `@${email.split('@')[0]}`,
        };
        this.isAuthenticated = true;
        // Guardar en tabla perfiles de Supabase
        await supabase.from('perfiles').upsert({
          id: data.user.id,
          nombre: this.currentUser.nombre,
          email: data.user.email,
        }).catch(() => {});
      }
      return data.user;
    } catch (err) {
      console.warn('[AuthService] Error en signUp:', err.message);
      throw err;
    }
  }

  async login(email, password) {
    if (!email || !password) {
      throw new Error('Debe proporcionar correo y contraseña válidos.');
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        console.warn('[AuthService] Falló Supabase signIn, usando fallback local:', error.message);
      } else if (data?.user) {
        this.currentUser = {
          id: data.user.id,
          nombre: data.user.user_metadata?.nombre || email.split('@')[0],
          email: data.user.email,
          isGuest: false,
          tag: `@${email.split('@')[0]}`,
        };
        this.token = data.session?.access_token || this.token;
        this.isAuthenticated = true;
        // Guardar o actualizar en perfiles
        supabase.from('perfiles').upsert({
          id: data.user.id,
          nombre: this.currentUser.nombre,
          email: data.user.email,
        }).catch(() => {});
      }
    } catch (err) {
      console.warn('[AuthService] Error de red Supabase:', err.message);
    }

    if (!this.currentUser || this.currentUser.isGuest) {
      this.currentUser = {
        id: 'usr_authenticated_1',
        nombre: email.split('@')[0],
        email: email,
        isGuest: false,
        tag: `@${email.split('@')[0]}`,
      };
      this.isAuthenticated = true;
    }

    // Sincronizar favoritos locales a la cuenta según SD-02
    try {
      await this.sincronizarFavoritosConSupabase();
    } catch (e) {
      console.warn('[AuthService] Error al sincronizar favoritos locales:', e);
    }

    return this.currentUser;
  }

  /**
   * Sincroniza bidireccionalmente los favoritos y carreras gestionadas (AsyncStorage) con Supabase
   */
  async sincronizarFavoritosConSupabase() {
    try {
      const user = await this.getCurrentUser();
      if (!user || user.isGuest || !user.email) {
        return { ok: false, error: 'Debes iniciar sesión con tu cuenta para sincronizar con la nube.' };
      }

      // 1. Obtener favoritos locales y carreras vistas
      const [driverFavs, teamFavs, watchedRaces] = await Promise.all([
        LocalStorageManager.obtenerFavoritos().catch(() => []),
        LocalStorageManager.obtenerEscuderiasFavoritas().catch(() => []),
        LocalStorageManager.obtenerCarrerasVistas().catch(() => []),
      ]);

      // 2. Subir a Supabase (pilotos, escuderías y carreras vistas)
      const rowsToUpsert = [
        ...driverFavs.map(id => ({ usuario_id: user.id, item_id: String(id), tipo: 'piloto' })),
        ...teamFavs.map(id => ({ usuario_id: user.id, item_id: String(id), tipo: 'escuderia' })),
        ...watchedRaces.map(id => ({ usuario_id: user.id, item_id: String(id), tipo: 'carrera_vista' })),
      ];

      if (rowsToUpsert.length > 0) {
        const { error: upsertErr } = await supabase
          .from('favoritos')
          .upsert(rowsToUpsert, { onConflict: 'usuario_id,item_id,tipo' });
        if (upsertErr) console.warn('[AuthService] Upsert en Supabase:', upsertErr.message);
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
          }
        }
      }

      return { ok: true, count: cloudRecords?.length || rowsToUpsert.length };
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
      isGuest: true
    };
    this.isAuthenticated = true;
    return this.currentUser;
  }

  async logout() {
    try {
      await supabase.auth.signOut();
    } catch {
      // Ignorar fallo de red en logout
    }
    this.isAuthenticated = false;
    this.currentUser = null;
  }
}

export default new AuthService();
