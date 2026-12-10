import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { Type } from '../theme/typography';
import PressableScale from './PressableScale';
import NewsCard, { newsAccessibilityLabel, openNewsLink } from './NewsCard';
import useReduceMotion from '../hooks/useReduceMotion';
import { SPRINGS, USE_NATIVE_DRIVER, project, rubberband } from '../utils/motion';

// Horizontal movement (px) before a drag is recognised: taps reach the cards and mostly
// vertical movements keep scrolling the page.
export const DRAG_THRESHOLD = 10;
// The spring ends under half a pixel, so its invisible tail does not keep the carousel "moving".
const REST = { restDisplacementThreshold: 0.5, restSpeedThreshold: 5 };
// Natural frequency (rad/s) of the snap spring: a critically damped spring overshoots only when
// it starts towards its target faster than this times the remaining distance.
const SNAP_OMEGA = Math.sqrt(SPRINGS.move.stiffness / SPRINGS.move.mass);
const MIN_TARGET = 44;
const DOT_HEIGHT = 24;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
/** Translation that shows card `index` (0 for the first, never -0). */
const offsetOf = (index, pageWidth) => (index > 0 ? -index * pageWidth : 0);

/**
 * Translation for a raw drag position (page i sits at -i * pageWidth): 1:1 within the cards,
 * with progressive resistance past the first and the last one.
 */
export function trackPosition(raw, pageWidth, count) {
  const min = -Math.max(0, count - 1) * pageWidth;
  if (raw > 0) return rubberband(raw, pageWidth);
  if (raw < min) return min + rubberband(raw - min, pageWidth);
  return raw;
}

/**
 * Card to settle on when the finger lifts: where the flick would come to rest (momentum
 * projection), rounded to the nearest card, at most one card away from where the gesture
 * started and never past either end.
 * @param {{position:number, velocity:number, pageWidth:number, startIndex:number, count:number}} release
 *   position: current translation in px; velocity: px/s, negative towards the next card.
 */
export function releaseIndex({ position, velocity, pageWidth, startIndex, count }) {
  if (!(pageWidth > 0) || !(count > 0)) return 0;
  const projected = position + project(velocity);
  const nearest = Math.round(-projected / pageWidth);
  return clamp(clamp(nearest, startIndex - 1, startIndex + 1), 0, count - 1);
}

/**
 * Initial speed handed to the snap spring: the release velocity, limited only when it heads to
 * the target faster than a critically damped spring can absorb without passing it.
 */
export function snapVelocity(velocity, from, to) {
  const distance = to - from;
  if (!velocity || !distance || Math.sign(velocity) !== Math.sign(distance)) return velocity || 0;
  return Math.sign(velocity) * Math.min(Math.abs(velocity), SNAP_OMEGA * Math.abs(distance));
}

const cardKey = (item, index) => item?.id ?? item?.link ?? String(index);

/**
 * Manual carousel of headline cards (no autoplay). Each card is a NewsCard (16:9 image, title,
 * meta, opens the article). The row of full-width cards is moved with a transform, without a
 * scroll view:
 * - Drag: follows the finger 1:1 from where it was grabbed, only after a mostly horizontal
 *   movement of more than 10 px; resists past the first and last card.
 * - Release: projects the flick's momentum, snaps to the nearest card (at most one per flick)
 *   with a critically damped spring that inherits the finger's velocity. Touching a moving
 *   carousel catches it where it is. With "Reduce motion" cards change without animation.
 * - Controls: previous/next buttons (disabled at the ends), page dots and a "3 / 8" counter.
 * - Screen readers (iOS/Android): the cards area is one adjustable element; increment and
 *   decrement change the card and activate opens it.
 */
export default function NewsCarousel({ items, style }) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  const count = list.length;
  const reduceMotion = useReduceMotion();
  const { width: windowWidth } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const pageWidth = measuredWidth || windowWidth;
  const [index, setIndex] = useState(0);

  const position = useRef(new Animated.Value(0)).current; // translateX in px
  const liveX = useRef(0); // on-screen value of `position`
  const indexRef = useRef(0);
  const startIndex = useRef(0);
  const startX = useRef(0);
  const animating = useRef(false);
  const dragging = useRef(false);
  // True from the moment a drag is recognised until just after it ends: on the web the release
  // of a mouse drag is followed by a `click` on the card under the pointer.
  const suppressPress = useRef(false);
  // The PanResponder and the animations always read the current values.
  const latest = useRef({});
  latest.current = { list, count, pageWidth, reduceMotion };

  useEffect(() => {
    const id = position.addListener(({ value }) => { liveX.current = value; });
    return () => position.removeListener(id);
  }, [position]);

  const goTo = (target, velocity = 0) => {
    const { count: total, pageWidth: width, reduceMotion: reduce } = latest.current;
    const next = clamp(Math.round(target), 0, Math.max(0, total - 1));
    indexRef.current = next;
    setIndex(next);
    const toValue = offsetOf(next, width);
    if (reduce) {
      animating.current = false;
      position.stopAnimation();
      position.setValue(toValue);
      return;
    }
    animating.current = true;
    // Started from the on-screen value: a new target never jumps.
    Animated.spring(position, {
      toValue,
      velocity: snapVelocity(velocity, liveX.current, toValue),
      ...SPRINGS.move,
      ...REST,
      overshootClamping: true,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start(({ finished }) => {
      if (finished) animating.current = false;
    });
  };
  const goToRef = useRef(goTo);
  goToRef.current = goTo;

  // A new width (layout, rotation) or a shorter list moves to the current card without animation.
  useEffect(() => {
    const next = clamp(indexRef.current, 0, Math.max(0, count - 1));
    if (next !== indexRef.current) {
      indexRef.current = next;
      setIndex(next);
    }
    animating.current = false;
    position.stopAnimation();
    position.setValue(offsetOf(next, pageWidth));
  }, [pageWidth, count, position]);

  const panResponder = useMemo(() => {
    const isHorizontalDrag = (_event, gesture) => latest.current.count > 1
      && Math.abs(gesture.dx) > DRAG_THRESHOLD && Math.abs(gesture.dx) > Math.abs(gesture.dy);
    const release = (_event, gesture) => {
      dragging.current = false;
      const { count: total, pageWidth: width } = latest.current;
      const velocity = gesture.vx * 1000; // px/ms -> px/s
      goToRef.current(releaseIndex({
        position: liveX.current, velocity, pageWidth: width, startIndex: startIndex.current, count: total,
      }), velocity);
      setTimeout(() => { if (!dragging.current) suppressPress.current = false; }, 0);
    };
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: () => {
        suppressPress.current = false;
        // A moving carousel is caught by the first touch, where it is.
        return animating.current && latest.current.count > 1;
      },
      onMoveShouldSetPanResponderCapture: isHorizontalDrag,
      onMoveShouldSetPanResponder: isHorizontalDrag,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (_event, gesture) => {
        animating.current = false;
        dragging.current = true;
        suppressPress.current = true;
        startIndex.current = indexRef.current;
        // Continue from the on-screen value: the card stays where it was grabbed.
        startX.current = liveX.current - gesture.dx;
        position.stopAnimation(value => {
          if (typeof value !== 'number') return;
          liveX.current = value;
          startX.current = value - gesture.dx;
        });
      },
      onPanResponderMove: (_event, gesture) => {
        const { count: total, pageWidth: width } = latest.current;
        position.setValue(trackPosition(startX.current + gesture.dx, width, total));
      },
      onPanResponderRelease: release,
      onPanResponderTerminate: release,
    });
  }, [position]);

  if (count === 0) return null;

  const current = list[Math.min(index, count - 1)];
  const atStart = index <= 0;
  const atEnd = index >= count - 1;
  const pressCard = item => () => {
    if (suppressPress.current || dragging.current) return;
    openNewsLink(item.link);
  };
  const onAccessibilityAction = ({ nativeEvent }) => {
    if (nativeEvent?.actionName === 'increment') goTo(indexRef.current + 1);
    else if (nativeEvent?.actionName === 'decrement') goTo(indexRef.current - 1);
    else if (nativeEvent?.actionName === 'activate') {
      const shown = latest.current.list[indexRef.current];
      if (shown) openNewsLink(shown.link);
    }
  };
  // On the web an ARIA slider would make the card link presentational and has no keyboard
  // actions in react-native-web: the cards area is a labelled group and the buttons navigate.
  let containerAccessibility = {};
  if (count > 1 && Platform.OS === 'web') {
    containerAccessibility = { accessibilityRole: 'group', 'aria-roledescription': 'carrusel', accessibilityLabel: 'Noticias' };
  } else if (count > 1) {
    containerAccessibility = {
      accessible: true,
      accessibilityRole: 'adjustable',
      accessibilityLabel: 'Noticias',
      accessibilityValue: {
        min: 1, max: count, now: index + 1, text: `${index + 1} de ${count}. ${newsAccessibilityLabel(current)}`,
      },
      accessibilityActions: [
        { name: 'increment', label: 'Noticia siguiente' },
        { name: 'decrement', label: 'Noticia anterior' },
        { name: 'activate', label: 'Abrir noticia' },
      ],
      onAccessibilityAction,
    };
  }

  return (
    <View style={style} testID="news-carousel">
      <View
        testID="news-carousel-viewport"
        style={[styles.viewport, Platform.OS === 'web' && styles.webGesture]}
        onLayout={event => {
          const width = Math.round(event?.nativeEvent?.layout?.width ?? 0);
          if (width > 0 && width !== measuredWidth) setMeasuredWidth(width);
        }}
        {...containerAccessibility}
        {...panResponder.panHandlers}
      >
        <Animated.View
          testID="news-carousel-track"
          style={[styles.track, { width: pageWidth * count, transform: [{ translateX: position }] }]}
        >
          {list.map((item, i) => (
            <View key={cardKey(item, i)} style={[styles.page, { width: pageWidth }]} aria-hidden={i !== index}>
              <NewsCard
                item={item}
                width={pageWidth}
                testID="news-carousel-card"
                focusable={i === index}
                onPress={pressCard(item)}
                style={styles.card}
              />
            </View>
          ))}
        </Animated.View>
      </View>

      {count > 1 && (
        <View style={styles.controls}>
          {/* Pointer shortcut only: screen readers and keyboards use the area and the buttons. */}
          <View style={styles.dots} aria-hidden>
            {list.map((item, i) => {
              const active = i === index;
              const width = (active ? 18 : 6) + 8;
              const slopX = Math.max(0, (MIN_TARGET - width) / 2);
              return (
                <Pressable
                  key={cardKey(item, i)}
                  testID="news-carousel-dot"
                  focusable={false}
                  hitSlop={{ top: (MIN_TARGET - DOT_HEIGHT) / 2, bottom: (MIN_TARGET - DOT_HEIGHT) / 2, left: slopX, right: slopX }}
                  onPress={() => goTo(i)}
                  style={[styles.dotTarget, { width }]}
                >
                  <View style={[styles.dot, active && styles.dotActive]} />
                </Pressable>
              );
            })}
          </View>
          <Text
            style={styles.counter}
            accessibilityLabel={`Noticia ${index + 1} de ${count}`}
            accessibilityLiveRegion="polite"
          >
            {`${index + 1} / ${count}`}
          </Text>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Noticia anterior"
            disabled={atStart}
            onPress={() => goTo(indexRef.current - 1)}
            style={[styles.navButton, atStart && styles.navButtonDisabled]}
          >
            <Ionicons name="chevron-back" size={18} color={Colors.textPrimary} />
          </PressableScale>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Noticia siguiente"
            disabled={atEnd}
            onPress={() => goTo(indexRef.current + 1)}
            style={[styles.navButton, styles.navButtonLast, atEnd && styles.navButtonDisabled]}
          >
            <Ionicons name="chevron-forward" size={18} color={Colors.textPrimary} />
          </PressableScale>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: {
    overflow: 'hidden',
  },
  // Web: horizontal drags reach the carousel while vertical panning still scrolls the page,
  // and dragging with a mouse does not select text.
  webGesture: {
    touchAction: 'pan-y',
    userSelect: 'none',
  },
  track: {
    flexDirection: 'row',
  },
  page: {
    flexDirection: 'column',
  },
  // Every card takes the height of the tallest one, so the controls never jump.
  card: {
    flexGrow: 1,
    marginBottom: 0,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TARGET,
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
  },
  dots: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  dotTarget: {
    height: DOT_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.mutedBar,
  },
  dotActive: {
    width: 18,
    backgroundColor: Colors.primaryRed,
  },
  counter: {
    ...Type.monoMeta,
    color: Colors.textMuted,
    marginHorizontal: 10,
  },
  navButton: {
    width: MIN_TARGET,
    height: MIN_TARGET,
    borderRadius: MIN_TARGET / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  navButtonLast: {
    marginLeft: 8,
  },
  navButtonDisabled: {
    opacity: 0.35,
  },
});
