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
    this._profileSyncedForUid = null;
  }

  async getCurrentUser() {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await LocalStorageManager.activarEspacioUsuario(user.id).catch(() => {});
        const localProfile = await LocalStorageManager.obtenerPerfil().catch(() => null);
        const customName = localProfile?.nombre && localProfile.nombre !== 'Aficionado' && localProfile.nombre !== 'Aficionado F1'
          ? localProfile.nombre
          : null;
        const displayName = customName || user.user_metadata?.nombre || user.email?.split('@')[0] || 'Aficionado F1';
        const tag = localProfile?.tag && localProfile.tag !== '@f1fan'
          ? localProfile.tag
          : `@${user.email?.split('@')[0] || 'fan'}`;
        this.currentUser = {
          id: user.id,
          nombre: displayName,
          email: user.email,
          isGuest: false,
          tag,
        };
        this.isAuthenticated = true;
        if (this._profileSyncedForUid !== user.id) {
          this._profileSyncedForUid = user.id;
          // Registrar o actualizar perfil en la tabla 'perfiles' de Supabase (PostgrestBuilder es Thenable sin .catch)
          this._upsertProfileSafe(user.id, this.currentUser.nombre, user.email);
        }
        return this.currentUser;
      }
    } catch {
      // Si no hay conexión, conservar sesión autenticada en memoria si ya existe
      if (this.isAuthenticated && this.currentUser && !this.currentUser.isGuest && this.currentUser.email) {
        return this.currentUser;
      }
    }

    // Modo invitado / local: volver al espacio de invitado y leer perfil local
    await LocalStorageManager.activarEspacioUsuario(null).catch(() => {});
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
        await LocalStorageManager.activarEspacioUsuario(data.user.id).catch(() => {});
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

      await LocalStorageManager.activarEspacioUsuario(data.user.id).catch(() => {});
      const existingProfile = await LocalStorageManager.obtenerPerfil().catch(() => null);
      const customName = existingProfile?.nombre && existingProfile.nombre !== 'Aficionado' && existingProfile.nombre !== 'Aficionado F1'
        ? existingProfile.nombre
        : null;
      const finalName = customName || displayName;
      const finalTag = existingProfile?.tag && existingProfile.tag !== '@f1fan' ? existingProfile.tag : tag;
      this.currentUser = { ...this.currentUser, nombre: finalName, tag: finalTag };
      this._profileSyncedForUid = data.user.id;
      await LocalStorageManager.guardarPerfil({ nombre: finalName, tag: finalTag }).catch(() => {});
      await this._upsertProfileSafe(data.user.id, finalName, data.user.email);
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

  async updateProfileName(nombre) {
    if (!this.isAuthenticated || !this.currentUser?.id || this.currentUser.isGuest) return;
    const cleanName = String(nombre || '').trim();
    if (!cleanName) return;
    this.currentUser = { ...this.currentUser, nombre: cleanName };
    await this._upsertProfileSafe(this.currentUser.id, cleanName, this.currentUser.email);
  }

  async syncLocalChanges() {
    try {
      if (!this.isAuthenticated) {
        const user = await this.getCurrentUser();
        if (!user || user.isGuest || !user.email) return null;
      }
      return await this.sincronizarFavoritosConSupabase({ replaceRemote: true });
    } catch {
      return null;
    }
  }

  async _deleteItemsByIds(favTable, userId, tipo, itemIds) {
    if (!Array.isArray(itemIds) || itemIds.length === 0 || typeof favTable.delete !== 'function') {
      return null;
    }
    const { error } = await favTable
      .delete()
      .eq('usuario_id', userId)
      .eq('tipo', tipo)
      .in('item_id', itemIds);
    return error || null;
  }

  /**
   * Sincroniza favoritos, carreras vistas, reseñas GP y ajustes con Supabase.
   * - Recupera primero el estado remoto y valida cada lectura local antes de modificar nada.
   * - Si falla cualquier lectura local, bloquea borrados y devuelve error explícito (nunca ok: true).
   * - Nunca realiza borrados masivos por tipo sobre reseñas o ajustes.
   * - replaceRemote = false (login inicial): fusiona nube y local sin eliminar datos remotos.
   * - replaceRemote = true (usuario autenticado / botón Sincronizar): replica en Supabase las bajas locales.
   */
  async sincronizarFavoritosConSupabase({ replaceRemote = false } = {}) {
    try {
      const user = await this.getCurrentUser();
      if (!user || user.isGuest || !user.email) {
        return { ok: false, error: 'Debes iniciar sesión con tu cuenta para sincronizar con la nube.' };
      }

      await LocalStorageManager.activarEspacioUsuario(user.id);

      // 1. Recuperar primero los registros remotos antes de fusionar o decidir cambios
      const favTable = supabase.from('favoritos');
      const { data: cloudRecords, error: fetchErr } = await favTable
        .select('item_id, tipo')
        .eq('usuario_id', user.id);

      if (fetchErr) throw fetchErr;
      const cloudList = Array.isArray(cloudRecords) ? cloudRecords : [];

      // 2. Leer estado local estricto por dominio (sin convertir errores de lectura en vacíos)
      const local = await LocalStorageManager.obtenerEstadoSincronizacion();
      const warnings = [];
      let syncedCount = 0;

      // 3. Reconciliar colecciones base (piloto, escuderia, carrera_vista)
      const baseDomains = [
        {
          tipo: 'piloto',
          state: local.drivers,
          addLocal: id => LocalStorageManager.guardarFavorito(id),
        },
        {
          tipo: 'escuderia',
          state: local.teams,
          addLocal: async id => {
            const current = await LocalStorageManager.obtenerEscuderiasFavoritas();
            if (!current.includes(id)) await LocalStorageManager.toggleEscuderiaFavorita(id);
          },
        },
        {
          tipo: 'carrera_vista',
          state: local.watched,
          addLocal: async id => {
            const current = await LocalStorageManager.obtenerCarrerasVistas();
            if (!current.includes(id)) await LocalStorageManager.toggleCarreraVista(id);
          },
        },
      ];

      for (const { tipo, state, addLocal } of baseDomains) {
        if (!state.ok) {
          warnings.push(`No se pudo leer localmente (${tipo}): ${state.error}`);
          continue;
        }
        const localIds = state.value.map(id => String(id));
        const localSet = new Set(localIds);
        const remoteIds = new Set(cloudList.filter(r => r.tipo === tipo).map(r => String(r.item_id)));

        const toInsert = localIds
          .filter(id => !remoteIds.has(id))
          .map(id => ({ usuario_id: user.id, item_id: id, tipo }));
        if (toInsert.length > 0) {
          const { error: upsertErr } = await favTable
            .upsert(toInsert, { onConflict: 'usuario_id,item_id,tipo' });
          if (upsertErr) {
            console.warn('[AuthService] Upsert en Supabase:', upsertErr.message);
            warnings.push(`No se pudo guardar (${tipo}) en Supabase: ${upsertErr.message}`);
          }
        }

        if (replaceRemote) {
          const staleIds = [...remoteIds].filter(id => !localSet.has(id));
          const delErr = await this._deleteItemsByIds(favTable, user.id, tipo, staleIds);
          if (delErr) {
            console.warn('[AuthService] Delete en Supabase:', delErr.message);
            warnings.push(`No se pudo eliminar (${tipo}) en Supabase: ${delErr.message}`);
          }
          syncedCount += localIds.length;
        } else {
          for (const remoteId of remoteIds) {
            if (!localSet.has(remoteId)) {
              await addLocal(remoteId).catch(() => {});
            }
          }
          syncedCount += new Set([...localIds, ...remoteIds]).size;
        }
      }

      // 4. Reconciliar reseñas de GP por meetingId (nunca borrado masivo por tipo)
      const remoteReviews = new Map();
      for (const row of cloudList.filter(r => r.tipo === 'resena_gp')) {
        try {
          const parsed = JSON.parse(row.item_id);
          if (!parsed?.id) continue;
          const id = String(parsed.id);
          const prev = remoteReviews.get(id) || { best: null, allItemIds: [] };
          prev.allItemIds.push(row.item_id);
          if (!prev.best || (parsed.timestamp || 0) >= (prev.best.parsed.timestamp || 0)) {
            prev.best = { item_id: row.item_id, parsed };
          }
          remoteReviews.set(id, prev);
        } catch {}
      }

      if (!local.reviews.ok) {
        warnings.push(`No se pudo leer localmente (resena_gp): ${local.reviews.error}`);
      } else {
        const localReviews = local.reviews.value || {};
        const mergedMeetingIds = new Set([...Object.keys(localReviews), ...remoteReviews.keys()]);
        syncedCount += mergedMeetingIds.size;

        for (const [meetingId, localRev] of Object.entries(localReviews)) {
          const remoteEntry = remoteReviews.get(meetingId);
          const localTs = localRev?.timestamp || 0;
          const remoteTs = remoteEntry?.best?.parsed?.timestamp || 0;
          if (!remoteEntry || localTs > remoteTs) {
            const newItemId = JSON.stringify({
              id: meetingId,
              rating: localRev.rating || 0,
              nota: localRev.nota || '',
              timestamp: localTs || Date.now(),
            });
            if (!remoteEntry || remoteEntry.best?.item_id !== newItemId) {
              const { error: mutErr } = await favTable
                .upsert([{ usuario_id: user.id, item_id: newItemId, tipo: 'resena_gp' }], { onConflict: 'usuario_id,item_id,tipo' });
              if (mutErr) {
                console.warn('[AuthService] Upsert resena_gp en Supabase:', mutErr.message);
                warnings.push(`No se pudo guardar en Supabase: ${mutErr.message}`);
              } else if (remoteEntry) {
                const superseded = remoteEntry.allItemIds.filter(id => id !== newItemId);
                const delErr = await this._deleteItemsByIds(favTable, user.id, 'resena_gp', superseded);
                if (delErr) warnings.push(`No se pudo limpiar versión previa (resena_gp): ${delErr.message}`);
              }
            }
          }
        }

        for (const [meetingId, remoteEntry] of remoteReviews.entries()) {
          const localRev = localReviews[meetingId];
          const remoteTs = remoteEntry.best?.parsed?.timestamp || 0;
          if (!localRev || remoteTs > (localRev.timestamp || 0)) {
            await LocalStorageManager.guardarCalificacionCarrera?.(
              meetingId,
              remoteEntry.best.parsed.rating,
              remoteEntry.best.parsed.nota,
              remoteEntry.best.parsed.timestamp
            );
          }
        }
      }

      // 5. Reconciliar ajustes de usuario (nunca borrado masivo por tipo)
      const remoteSettingsRows = cloudList.filter(r => r.tipo === 'ajustes_usuario');
      let remoteSettingsParsed = null;
      for (const row of remoteSettingsRows) {
        try {
          const parsed = JSON.parse(row.item_id);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            remoteSettingsParsed = parsed;
          }
        } catch {}
      }

      if (!local.settings.ok) {
        warnings.push(`No se pudo leer localmente (ajustes_usuario): ${local.settings.error}`);
      } else if (!local.settings.present && remoteSettingsParsed) {
        await LocalStorageManager.guardarAjustes?.(remoteSettingsParsed);
        syncedCount += 1;
      } else if (local.settings.value) {
        const newSettingsId = JSON.stringify(local.settings.value);
        syncedCount += 1;
        if (!remoteSettingsRows.some(r => r.item_id === newSettingsId)) {
          const { error: setErr } = await favTable
            .upsert([{ usuario_id: user.id, item_id: newSettingsId, tipo: 'ajustes_usuario' }], { onConflict: 'usuario_id,item_id,tipo' });
          if (setErr) {
            console.warn('[AuthService] Upsert ajustes_usuario en Supabase:', setErr.message);
            warnings.push(`No se pudo guardar en Supabase: ${setErr.message}`);
          } else {
            const superseded = remoteSettingsRows.map(r => r.item_id).filter(id => id !== newSettingsId);
            const delErr = await this._deleteItemsByIds(favTable, user.id, 'ajustes_usuario', superseded);
            if (delErr) warnings.push(`No se pudo limpiar versión previa (ajustes_usuario): ${delErr.message}`);
          }
        }
      }

      if (warnings.length > 0) {
        return { ok: false, error: warnings.join(' | '), count: syncedCount };
      }

      return { ok: true, count: syncedCount };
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
    this._profileSyncedForUid = null;
    await LocalStorageManager.activarEspacioUsuario(null).catch(() => {});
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
    this._profileSyncedForUid = null;
    this.currentUser = {
      id: 'guest_fan',
      nombre: 'Aficionado F1',
      email: null,
      isGuest: true,
      tag: '@f1fan',
    };
    await LocalStorageManager.activarEspacioUsuario(null).catch(() => {});
    await LocalStorageManager.guardarPerfil({ nombre: 'Aficionado F1', tag: '@f1fan' }).catch(() => {});
  }
}

export default new AuthService();
