import React, { useEffect, useState } from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { Colors, withAlpha } from '../theme/colors';
import { font } from '../theme/typography';

const RING_WIDTH = 2;
// Large photos request the 2-column F1 media rendition; the 1-column one (93 px) looks blurry.
const LOW_RES_SEGMENT = '.transform/1col/';
const HIGH_RES_SEGMENT = '.transform/2col/';
const HIGH_RES_MIN_SIZE = 48;

function photoSource(uri, size) {
  if (size >= HIGH_RES_MIN_SIZE && uri.includes(LOW_RES_SEGMENT)) return uri.replace(LOW_RES_SEGMENT, HIGH_RES_SEGMENT);
  return uri;
}

/** Initials from a full name ("Lando Norris" -> "LN"), else the driver code, else ''. */
export function driverInitials(name, code) {
  const words = typeof name === 'string' ? name.trim().split(/\s+/).filter(Boolean) : [];
  if (words.length >= 2) return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return typeof code === 'string' ? code.trim().slice(0, 3).toUpperCase() : '';
}

/**
 * Circular driver photo on a team-colour ring. A missing or broken photo falls back to the
 * driver's initials (or code), so a row never shows an empty or broken image box.
 *
 * `decorative` hides the photo from assistive technology (use it when the name is already
 * visible next to it); otherwise it is announced as "Foto de {name}".
 */
export default function DriverPhoto({ uri, name, code, teamColor, size = 40, decorative = false, style }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [uri]);

  const showImage = typeof uri === 'string' && uri.length > 0 && !failed;
  const ring = teamColor || Colors.borderHighlight;
  const inner = size - RING_WIDTH * 2;
  const initials = driverInitials(name, code);
  const label = (typeof name === 'string' && name.trim()) || code || 'piloto';
  const a11y = decorative
    ? { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' }
    : { accessible: true, accessibilityRole: 'image', accessibilityLabel: `Foto de ${label}` };

  return (
    <View
      {...a11y}
      style={[
        styles.frame,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderColor: ring,
          backgroundColor: withAlpha(ring, 0.22),
        },
        style,
      ]}
    >
      {showImage ? (
        <Image
          testID="driver-photo-image"
          source={{ uri: photoSource(uri, size) }}
          resizeMode="cover"
          onError={() => setFailed(true)}
          style={{ width: inner, height: inner, borderRadius: inner / 2 }}
        />
      ) : initials ? (
        <Text
          testID="driver-photo-initials"
          numberOfLines={1}
          style={[styles.initials, { fontSize: Math.max(12, Math.round(size * 0.34)) }]}
        >
          {initials}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderWidth: RING_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initials: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    letterSpacing: 0.4,
  },
});
