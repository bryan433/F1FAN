import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Colors, withAlpha } from '../../../core/theme/colors';
import { Type } from '../../../core/theme/typography';
import Header from '../../../core/components/Header';
import NewsSection from '../../../core/components/NewsSection';
import { Ionicons } from '@expo/vector-icons';
import AuthService from '../../../core/services/AuthService';
import { NEWS_SOURCE_LABEL } from '../../../core/services/NewsService';
import useLatestNews from '../../../core/hooks/useLatestNews';
import LocalStorageManager from '../../../core/storage/LocalStorageManager';
import { showAlert } from '../../../core/utils/alert';

const NEWS_LIMIT = 5;

export default function MasScreen({ navigation }) {
  const [userName, setUserName] = useState(null);
  const { state: news, load: loadNews } = useLatestNews({ limit: NEWS_LIMIT, auto: true });
  const mountedRef = useRef(true);
  const profileRequestRef = useRef(0);

  const loadProfile = useCallback(async () => {
    const reqId = ++profileRequestRef.current;
    const isStale = () => !mountedRef.current || reqId !== profileRequestRef.current;
    try {
      const user = await AuthService.getCurrentUser();
      if (isStale()) return;
      if (user?.nombre) {
        setUserName(user.nombre);
        return;
      }
      if (user?.email) {
        setUserName(user.email.split('@')[0]);
        return;
      }
    } catch {}
    try {
      const local = await LocalStorageManager.obtenerPerfil?.();
      if (!isStale() && local?.nombre) setUserName(local.nombre);
    } catch {}
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    loadProfile();
    const unsubscribePrefs = LocalStorageManager.suscribirFavoritos?.(loadProfile);
    const unsubscribeFocus = navigation?.addListener?.('focus', loadProfile);
    return () => {
      mountedRef.current = false;
      profileRequestRef.current += 1;
      unsubscribePrefs?.();
      unsubscribeFocus?.();
    };
  }, [loadProfile, navigation]);

  const hubOptions = [
    {
      id: 'favs',
      title: 'Favoritos',
      subtitle: 'Tus pilotos y escuderías guardados',
      icon: 'star',
      color: Colors.accentYellow,
      route: 'Favoritos'
    },
    {
      id: 'profile',
      title: 'Perfil',
      subtitle: userName || 'Sin nombre configurado',
      icon: 'person',
      color: Colors.accentCyan,
      route: 'Perfil'
    },
    {
      id: 'ar',
      title: 'Trazado de circuito',
      subtitle: 'Geometría real de OpenF1',
      icon: 'cube',
      color: Colors.accentPurple,
      route: 'RealidadAumentada'
    },
    {
      id: 'race-search',
      title: 'Buscar carrera (OpenF1)',
      subtitle: 'Consultar una sesión publicada',
      icon: 'search',
      color: Colors.accentCyan,
      route: 'BuscarCarrera'
    },
    {
      id: 'history',
      title: 'Histórico',
      subtitle: 'Desde 1950 (Panel Web)',
      icon: 'time',
      color: Colors.accentOrange,
      route: 'HistorialWeb'
    },
    {
      id: 'calendar',
      title: 'Calendario',
      subtitle: 'Calendario de la temporada',
      icon: 'calendar',
      color: Colors.accentBlue,
      route: 'Calendario'
    },
    {
      id: 'basics',
      title: 'F1 Básico',
      subtitle: 'Glosario, DRS y reglas',
      icon: 'book',
      color: Colors.accentGreen,
      onPress: () => showAlert('F1 Básico', 'Guía rápida: DRS (Drag Reduction System) se abre en zonas designadas si estás a menos de 1.0s del auto que precede para favorecer adelantamientos.')
    }
  ];

  return (
    <View style={styles.container}>
      <Header
        subtitle="CENTRO DE RECURSOS"
        title="Más"
        userName={userName}
        onProfilePress={() => navigation.navigate('Perfil')}
      />

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Hub de Opciones en Cuadrícula (Mockup 15) */}
        <View style={styles.grid}>
          {hubOptions.map((item) => (
            <TouchableOpacity
              key={item.id}
              accessibilityRole="button"
              style={styles.gridItem}
              onPress={() => item.route ? navigation.navigate(item.route) : item.onPress && item.onPress()}
              activeOpacity={0.8}
            >
              <View style={[styles.iconBox, { backgroundColor: withAlpha(item.color, 0.12) }]}>
                <Ionicons name={item.icon} size={20} color={item.color} />
              </View>
              <Text style={styles.itemTitle}>{item.title}</Text>
              <Text style={styles.itemSubtitle}>{item.subtitle}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Latest F1 headlines (Motorsport.com), with honest loading and unavailable states. */}
        <NewsSection
          state={news}
          variant="list"
          maxRows={NEWS_LIMIT - 1}
          sourceLabel={NEWS_SOURCE_LABEL}
          onRetry={() => loadNews({ forceRefresh: true })}
        />

        {/* Sección Editorial y Noticias de F1 (Mockup 15) */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>ARTÍCULOS Y ANÁLISIS TÉCNICO</Text>
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          style={styles.techExplainerCard}
          onPress={() => showAlert('¿Qué es un Undercut?', 'Estrategia en la que un piloto para en boxes una o dos vueltas antes que su rival para rodar más rápido con gomas frescas y superarlo cuando este pare.')}
          activeOpacity={0.8}
        >
          <Ionicons name="bulb-outline" size={20} color={Colors.accentYellow} style={{ marginRight: 10 }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.explainerTitle}>¿Cómo funciona el DRS y el Undercut?</Text>
            <Text style={styles.explainerSub}>Explicación técnica en 90 segundos</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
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
  // Hub grid (screen 15): two columns of surface tiles with hairline borders.
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    marginTop: 6,
  },
  gridItem: {
    width: '48%',
    backgroundColor: Colors.backgroundCard,
    paddingVertical: 15,
    paddingHorizontal: 14,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 11,
  },
  itemTitle: {
    ...Type.cardTitle,
    color: Colors.textPrimary,
    fontSize: 14,
  },
  itemSubtitle: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 3,
  },
  sectionHeader: {
    paddingHorizontal: 16,
    marginTop: 24,
    marginBottom: 11,
  },
  sectionTitle: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
  },
  // Highlight row: star-tinted surface and border (design's favorite highlight).
  techExplainerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: withAlpha(Colors.star, 0.08),
    marginHorizontal: 16,
    marginTop: 6,
    paddingVertical: 13,
    paddingHorizontal: 15,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: withAlpha(Colors.star, 0.25),
  },
  explainerTitle: {
    ...Type.cardTitle,
    color: Colors.textPrimary,
    fontSize: 14,
  },
  explainerSub: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 3,
  },
});
