import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, ScrollView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { font } from '../theme/typography';

/** Control de presentación: el consumidor obtiene las temporadas y conserva la selección. */
export default function SeasonSelector({
  selectedSeason, seasons = [], visible, loading = false, error = null, warning = null,
  onOpen, onClose, onSelect, onRetry,
  accessibilityLabel = 'Seleccionar temporada del calendario', triggerStyle,
}) {
  return (
    <>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={accessibilityLabel}
        accessibilityState={{ expanded: visible }} onPress={onOpen} style={[styles.trigger, triggerStyle]}>
        <Ionicons name="calendar-outline" size={18} color={Colors.textMuted} />
        <Text style={styles.triggerText}>{selectedSeason ? `Temporada ${selectedSeason}` : 'Seleccionar temporada'}</Text>
        <Ionicons name="chevron-down" size={18} color={Colors.textMuted} />
      </TouchableOpacity>
      {visible && (
        <Modal visible transparent animationType="fade" onRequestClose={onClose}>
          <View style={styles.backdrop}>
            <View style={styles.modal} accessibilityViewIsModal>
              <View style={styles.heading}>
                <Text accessibilityRole="header" style={styles.title}>Selecciona una temporada</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cerrar selector de temporadas"
                  onPress={onClose} style={styles.closeButton}>
                  <Ionicons name="close" size={22} color={Colors.textPrimary} />
                </TouchableOpacity>
              </View>
              {loading && <View accessibilityState={{ busy: true }} style={styles.status}>
                <ActivityIndicator color={Colors.primaryRed} accessibilityLabel="Cargando temporadas" />
                <Text style={styles.message}>Cargando temporadas...</Text>
              </View>}
              {!loading && error && <Text accessibilityRole="alert" style={styles.message}>{error}</Text>}
              {!loading && warning && <Text accessibilityRole="alert" style={styles.message}>{warning}</Text>}
              {!loading && !error && seasons.length === 0 && (
                <Text style={styles.message}>No hay temporadas disponibles.</Text>
              )}
              {!loading && (error || warning || seasons.length === 0) && (
                <TouchableOpacity accessibilityRole="button" onPress={onRetry} style={styles.retryButton}>
                  <Text style={styles.triggerText}>Reintentar temporadas</Text>
                </TouchableOpacity>
              )}
              <ScrollView accessibilityLabel="Temporadas disponibles" style={styles.list}>
                {!loading && !error && seasons.map(year => (
                  <TouchableOpacity key={year} accessibilityRole="button" accessibilityLabel={`Temporada ${year}`}
                    accessibilityState={{ selected: year === selectedSeason }}
                    onPress={() => onSelect(year)}
                    style={[styles.option, year === selectedSeason && styles.selected]}>
                    <Text style={styles.optionText}>{year}</Text>
                    {year === selectedSeason && <Ionicons name="checkmark-circle" size={18} color={Colors.textPrimary} />}
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  // Pill trigger (screens 08 and 14 season chip).
  trigger: {
    minHeight: 44, marginHorizontal: 16, marginTop: 10, paddingHorizontal: 14,
    flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.backgroundCard,
    borderRadius: 999, borderWidth: 1, borderColor: Colors.hairline,
  },
  triggerText: { ...font('mono', 600), flex: 1, color: Colors.textPrimary, fontSize: 13, marginHorizontal: 8 },
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20, backgroundColor: 'rgba(11, 11, 15, 0.85)' },
  modal: {
    width: '100%', maxWidth: 380, height: '72%', padding: 16, borderRadius: 22,
    backgroundColor: Colors.backgroundCard, borderWidth: 1, borderColor: Colors.pillBorder,
  },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  title: { ...font('archivo', 800), flex: 1, color: Colors.textPrimary, fontSize: 18, letterSpacing: -0.4 },
  closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  status: { alignItems: 'center', paddingVertical: 12 },
  message: { ...font('archivo', 500), color: Colors.textSecondary, fontSize: 13, paddingVertical: 10 },
  list: { flex: 1 },
  option: {
    minHeight: 44, paddingHorizontal: 16, marginBottom: 8, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between', borderRadius: 12,
    backgroundColor: Colors.background, borderWidth: 1, borderColor: Colors.hairline,
  },
  selected: { backgroundColor: Colors.surfaceHigh, borderColor: Colors.pillBorder },
  optionText: { ...font('mono', 600), color: Colors.textPrimary, fontSize: 15 },
  retryButton: {
    minHeight: 44, paddingHorizontal: 10, marginBottom: 12, justifyContent: 'center',
    borderRadius: 999, backgroundColor: Colors.pillBackground, borderWidth: 1, borderColor: Colors.pillBorder,
  },
});
