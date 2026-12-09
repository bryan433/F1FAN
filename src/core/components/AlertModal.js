import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { subscribeAlerts } from '../utils/alert';

/**
 * Host global de alertas para entornos Web/PWA donde Alert.alert es un no-op.
 */
export default function AlertModalHost() {
  const [queue, setQueue] = useState([]);

  useEffect(() => {
    return subscribeAlerts(payload => {
      setQueue(prev => [...prev, payload]);
    });
  }, []);

  const current = queue[0] || null;
  if (!current) return null;

  const dismiss = (onPress) => {
    setQueue(prev => prev.slice(1));
    if (typeof onPress === 'function') onPress();
  };

  return (
    <Modal
      visible={Boolean(current)}
      transparent={true}
      animationType="fade"
      onRequestClose={() => dismiss()}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.accentBar} />
          <View style={styles.headerRow}>
            <View style={styles.iconBadge}>
              <Ionicons name="information-circle" size={18} color={Colors.accentCyan} />
            </View>
            <Text accessibilityRole="header" style={styles.title}>{current.title}</Text>
          </View>
          {current.message ? (
            <Text style={styles.message}>{current.message}</Text>
          ) : null}
          <View style={styles.actionsRow}>
            {current.buttons.map((btn, index) => {
              const isCancel = btn.style === 'cancel';
              const isDestructive = btn.style === 'destructive';
              return (
                <TouchableOpacity
                  key={`${btn.text || 'ok'}-${index}`}
                  accessibilityRole="button"
                  style={[
                    styles.button,
                    isCancel && styles.buttonCancel,
                    isDestructive && styles.buttonDestructive,
                  ]}
                  onPress={() => dismiss(btn.onPress)}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.buttonText, isCancel && styles.buttonCancelText]}>
                    {btn.text || 'Aceptar'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(5, 7, 10, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Colors.backgroundCard,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderHighlight,
    overflow: 'hidden',
    paddingHorizontal: 20,
    paddingBottom: 20,
    paddingTop: 18,
  },
  accentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: Colors.primaryRed,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0, 210, 190, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  title: {
    flex: 1,
    color: Colors.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  message: {
    color: Colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 18,
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  button: {
    backgroundColor: Colors.primaryRed,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
    minWidth: 96,
    alignItems: 'center',
  },
  buttonCancel: {
    backgroundColor: Colors.backgroundCardElevated,
    borderWidth: 1,
    borderColor: Colors.borderHighlight,
  },
  buttonDestructive: {
    backgroundColor: '#B91C1C',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  buttonCancelText: {
    color: Colors.textSecondary,
  },
});
