import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StyleSheet, View } from 'react-native';
import AppNavigator from './src/navigation/AppNavigator';
import AlertModalHost from './src/core/components/AlertModal';
import ErrorBoundary from './src/core/components/ErrorBoundary';
import AuthService from './src/core/services/AuthService';
import { Colors } from './src/core/theme/colors';

export default function App() {
  useEffect(() => {
    AuthService.getCurrentUser().catch(() => {});
  }, []);

  return (
    <SafeAreaProvider style={styles.root}>
      <View style={styles.container}>
        <StatusBar style="light" backgroundColor={Colors.background} />
        <SafeAreaView style={styles.safeArea} edges={['top']}>
          {/* Un fallo de render en una pantalla no desmonta toda la aplicación. */}
          <ErrorBoundary>
            <AppNavigator />
          </ErrorBoundary>
          <AlertModalHost />
        </SafeAreaView>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    height: '100%',
    backgroundColor: Colors.background,
  },
  container: {
    flex: 1,
    height: '100%',
    backgroundColor: Colors.background,
  },
  safeArea: {
    flex: 1,
    height: '100%',
  },
});

