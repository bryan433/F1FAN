import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image } from 'react-native';
import { Colors, withAlpha } from '../../../core/theme/colors';
import { font, Type } from '../../../core/theme/typography';
import LocalStorageManager from '../../../core/storage/LocalStorageManager';
import AuthService from '../../../core/services/AuthService';
import { resolveDriverFavorites } from '../../../core/utils/favorites';
import { showAlert } from '../../../core/utils/alert';
import { Ionicons } from '@expo/vector-icons';
import F1DataService from '../../../core/services/F1DataService';
import CountryFlag from '../../../core/components/CountryFlag';
import useDriverHeadshots from '../../../core/hooks/useDriverHeadshots';
import { findHeadshot } from '../../../core/services/DriverHeadshotService';

export default function PerfilPilotoScreen({ route, navigation }) {
  const driverParam = route?.params?.driver;
  const driverId = route?.params?.driverId ?? driverParam?.idPiloto ?? driverParam?.driverId;

  const [fetchedDriver, setFetchedDriver] = useState(null);
  const [driverLoading, setDriverLoading] = useState(!driverParam && driverId != null);
  const [driverError, setDriverError] = useState(false);
  const driver = driverParam || fetchedDriver;
  const [isFavorite, setIsFavorite] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const preferenceRequest = useRef(0);
  const mounted = useRef(false);
  const identity = driver?.driverId ?? driver?.idPiloto;
  const isChampionship = driver?.source === 'jolpica';

  useEffect(() => {
    if (driverParam || driverId == null || !String(driverId).trim()) {
      setDriverLoading(false);
      return undefined;
    }
    let active = true;
    setFetchedDriver(null);
    setDriverLoading(true);
    setDriverError(false);
    F1DataService.getDriverById(driverId)
      .then(result => {
        if (active) setFetchedDriver(result);
      })
      .catch(() => {
        if (active) setDriverError(true);
      })
      .finally(() => {
        if (active) setDriverLoading(false);
      });
    return () => { active = false; };
  }, [driverParam, driverId]);

  useEffect(() => {
    mounted.current = true;
    const checkFav = async () => {
      if (!driver) return;
      const request = ++preferenceRequest.current;
      const records = await LocalStorageManager.obtenerDetalleFavoritos();
      const selected = resolveDriverFavorites(records, [driver]).some(entry => entry.current);
      if (mounted.current && request === preferenceRequest.current) setIsFavorite(selected);
    };
    checkFav();
    const unsubscribe = LocalStorageManager.suscribirFavoritos(checkFav);
    const unsubscribeFocus = navigation.addListener?.('focus', checkFav);
    return () => {
      mounted.current = false;
      preferenceRequest.current += 1;
      unsubscribe();
      unsubscribeFocus?.();
    };
  }, [driver, navigation]);

  // Declared after the favorites effect so the saved favorites are read first. The OpenF1
  // headshot is preferred over any `urlFoto` the driver data already carries.
  // A driver missing from the latest session is looked up afterwards (bounded, see the hook).
  const photoQuery = driver ? {
    code: driver.codigo, number: driver.numero, lastName: driver.apellido, firstName: driver.nombre,
  } : null;
  const headshots = useDriverHeadshots(Boolean(driver), photoQuery ? [photoQuery] : null);
  const photoUrl = (photoQuery ? findHeadshot(headshots, photoQuery) : null) || driver?.urlFoto || null;

  /**
   * Flujo CU-06: Gestión de favoritos con AsyncStorage
   */
  const handleToggleFavorite = async () => {
    if (!driver || busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      const records = await LocalStorageManager.obtenerDetalleFavoritos();
      const selected = resolveDriverFavorites(records, [driver]).find(entry => entry.current);
      const success = selected
        ? await LocalStorageManager.eliminarFavorito(selected.savedIds)
        : await LocalStorageManager.guardarFavorito(driver.idPiloto ?? identity, driver);
      if (!success) throw new Error('No se pudo actualizar la preferencia guardada.');
      AuthService.syncLocalChanges?.();
      if (mounted.current) {
        showAlert(selected ? 'Favorito eliminado' : 'Agregado a favoritos',
          `${driver.nombre} ${driver.apellido || ''} ${selected ? 'eliminado de' : 'guardado en'} tus favoritos.`);
      }
    } catch (error) {
      if (mounted.current) showAlert('No se pudo guardar el favorito', error.message);
    } finally {
      busy.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  // Barra superior de navegación (compartida con el estado "piloto no disponible")
  const navBar = (
    <View style={styles.navBar}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Volver"
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        style={styles.backButton} onPress={() => navigation.goBack()}>
        <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
      </TouchableOpacity>
      <Text accessibilityRole="header" style={styles.navTitle}>Perfil del Piloto</Text>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={isFavorite ? 'Quitar piloto de favoritos' : 'Añadir piloto a favoritos'}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        disabled={saving || !driver}
        style={[styles.favHeaderBtn, isFavorite && styles.favHeaderBtnActive]}
        onPress={handleToggleFavorite}
      >
        <Ionicons
          name={isFavorite ? 'star' : 'star-outline'}
          size={18}
          color={isFavorite ? Colors.star : Colors.textPrimary}
        />
      </TouchableOpacity>
    </View>
  );

  if (!driver) {
    return (
      <View style={styles.container}>
        {navBar}
        <View style={styles.unavailableCard}>
          <Text style={styles.unavailableTitle}>
            {driverLoading ? 'Cargando piloto…' : driverError ? 'No se pudo consultar el piloto' : 'Piloto no disponible'}
          </Text>
          <Text accessibilityRole={driverError ? 'alert' : undefined} style={styles.unavailableText}>
            {driverLoading
              ? 'Buscando información actual en la clasificación.'
              : driverError
                ? 'No se pudo cargar la clasificación. Inténtalo de nuevo desde Tablas.'
                : 'No hay información actual para este identificador. Selecciona un piloto desde Clasificación.'}
          </Text>
        </View>
      </View>
    );
  }

  // Team color for the hero tint, the number badge and the history bars (presentation only).
  const teamColor = driver.colorHex || Colors.accentCyan;

  return (
    <View style={styles.container}>
      {navBar}

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        <View style={[styles.heroCard, { borderColor: withAlpha(teamColor, 0.45) }]}>
          <View pointerEvents="none" style={[styles.heroTint, { backgroundColor: teamColor }]} />
          <View style={styles.heroTop}>
            <View style={styles.heroLeftBlock}>
              <View style={[styles.numberCircle, { backgroundColor: teamColor }]}>
                <Text style={styles.numberLarge}>{driver.numero ?? '—'}</Text>
              </View>
              {photoUrl ? (
                <Image
                  accessibilityLabel={`Foto de ${driver.nombre} ${driver.apellido || ''}`.trim()}
                  source={{ uri: photoUrl }}
                  style={styles.driverAvatarImg}
                  resizeMode="contain"
                />
              ) : null}
            </View>
            <View style={styles.countryBadge}>
              <CountryFlag
                country={driver.pais}
                nationality={driver.pais}
                size={20}
                style={styles.countryFlagImage}
                fallback={driver.bandera ? <Text style={styles.countryFlag}>{driver.bandera}</Text> : null}
              />
              <Text style={styles.countryName}>{driver.pais || 'País no disponible'}</Text>
            </View>
          </View>

          <Text style={styles.driverName}>{driver.nombre} {driver.apellido ? driver.apellido.toUpperCase() : ''}</Text>
          <Text style={styles.teamTitle}>{driver.nombreEscuderia || driver.teamName}</Text>

          <TouchableOpacity
            accessibilityRole="button"
            disabled={saving}
            style={[styles.favActionBtn, isFavorite && styles.favActionBtnActive]}
            onPress={handleToggleFavorite}
            activeOpacity={0.8}
          >
            <Ionicons
              name={isFavorite ? 'star' : 'star-outline'}
              size={18}
              color={Colors.star}
              style={{ marginRight: 8 }}
            />
            <Text style={[styles.favActionText, isFavorite && styles.favActionTextActive]}>
              {isFavorite ? 'EN TUS FAVORITOS' : 'MARCAR COMO FAVORITO'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.statsSection}>
          <Text style={styles.sectionHeader}>
            {isChampionship ? `CAMPEONATO ${driver.season ?? '—'}` : 'INFORMACIÓN DEL PILOTO'}
          </Text>
          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statValue}>{driver.posicionCampeonato != null ? `P${driver.posicionCampeonato}` : 'No disponible'}</Text>
              <Text style={styles.statLabel}>POSICIÓN</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statValue, { color: Colors.accentYellow }]}>{driver.puntos ?? 'No disponible'}</Text>
              <Text style={styles.statLabel}>PUNTOS</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statValue}>{driver.victorias ?? 'No disponible'}</Text>
              <Text style={styles.statLabel}>VICTORIAS</Text>
            </View>
          </View>
        </View>

        <View style={styles.historySection}>
          <Text style={styles.sectionHeader}>HISTORIAL INDIVIDUAL</Text>
          <Text style={styles.raceStatus}>El historial individual no está disponible en la fuente conectada.</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 8,
    backgroundColor: Colors.background,
    borderBottomWidth: 1,
    borderBottomColor: Colors.hairline,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: {
    ...font('archivo', 800),
    flex: 1,
    textAlign: 'center',
    marginHorizontal: 6,
    color: Colors.textPrimary,
    fontSize: 16,
    letterSpacing: -0.2,
  },
  // Round secondary pill; the star turns Colors.star when saved.
  favHeaderBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  favHeaderBtnActive: {
    backgroundColor: withAlpha(Colors.star, 0.14),
    borderColor: withAlpha(Colors.star, 0.45),
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 33,
  },
  unavailableCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    padding: 20,
    marginHorizontal: 16,
    marginTop: 14,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  unavailableTitle: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 19,
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  unavailableText: {
    ...Type.body,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  // Hero (screen 10): surface card washed with the team color.
  heroCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 22,
    padding: 20,
    marginHorizontal: 16,
    marginTop: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  heroTint: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.16,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  heroLeftBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  driverAvatarImg: {
    width: 56,
    height: 64,
    borderRadius: 12,
    backgroundColor: withAlpha(Colors.background, 0.45),
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  // Team number badge: big mono digits on the team color.
  numberCircle: {
    width: 56,
    height: 56,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  numberLarge: {
    ...font('mono', 700),
    color: Colors.liveInk,
    fontSize: 24,
  },
  countryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    marginLeft: 10,
    backgroundColor: withAlpha(Colors.background, 0.45),
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  countryFlag: {
    fontSize: 16,
    marginRight: 6,
  },
  countryFlagImage: {
    marginRight: 6,
  },
  countryName: {
    ...font('mono', 600),
    flexShrink: 1,
    color: Colors.textPrimary,
    fontSize: 12,
    letterSpacing: 0.6,
  },
  driverName: {
    ...Type.display,
    color: Colors.textPrimary,
    fontSize: 30,
    lineHeight: 31,
  },
  teamTitle: {
    ...font('archivo', 600),
    color: Colors.textSecondary,
    fontSize: 15,
    marginTop: 6,
    marginBottom: 18,
  },
  // Secondary pill with the favorite star color (design: "★ EN FAVORITOS").
  favActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: withAlpha(Colors.background, 0.4),
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  favActionBtnActive: {
    backgroundColor: withAlpha(Colors.star, 0.14),
    borderColor: withAlpha(Colors.star, 0.45),
  },
  favActionText: {
    ...Type.pill,
    color: Colors.star,
    letterSpacing: 1.2,
  },
  favActionTextActive: {
    color: Colors.star,
  },
  statsSection: {
    marginHorizontal: 16,
    marginTop: 22,
  },
  sectionHeader: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
    marginBottom: 10,
  },
  // Stat tiles: 2x2 so "No disponible" fits without breaking words.
  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 8,
  },
  statBox: {
    width: '48.8%',
    backgroundColor: Colors.backgroundCard,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  statValue: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 22,
    lineHeight: 26,
  },
  statLabel: {
    ...font('archivo', 600),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1.2,
    marginTop: 4,
  },
  historySection: {
    marginHorizontal: 16,
    marginTop: 22,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 13,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  // 3x26 team-color bar.
  historyBar: {
    width: 3,
    height: 26,
    borderRadius: 2,
    marginRight: 12,
  },
  raceInfo: {
    flex: 1,
    marginRight: 10,
  },
  raceGp: {
    ...Type.rowTitle,
    color: Colors.textPrimary,
  },
  raceStatus: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 2,
  },
  raceResult: {
    alignItems: 'flex-end',
  },
  racePos: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 17,
  },
  racePoints: {
    ...font('mono', 600),
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
});
