import AsyncStorage from '@react-native-async-storage/async-storage';
import AuthService from '../../src/core/services/AuthService';
import { supabase } from '../../src/core/services/SupabaseClient';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('AuthService', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.restoreAllMocks();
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

  test('sincroniza reseñas de GP y ajustes locales con Supabase bidireccionalmente', async () => {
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
    const deleteIn = jest.fn().mockResolvedValue({ error: null });
    const favTableMock = {
      delete: jest.fn(() => ({ eq: jest.fn(() => ({ in: deleteIn })) })),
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
    expect(deleteIn).toHaveBeenCalledWith('tipo', ['resena_gp', 'ajustes_usuario']);
    expect(upsertedRows.some((r) => r.tipo === 'resena_gp' && r.item_id.includes('"2026_1"'))).toBe(true);
    expect(upsertedRows.some((r) => r.tipo === 'ajustes_usuario' && r.item_id.includes('"mph"'))).toBe(true);

    const reviewsAfter = JSON.parse(await AsyncStorage.getItem('@f1fan_race_reviews'));
    expect(reviewsAfter['2026_1'].rating).toBe(5);
    expect(reviewsAfter['2026_2'].rating).toBe(4);
    const settingsAfter = JSON.parse(await AsyncStorage.getItem('@f1fan_user_settings'));
    expect(settingsAfter.evitarSpoilers).toBe(true);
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
    expect(JSON.parse(await AsyncStorage.getItem('@f1fan_favorite_teams'))).toEqual([]);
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
});
