import { supabase } from './SupabaseClient';
import LocalStorageManager from '../storage/LocalStorageManager';

const AUTH_MUTATION_CANCELLED = Symbol('AUTH_MUTATION_CANCELLED');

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
      nombre: '',
      email: null,
      isGuest: true,
      tag: '',
    };
    this.isAuthenticated = false;
    this.token = null;
    this._profileSyncedForUid = null;
    this._sessionEpoch = 0;
    this._authTransitionId = 0;
    this._getCurrentUserSeq = 0;
    this._committedUserReq = 0;
    this._syncQueueByUid = new Map();
    this._authMutationQueue = Promise.resolve();
    this._logoutPromise = null;
    this._logoutInProgress = false;
    this.profileSyncError = null;
  }

  _enqueueAuthMutation(task) {
    const pending = this._authMutationQueue.then(task);
    this._authMutationQueue = pending.catch(() => {});
    return pending;
  }

  _enqueueSyncForUid(uid, task) {
    const key = String(uid || '');
    const prev = this._syncQueueByUid.get(key) || Promise.resolve();
    const current = prev.then(task);
    const cleanup = current.catch(() => {}).finally(() => {
      if (this._syncQueueByUid.get(key) === cleanup) {
        this._syncQueueByUid.delete(key);
      }
    });
    this._syncQueueByUid.set(key, cleanup);
    return current;
  }

  async _readRemoteProfileName(userId) {
    try {
      const perfilesTable = supabase.from('perfiles');
      if (typeof perfilesTable?.select !== 'function') return null;
      const { data, error } = await perfilesTable.select('nombre').eq('id', userId);
      if (error || !Array.isArray(data) || !data[0]?.nombre) return null;
      const clean = String(data[0].nombre).trim();
      return clean || null;
    } catch {
      return null;
    }
  }

  async getCurrentUser() {
    if (this._logoutInProgress) return this.currentUser;

    const startTransitionId = this._authTransitionId;
    const myReq = ++this._getCurrentUserSeq;
    const isSuperseded = () => (
      this._authTransitionId !== startTransitionId || myReq < this._committedUserReq
    );

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (isSuperseded()) return this.currentUser;

      if (user) {
        const prevUid = this.currentUser?.id;
        const wasAuth = this.isAuthenticated;

        await LocalStorageManager.activarEspacioUsuario(user.id).catch(() => {});
        if (isSuperseded()) return this.currentUser;

        const localProfile = await LocalStorageManager.obtenerPerfil().catch(() => null);
        if (isSuperseded()) return this.currentUser;

        const isGuestInherited = Boolean(localProfile?.fromGuest);
        const metadataName = user.user_metadata?.nombre ? String(user.user_metadata.nombre).trim() : '';
        const remoteDbName = isGuestInherited ? await this._readRemoteProfileName(user.id) : null;
        if (isSuperseded()) return this.currentUser;

        const accountName = remoteDbName || metadataName;
        const localHasCustomName = Boolean(
          localProfile?.nombre
          && localProfile.nombre !== 'Aficionado'
          && localProfile.nombre !== 'Aficionado F1'
        );
        const customOwnName = !isGuestInherited && localHasCustomName ? localProfile.nombre : null;

        const emailName = user.email?.split('@')[0] || 'Usuario';
        const displayName = customOwnName
          || accountName
          || (isGuestInherited && localHasCustomName ? localProfile.nombre : null)
          || emailName;
        const tag = localProfile?.tag && localProfile.tag !== '@f1fan'
          ? localProfile.tag
          : `@${user.email?.split('@')[0] || 'fan'}`;

        if (isGuestInherited && accountName) {
          const guestNick = localHasCustomName && localProfile.nombre !== accountName
            ? localProfile.nombre
            : null;
          const nextApodo = localProfile.apodo || guestNick;
          await LocalStorageManager.guardarPerfil({
            nombre: accountName,
            tag,
            ...(nextApodo ? { apodo: nextApodo } : {}),
          }).catch(() => {});
          if (isSuperseded()) return this.currentUser;
        }

        this._committedUserReq = Math.max(this._committedUserReq, myReq);
        if (!wasAuth || prevUid !== user.id) {
          this._sessionEpoch += 1;
        }
        this.currentUser = {
          id: user.id,
          nombre: displayName,
          email: user.email,
          isGuest: false,
          tag,
        };
        this.isAuthenticated = true;

        if (this._profileSyncedForUid !== user.id && (!isGuestInherited || Boolean(accountName))) {
          const upsertRes = await this._upsertProfileSafe(user.id, this.currentUser.nombre, user.email);
          if (upsertRes.ok && this._authTransitionId === startTransitionId && this.currentUser?.id === user.id) {
            this._profileSyncedForUid = user.id;
          }
        }
        return this.currentUser;
      }
    } catch {
      if (isSuperseded()) return this.currentUser;
      // Si no hay conexión, conservar sesión autenticada en memoria si ya existe
      if (this.isAuthenticated && this.currentUser && !this.currentUser.isGuest && this.currentUser.email) {
        return this.currentUser;
      }
    }

    if (isSuperseded()) return this.currentUser;
    await LocalStorageManager.activarEspacioUsuario(null).catch(() => {});
    if (isSuperseded()) return this.currentUser;

    let guestProfile = null;
    try {
      guestProfile = await LocalStorageManager.obtenerPerfil();
    } catch {}
    if (isSuperseded()) return this.currentUser;

    this._committedUserReq = Math.max(this._committedUserReq, myReq);
    if (this.isAuthenticated) {
      this._sessionEpoch += 1;
    }
    if (guestProfile?.nombre) {
      this.currentUser = {
        id: 'guest_user',
        nombre: guestProfile.nombre,
        email: null,
        isGuest: true,
        tag: guestProfile.tag || '',
      };
    }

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
    const opTransitionId = ++this._authTransitionId;
    this.profileSyncError = null;
    try {
      if (this._logoutPromise) await this._logoutPromise;
      if (this._authTransitionId !== opTransitionId) {
        return { user: this.currentUser, requiresConfirmation: false };
      }
      const authResult = await this._enqueueAuthMutation(() => (
        this._authTransitionId === opTransitionId
          ? supabase.auth.signUp({
            email: cleanEmail,
            password,
            options: { data: { nombre: displayName } }
          })
          : AUTH_MUTATION_CANCELLED
      ));
      if (authResult === AUTH_MUTATION_CANCELLED) {
        return { user: this.currentUser, requiresConfirmation: false };
      }
      const { data, error } = authResult;
      if (error) throw new Error(translateAuthError(error));
      if (this._authTransitionId !== opTransitionId) {
        return { user: this.currentUser, requiresConfirmation: false };
      }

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
        this._sessionEpoch += 1;
        await LocalStorageManager.activarEspacioUsuario(data.user.id).catch(() => {});
        if (this._authTransitionId !== opTransitionId) {
          return { user: this.currentUser, requiresConfirmation: false };
        }
        const existingProfile = await LocalStorageManager.obtenerPerfil().catch(() => null);
        if (this._authTransitionId !== opTransitionId) {
          return { user: this.currentUser, requiresConfirmation: false };
        }
        const finalName = String(nombre || '').trim()
          || (existingProfile?.nombre && existingProfile.nombre !== 'Aficionado' && existingProfile.nombre !== 'Aficionado F1'
            ? existingProfile.nombre
            : displayName);
        const finalTag = existingProfile?.tag && existingProfile.tag !== '@f1fan' ? existingProfile.tag : tag;
        this.currentUser = { ...this.currentUser, nombre: finalName, tag: finalTag };
        await LocalStorageManager.guardarPerfil({
          nombre: finalName,
          tag: finalTag,
          ...(existingProfile?.apodo ? { apodo: existingProfile.apodo } : {}),
        }).catch(() => {});
        if (this._authTransitionId !== opTransitionId) {
          return { user: this.currentUser, requiresConfirmation: false };
        }
        const upsertRes = await this._upsertProfileSafe(data.user.id, finalName, data.user.email);
        if (upsertRes.ok && this._authTransitionId === opTransitionId) {
          this._profileSyncedForUid = data.user.id;
        }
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

    const opTransitionId = ++this._authTransitionId;
    this.profileSyncError = null;
    try {
      if (this._logoutPromise) await this._logoutPromise;
      if (this._authTransitionId !== opTransitionId) return this.currentUser;
      const authResult = await this._enqueueAuthMutation(() => (
        this._authTransitionId === opTransitionId
          ? supabase.auth.signInWithPassword({ email: cleanEmail, password })
          : AUTH_MUTATION_CANCELLED
      ));
      if (authResult === AUTH_MUTATION_CANCELLED) return this.currentUser;
      const { data, error } = authResult;

      if (error) {
        throw new Error(translateAuthError(error));
      }
      if (!data?.user) {
        throw new Error('No se pudo validar tu cuenta en Supabase.');
      }
      if (this._authTransitionId !== opTransitionId) {
        return this.currentUser;
      }

      const emailPrefix = cleanEmail.split('@')[0];
      const metadataName = data.user.user_metadata?.nombre ? String(data.user.user_metadata.nombre).trim() : '';
      const tag = `@${emailPrefix}`;
      this.currentUser = {
        id: data.user.id,
        nombre: metadataName || emailPrefix,
        email: data.user.email,
        isGuest: false,
        tag,
      };
      this.token = data.session?.access_token || null;
      this.isAuthenticated = true;
      this._sessionEpoch += 1;

      await LocalStorageManager.activarEspacioUsuario(data.user.id).catch(() => {});
      if (this._authTransitionId !== opTransitionId) return this.currentUser;

      const existingProfile = await LocalStorageManager.obtenerPerfil().catch(() => null);
      if (this._authTransitionId !== opTransitionId) return this.currentUser;

      const isGuestInherited = Boolean(existingProfile?.fromGuest);
      const remoteDbName = isGuestInherited ? await this._readRemoteProfileName(data.user.id) : null;
      if (this._authTransitionId !== opTransitionId) return this.currentUser;

      const accountName = remoteDbName || metadataName;
      const localHasCustomName = Boolean(
        existingProfile?.nombre
        && existingProfile.nombre !== 'Aficionado'
        && existingProfile.nombre !== 'Aficionado F1'
      );
      const finalTag = existingProfile?.tag && existingProfile.tag !== '@f1fan' ? existingProfile.tag : tag;

      let finalName;
      let shouldUpsertProfile = true;

      if (isGuestInherited && accountName) {
        // La cuenta ya tiene nombre real: prevalece sobre el perfil migrado del invitado.
        finalName = accountName;
        const guestNick = localHasCustomName && existingProfile.nombre !== accountName
          ? existingProfile.nombre
          : null;
        const nextApodo = existingProfile.apodo || guestNick;
        await LocalStorageManager.guardarPerfil({
          nombre: finalName,
          tag: finalTag,
          ...(nextApodo ? { apodo: nextApodo } : {}),
        }).catch(() => {});
        shouldUpsertProfile = !remoteDbName;
      } else if (isGuestInherited && !accountName) {
        // Sin nombre remoto aún: conservar el nombre local de invitado sin pisar 'perfiles' remoto.
        finalName = localHasCustomName ? existingProfile.nombre : emailPrefix;
        await LocalStorageManager.guardarPerfil({
          nombre: finalName,
          tag: finalTag,
          ...(existingProfile?.apodo ? { apodo: existingProfile.apodo } : {}),
          fromGuest: true,
        }).catch(() => {});
        shouldUpsertProfile = false;
      } else {
        const ownCustomName = localHasCustomName ? existingProfile.nombre : null;
        finalName = ownCustomName || accountName || emailPrefix;
        await LocalStorageManager.guardarPerfil({
          nombre: finalName,
          tag: finalTag,
          ...(existingProfile?.apodo ? { apodo: existingProfile.apodo } : {}),
        }).catch(() => {});
      }

      if (this._authTransitionId !== opTransitionId) return this.currentUser;
      this.currentUser = { ...this.currentUser, nombre: finalName, tag: finalTag };

      if (shouldUpsertProfile) {
        const upsertRes = await this._upsertProfileSafe(data.user.id, finalName, data.user.email);
        if (upsertRes.ok && this._authTransitionId === opTransitionId) {
          this._profileSyncedForUid = data.user.id;
        }
      }
    } catch (err) {
      const message = translateAuthError(err);
      console.warn('[AuthService] Error en login:', message);
      throw new Error(message);
    }

    if (this._authTransitionId !== opTransitionId) return this.currentUser;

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
      const res = await supabase.from('perfiles').upsert({ id, nombre, email });
      if (res?.error) {
        this.profileSyncError = String(res.error.message || res.error);
        console.warn('[AuthService] Error en perfiles.upsert:', this.profileSyncError);
        return { ok: false, error: res.error };
      }
      this.profileSyncError = null;
      return { ok: true };
    } catch (err) {
      this.profileSyncError = String(err?.message || err);
      console.warn('[AuthService] Error en perfiles.upsert:', this.profileSyncError);
      return { ok: false, error: err };
    }
  }

  async updateProfileName(nombre) {
    if (!this.isAuthenticated || !this.currentUser?.id || this.currentUser.isGuest) {
      return { ok: false, error: 'Sesión no autenticada.' };
    }
    const cleanName = String(nombre || '').trim();
    if (!cleanName) return { ok: false, error: 'Nombre vacío.' };
    const targetUid = this.currentUser.id;
    this.currentUser = { ...this.currentUser, nombre: cleanName };
    const res = await this._upsertProfileSafe(targetUid, cleanName, this.currentUser.email);
    if (res.ok && this.currentUser?.id === targetUid && this.isAuthenticated) {
      this._profileSyncedForUid = targetUid;
    } else if (this._profileSyncedForUid === targetUid) {
      this._profileSyncedForUid = null;
    }
    return res;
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

      const expectedUid = user.id;
      const syncEpoch = this._sessionEpoch;
      const sessionChanged = () => (
        this._sessionEpoch !== syncEpoch
        || !this.isAuthenticated
        || this.currentUser?.id !== expectedUid
      );
      const abortChanged = () => ({
        ok: false,
        cancelled: true,
        error: 'La sesión activa cambió durante la sincronización.',
      });

      return await this._enqueueSyncForUid(expectedUid, async () => {
        if (sessionChanged()) return abortChanged();

        await LocalStorageManager.activarEspacioUsuario(expectedUid);
        if (sessionChanged()) return abortChanged();

        // 1. Recuperar primero los registros remotos antes de fusionar o decidir cambios
        const favTable = supabase.from('favoritos');
        const { data: cloudRecords, error: fetchErr } = await favTable
          .select('item_id, tipo')
          .eq('usuario_id', expectedUid);

        if (fetchErr || !Array.isArray(cloudRecords)) {
          throw fetchErr || new Error('No se pudo recuperar el estado completo desde Supabase.');
        }
        if (sessionChanged()) return abortChanged();
        const cloudList = cloudRecords;

      // 2. Leer estado local estricto por dominio (sin convertir errores de lectura en vacíos)
      const local = await LocalStorageManager.obtenerEstadoSincronizacion(expectedUid);
      if (sessionChanged()) return abortChanged();
      const warnings = [];
      let syncedCount = 0;

      // 3. Reconciliar colecciones base (piloto, escuderia, carrera_vista)
      const baseDomains = [
        {
          tipo: 'piloto',
          state: local.drivers,
          addLocal: async id => {
            const ok = await LocalStorageManager.guardarFavorito(id, undefined, expectedUid);
            if (!ok) throw new Error(`No se pudo guardar localmente piloto ${id}.`);
          },
        },
        {
          tipo: 'escuderia',
          state: local.teams,
          addLocal: async id => {
            const current = await LocalStorageManager.obtenerEscuderiasFavoritas();
            if (!current.includes(id)) {
              const updated = await LocalStorageManager.toggleEscuderiaFavorita(id, expectedUid);
              if (!Array.isArray(updated) || !updated.includes(id)) {
                throw new Error(`No se pudo guardar localmente escudería ${id}.`);
              }
            }
          },
        },
        {
          tipo: 'carrera_vista',
          state: local.watched,
          addLocal: async id => {
            const current = await LocalStorageManager.obtenerCarrerasVistas();
            if (!current.includes(id)) {
              const updated = await LocalStorageManager.toggleCarreraVista(id, expectedUid);
              if (!Array.isArray(updated) || !updated.includes(id)) {
                throw new Error(`No se pudo guardar localmente carrera vista ${id}.`);
              }
            }
          },
        },
      ];

      for (const { tipo, state, addLocal } of baseDomains) {
        if (sessionChanged()) return abortChanged();
        if (!state.ok) {
          warnings.push(`No se pudo leer localmente (${tipo}): ${state.error}`);
          continue;
        }
        const localIds = state.value.map(id => String(id));
        const localSet = new Set(localIds);
        const remoteIds = new Set(cloudList.filter(r => r.tipo === tipo).map(r => String(r.item_id)));

        const toInsert = localIds
          .filter(id => !remoteIds.has(id))
          .map(id => ({ usuario_id: expectedUid, item_id: id, tipo }));
        if (toInsert.length > 0) {
          if (sessionChanged()) return abortChanged();
          const { error: upsertErr } = await favTable
            .upsert(toInsert, { onConflict: 'usuario_id,item_id,tipo' });
          if (upsertErr) {
            console.warn('[AuthService] Upsert en Supabase:', upsertErr.message);
            warnings.push(`No se pudo guardar (${tipo}) en Supabase: ${upsertErr.message}`);
          }
        }

        // Solo eliminar en remoto cuando la colección local existe explícitamente (state.present === true).
        // Si nunca se creó localmente (state.present === false), se restaura desde la nube sin borrar.
        if (replaceRemote && state.present) {
          if (sessionChanged()) return abortChanged();
          const staleIds = [...remoteIds].filter(id => !localSet.has(id));
          const delErr = await this._deleteItemsByIds(favTable, expectedUid, tipo, staleIds);
          if (delErr) {
            console.warn('[AuthService] Delete en Supabase:', delErr.message);
            warnings.push(`No se pudo eliminar (${tipo}) en Supabase: ${delErr.message}`);
          }
          syncedCount += localIds.length;
        } else {
          for (const remoteId of remoteIds) {
            if (!localSet.has(remoteId)) {
              if (sessionChanged()) return abortChanged();
              try {
                await addLocal(remoteId);
              } catch (localErr) {
                warnings.push(localErr.message || `No se pudo guardar localmente (${tipo}).`);
              }
            }
          }
          syncedCount += new Set([...localIds, ...remoteIds]).size;
        }
      }

      if (sessionChanged()) return abortChanged();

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
          if (sessionChanged()) return abortChanged();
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
                .upsert([{ usuario_id: expectedUid, item_id: newItemId, tipo: 'resena_gp' }], { onConflict: 'usuario_id,item_id,tipo' });
              if (mutErr) {
                console.warn('[AuthService] Upsert resena_gp en Supabase:', mutErr.message);
                warnings.push(`No se pudo guardar en Supabase: ${mutErr.message}`);
              } else if (remoteEntry) {
                const superseded = remoteEntry.allItemIds.filter(id => id !== newItemId);
                const delErr = await this._deleteItemsByIds(favTable, expectedUid, 'resena_gp', superseded);
                if (delErr) warnings.push(`No se pudo limpiar versión previa (resena_gp): ${delErr.message}`);
              }
            }
          }
        }

        for (const [meetingId, remoteEntry] of remoteReviews.entries()) {
          if (sessionChanged()) return abortChanged();
          const localRev = localReviews[meetingId];
          const remoteTs = remoteEntry.best?.parsed?.timestamp || 0;
          if (!localRev || remoteTs > (localRev.timestamp || 0)) {
            const saved = await LocalStorageManager.guardarCalificacionCarrera?.(
              meetingId,
              remoteEntry.best.parsed.rating,
              remoteEntry.best.parsed.nota,
              remoteEntry.best.parsed.timestamp,
              expectedUid,
              Number(localRev?.timestamp) || 0
            );
            if (!saved) {
              warnings.push(`No se pudo guardar localmente la reseña (${meetingId}).`);
            }
          }
        }
      }

      if (sessionChanged()) return abortChanged();

      // 5. Reconciliar ajustes de usuario (nunca borrado masivo por tipo)
      const remoteSettingsRows = cloudList.filter(r => r.tipo === 'ajustes_usuario');
      let remoteBest = null;
      for (const row of remoteSettingsRows) {
        try {
          const parsed = JSON.parse(row.item_id);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const { updatedAt: rawTs, ...cleanSettings } = parsed;
            const ts = Number.isFinite(Number(rawTs)) ? Number(rawTs) : 0;
            if (!remoteBest || ts >= remoteBest.updatedAt) {
              remoteBest = { item_id: row.item_id, settings: cleanSettings, updatedAt: ts };
            }
          }
        } catch {}
      }

      if (!local.settings.ok) {
        warnings.push(`No se pudo leer localmente (ajustes_usuario): ${local.settings.error}`);
      } else if (!local.settings.present && remoteBest) {
        const savedSettings = await LocalStorageManager.guardarAjustes?.(
          remoteBest.settings,
          expectedUid,
          remoteBest.updatedAt,
          local.settings.updatedAt || 0
        );
        if (!savedSettings) {
          warnings.push('Los ajustes locales cambiaron o no se pudieron guardar durante la sincronización.');
        }
        syncedCount += 1;
      } else if (remoteBest && remoteBest.updatedAt > (local.settings.updatedAt || 0)) {
        const savedSettings = await LocalStorageManager.guardarAjustes?.(
          remoteBest.settings,
          expectedUid,
          remoteBest.updatedAt,
          local.settings.updatedAt || 0
        );
        if (!savedSettings) {
          warnings.push('Los ajustes locales cambiaron o no se pudieron actualizar durante la sincronización.');
        } else {
          const superseded = remoteSettingsRows.map(r => r.item_id).filter(id => id !== remoteBest.item_id);
          const delErr = await this._deleteItemsByIds(favTable, expectedUid, 'ajustes_usuario', superseded);
          if (delErr) warnings.push(`No se pudo limpiar versión previa (ajustes_usuario): ${delErr.message}`);
        }
        syncedCount += 1;
      } else if (local.settings.value) {
        const localUpdatedAt = Number(local.settings.updatedAt) || 0;
        const payload = localUpdatedAt > 0
          ? { ...local.settings.value, updatedAt: localUpdatedAt }
          : local.settings.value;
        const newSettingsId = JSON.stringify(payload);
        syncedCount += 1;
        if (!remoteSettingsRows.some(r => r.item_id === newSettingsId)) {
          const { error: setErr } = await favTable
            .upsert([{ usuario_id: expectedUid, item_id: newSettingsId, tipo: 'ajustes_usuario' }], { onConflict: 'usuario_id,item_id,tipo' });
          if (setErr) {
            console.warn('[AuthService] Upsert ajustes_usuario en Supabase:', setErr.message);
            warnings.push(`No se pudo guardar en Supabase: ${setErr.message}`);
          } else {
            const superseded = remoteSettingsRows.map(r => r.item_id).filter(id => id !== newSettingsId);
            const delErr = await this._deleteItemsByIds(favTable, expectedUid, 'ajustes_usuario', superseded);
            if (delErr) warnings.push(`No se pudo limpiar versión previa (ajustes_usuario): ${delErr.message}`);
          }
        }
      }

      if (sessionChanged()) return abortChanged();
      if (warnings.length > 0) {
        return { ok: false, error: warnings.join(' | '), count: syncedCount };
      }

      return { ok: true, count: syncedCount };
      });
    } catch (err) {
      console.warn('[AuthService] Error en sincronización con Supabase:', err.message);
      return { ok: false, error: err.message };
    }
  }

  async loginAsGuest() {
    const opTransitionId = ++this._authTransitionId;
    this._sessionEpoch += 1;
    this.isAuthenticated = false;
    this.token = null;
    this._profileSyncedForUid = null;
    this.currentUser = {
      id: 'guest_fan',
      nombre: '',
      email: null,
      isGuest: true,
      tag: '',
    };
    await LocalStorageManager.activarEspacioUsuario(null).catch(() => {});
    if (this._authTransitionId === opTransitionId) {
      await LocalStorageManager.guardarPerfil({ nombre: '', tag: '' }).catch(() => {});
    }
    return this.currentUser;
  }

  async logout() {
    const opTransitionId = ++this._authTransitionId;
    this._sessionEpoch += 1;
    this._logoutInProgress = true;
    this.isAuthenticated = false;
    this.token = null;
    this._profileSyncedForUid = null;
    this.profileSyncError = null;
    this.currentUser = {
      id: 'guest_fan',
      nombre: '',
      email: null,
      isGuest: true,
      tag: '',
    };

    const logoutPromise = (async () => {
      const signOutPromise = this._enqueueAuthMutation(() => supabase.auth.signOut());
      let guestScopeReady = false;
      try {
        await LocalStorageManager.activarEspacioUsuario(null);
        guestScopeReady = true;
      } catch (err) {
        console.warn('[AuthService] No se pudo activar el espacio invitado:', err?.message || err);
      }

      if (guestScopeReady && this._authTransitionId === opTransitionId) {
        const savedProfile = await LocalStorageManager.guardarPerfil({
          nombre: '',
          tag: '',
        });
        if (!savedProfile) {
          console.warn('[AuthService] No se pudo guardar el perfil invitado al cerrar sesión.');
        }
      }

      try {
        const res = await signOutPromise;
        if (res?.error) {
          console.warn('[AuthService] Error en signOut:', res.error.message || res.error);
        }
      } catch (err) {
        console.warn('[AuthService] Error en signOut:', err?.message || err);
      }
    })();

    this._logoutPromise = logoutPromise;
    try {
      await logoutPromise;
    } finally {
      if (this._logoutPromise === logoutPromise) {
        this._logoutPromise = null;
        this._logoutInProgress = false;
      }
    }
  }
}

export default new AuthService();
