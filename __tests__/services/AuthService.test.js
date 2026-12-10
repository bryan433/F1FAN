import AsyncStorage from '@react-native-async-storage/async-storage';
import AuthService from '../../src/core/services/AuthService';
import LocalStorageManager from '../../src/core/storage/LocalStorageManager';
import { supabase } from '../../src/core/services/SupabaseClient';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('AuthService', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await LocalStorageManager.activarEspacioUsuario(null);
    AuthService.isAuthenticated = false;
    AuthService.token = null;
    AuthService._profileSyncedForUid = null;
    AuthService._sessionEpoch = 0;
    AuthService._authTransitionId = 0;
    AuthService._getCurrentUserSeq = 0;
    AuthService._committedUserReq = 0;
    AuthService._syncQueueByUid = new Map();
    AuthService._authMutationQueue = Promise.resolve();
    AuthService._logoutPromise = null;
    AuthService._logoutInProgress = false;
    AuthService.profileSyncError = null;
    AuthService.currentUser = {
      id: 'guest_user',
      nombre: 'Aficionado',
      email: null,
      isGuest: true,
      tag: '@f1fan',
    };
    await AsyncStorage.clear();
  });

  test('rechaza el inicio de sesión cuando Supabase devuelve credenciales inválidas (sin fallback falso)', async () => {
    jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials' },
    });

    await expect(AuthService.login('usuario@f1fan.cl', 'clave-mala')).rejects.toThrow(
      'Correo o contraseña incorrectos.'
    );
    expect(AuthService.isAuthenticated).toBe(false);
  });

  test('inicia sesión correctamente cuando Supabase valida el usuario', async () => {
    jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: {
        user: { id: 'uid-123', email: 'bryan@f1fan.cl', user_metadata: { nombre: 'Bryan Ahumada' } },
        session: { access_token: 'jwt-abc' },
      },
      error: null,
    });
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-123', email: 'bryan@f1fan.cl', user_metadata: { nombre: 'Bryan Ahumada' } } },
    });
    const queryMock = {
      upsert: jest.fn().mockResolvedValue({ error: null }),
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockResolvedValue({ data: [], error: null }),
    };
    jest.spyOn(supabase, 'from').mockReturnValue(queryMock);

    const user = await AuthService.login('bryan@f1fan.cl', 'SuperClave123');
    expect(user.id).toBe('uid-123');
    expect(user.nombre).toBe('Bryan Ahumada');
    expect(user.isGuest).toBe(false);
    expect(AuthService.isAuthenticated).toBe(true);
  });

  test('signUp informa requiresConfirmation cuando Supabase exige confirmar correo', async () => {
    jest.spyOn(supabase.auth, 'signUp').mockResolvedValue({
      data: { user: { id: 'uid-nuevo', email: 'nuevo@f1fan.cl' }, session: null },
      error: null,
    });

    const result = await AuthService.signUp('nuevo@f1fan.cl', 'Clave123', 'Nuevo Fan');
    expect(result.requiresConfirmation).toBe(true);
  });

  test('sincroniza reseñas de GP y ajustes locales con Supabase bidireccionalmente sin borrados masivos', async () => {
    await AsyncStorage.setItem(
      '@f1fan_race_reviews',
      JSON.stringify({ '2026_1': { rating: 5, nota: 'Carrerón', timestamp: 1000 } })
    );
    await AsyncStorage.setItem(
      '@f1fan_user_settings',
      JSON.stringify({ unidades: 'mph', modoExperto: true, evitarSpoilers: false })
    );

    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-sync', email: 'sync@f1fan.cl' } },
    });

    const upsertedRows = [];
    const deleteFn = jest.fn(() => ({
      eq: jest.fn(() => ({
        eq: jest.fn(() => ({
          in: jest.fn().mockResolvedValue({ error: null }),
        })),
      })),
    }));
    const favTableMock = {
      delete: deleteFn,
      upsert: jest.fn(async (rows) => {
        upsertedRows.push(...rows);
        return { error: null };
      }),
      select: jest.fn(() => ({
        eq: jest.fn().mockResolvedValue({
          data: [
            {
              tipo: 'resena_gp',
              item_id: JSON.stringify({ id: '2026_2', rating: 4, nota: 'Buena estrategia', timestamp: 2000 }),
            },
            {
              tipo: 'ajustes_usuario',
              item_id: JSON.stringify({ unidades: 'mph', modoExperto: true, evitarSpoilers: true }),
            },
          ],
          error: null,
        }),
      })),
    };

    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table === 'favoritos') return favTableMock;
      return { upsert: jest.fn().mockResolvedValue({ error: null }) };
    });

    const res = await AuthService.sincronizarFavoritosConSupabase();
    expect(res.ok).toBe(true);
    expect(upsertedRows.some((r) => r.tipo === 'resena_gp' && r.item_id.includes('"2026_1"'))).toBe(true);
    expect(upsertedRows.some((r) => r.tipo === 'ajustes_usuario' && r.item_id.includes('"mph"'))).toBe(true);

    const reviewsAfter = await LocalStorageManager.obtenerCalificacionesCarreras();
    expect(reviewsAfter['2026_1'].rating).toBe(5);
    expect(reviewsAfter['2026_2'].rating).toBe(4);
    const settingsAfter = await LocalStorageManager.obtenerAjustes();
    expect(settingsAfter.unidades).toBe('mph');
    expect(settingsAfter.evitarSpoilers).toBe(false);
  });

  test('login funciona cuando supabase.from().upsert() devuelve un Thenable sin .catch() (Postgrest v2)', async () => {
    jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: {
        user: { id: 'uid-then', email: 'then@f1fan.cl', user_metadata: { nombre: 'Then User' } },
        session: { access_token: 'jwt-then' },
      },
      error: null,
    });
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-then', email: 'then@f1fan.cl', user_metadata: { nombre: 'Then User' } } },
    });
    const postgrestThenable = () => ({ then: (resolve) => Promise.resolve({ data: [], error: null }).then(resolve) });
    jest.spyOn(supabase, 'from').mockImplementation(() => ({
      upsert: jest.fn(() => postgrestThenable()),
      select: jest.fn(() => ({ eq: jest.fn(() => postgrestThenable()) })),
    }));

    const user = await AuthService.login('then@f1fan.cl', 'SuperClave123');
    expect(user.email).toBe('then@f1fan.cl');
    expect(AuthService.isAuthenticated).toBe(true);
  });

  test('sincronizarFavoritosConSupabase({ replaceRemote: true }) elimina bajas locales en Supabase sin reponer escuderías quitadas', async () => {
    await AsyncStorage.setItem('@f1fan_favorite_teams', '[]');
    await AsyncStorage.setItem(
      '@f1fan_race_reviews',
      JSON.stringify({ '2026:1': { rating: 5, nota: 'Gran carrera', timestamp: 3000 } })
    );

    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-del', email: 'del@f1fan.cl' } },
    });

    const deletedCalls = [];
    const upsertedRows = [];
    const favTableMock = {
      delete: jest.fn(() => ({
        eq: jest.fn((col1, val1) => ({
          eq: jest.fn((col2, val2) => ({
            in: jest.fn(async (_col3, ids) => {
              deletedCalls.push({ [col1]: val1, [col2]: val2, ids });
              return { error: null };
            }),
          })),
        })),
      })),
      upsert: jest.fn(async (rows) => {
        upsertedRows.push(...rows);
        return { error: null };
      }),
      select: jest.fn(() => ({
        eq: jest.fn().mockResolvedValue({
          data: [
            { tipo: 'escuderia', item_id: 'mercedes' },
            { tipo: 'escuderia', item_id: 'mclaren' },
          ],
          error: null,
        }),
      })),
    };

    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table === 'favoritos') return favTableMock;
      return { upsert: jest.fn().mockResolvedValue({ error: null }) };
    });

    const res = await AuthService.sincronizarFavoritosConSupabase({ replaceRemote: true });
    expect(res.ok).toBe(true);
    expect(deletedCalls).toEqual([{ usuario_id: 'uid-del', tipo: 'escuderia', ids: ['mercedes', 'mclaren'] }]);
    expect(upsertedRows.some((r) => r.tipo === 'resena_gp' && r.item_id.includes('"2026:1"'))).toBe(true);
    expect(await LocalStorageManager.obtenerEscuderiasFavoritas()).toEqual([]);
  });

  test('sincronizarFavoritosConSupabase({ replaceRemote: true }) reporta error visible cuando Supabase rechaza delete o upsert por RLS', async () => {
    await AsyncStorage.setItem('@f1fan_favorite_teams', '[]');
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-rls', email: 'rls@f1fan.cl' } },
    });

    const favTableMock = {
      delete: jest.fn(() => ({
        eq: jest.fn(() => ({
          eq: jest.fn(() => ({
            in: jest.fn().mockResolvedValue({ error: { message: 'new row violates row-level security policy' } }),
          })),
        })),
      })),
      upsert: jest.fn().mockResolvedValue({ error: null }),
      select: jest.fn(() => ({
        eq: jest.fn().mockResolvedValue({
          data: [{ tipo: 'escuderia', item_id: 'mercedes' }],
          error: null,
        }),
      })),
    };
    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table === 'favoritos') return favTableMock;
      return { upsert: jest.fn().mockResolvedValue({ error: null }) };
    });

    const res = await AuthService.sincronizarFavoritosConSupabase({ replaceRemote: true });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('row-level security');
  });

  test('aisla datos privados por usuario: A cierra sesión, B inicia sesión y no hereda favoritos ni reseñas de A', async () => {
    const cloudByUser = { 'uid-A': [], 'uid-B': [] };
    let activeUser = { id: 'uid-A', email: 'a@f1fan.cl', user_metadata: { nombre: 'Usuario A' } };

    jest.spyOn(supabase.auth, 'signInWithPassword').mockImplementation(async ({ email }) => {
      activeUser = email.startsWith('a@')
        ? { id: 'uid-A', email: 'a@f1fan.cl', user_metadata: { nombre: 'Usuario A' } }
        : { id: 'uid-B', email: 'b@f1fan.cl', user_metadata: { nombre: 'Usuario B' } };
      return { data: { user: activeUser, session: { access_token: `jwt-${activeUser.id}` } }, error: null };
    });
    jest.spyOn(supabase.auth, 'getUser').mockImplementation(async () => ({ data: { user: activeUser } }));
    jest.spyOn(supabase.auth, 'signOut').mockImplementation(async () => { activeUser = null; });

    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table !== 'favoritos') return { upsert: jest.fn().mockResolvedValue({ error: null }) };
      return {
        select: jest.fn(() => ({
          eq: jest.fn(async (_col, uid) => ({ data: cloudByUser[uid] || [], error: null })),
        })),
        upsert: jest.fn(async (rows) => {
          for (const row of rows) {
            const list = cloudByUser[row.usuario_id];
            if (!list.some(r => r.tipo === row.tipo && r.item_id === row.item_id)) list.push(row);
          }
          return { error: null };
        }),
        delete: jest.fn(() => ({
          eq: jest.fn((_c1, uid) => ({
            eq: jest.fn((_c2, tipo) => ({
              in: jest.fn(async (_c3, ids) => {
                cloudByUser[uid] = (cloudByUser[uid] || []).filter(r => !(r.tipo === tipo && ids.includes(r.item_id)));
                return { error: null };
              }),
            })),
          })),
        })),
      };
    });

    // Usuario A inicia sesión y guarda sus datos privados
    await AuthService.login('a@f1fan.cl', 'Clave123');
    await LocalStorageManager.guardarFavorito('leclerc');
    await LocalStorageManager.guardarCalificacionCarrera('2026:1', 5, 'Nota privada de A');
    await AuthService.sincronizarFavoritosConSupabase({ replaceRemote: true });
    expect(cloudByUser['uid-A'].some(r => r.item_id === 'leclerc')).toBe(true);

    // Usuario A cierra sesión -> modo invitado limpio
    await AuthService.logout();
    expect(await LocalStorageManager.obtenerFavoritos()).toEqual([]);
    expect(await LocalStorageManager.obtenerCalificacionesCarreras()).toEqual({});

    // Usuario B inicia sesión en el mismo dispositivo -> cero mezcla con A
    await AuthService.login('b@f1fan.cl', 'Clave123');
    expect(cloudByUser['uid-B']).toEqual([]);
    expect(await LocalStorageManager.obtenerFavoritos()).toEqual([]);
    expect(await LocalStorageManager.obtenerCalificacionesCarreras()).toEqual({});
  });

  test('iniciar sesión en dispositivo nuevo sin reseñas locales preserva reseñas y ajustes de Supabase sin borrarlos', async () => {
    const remoteReviewId = JSON.stringify({ id: '2026:5', rating: 5, nota: 'Histórica', timestamp: 5000 });
    const remoteSettingsId = JSON.stringify({ modoExperto: true, evitarSpoilers: true, unidades: 'mph', horaChilenaActivada: true });

    jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: {
        user: { id: 'uid-new-device', email: 'new@f1fan.cl', user_metadata: { nombre: 'Fan' } },
        session: { access_token: 'jwt-nd' },
      },
      error: null,
    });
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-new-device', email: 'new@f1fan.cl', user_metadata: { nombre: 'Fan' } } },
    });

    const deleteSpy = jest.fn();
    const upserted = [];
    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table !== 'favoritos') return { upsert: jest.fn().mockResolvedValue({ error: null }) };
      return {
        select: jest.fn(() => ({
          eq: jest.fn().mockResolvedValue({
            data: [
              { tipo: 'resena_gp', item_id: remoteReviewId },
              { tipo: 'ajustes_usuario', item_id: remoteSettingsId },
            ],
            error: null,
          }),
        })),
        upsert: jest.fn(async (rows) => { upserted.push(...rows); return { error: null }; }),
        delete: deleteSpy,
      };
    });

    await AuthService.login('new@f1fan.cl', 'Clave123');
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(upserted.some(r => r.tipo === 'ajustes_usuario')).toBe(false);
    expect((await LocalStorageManager.obtenerCalificacionesCarreras())['2026:5'].nota).toBe('Histórica');
    expect((await LocalStorageManager.obtenerAjustes()).modoExperto).toBe(true);
  });

  test('si falla la lectura local de AsyncStorage, no elimina favoritos remotos y devuelve ok: false', async () => {
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-err', email: 'err@f1fan.cl' } },
    });
    await LocalStorageManager.activarEspacioUsuario('uid-err');

    const deleteSpy = jest.fn();
    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table !== 'favoritos') return { upsert: jest.fn().mockResolvedValue({ error: null }) };
      return {
        select: jest.fn(() => ({
          eq: jest.fn().mockResolvedValue({
            data: [{ tipo: 'piloto', item_id: '81' }],
            error: null,
          }),
        })),
        upsert: jest.fn().mockResolvedValue({ error: null }),
        delete: deleteSpy,
      };
    });

    const prevImpl = AsyncStorage.getItem.getMockImplementation();
    const getItemSpy = jest.spyOn(AsyncStorage, 'getItem').mockImplementation(async (key) => {
      if (String(key).includes('favorite_drivers')) throw new Error('Error de disco');
      return prevImpl ? prevImpl(key) : null;
    });

    const res = await AuthService.sincronizarFavoritosConSupabase({ replaceRemote: true });
    getItemSpy.mockImplementation(prevImpl);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('No se pudo leer localmente (piloto)');
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  test('sincronización retrasada de usuario A se cancela si usuario B inicia sesión antes de completar (B2)', async () => {
    let resolveSelectA;
    let notifySelectStarted;
    const selectStarted = new Promise((resolve) => {
      notifySelectStarted = resolve;
    });

    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-A-delay', email: 'a@f1fan.cl' } },
    });
    await LocalStorageManager.activarEspacioUsuario('uid-A-delay');

    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table !== 'favoritos') return { upsert: jest.fn().mockResolvedValue({ error: null }) };
      return {
        select: jest.fn(() => ({
          eq: jest.fn((col, uid) => {
            if (uid === 'uid-A-delay') {
              notifySelectStarted();
              return new Promise((resolve) => {
                resolveSelectA = resolve;
              });
            }
            return Promise.resolve({ data: [], error: null });
          }),
        })),
        upsert: jest.fn().mockResolvedValue({ error: null }),
        delete: jest.fn(),
      };
    });

    const syncA = AuthService.sincronizarFavoritosConSupabase();
    await selectStarted;

    jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: {
        user: { id: 'uid-B-fast', email: 'b@f1fan.cl', user_metadata: { nombre: 'User B' } },
        session: { access_token: 'jwt-B' },
      },
      error: null,
    });
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-B-fast', email: 'b@f1fan.cl', user_metadata: { nombre: 'User B' } } },
    });
    await AuthService.login('b@f1fan.cl', 'Clave123');

    resolveSelectA({
      data: [
        { tipo: 'piloto', item_id: '44' },
        { tipo: 'resena_gp', item_id: JSON.stringify({ id: '2026:1', rating: 5, nota: 'De A', timestamp: 9000 }) },
      ],
      error: null,
    });

    const resA = await syncA;
    expect(resA.ok).toBe(false);
    expect(resA.cancelled).toBe(true);
    expect(await LocalStorageManager.obtenerFavoritos()).toEqual([]);
    expect(await LocalStorageManager.obtenerCalificacionesCarreras()).toEqual({});
  });

  test('con replaceRemote: true, colecciones locales inexistentes (present: false) restauran favoritos en vez de borrarlos (B3)', async () => {
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-present-false', email: 'pf@f1fan.cl' } },
    });
    await LocalStorageManager.activarEspacioUsuario('uid-present-false');

    const deleteSpy = jest.fn();
    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table !== 'favoritos') return { upsert: jest.fn().mockResolvedValue({ error: null }) };
      return {
        select: jest.fn(() => ({
          eq: jest.fn().mockResolvedValue({
            data: [
              { tipo: 'piloto', item_id: '81' },
              { tipo: 'escuderia', item_id: 'ferrari' },
              { tipo: 'carrera_vista', item_id: '2026:2' },
            ],
            error: null,
          }),
        })),
        upsert: jest.fn().mockResolvedValue({ error: null }),
        delete: deleteSpy,
      };
    });

    const res = await AuthService.sincronizarFavoritosConSupabase({ replaceRemote: true });
    expect(res.ok).toBe(true);
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(await LocalStorageManager.obtenerFavoritos()).toContain(81);
    expect(await LocalStorageManager.obtenerEscuderiasFavoritas()).toContain('ferrari');
    expect(await LocalStorageManager.obtenerCarrerasVistas()).toContain('2026:2');
  });

  test('si falla la escritura local de cualquier dominio durante la sincronización, devuelve ok: false (B3)', async () => {
    const domains = [
      { keyFrag: 'favorite_drivers', row: { tipo: 'piloto', item_id: '16' } },
      { keyFrag: 'favorite_teams', row: { tipo: 'escuderia', item_id: 'mclaren' } },
      { keyFrag: 'watched_races', row: { tipo: 'carrera_vista', item_id: '2026:3' } },
      { keyFrag: 'race_reviews', row: { tipo: 'resena_gp', item_id: JSON.stringify({ id: '2026:3', rating: 4, nota: 'Boa', timestamp: 2000 }) } },
      { keyFrag: 'settings', row: { tipo: 'ajustes_usuario', item_id: JSON.stringify({ modoExperto: true }) } },
    ];

    for (let i = 0; i < domains.length; i += 1) {
      const uid = `uid-write-fail-${i}`;
      jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
        data: { user: { id: uid, email: `wf${i}@f1fan.cl` } },
      });
      await LocalStorageManager.activarEspacioUsuario(uid);

      jest.spyOn(supabase, 'from').mockImplementation((table) => {
        if (table !== 'favoritos') return { upsert: jest.fn().mockResolvedValue({ error: null }) };
        return {
          select: jest.fn(() => ({
            eq: jest.fn().mockResolvedValue({ data: [domains[i].row], error: null }),
          })),
          upsert: jest.fn().mockResolvedValue({ error: null }),
          delete: jest.fn(() => ({ in: jest.fn(() => ({ eq: jest.fn().mockResolvedValue({ error: null }) })) })),
        };
      });

      const prevSetImpl = AsyncStorage.setItem.getMockImplementation();
      const setItemSpy = jest.spyOn(AsyncStorage, 'setItem').mockImplementation(async (key, val) => {
        if (String(key).includes(domains[i].keyFrag)) throw new Error('Disk full');
        return prevSetImpl ? prevSetImpl(key, val) : undefined;
      });

      try {
        const res = await AuthService.sincronizarFavoritosConSupabase();
        expect(res.ok).toBe(false);
      } finally {
        setItemSpy.mockImplementation(prevSetImpl);
      }
    }
  });

  test('la migración desde invitado conserva el perfil personalizado sin dejarlo en invitado', async () => {
    await LocalStorageManager.activarEspacioUsuario(null);
    await LocalStorageManager.guardarPerfil({ nombre: 'Carlos Invitado', apodo: '@carlosf1' });

    jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: {
        user: { id: 'uid-migrated-prof', email: 'carlos@f1fan.cl', user_metadata: {} },
        session: { access_token: 'jwt-mp' },
      },
      error: null,
    });
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-migrated-prof', email: 'carlos@f1fan.cl', user_metadata: {} } },
    });
    jest.spyOn(supabase, 'from').mockImplementation(() => ({
      select: jest.fn(() => ({ eq: jest.fn().mockResolvedValue({ data: [], error: null }) })),
      upsert: jest.fn().mockResolvedValue({ error: null }),
    }));

    await AuthService.login('carlos@f1fan.cl', 'Clave123');
    const perfilUsuario = await LocalStorageManager.obtenerPerfil();
    expect(perfilUsuario.nombre).toBe('Carlos Invitado');
    expect(perfilUsuario.apodo).toBe('@carlosf1');
    expect(await AsyncStorage.getItem(LocalStorageManager.USER_PROFILE_KEY)).toBeNull();

    await AuthService.logout();
    const perfilInvitado = await LocalStorageManager.obtenerPerfil();
    expect(perfilInvitado.nombre).not.toBe('Carlos Invitado');
  });

  test('una respuesta tardía de getCurrentUser() para A no reactiva su scope después de iniciar sesión como B', async () => {
    let resolveGetUserA;
    let notifyGetUserStarted;
    const getUserStarted = new Promise((resolve) => { notifyGetUserStarted = resolve; });

    jest.spyOn(supabase.auth, 'getUser').mockImplementation(() => {
      notifyGetUserStarted();
      return new Promise((resolve) => { resolveGetUserA = resolve; });
    });

    const pendingA = AuthService.getCurrentUser();
    await getUserStarted;

    jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: {
        user: { id: 'uid-B-current', email: 'b@f1fan.cl', user_metadata: { nombre: 'Usuario B' } },
        session: { access_token: 'jwt-B' },
      },
      error: null,
    });
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-B-current', email: 'b@f1fan.cl', user_metadata: { nombre: 'Usuario B' } } },
    });
    jest.spyOn(supabase, 'from').mockImplementation(() => ({
      select: jest.fn(() => ({ eq: jest.fn().mockResolvedValue({ data: [], error: null }) })),
      upsert: jest.fn().mockResolvedValue({ error: null }),
    }));

    await AuthService.login('b@f1fan.cl', 'Clave123');
    expect(AuthService.currentUser.id).toBe('uid-B-current');
    expect(LocalStorageManager._storageScope).toBe('uid-B-current');

    resolveGetUserA({
      data: { user: { id: 'uid-A-stale', email: 'a@f1fan.cl', user_metadata: { nombre: 'Usuario A' } } },
    });
    const resultA = await pendingA;
    expect(resultA.id).toBe('uid-B-current');
    expect(AuthService.currentUser.id).toBe('uid-B-current');
    expect(LocalStorageManager._storageScope).toBe('uid-B-current');
  });

  test('logout() invalida de inmediato la sesión local y cancela sincronizaciones en vuelo aunque signOut() demore', async () => {
    let resolveSelectA;
    let notifySelectStarted;
    const selectStarted = new Promise((resolve) => { notifySelectStarted = resolve; });
    let resolveSignOut;
    let notifySignOutStarted;
    const signOutStarted = new Promise((resolve) => { notifySignOutStarted = resolve; });

    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-logout-race', email: 'a@f1fan.cl' } },
    });
    jest.spyOn(supabase.auth, 'signOut').mockImplementation(() => {
      notifySignOutStarted();
      return new Promise((resolve) => { resolveSignOut = resolve; });
    });

    const upsertSpy = jest.fn().mockResolvedValue({ error: null });
    const deleteSpy = jest.fn();
    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table !== 'favoritos') return { upsert: jest.fn().mockResolvedValue({ error: null }) };
      return {
        select: jest.fn(() => ({
          eq: jest.fn(() => {
            notifySelectStarted();
            return new Promise((resolve) => { resolveSelectA = resolve; });
          }),
        })),
        upsert: upsertSpy,
        delete: deleteSpy,
      };
    });

    await LocalStorageManager.activarEspacioUsuario('uid-logout-race');
    await LocalStorageManager.guardarFavorito(1, { idPiloto: 1, codigo: 'VER' });

    const syncPromise = AuthService.sincronizarFavoritosConSupabase({ replaceRemote: true });
    await selectStarted;

    const logoutPromise = AuthService.logout();
    expect(AuthService.isAuthenticated).toBe(false);
    expect(AuthService.currentUser.isGuest).toBe(true);

    resolveSelectA({ data: [{ tipo: 'piloto', item_id: '44' }], error: null });
    const syncRes = await syncPromise;
    expect(syncRes.ok).toBe(false);
    expect(syncRes.cancelled).toBe(true);
    expect(upsertSpy).not.toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();

    await signOutStarted;
    resolveSignOut({ error: null });
    await logoutPromise;
  });

  test('login iniciado durante logout espera signOut y no cierra la sesión nueva', async () => {
    let resolveSignOut;
    let notifySignOutStarted;
    const signOutStarted = new Promise((resolve) => { notifySignOutStarted = resolve; });
    const signIn = jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: {
        user: { id: 'uid-after-logout', email: 'b@f1fan.cl', user_metadata: { nombre: 'Usuario B' } },
        session: { access_token: 'jwt-B' },
      },
      error: null,
    });
    jest.spyOn(supabase.auth, 'signOut').mockImplementation(() => {
      notifySignOutStarted();
      return new Promise((resolve) => { resolveSignOut = resolve; });
    });
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-after-logout', email: 'b@f1fan.cl', user_metadata: { nombre: 'Usuario B' } } },
    });
    jest.spyOn(supabase, 'from').mockImplementation((table) => ({
      select: jest.fn(() => ({ eq: jest.fn().mockResolvedValue({ data: [], error: null }) })),
      upsert: jest.fn().mockResolvedValue({ error: null }),
    }));

    const logoutPromise = AuthService.logout();
    await signOutStarted;
    const loginPromise = AuthService.login('b@f1fan.cl', 'Clave123');
    await Promise.resolve();
    expect(signIn).not.toHaveBeenCalled();

    resolveSignOut({ error: null });
    await logoutPromise;
    const user = await loginPromise;
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(user.id).toBe('uid-after-logout');
    expect(AuthService.currentUser.id).toBe('uid-after-logout');
    expect(AuthService.isAuthenticated).toBe(true);
  });

  test('el perfil invitado migrado no sobrescribe el nombre real de una cuenta existente ni se sube a perfiles', async () => {
    await LocalStorageManager.activarEspacioUsuario(null);
    await LocalStorageManager.guardarPerfil({ nombre: 'Carlos Invitado', tag: '@inv' });

    const upsertedPerfiles = [];
    jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: {
        user: { id: 'uid-real-account', email: 'real@f1fan.cl', user_metadata: { nombre: 'Carlos Real' } },
        session: { access_token: 'jwt-real' },
      },
      error: null,
    });
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-real-account', email: 'real@f1fan.cl', user_metadata: { nombre: 'Carlos Real' } } },
    });
    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table === 'perfiles') {
        return {
          select: jest.fn(() => ({ eq: jest.fn().mockResolvedValue({ data: [{ nombre: 'Carlos Real' }], error: null }) })),
          upsert: jest.fn(async (row) => { upsertedPerfiles.push(row); return { error: null }; }),
        };
      }
      return {
        select: jest.fn(() => ({ eq: jest.fn().mockResolvedValue({ data: [], error: null }) })),
        upsert: jest.fn().mockResolvedValue({ error: null }),
      };
    });

    const logged = await AuthService.login('real@f1fan.cl', 'Clave123');
    expect(logged.nombre).toBe('Carlos Real');
    expect(upsertedPerfiles.some((p) => p.nombre === 'Carlos Invitado')).toBe(false);

    const localAfter = await LocalStorageManager.obtenerPerfil();
    expect(localAfter.nombre).toBe('Carlos Real');
    expect(localAfter.apodo).toBe('Carlos Invitado');
  });

  test('errores { error } devueltos por perfiles.upsert() no marcan el perfil como sincronizado', async () => {
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-perfil-err', email: 'pe@f1fan.cl', user_metadata: { nombre: 'Fan' } } },
    });
    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table === 'perfiles') {
        return {
          upsert: jest.fn().mockResolvedValue({ error: { message: 'RLS denegado en perfiles' } }),
        };
      }
      return {
        select: jest.fn(() => ({ eq: jest.fn().mockResolvedValue({ data: [], error: null }) })),
        upsert: jest.fn().mockResolvedValue({ error: null }),
      };
    });

    await AuthService.getCurrentUser();
    expect(AuthService._profileSyncedForUid).toBeNull();

    const updateRes = await AuthService.updateProfileName('Otro Nombre');
    expect(updateRes.ok).toBe(false);
    expect(AuthService._profileSyncedForUid).toBeNull();
  });

  test('dos sincronizaciones concurrentes se serializan por UID y no dejan ajustes remotos contradictorios', async () => {
    const uid = 'uid-concurrent-settings';
    await LocalStorageManager.activarEspacioUsuario(uid);
    await LocalStorageManager.guardarAjustes({ modoExperto: false, unidades: 'km/h' }, uid, 100);

    let remoteRows = [
      {
        usuario_id: uid,
        tipo: 'ajustes_usuario',
        item_id: JSON.stringify({ modoExperto: true, evitarSpoilers: false, unidades: 'km/h', horaChilenaActivada: true, updatedAt: 50 }),
      },
    ];
    let resolveFirstSelect;
    let notifyFirstSelect;
    const firstSelectStarted = new Promise((resolve) => { notifyFirstSelect = resolve; });
    let selectCount = 0;

    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: uid, email: 'sync@f1fan.cl' } },
    });
    jest.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table !== 'favoritos') return { upsert: jest.fn().mockResolvedValue({ error: null }) };
      return {
        select: jest.fn(() => ({
          eq: jest.fn(() => {
            selectCount += 1;
            if (selectCount === 1) {
              notifyFirstSelect();
              return new Promise((resolve) => { resolveFirstSelect = resolve; });
            }
            return Promise.resolve({ data: remoteRows.map(r => ({ ...r })), error: null });
          }),
        })),
        upsert: jest.fn(async (rows) => {
          for (const row of rows) {
            if (!remoteRows.some(r => r.tipo === row.tipo && r.item_id === row.item_id)) {
              remoteRows.push(row);
            }
          }
          return { error: null };
        }),
        delete: jest.fn(() => ({
          eq: jest.fn(() => ({
            eq: jest.fn(() => ({
              in: jest.fn(async (col, ids) => {
                remoteRows = remoteRows.filter(r => !ids.includes(r.item_id));
                return { error: null };
              }),
            })),
          })),
        })),
      };
    });

    const sync1 = AuthService.sincronizarFavoritosConSupabase();
    await firstSelectStarted;

    await LocalStorageManager.guardarAjustes({ modoExperto: true, unidades: 'mph' }, uid, 200);
    const sync2 = AuthService.sincronizarFavoritosConSupabase();

    resolveFirstSelect({ data: remoteRows.map(r => ({ ...r })), error: null });
    const [res1, res2] = await Promise.all([sync1, sync2]);

    expect(res1.ok).toBe(true);
    expect(res2.ok).toBe(true);
    const settingsInCloud = remoteRows.filter(r => r.tipo === 'ajustes_usuario');
    expect(settingsInCloud).toHaveLength(1);
    const finalParsed = JSON.parse(settingsInCloud[0].item_id);
    expect(finalParsed.unidades).toBe('mph');
    expect(finalParsed.modoExperto).toBe(true);
    expect(finalParsed.updatedAt).toBe(200);
  });

  test('CAS de reseñas y ajustes no sobrescribe cambios locales posteriores al snapshot', async () => {
    const uid = 'uid-cas';
    await LocalStorageManager.activarEspacioUsuario(uid);
    await LocalStorageManager.guardarCalificacionCarrera('2026:7', 3, 'Anterior', 100);
    await LocalStorageManager.guardarAjustes({ unidades: 'km/h' }, uid, 100);

    const snapshot = await LocalStorageManager.obtenerEstadoSincronizacion(uid);
    await LocalStorageManager.guardarCalificacionCarrera('2026:7', 5, 'Edición local', 200);
    await LocalStorageManager.guardarAjustes({ unidades: 'mph' }, uid, 200);

    const staleReview = await LocalStorageManager.guardarCalificacionCarrera(
      '2026:7', 4, 'Snapshot remoto', 150, uid, snapshot.reviews.value['2026:7'].timestamp
    );
    const staleSettings = await LocalStorageManager.guardarAjustes(
      { unidades: 'km/h' }, uid, 150, snapshot.settings.updatedAt
    );

    expect(staleReview).toBeNull();
    expect(staleSettings).toBeNull();
    expect(await LocalStorageManager.obtenerCalificacionCarrera('2026:7')).toEqual({
      rating: 5,
      nota: 'Edición local',
      timestamp: 200,
    });
    expect((await LocalStorageManager.obtenerAjustes()).unidades).toBe('mph');
  });

  test('LocalStorageManager coordina bloqueos entre pestañas y notifica eventos storage en Web/PWA', async () => {
    const locksSpy = jest.fn(async (_name, cb) => cb());
    const prevNav = globalThis.navigator;
    const prevWindow = globalThis.window;
    const storageHandlers = [];
    const mockWindow = {
      addEventListener: jest.fn((evt, handler) => {
        if (evt === 'storage') storageHandlers.push(handler);
      }),
    };

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { locks: { request: locksSpy } },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: mockWindow,
    });

    const listener = jest.fn();
    const unsub = LocalStorageManager.suscribirFavoritos(listener);
    try {
      await LocalStorageManager.guardarAjustes({ unidades: 'mph' });
      expect(locksSpy).toHaveBeenCalledWith('f1fan_storage_preferences', expect.any(Function));
      expect(storageHandlers.length).toBeGreaterThan(0);

      listener.mockClear();
      storageHandlers.forEach((h) => h({ key: '@f1fan_user_settings' }));
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      unsub();
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWindow });
    }
  });

  test('el fallback PWA no ejecuta la escritura si no consigue adquirir el lock', async () => {
    jest.useFakeTimers();
    const prevNav = globalThis.navigator;
    const prevWindow = globalThis.window;
    const mockWindow = {
      addEventListener: jest.fn(),
      localStorage: {
        getItem: jest.fn(() => JSON.stringify({ token: 'other-tab', expiresAt: Date.now() + 60000 })),
        setItem: jest.fn(),
        removeItem: jest.fn(),
      },
    };
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: mockWindow });

    try {
      const pendingWrite = LocalStorageManager.guardarAjustes({ unidades: 'mph' });
      const rejectedWrite = expect(pendingWrite).rejects.toThrow('No se pudo adquirir el bloqueo');
      await jest.advanceTimersByTimeAsync(35001);
      await rejectedWrite;
      expect(mockWindow.localStorage.setItem).not.toHaveBeenCalled();
      expect(await AsyncStorage.getItem('@f1fan_user_settings')).toBeNull();
    } finally {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWindow });
    }
  });
});
