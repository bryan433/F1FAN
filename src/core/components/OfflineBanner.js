import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { font } from '../theme/typography';

export default function OfflineBanner({ visible = false, message = 'Modo sin conexión - Mostrando datos guardados en caché' }) {
  if (!visible) return null;

  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.banner}>
      <Ionicons name="cloud-offline" size={16} color="#FFB020" style={styles.icon} />
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: '#332712',
    borderBottomWidth: 1,
    borderBottomColor: '#664D03',
    paddingVertical: 7,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    marginRight: 8,
  },
  text: {
    ...font('archivo', 600),
    color: '#FFE28A',
    fontSize: 12,
    flexShrink: 1,
  },
});

