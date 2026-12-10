import { useEffect, useLayoutEffect, useRef } from 'react';
import { Animated } from 'react-native';
import { SPRINGS, USE_NATIVE_DRIVER } from '../utils/motion';
import useReduceMotion from './useReduceMotion';

/**
 * One-shot staggered entrance. Returns `count` Animated.Values that rest at 1 (the final,
 * fully visible state). The first time `ready` is true they drop to 0 and spring back to 1,
 * one after another every `stagger` ms, with a critically damped spring (no overshoot).
 *
 * It plays once per mount: later refreshes do not replay it. With reduce motion on, or if
 * the animation is interrupted (unmount, reduce motion switched on mid-way), every value is
 * left at 1, so nothing can stay hidden.
 */
export default function useEntrance(count, ready, { stagger = 60, spring = SPRINGS.move } = {}) {
  const reduceMotion = useReduceMotion();
  const valuesRef = useRef(null);
  if (valuesRef.current === null) {
    valuesRef.current = Array.from({ length: Math.max(0, count) }, () => new Animated.Value(1));
  }
  const played = useRef(false);
  const running = useRef(null);

  // Layout effect: the values drop to 0 before the first paint, so the final state never flashes.
  useLayoutEffect(() => {
    if (!ready || played.current) return;
    played.current = true;
    if (reduceMotion) return;
    const values = valuesRef.current;
    values.forEach(value => value.setValue(0));
    const animation = Animated.stagger(stagger, values.map(value => Animated.spring(value, {
      toValue: 1,
      ...spring,
      useNativeDriver: USE_NATIVE_DRIVER,
    })));
    running.current = animation;
    animation.start(() => {
      // Finished or interrupted: always settle on the final state.
      values.forEach(value => value.setValue(1));
      running.current = null;
    });
  }, [ready, reduceMotion, stagger, spring]);

  // Reduce motion can be reported after the animation started: jump to the end.
  useEffect(() => {
    if (reduceMotion) running.current?.stop();
  }, [reduceMotion]);

  useEffect(() => () => running.current?.stop(), []);

  return valuesRef.current;
}

/** Opacity + left-to-right wipe (TV graphic style) for an entrance value from useEntrance. */
export function wipeInStyle(value, distance = 12) {
  return {
    opacity: value.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }),
    transform: [{ translateX: value.interpolate({ inputRange: [0, 1], outputRange: [-distance, 0] }) }],
  };
}
