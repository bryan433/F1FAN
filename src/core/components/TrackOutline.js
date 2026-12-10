import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import {
  MAX_TRACK_SEGMENTS, TRACK_CANVAS, esPuntoValido, normalizeTrackPoints, samplePoints,
} from '../utils/trackGeometry';

const DEFAULT_WIDTH = 160;

/** Position, length and rotation of a straight segment centred on the line between two points. */
function segmentGeometry(from, to, thickness) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const angle = Math.atan2(to.y - from.y, to.x - from.x) * (180 / Math.PI);
  return {
    left: (from.x + to.x) / 2 - length / 2,
    top: (from.y + to.y) / 2 - thickness / 2,
    // Overlap neighbours by the stroke width so joints show no gaps.
    width: length + thickness,
    marginLeft: -thickness / 2,
    transform: [{ rotate: `${angle}deg` }],
  };
}

/**
 * Static circuit outline drawn with rotated Views (same technique as TrackMap, no animation).
 * `points` use the TrackMap canvas (TRACK_CANVAS, Y already pointing down); they are fitted
 * into `width` x `height` keeping their proportions.
 *
 * Decorative by default. Pass `label` to expose it as an image with that accessible name.
 */
export default function TrackOutline({
  points,
  width = DEFAULT_WIDTH,
  height = Math.round((DEFAULT_WIDTH * TRACK_CANVAS.height) / TRACK_CANVAS.width),
  color = Colors.accentCyan,
  thickness = 3,
  label,
  style,
  testID = 'track-outline',
}) {
  const fitted = useMemo(() => {
    const valid = Array.isArray(points) ? points.filter(esPuntoValido) : [];
    if (valid.length < 2) return null;
    const padding = Math.max(4, thickness * 2);
    return normalizeTrackPoints(samplePoints(valid, MAX_TRACK_SEGMENTS), { width, height, padding, invertY: false });
  }, [points, width, height, thickness]);

  const segments = useMemo(() => (fitted ? fitted.slice(0, -1).map((point, index) => (
    <View
      key={index}
      style={[
        styles.segment,
        { height: thickness, borderRadius: thickness / 2, backgroundColor: color },
        segmentGeometry(point, fitted[index + 1], thickness),
      ]}
    />
  )) : null), [fitted, thickness, color]);

  if (!fitted) return null;
  const a11y = label
    ? { accessible: true, accessibilityRole: 'image', accessibilityLabel: label }
    : { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' };

  return (
    <View testID={testID} {...a11y} pointerEvents="none" style={[{ width, height }, styles.canvas, style]}>
      {segments}
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: {
    position: 'relative',
  },
  segment: {
    position: 'absolute',
  },
});
