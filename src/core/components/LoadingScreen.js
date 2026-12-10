import React from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { font } from '../theme/typography';

export default function LoadingScreen({ message = 'Cargando datos de F1...' }) {
  return (
    <View accessibilityRole="progressbar" accessibilityState={{ busy: true }} style={styles.container}>
      <ActivityIndicator accessibilityLabel={message} size="large" color={Colors.primaryRed} />
      <Text style={styles.message}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  message: {
    ...font('archivo', 600),
    marginTop: 16,
    color: Colors.textSecondary,
    fontSize: 14,
  },
});

