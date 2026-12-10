import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { Colors, withAlpha } from '../theme/colors';
import { Type } from '../theme/typography';
import Header from '../components/Header';
import NewsSection from '../components/NewsSection';
import { Ionicons } from '@expo/vector-icons';
import AuthService from '../services/AuthService';
import { NEWS_SOURCE_LABEL } from '../services/NewsService';
import useLatestNews from '../hooks/useLatestNews';

const NEWS_LIMIT = 5;

export default function MasScreen({ navigation }) {
  const [userName, setUserName] = useState('Diego Morales');
  const { state: news, load: loadNews } = useLatestNews({ limit: NEWS_LIMIT, auto: true });

  useEffect(() => {
    AuthService.getCurrentUser().then(user => {
      if (user?.nombre) setUserName(user.nombre);
      else if (user?.email) setUserName(user.email.split('@')[0]);
    }).catch(() => {});
  }, []);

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
      subtitle: userName,
      icon: 'person',
      color: Colors.accentCyan,
      route: 'Perfil'
    },
    {
      id: 'ar',
      title: 'Vista AR',
      subtitle: 'Circuito 3D en mesa',
      icon: 'cube',
      color: Colors.accentPurple,
      route: 'RealidadAumentada'
    },
    {
      id: 'race-search',
      title: 'Buscar carrera (OpenF1)',
      subtitle: 'Trazado real en vista AR',
      icon: 'search',
      color: Colors.accentCyan,
      route: 'BuscarCarrera'
    },
    {
      id: 'history',
      title: 'Histórico',
      subtitle: 'Desde 2023 (Panel Web)',
      icon: 'time',
      color: Colors.accentOrange,
      route: 'HistorialWeb'
    },
    {
      id: 'calendar',
      title: 'Calendario',
      subtitle: '24 Grandes Premios',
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
      onPress: () => Alert.alert('F1 Básico', 'Guía rápida: DRS (Drag Reduction System) se abre en zonas designadas si estás a menos de 1.0s del auto que precede para favorecer adelantamientos.')
    }
  ];

  return (
    <View style={styles.container}>
      <Header
        subtitle="CENTRO DE RECURSOS"
        title="Más"
        onProfilePress={() => navigation.navigate('Perfil')}
      />

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Hub de Opciones en Cuadrícula (Mockup 15) */}
        <View style={styles.grid}>
          {hubOptions.map((item) => (
            <TouchableOpacity
              key={item.id}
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
          style={styles.techExplainerCard}
          onPress={() => Alert.alert('¿Qué es un Undercut?', 'Estrategia en la que un piloto para en boxes una o dos vueltas antes que su rival para rodar más rápido con gomas frescas y superarlo cuando este pare.')}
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
