import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors, withAlpha } from '../../../core/theme/colors';
import { Type, font } from '../../../core/theme/typography';
import { Ionicons } from '@expo/vector-icons';
import DriverPhoto from '../../../core/components/DriverPhoto';

/**
 * Standings row. `showPhoto` adds a small decorative driver photo (initials when `photoUri`
 * is missing); the name is already visible in the row. `teamColor` is a fallback for rows
 * whose data has no colorHex (e.g. Jolpica standings).
 */
export default function DriverCard({
  driver, position, onPress, onToggleFavorite, showPhoto = false, photoUri = null, teamColor: fallbackColor = null,
}) {
  const isFav = Boolean(driver.esFavorito);
  const fullName = [driver.nombre, driver.apellido].filter(Boolean).join(' ') || driver.codigo || 'piloto';
  const rowColor = driver.colorHex || fallbackColor;
  const teamColor = rowColor || Colors.accentCyan;

  return (
    <TouchableOpacity
      accessibilityRole="link"
      accessibilityLabel={`Ver detalle de ${fullName}`}
      style={[
        styles.card,
        isFav && styles.cardFavorite,
        isFav && { borderColor: withAlpha(teamColor, 0.25) }
      ]}
      onPress={onPress}
      activeOpacity={0.8}
    >
      {/* Favorite highlight: team-color tint over the card surface (design: gradient at 14%). */}
      {isFav && <View pointerEvents="none" style={[styles.favoriteTint, { backgroundColor: withAlpha(teamColor, 0.1) }]} />}

      <View style={styles.positionContainer}>
        <Text style={styles.positionText}>{position || driver.posicionCampeonato || '-'}</Text>
      </View>

      <View style={[styles.teamIndicator, { backgroundColor: teamColor }]} />

      {showPhoto && (
        <DriverPhoto
          uri={photoUri}
          name={fullName}
          code={driver.codigo}
          teamColor={rowColor}
          size={34}
          decorative
          style={styles.photo}
        />
      )}

      <View style={styles.driverInfo}>
        <View style={styles.nameRow}>
          <Text style={styles.driverCode} numberOfLines={1}>
            {driver.nombre ? driver.nombre[0] : ''}. {driver.apellido ? driver.apellido.toUpperCase() : driver.codigo}
          </Text>
          {isFav && (
            <Ionicons name="star" size={14} color={Colors.accentYellow} style={styles.starIcon} />
          )}
        </View>
        <Text style={styles.teamName} numberOfLines={1}>{driver.nombreEscuderia || driver.teamName}</Text>
      </View>

      <View style={styles.numberBox}>
        <Text style={styles.driverNumber}>{driver.numero ?? 'No disponible'}</Text>
      </View>

      <View style={styles.pointsContainer}>
        <Text style={styles.pointsText}>{driver.puntos ?? 'No disponible'}</Text>
        <Text style={styles.pointsUnit}>PTS</Text>
      </View>

      {onToggleFavorite && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`${isFav ? 'Quitar' : 'Marcar'} piloto favorito ${fullName}`}
          style={styles.favoriteButton}
          onPress={() => onToggleFavorite(driver)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons
            name={isFav ? 'star' : 'star-outline'}
            size={18}
            color={isFav ? Colors.accentYellow : Colors.textMuted}
          />
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginHorizontal: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  cardFavorite: {
    overflow: 'hidden',
  },
  favoriteTint: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 14,
  },
  positionContainer: {
    width: 28,
    alignItems: 'flex-start',
    justifyContent: 'center',
    marginRight: 4,
  },
  positionText: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 17,
  },
  // Decorative 3x26 team-color status bar.
  teamIndicator: {
    width: 3,
    height: 26,
    borderRadius: 2,
    marginRight: 12,
  },
  photo: {
    marginRight: 10,
  },
  // Takes the remaining width and shrinks first, so long names truncate before the chip.
  driverInfo: {
    flex: 1,
    minWidth: 0,
    marginRight: 10,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  driverCode: {
    flexShrink: 1,
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 16,
  },
  starIcon: {
    flexShrink: 0,
    marginLeft: 6,
  },
  teamName: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 2,
  },
  numberBox: {
    flexShrink: 0,
    backgroundColor: Colors.surfaceHigh,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: Colors.hairline,
    marginRight: 12,
  },
  driverNumber: {
    ...font('mono', 700),
    color: Colors.textSecondary,
    fontSize: 12,
  },
  pointsContainer: {
    flexShrink: 0,
    alignItems: 'flex-end',
    minWidth: 48,
  },
  pointsText: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 17,
  },
  pointsUnit: {
    ...font('mono', 600),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 1,
  },
  favoriteButton: {
    marginLeft: 10,
    padding: 4,
  },
});
