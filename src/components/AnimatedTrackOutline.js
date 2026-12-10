import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, View, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { USE_NATIVE_DRIVER } from '../utils/motion';
import useReduceMotion from '../hooks/useReduceMotion';
import {
  MAX_TRACK_SEGMENTS, TRACK_CANVAS, esPuntoValido, normalizeTrackPoints, samplePoints,
} from '../utils/trackGeometry';

const DEFAULT_WIDTH = 160;
const LAP_DURATION = 1200;
// Segments over which the red leading highlight fades back to the outline colour.
const HEAD_LENGTH = 2;
// Progress value at which every segment is fully drawn and no highlight remains, for any
// outline (segment count never exceeds MAX_TRACK_SEGMENTS).
const DRAWN = MAX_TRACK_SEGMENTS + HEAD_LENGTH + 1;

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
 * Circuit outline that traces itself once along the lap (about 1.2 s) the first time it has
 * points, with the leading segment in red; then it rests in `color`. Same props, geometry and
 * accessibility as TrackOutline. With reduce motion on it is drawn complete at once.
 *
 * One Animated.Value (progress, in segments) drives every segment through interpolations, so
 * the trace runs on the native driver.
 */
export default function AnimatedTrackOutline({
  points,
  width = DEFAULT_WIDTH,
  height = Math.round((DEFAULT_WIDTH * TRACK_CANVAS.height) / TRACK_CANVAS.width),
  color = Colors.accentCyan,
  thickness = 3,
  label,
  style,
  testID = 'track-outline',
}) {
  const reduceMotion = useReduceMotion();
  const progress = useRef(new Animated.Value(DRAWN)).current;
  const played = useRef(false);
  const running = useRef(null);
  const [tracing, setTracing] = useState(false);

  const fitted = useMemo(() => {
    const valid = Array.isArray(points) ? points.filter(esPuntoValido) : [];
    if (valid.length < 2) return null;
    const padding = Math.max(4, thickness * 2);
    return normalizeTrackPoints(samplePoints(valid, MAX_TRACK_SEGMENTS), { width, height, padding, invertY: false });
  }, [points, width, height, thickness]);
  const segmentCount = fitted ? fitted.length - 1 : 0;

  // Play once, the first time there is an outline to draw.
  useLayoutEffect(() => {
    if (!fitted || played.current) return;
    played.current = true;
    if (reduceMotion) return;
    progress.setValue(0);
    setTracing(true);
    const animation = Animated.timing(progress, {
      toValue: segmentCount + HEAD_LENGTH,
      duration: LAP_DURATION,
      easing: Easing.inOut(Easing.quad),
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    running.current = animation;
    animation.start(() => {
      // Finished or interrupted: leave the outline fully drawn.
      progress.setValue(DRAWN);
      running.current = null;
      setTracing(false);
    });
  }, [fitted, reduceMotion, progress, segmentCount]);

  useEffect(() => {
    if (reduceMotion) running.current?.stop();
  }, [reduceMotion]);

  useEffect(() => () => running.current?.stop(), []);

  const segments = useMemo(() => (fitted ? fitted.slice(0, -1).map((point, index) => {
    const shape = [
      styles.segment,
      { height: thickness, borderRadius: thickness / 2 },
      segmentGeometry(point, fitted[index + 1], thickness),
    ];
    if (!tracing) return <View key={index} style={[shape, { backgroundColor: color }]} />;
    const drawn = progress.interpolate({ inputRange: [index, index + 1], outputRange: [0, 1], extrapolate: 'clamp' });
    const head = progress.interpolate({
      inputRange: [index, index + 1, index + 1 + HEAD_LENGTH],
      outputRange: [0, 1, 0],
      extrapolate: 'clamp',
    });
    return (
      <React.Fragment key={index}>
        <Animated.View style={[shape, { backgroundColor: color, opacity: drawn }]} />
        <Animated.View style={[shape, { backgroundColor: Colors.primaryRed, opacity: head }]} />
      </React.Fragment>
    );
  }) : null), [fitted, thickness, color, tracing, progress]);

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
