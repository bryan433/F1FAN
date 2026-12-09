import { Alert, Platform } from 'react-native';

const listeners = new Set();

export function subscribeAlerts(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Muestra un aviso compatible con Android, iOS y Web/PWA.
 * En nativo (y Jest) delega en Alert.alert; en web abre AlertModalHost
 * ya que react-native-web define Alert.alert como una función vacía.
 */
export function showAlert(title, message = '', buttons) {
  if (Platform.OS !== 'web') {
    if (buttons !== undefined) {
      Alert.alert(title, message, buttons);
    } else {
      Alert.alert(title, message);
    }
    return;
  }

  if (listeners.size > 0) {
    const normalizedButtons = Array.isArray(buttons) && buttons.length > 0
      ? buttons
      : [{ text: 'Aceptar' }];
    const payload = {
      title: String(title || 'Aviso'),
      message: message ? String(message) : '',
      buttons: normalizedButtons,
    };
    listeners.forEach(listener => listener(payload));
    return;
  }

  if (typeof globalThis.alert === 'function') {
    const text = [title, message].filter(Boolean).join('\n\n');
    globalThis.alert(text);
  }
}
