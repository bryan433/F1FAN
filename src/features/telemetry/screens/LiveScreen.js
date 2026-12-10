import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Colors } from '../../../core/theme/colors';
import Header from '../../../core/components/Header';
import TrackMap from '../components/TrackMap';
import OfflineBanner from '../../../core/components/OfflineBanner';
import F1DataService from '../../../core/services/F1DataService';
import LocalStorageManager from '../../../core/storage/LocalStorageManager';
import { Ionicons } from '@expo/vector-icons';

export default function LiveScreen({ navigation }) {
  const [activeTab, setActiveTab] = useState('timing'); // 'timing' | 'mapa' | 'radio' | 'telemetria'
  const [timingData, setTimingData] = useState([]);
  const [isOffline, setIsOffline] = useState(false);
  const [userName, setUserName] = useState(null);
  const [favoriteIds, setFavoriteIds] = useState([]);

  const loadPreferences = useCallback(async () => {
    try {
      const [profile, favs] = await Promise.all([
        LocalStorageManager.obtenerPerfil?.().catch(() => null),
        LocalStorageManager.obtenerFavoritos?.().catch(() => []),
      ]);
      if (profile?.nombre) setUserName(profile.nombre);
      if (Array.isArray(favs)) setFavoriteIds(favs.map(id => String(id).toLowerCase()));
    } catch {}
  }, []);

  useEffect(() => {
    loadPreferences();
    const unsubscribePrefs = LocalStorageManager.suscribirFavoritos?.(loadPreferences);
    const unsubscribeFocus = navigation?.addListener?.('focus', loadPreferences);
    const fetchData = async () => {
      try {
        const live = await F1DataService.getLiveTiming();
        setTimingData(Array.isArray(live) ? live : []);
        setIsOffline(F1DataService.isOfflineMode);
      } catch (e) {
        setIsOffline(true);
      }
    };
    fetchData();
    return () => {
      unsubscribePrefs?.();
      unsubscribeFocus?.();
    };
  }, [loadPreferences, navigation]);

  return (
    <View style={styles.container}>
      <Header
        subtitle="OPENF1 • ÚLTIMA SESIÓN DISPONIBLE"
        title="En Vivo"
        userName={userName}
        onProfilePress={() => navigation.navigate('Perfil')}
      />

      <OfflineBanner visible={isOffline} />

      {/* Only data published by OpenF1 is rendered as session information. */}
      <View style={styles.subTabsContainer}>
        {['timing', 'mapa', 'telemetria', 'radio'].map((tab) => (
          <TouchableOpacity
            key={tab}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === tab }}
            style={[styles.subTabButton, activeTab === tab && styles.subTabActive]}
            onPress={() => setActiveTab(tab)}
          >
            <Text style={[styles.subTabText, activeTab === tab && styles.subTabTextActive]}>
              {tab.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView style={styles.scrollArea} contentContainerStyle={styles.scrollContent}>
        {activeTab === 'timing' && (
          <View style={styles.timingTower}>
            {timingData.length === 0 ? (
              <Text accessibilityRole="alert" style={styles.unavailableText}>
                {isOffline
                  ? 'No se pudo consultar OpenF1. Revisa la conexión e inténtalo más tarde.'
                  : 'OpenF1 no tiene resultados de sesión disponibles en este momento.'}
              </Text>
            ) : (
              <>
            <View style={styles.tableHeader}>
              <Text style={[styles.thText, { width: 28 }]}>POS</Text>
              <Text style={[styles.thText, { flex: 1, marginLeft: 8 }]}>PILOTO</Text>
              <Text style={[styles.thText, { width: 65, textAlign: 'right' }]}>GAP</Text>
              <Text style={[styles.thText, { width: 70, textAlign: 'right' }]}>TIEMPO</Text>
            </View>

            {timingData.map(row => {
              const isFav = favoriteIds.includes(String(row.driverNumber).toLowerCase())
                || favoriteIds.includes(String(row.driverCode).toLowerCase());
              return (
                <TouchableOpacity
                  key={row.driverNumber}
                  accessibilityRole="button"
                  accessibilityLabel={`${row.driverCode}, posición ${row.position}`}
                  style={[styles.timingRow, isFav && styles.favTimingRow]}
                  onPress={() => navigation.navigate('PerfilPiloto', { driverId: row.driverNumber })}
                  activeOpacity={0.7}
                >
                  <Text style={styles.posCell}>{row.position}</Text>
                  <View style={[styles.teamBar, { backgroundColor: row.color }]} />
                  <View style={styles.driverCell}>
                    <Text style={styles.driverCodeText}>{row.driverCode}</Text>
                    {isFav && <Ionicons name="star" size={12} color={Colors.accentYellow} style={{ marginLeft: 4 }} />}
                  </View>
                  <Text style={styles.gapCell}>{row.gap}</Text>
                  <Text style={styles.timeCell}>{row.time}</Text>
                </TouchableOpacity>
              );
            })}
              </>
            )}
          </View>
        )}

        {activeTab === 'mapa' && (
          <TrackMap points={[]} isLive={false} />
        )}

        {activeTab === 'telemetria' && (
          <Text accessibilityRole="alert" style={styles.unavailableText}>
            Telemetría no disponible: esta aplicación no tiene acceso a una fuente de telemetría para esta sesión.
          </Text>
        )}

        {activeTab === 'radio' && (
          <Text accessibilityRole="alert" style={styles.unavailableText}>
            Radio de equipo no disponible: no hay mensajes reales publicados para esta vista.
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  demoInfoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: 'rgba(255, 193, 7, 0.12)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 193, 7, 0.3)',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  realStandingsBtn: {
    backgroundColor: Colors.backgroundCardElevated,
    borderWidth: 1,
    borderColor: Colors.accentCyan,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
  },
  realStandingsBtnText: {
    color: Colors.accentCyan,
    fontSize: 12,
    fontWeight: '800',
  },
  alertsSummaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 229, 255, 0.08)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 229, 255, 0.2)',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  alertsSummaryText: {
    color: Colors.accentCyan,
    fontSize: 12,
    fontWeight: '700',
  },
  trackStatusBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  greenBanner: {
    backgroundColor: 'rgba(0, 230, 118, 0.15)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 230, 118, 0.3)',
  },
  scBanner: {
    backgroundColor: 'rgba(255, 230, 0, 0.2)',
    borderBottomWidth: 1,
    borderBottomColor: '#FFE600',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  statusTitle: {
    color: Colors.textPrimary,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  scToggle: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  scToggleText: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  subTabsContainer: {
    flexDirection: 'row',
    backgroundColor: Colors.backgroundCardElevated,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 6,
    borderRadius: 8,
    padding: 3,
  },
  subTabButton: {
    flex: 1,
    paddingVertical: 11,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 6,
  },
  subTabActive: {
    backgroundColor: Colors.backgroundCard,
  },
  subTabText: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
  },
  subTabTextActive: {
    color: Colors.accentCyan,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 30,
  },
  timingTower: {
    marginHorizontal: 16,
    marginTop: 10,
    backgroundColor: Colors.backgroundCard,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  unavailableText: {
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    padding: 18,
    textAlign: 'center',
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundDark,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  thText: {
    color: Colors.textMuted,
    fontSize: 12,
    fontWeight: '800',
  },
  timingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 44,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  favTimingRow: {
    backgroundColor: '#1E1B12',
  },
  posCell: {
    width: 28,
    color: Colors.textSecondary,
    fontSize: 13,
    fontWeight: '800',
  },
  teamBar: {
    width: 3,
    height: 20,
    borderRadius: 1.5,
    marginRight: 8,
  },
  driverCell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  driverCodeText: {
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
  gapCell: {
    width: 65,
    textAlign: 'right',
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  timeCell: {
    width: 70,
    textAlign: 'right',
    color: Colors.textPrimary,
    fontSize: 13,
    fontWeight: '800',
  },
  tyreBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  tyreSoft: {
    backgroundColor: '#E10600',
  },
  tyreMedium: {
    backgroundColor: '#FFD700',
  },
  tyreHard: {
    backgroundColor: '#FFFFFF',
  },
  tyreText: {
    color: '#000000',
    fontSize: 12,
    fontWeight: '900',
  },
  telemetryCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    marginHorizontal: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cardHeader: {
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 12,
  },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  gridItem: {
    width: '47%',
    backgroundColor: Colors.backgroundDark,
    padding: 10,
    borderRadius: 8,
  },
  gridLabel: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  gridVal: {
    color: Colors.textPrimary,
    fontSize: 15,
    fontWeight: '800',
    marginTop: 4,
  },
  radioList: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  radioItem: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  radioBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  radioTeam: {
    color: Colors.accentCyan,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  radioTime: {
    color: Colors.textMuted,
    fontSize: 12,
  },
  radioMsg: {
    color: Colors.textPrimary,
    fontSize: 13,
    lineHeight: 18,
    fontStyle: 'italic',
  },
});

