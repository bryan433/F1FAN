import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch } from 'react-native';
import { Colors, withAlpha } from '../../../core/theme/colors';
import { font, Type } from '../../../core/theme/typography';
import Header from '../../../core/components/Header';
import LocalStorageManager from '../../../core/storage/LocalStorageManager';
import F1DataService from '../../../core/services/F1DataService';
import AuthService from '../../../core/services/AuthService';
import { resolveDriverFavorites, resolveTeamFavorites } from '../../../core/utils/favorites';
import { showAlert } from '../../../core/utils/alert';
import { Ionicons } from '@expo/vector-icons';
import DriverPhoto from '../../../core/components/DriverPhoto';
import useDriverHeadshots from '../../../core/hooks/useDriverHeadshots';
import { findHeadshot } from '../../../core/services/DriverHeadshotService';

export default function FavoritosScreen({ navigation }) {
  const [favoriteRecords, setFavoriteRecords] = useState([]);
  const [favoriteTeams, setFavoriteTeams] = useState([]);
  const [teamsReadError, setTeamsReadError] = useState(false);
  const [catalog, setCatalog] = useState({ drivers: [], teams: [] });
  const [loading, setLoading] = useState(true);
  const [lookupWarning, setLookupWarning] = useState(false);
  const [authUser, setAuthUser] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [alerts, setAlerts] = useState({
    boxes: true, radio: true, safetyCar: true, leaderChange: false,
  });
  const mounted = useRef(true);
  const inFlight = useRef(null);
  const preferenceRequest = useRef(0);

  const loadPreferences = useCallback(async () => {
    const request = ++preferenceRequest.current;
    const [records, teams, user] = await Promise.all([
      LocalStorageManager.obtenerDetalleFavoritos(),
      // Si no se pueden leer las escuderías no se inventan: se informa el fallo.
      LocalStorageManager.obtenerEscuderiasFavoritas().catch(() => null),
      AuthService.getCurrentUser().catch(() => null),
    ]);
    if (mounted.current && request === preferenceRequest.current) {
      setFavoriteRecords(records);
      setFavoriteTeams(teams ?? []);
      setTeamsReadError(teams === null);
      setAuthUser(user);
    }
  }, []);

  const loadFavs = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    const promise = (async () => {
      const [, savedAlerts] = await Promise.all([loadPreferences(), LocalStorageManager.obtenerAlertas()]);
      if (!mounted.current) return;
      setAlerts(prev => ({ ...prev, ...savedAlerts }));
      try {
        // Reutiliza el servicio/caché existentes; no transforma clasificaciones ni sus cifras.
        const standings = await F1DataService.getChampionshipStandings();
        if (mounted.current) {
          setCatalog({ drivers: standings.drivers.data, teams: standings.teams.data });
          setLookupWarning(Boolean(standings.drivers.error || standings.teams.error));
        }
      } catch {
        if (mounted.current) {
          setCatalog({ drivers: [], teams: [] });
          setLookupWarning(true);
        }
      }
      // Si cambió una preferencia mientras se resolvía la consulta, gana lo persistido.
      await loadPreferences();
    })().finally(() => {
      inFlight.current = null;
      if (mounted.current) setLoading(false);
    });
    inFlight.current = promise;
    return promise;
  }, [loadPreferences]);

  useEffect(() => {
    mounted.current = true;
    loadFavs();
    const unsubscribe = navigation.addListener('focus', loadFavs);
    const unsubscribePreferences = LocalStorageManager.suscribirFavoritos(loadPreferences);
    return () => { mounted.current = false; unsubscribe(); unsubscribePreferences(); };
  }, [navigation, loadFavs, loadPreferences]);

  // Solo se envía la alerta modificada: si la carga inicial falló, los valores en pantalla
  // son los predeterminados y no deben pisar las alertas reales guardadas.
  const toggleAlert = async key => {
    const previous = alerts[key];
    setAlerts(prev => ({ ...prev, [key]: !previous }));
    try {
      if (await LocalStorageManager.guardarAlertas({ [key]: !previous })) return;
    } catch (error) {
      console.warn('[FavoritosScreen] No se pudo guardar la alerta:', error?.message || error);
    }
    if (mounted.current) setAlerts(prev => ({ ...prev, [key]: previous }));
    showAlert('No se pudo guardar la alerta', 'Se mantuvo el valor anterior. Inténtalo de nuevo.');
  };

  const removeFavDriver = async driver => {
    if (!await LocalStorageManager.eliminarFavorito(driver.savedIds)) {
      showAlert('No se pudo eliminar el favorito', 'La preferencia guardada se conserva.');
      await loadPreferences();
      return;
    }
    AuthService.syncLocalChanges?.();
    await loadPreferences();
    showAlert('Favorito eliminado', 'Se actualizó tu lista de pilotos destacados.');
  };

  const removeFavTeam = async id => {
    try {
      // Si la escritura falla se devuelve la lista guardada, que aún la incluye.
      if ((await LocalStorageManager.toggleEscuderiaFavorita(id)).includes(id)) throw new Error('Sin cambios');
      AuthService.syncLocalChanges?.();
    } catch {
      showAlert('No se pudo quitar la escudería', 'Tu lista guardada no cambió. Inténtalo de nuevo.');
    }
    await loadPreferences();
  };

  const openStandings = () => navigation.navigate('MainTabs', { screen: 'Tablas' });
  const goBack = () => {
    if (navigation.canGoBack?.()) navigation.goBack();
    else navigation.navigate('MainTabs', { screen: 'Más' });
  };

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      const res = await AuthService.sincronizarFavoritosConSupabase({ replaceRemote: true });
      if (res.ok) {
        await loadPreferences();
        showAlert('Sincronización exitosa ☁️', `Se sincronizaron tus favoritos con Supabase (${res.count} elementos).`);
      } else {
        showAlert('Aviso', res.error || 'No se pudo sincronizar.');
      }
    } catch (err) {
      showAlert('Error', err.message || 'Error de red.');
    } finally {
      if (mounted.current) setSyncing(false);
    }
  };

  const favoriteDrivers = resolveDriverFavorites(favoriteRecords, catalog.drivers);
  // Photos need a code or last name to match; they are requested after the list loaded.
  const canMatchPhoto = driver => Boolean(driver.current?.codigo || driver.current?.apellido);
  const headshots = useDriverHeadshots(!loading && favoriteDrivers.some(canMatchPhoto));
  const favoriteTeamItems = resolveTeamFavorites(favoriteTeams, catalog.teams);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Volver"
          accessibilityHint="Regresa a la pantalla anterior o a Más" onPress={goBack}
          style={styles.backButton}>
          <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerContent}>
          <Header subtitle="CENTRO DE PREFERENCIAS" title="Favoritos"
            userName={authUser?.nombre}
            onProfilePress={() => navigation.navigate('Perfil')} />
        </View>
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Banner de Estado Cloud / Local */}
        <View style={styles.cloudBanner}>
          <View style={styles.cloudBannerLeft}>
            <Ionicons
              name={authUser?.email ? "cloud-done" : "cloud-offline-outline"}
              size={18}
              color={authUser?.email ? Colors.accentGreen : Colors.accentYellow}
              style={{ marginRight: 8 }}
            />
            <Text style={styles.cloudBannerText}>
              {authUser?.email
                ? `Respaldado en Supabase (${authUser.email})`
                : 'Modo Local (AsyncStorage)'}
            </Text>
          </View>
          {authUser?.email ? (
            <TouchableOpacity style={styles.syncSmallBtn} onPress={handleManualSync} disabled={syncing}>
              <Text style={styles.syncSmallBtnText}>{syncing ? '...' : 'Sincronizar'}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              accessibilityRole="button"
              hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }}
              style={styles.linkButton}
              onPress={() => navigation.navigate('Perfil')}
            >
              <Text style={styles.loginLinkText}>Conectar Nube</Text>
            </TouchableOpacity>
          )}
        </View>

        {loading && <Text style={styles.notice}>Cargando favoritos...</Text>}
        {lookupWarning && (
          <View style={styles.warningBox}>
            <Text accessibilityRole="alert" style={styles.notice}>No se pudo actualizar la información de clasificación. Tus favoritos guardados se conservan.</Text>
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.syncSmallBtn, styles.retryBtn]}
              onPress={loadFavs}
            >
              <Text style={styles.syncSmallBtnText}>Reintentar</Text>
            </TouchableOpacity>
          </View>
        )}
        {/* SECCIÓN 1: PILOTOS FAVORITOS (Mockup 12) */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>PILOTOS FAVORITOS</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Añadir piloto favorito"
            hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }}
            style={styles.headerActionBtn}
            onPress={openStandings}
          >
            <Text style={styles.headerAction}>+ Añadir</Text>
          </TouchableOpacity>
        </View>

        {!loading && !favoriteDrivers.length && <Text style={styles.notice}>No tienes pilotos favoritos guardados.</Text>}
        {favoriteDrivers.map((driver) => (
          <View key={driver.key} style={[styles.favItemCard, { borderColor: withAlpha(driver.color, 0.28) }]}>
            <View pointerEvents="none" style={[styles.favTint, { backgroundColor: driver.color }]} />
            <View style={[styles.dorsalCircle, { backgroundColor: driver.color }]}>
              <Text style={styles.dorsalText}>{driver.number}</Text>
            </View>
            {canMatchPhoto(driver) && (
              <DriverPhoto
                uri={findHeadshot(headshots, {
                  code: driver.current.codigo,
                  number: driver.current.numero,
                  lastName: driver.current.apellido,
                  firstName: driver.current.nombre,
                })}
                name={driver.name}
                code={driver.current.codigo}
                teamColor={driver.color}
                size={40}
                decorative
                style={styles.favPhoto}
              />
            )}
            <View style={styles.favDetails}>
              <Text style={styles.favName}>{driver.name}</Text>
              <Text style={styles.favSub}>{driver.subtitle}</Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Quitar piloto favorito ${driver.name}`}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              onPress={() => removeFavDriver(driver)}
              style={styles.starAction}
            >
              <Ionicons name="star" size={20} color={Colors.star} />
            </TouchableOpacity>
          </View>
        ))}

        {/* SECCIÓN 2: ESCUDERÍAS FAVORITAS (Mockup 12) */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>ESCUDERÍAS FAVORITAS</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Elegir escuderías favoritas"
            hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }}
            style={styles.headerActionBtn}
            onPress={openStandings}
          >
            <Text style={styles.headerAction}>+ Añadir</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.teamsChipRow}>
          {teamsReadError && <Text accessibilityRole="alert" style={styles.chipRowNotice}>No se pudieron leer tus escuderías favoritas guardadas.</Text>}
          {!loading && !teamsReadError && !favoriteTeamItems.length && <Text style={styles.chipRowNotice}>No tienes escuderías favoritas guardadas.</Text>}
          {favoriteTeamItems.map((team) => (
            <View key={team.id} style={[styles.teamChip, { borderColor: withAlpha(team.color, 0.4) }]}>
              <View style={[styles.chipDot, { backgroundColor: team.color }]} />
              <Text style={styles.chipText}>{team.name}</Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Quitar escudería favorita ${team.name}`}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                onPress={() => removeFavTeam(team.id)}
                style={styles.starAction}
              >
                <Ionicons name="close" size={16} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>
          ))}
        </View>

        {/* SECCIÓN 3: ALERTAS DE CARRERA (Mockup 12) */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>NOTIFICACIONES DE CARRERA (EN VIVO)</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Probar alerta"
            hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }}
            onPress={() => {
              const activas = [
                alerts.boxes && 'Boxes',
                alerts.radio && 'Radio de equipo',
                alerts.safetyCar && 'Safety Car / Bandera roja',
                alerts.leaderChange && 'Cambio de líder',
              ].filter(Boolean);
              showAlert(
                'Vista previa de alertas',
                activas.length > 0
                  ? `Alertas activas en tu modo En Vivo:\n• ${activas.join('\n• ')}`
                  : 'No tienes alertas activas en este momento.'
              );
            }}
          >
            <Text style={styles.headerAction}>Probar alerta</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.alertsCard}>
          <View style={styles.alertRow}>
            <View style={styles.alertInfo}>
              <Ionicons name="flag-outline" size={18} color={Colors.textSecondary} style={styles.alertIcon} />
              <View style={styles.alertTexts}>
                <Text style={styles.alertTitle}>Mi piloto entra a boxes</Text>
                <Text style={styles.alertDesc}>Aviso inmediato cuando cambie de compuesto</Text>
              </View>
            </View>
            <Switch
              accessibilityRole="switch"
              accessibilityLabel="Mi piloto entra a boxes"
              value={alerts.boxes}
              onValueChange={() => toggleAlert('boxes')}
              trackColor={{ false: Colors.mutedBar, true: Colors.live }}
              thumbColor={Colors.textPrimary}
            />
          </View>

          <View style={styles.alertRow}>
            <View style={styles.alertInfo}>
              <Ionicons name="radio-outline" size={18} color={Colors.textSecondary} style={styles.alertIcon} />
              <View style={styles.alertTexts}>
                <Text style={styles.alertTitle}>Radio de mi piloto</Text>
                <Text style={styles.alertDesc}>Mensajes de voz y transcripción del equipo</Text>
              </View>
            </View>
            <Switch
              accessibilityRole="switch"
              accessibilityLabel="Radio de mi piloto"
              value={alerts.radio}
              onValueChange={() => toggleAlert('radio')}
              trackColor={{ false: Colors.mutedBar, true: Colors.live }}
              thumbColor={Colors.textPrimary}
            />
          </View>

          <View style={styles.alertRow}>
            <View style={styles.alertInfo}>
              <Ionicons name="warning-outline" size={18} color={Colors.textSecondary} style={styles.alertIcon} />
              <View style={styles.alertTexts}>
                <Text style={styles.alertTitle}>Bandera roja o Safety Car</Text>
                <Text style={styles.alertDesc}>Incidentes mayores e interrupción de sesión</Text>
              </View>
            </View>
            <Switch
              accessibilityRole="switch"
              accessibilityLabel="Bandera roja o Safety Car"
              value={alerts.safetyCar}
              onValueChange={() => toggleAlert('safetyCar')}
              trackColor={{ false: Colors.mutedBar, true: Colors.live }}
              thumbColor={Colors.textPrimary}
            />
          </View>

          <View style={[styles.alertRow, { borderBottomWidth: 0 }]}>
            <View style={styles.alertInfo}>
              <Ionicons name="swap-vertical-outline" size={18} color={Colors.textSecondary} style={styles.alertIcon} />
              <View style={styles.alertTexts}>
                <Text style={styles.alertTitle}>Cada cambio de líder</Text>
                <Text style={styles.alertDesc}>Adelantamientos en el podio de carrera</Text>
              </View>
            </View>
            <Switch
              accessibilityRole="switch"
              accessibilityLabel="Cada cambio de líder"
              value={alerts.leaderChange}
              onValueChange={() => toggleAlert('leaderChange')}
              trackColor={{ false: Colors.mutedBar, true: Colors.live }}
              thumbColor={Colors.textPrimary}
            />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerContent: {
    flex: 1,
  },
  backButton: {
    width: 44,
    height: 44,
    marginLeft: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 33,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 16,
    marginTop: 18,
    marginBottom: 6,
  },
  sectionTitle: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
    flexShrink: 1,
  },
  // Right-side link (design: "Editar"); the touch area stays 44pt tall.
  headerActionBtn: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingLeft: 12,
  },
  headerAction: {
    ...Type.sectionLink,
    color: Colors.primaryRed,
    fontSize: 13,
  },
  // Highlight row (screen 12): surface washed with the team color, team-tinted border.
  favItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 4,
    marginHorizontal: 16,
    marginBottom: 8,
    borderWidth: 1,
    overflow: 'hidden',
  },
  favTint: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.12,
  },
  dorsalCircle: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 13,
  },
  dorsalText: {
    ...font('mono', 700),
    color: Colors.liveInk,
    fontSize: 17,
  },
  favPhoto: {
    marginRight: 12,
  },
  favDetails: {
    flex: 1,
  },
  favName: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 15,
  },
  favSub: {
    ...Type.monoMeta,
    color: Colors.textMuted,
    marginTop: 3,
  },
  notice: {
    ...Type.body,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginHorizontal: 16,
    marginTop: 8,
  },
  warningBox: {
    paddingBottom: 8,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    marginTop: 8,
    marginLeft: 16,
  },
  chipRowNotice: {
    ...Type.body,
    width: '100%',
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  starAction: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  teamsChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
  },
  // Team chip: pill with a 3px team bar.
  teamChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundCard,
    paddingLeft: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipDot: {
    width: 3,
    height: 14,
    borderRadius: 2,
    marginRight: 8,
  },
  chipText: {
    ...font('archivo', 600),
    flexShrink: 1,
    color: Colors.textPrimary,
    fontSize: 13,
  },
  // Setting rows (design: "AVISARME CUANDO…").
  alertsCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    marginHorizontal: 16,
    borderWidth: 1,
    borderColor: Colors.hairline,
    overflow: 'hidden',
  },
  alertRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 60,
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  alertInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  alertIcon: {
    marginRight: 12,
  },
  alertTexts: {
    flex: 1,
  },
  alertTitle: {
    ...Type.rowTitle,
    color: Colors.textPrimary,
    fontSize: 14,
  },
  alertDesc: {
    ...Type.caption,
    color: Colors.textMuted,
    lineHeight: 16,
    marginTop: 2,
  },
  cloudBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.backgroundCard,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 4,
    minHeight: 54,
    paddingLeft: 14,
    paddingRight: 5,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  cloudBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  cloudBannerText: {
    ...font('archivo', 500),
    flexShrink: 1,
    color: Colors.textSecondary,
    fontSize: 13,
  },
  // Secondary pill.
  syncSmallBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  syncSmallBtnText: {
    ...Type.pill,
    color: Colors.textPrimary,
  },
  linkButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 9,
  },
  loginLinkText: {
    ...Type.sectionLink,
    color: Colors.primaryRed,
    fontSize: 13,
  },
});
