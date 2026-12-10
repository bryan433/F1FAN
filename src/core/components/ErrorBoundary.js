import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors } from '../theme/colors';
import { Type, font } from '../theme/typography';

/**
 * ErrorBoundary - Contiene los errores de render de cualquier pantalla.
 * Muestra una interfaz alternativa en español en lugar de desmontar toda la aplicación.
 * "Volver a intentar" reinicia el límite y vuelve a montar su contenido.
 */
export default class ErrorBoundary extends React.Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  // Registro para diagnóstico: el error y la pila de componentes donde ocurrió.
  componentDidCatch(error, info) {
    console.warn('[ErrorBoundary] Error de render contenido:', error, info?.componentStack);
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <View style={styles.container}>
        <Text accessibilityRole="alert" style={styles.title}>Algo salió mal al mostrar esta pantalla.</Text>
        <Text style={styles.message}>Puedes volver a intentarlo. Tus favoritos y ajustes guardados no se modificaron.</Text>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Volver a intentar"
          style={styles.retryButton}
          onPress={this.handleRetry}
          activeOpacity={0.8}
        >
          <Text style={styles.retryText}>Volver a intentar</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: Colors.background,
  },
  title: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 20,
    letterSpacing: -0.3,
    textAlign: 'center',
    marginBottom: 8,
  },
  message: {
    ...Type.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: 22,
  },
  // Primary action: white pill with dark ink.
  retryButton: {
    minHeight: 44,
    paddingHorizontal: 22,
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: Colors.textPrimary,
  },
  retryText: {
    ...font('archivo', 700),
    color: Colors.background,
    fontSize: 14,
  },
});
