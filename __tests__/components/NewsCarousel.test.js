import React from 'react';
import { AccessibilityInfo, Animated, Linking, ScrollView, StyleSheet } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import NewsCarousel, { releaseIndex, trackPosition, snapVelocity, DRAG_THRESHOLD } from '../../src/core/components/NewsCarousel';
import { project, rubberband } from '../../src/core/utils/motion';

jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { View } = require('react-native');
  return { Ionicons: ({ name }) => <View testID={`icon-${name}`} /> };
});

const WIDTH = 300;
const NOW = Date.parse('2026-12-10T15:00:00Z');
const hidden = { includeHiddenElements: true };

// Synthetic headlines (test values, not real news).
const item = n => ({
  id: `n${n}`,
  title: `Titular ${n}`,
  link: `https://es.motorsport.com/f1/news/titular-${n}/`,
  publishedAt: new Date(NOW - 2 * 60 * 60 * 1000).toISOString(),
  imageUrl: `https://cdn.example.test/${n}.jpg`,
  source: 'Motorsport.com',
});
const ITEMS = [1, 2, 3, 4, 5].map(item);

const viewport = () => screen.getByTestId('news-carousel-viewport', hidden);
const translateX = () => Object.assign({}, ...StyleSheet.flatten(screen.getByTestId('news-carousel-track', hidden).props.style).transform).translateX;
const avanzar = ms => act(() => { jest.advanceTimersByTime(ms); });
const next = () => screen.getByRole('button', { name: 'Noticia siguiente' });
const previous = () => screen.getByRole('button', { name: 'Noticia anterior' });
const counter = () => screen.getByLabelText(/^Noticia \d+ de \d+$/).props.children;
const disabled = button => Boolean(button.props.accessibilityState?.disabled);

function open(items = ITEMS) {
  const view = render(<NewsCarousel items={items} />);
  // onLayout is called directly: the carousel does not claim the initial touch at rest.
  act(() => { viewport().props.onLayout({ nativeEvent: { layout: { width: WIDTH, height: 320 } } }); });
  return view;
}

/** A finger on the carousel through its PanResponder handlers (touch history as React Native sends it). */
function finger() {
  const history = { numberActiveTouches: 0, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: 0, touchBank: [] };
  let time = 1;
  const event = (x, y, { active = true, dt = 16 } = {}) => {
    time += dt;
    const previousTouch = history.touchBank[0];
    history.touchBank[0] = {
      touchActive: active,
      startPageX: previousTouch ? previousTouch.startPageX : x,
      startPageY: previousTouch ? previousTouch.startPageY : y,
      startTimeStamp: previousTouch ? previousTouch.startTimeStamp : time,
      currentPageX: x,
      currentPageY: y,
      currentTimeStamp: time,
      previousPageX: previousTouch ? previousTouch.currentPageX : x,
      previousPageY: previousTouch ? previousTouch.currentPageY : y,
      previousTimeStamp: previousTouch ? previousTouch.currentTimeStamp : time,
    };
    history.numberActiveTouches = active ? 1 : 0;
    history.mostRecentTimeStamp = time;
    const touch = { pageX: x, pageY: y };
    return { nativeEvent: { ...touch, touches: active ? [touch] : [], changedTouches: [touch], timestamp: time }, touchHistory: history };
  };
  let last = null;
  let y = 100;
  return {
    /** Touches down: returns whether the carousel catches the touch at once (only while moving). */
    down: (x, startY = 100) => { y = startY; last = event(x, y, { dt: 0 }); return viewport().props.onStartShouldSetResponderCapture(last); },
    /** Moves before the carousel owns the touch: returns whether it recognises a drag. */
    probe: (x, dy = 0, dt = 16) => { last = event(x, y + dy, { dt }); return viewport().props.onMoveShouldSetResponderCapture(last); },
    grant: () => act(() => { viewport().props.onResponderGrant(last); }),
    move: (x, dt = 16) => act(() => { last = event(x, y, { dt }); viewport().props.onResponderMove(last); }),
    up: () => act(() => { viewport().props.onResponderRelease(event(history.touchBank[0].currentPageX, y, { active: false, dt: 0 })); }),
  };
}

/** Grabs the carousel at rest with a horizontal drag past the threshold (14 px to the left). */
function grabAtRest(from = 200) {
  const f = finger();
  expect(f.down(from)).toBe(false);
  expect(f.probe(from - 6)).toBe(false);
  expect(f.probe(from - 14)).toBe(true);
  f.grant();
  return f;
}

beforeEach(() => {
  // The fake clock also drives Date.now, which the springs use to measure each frame.
  jest.useFakeTimers({ now: NOW });
  jest.spyOn(Animated, 'spring');
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  // The React Native preset already mocks openURL: its calls are cleared for every test.
  Linking.openURL.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('gesture math', () => {
  test('releaseIndex projects the flick, rounds to the nearest card and moves at most one card', () => {
    // Slow release: the nearest card to where it is.
    expect(releaseIndex({ position: -140, velocity: 0, pageWidth: WIDTH, startIndex: 0, count: 5 })).toBe(0);
    expect(releaseIndex({ position: -160, velocity: 0, pageWidth: WIDTH, startIndex: 0, count: 5 })).toBe(1);
    // A short flick to the left goes forward although it barely moved.
    expect(-20 + project(-600)).toBeLessThan(-WIDTH / 2);
    expect(releaseIndex({ position: -20, velocity: -600, pageWidth: WIDTH, startIndex: 0, count: 5 })).toBe(1);
    // A strong flick projects several cards but advances only one.
    expect(releaseIndex({ position: -310, velocity: -5000, pageWidth: WIDTH, startIndex: 1, count: 5 })).toBe(2);
    // A flick back against the drag direction returns.
    expect(releaseIndex({ position: -420, velocity: 300, pageWidth: WIDTH, startIndex: 1, count: 5 })).toBe(1);
    // Never past either end.
    expect(releaseIndex({ position: 40, velocity: 3000, pageWidth: WIDTH, startIndex: 0, count: 5 })).toBe(0);
    expect(releaseIndex({ position: -1240, velocity: -3000, pageWidth: WIDTH, startIndex: 4, count: 5 })).toBe(4);
  });

  test('trackPosition follows 1:1 inside the cards and rubber-bands past the ends', () => {
    expect(trackPosition(-450, WIDTH, 5)).toBe(-450);
    expect(trackPosition(80, WIDTH, 5)).toBeCloseTo(rubberband(80, WIDTH));
    expect(trackPosition(80, WIDTH, 5)).toBeLessThan(80);
    expect(trackPosition(-1200 - 80, WIDTH, 5)).toBeCloseTo(-1200 + rubberband(-80, WIDTH));
    expect(trackPosition(-1200 - 80, WIDTH, 5)).toBeGreaterThan(-1280);
  });

  test('snapVelocity keeps the release velocity unless it would make the spring pass its target', () => {
    expect(snapVelocity(-1800, -100, -300)).toBe(-1800);
    expect(snapVelocity(900, -100, -300)).toBe(900); // moving away: no overshoot possible
    expect(snapVelocity(-5000, -290, -300)).toBeGreaterThan(-5000);
    expect(snapVelocity(-5000, -290, -300)).toBeLessThan(0);
    expect(snapVelocity(0, -290, -300)).toBe(0);
  });
});

describe('NewsCarousel', () => {
  test('renders one full-width card per headline without a scroll view, and only the current one is exposed', () => {
    open();
    expect(screen.getAllByTestId('news-carousel-card', hidden)).toHaveLength(5);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Titular 1. Motorsport.com, hace 2 h' })).toBeTruthy();
    expect(screen.getByText('Motorsport.com · hace 2 h')).toBeTruthy();
    expect(screen.getByTestId('news-card-image').props.source).toEqual({ uri: 'https://cdn.example.test/1.jpg' });
    expect(StyleSheet.flatten(screen.getByTestId('news-carousel-track', hidden).props.style).width).toBe(WIDTH * 5);
    expect(screen.getByText('1 / 5')).toBeTruthy();
    expect(screen.getAllByTestId('news-carousel-dot', hidden)).toHaveLength(5);
    expect(screen.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
    expect(translateX()).toBe(0);
  });

  test('next and previous change the card and the counter, and are disabled at the ends', () => {
    open();
    expect(disabled(previous())).toBe(true);
    expect(disabled(next())).toBe(false);

    fireEvent.press(next());
    expect(counter()).toBe('2 / 5');
    expect(screen.getByRole('link', { name: 'Titular 2. Motorsport.com, hace 2 h' })).toBeTruthy();
    expect(Animated.spring).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: -WIDTH, overshootClamping: true }));
    avanzar(1000);
    expect(translateX()).toBe(-WIDTH);
    expect(disabled(previous())).toBe(false);

    fireEvent.press(previous());
    expect(counter()).toBe('1 / 5');
    avanzar(1000);
    expect(translateX()).toBe(0);

    for (let i = 0; i < 4; i += 1) fireEvent.press(next());
    expect(counter()).toBe('5 / 5');
    expect(disabled(next())).toBe(true);
    fireEvent.press(next());
    expect(counter()).toBe('5 / 5');
  });

  test('a page dot moves to its card', () => {
    open();
    fireEvent.press(screen.getAllByTestId('news-carousel-dot', hidden)[3]);
    expect(counter()).toBe('4 / 5');
    avanzar(1000);
    expect(translateX()).toBe(-3 * WIDTH);
  });

  test('page dots and buttons offer a touch area of at least 44 points', () => {
    open();
    screen.getAllByTestId('news-carousel-dot', hidden).forEach(dot => {
      const { width, height } = StyleSheet.flatten(dot.props.style);
      const slop = dot.props.hitSlop;
      expect(width + slop.left + slop.right).toBeGreaterThanOrEqual(44);
      expect(height + slop.top + slop.bottom).toBeGreaterThanOrEqual(44);
    });
    [next(), previous()].forEach(button => {
      const { width, height } = StyleSheet.flatten(button.props.style);
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBeGreaterThanOrEqual(44);
    });
  });

  test('is an adjustable element: increment, decrement and activate', () => {
    open();
    const carousel = screen.getByRole('adjustable', { name: 'Noticias' });
    // Called directly: fireEvent drops events of a node that does not claim the touch at rest.
    expect(carousel.props.accessibilityValue).toMatchObject({ min: 1, max: 5, now: 1, text: '1 de 5. Titular 1. Motorsport.com, hace 2 h' });
    expect(carousel.props.accessibilityActions.map(action => action.name)).toEqual(['increment', 'decrement', 'activate']);

    act(() => { carousel.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }); });
    act(() => { carousel.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }); });
    expect(counter()).toBe('3 / 5');
    expect(screen.getByRole('adjustable').props.accessibilityValue.now).toBe(3);

    act(() => { carousel.props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }); });
    expect(counter()).toBe('2 / 5');

    act(() => { carousel.props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }); });
    expect(Linking.openURL).toHaveBeenCalledWith('https://es.motorsport.com/f1/news/titular-2/');
  });

  test('pressing a card opens its article', () => {
    open();
    fireEvent.press(next());
    fireEvent.press(next());
    fireEvent.press(screen.getByRole('link', { name: 'Titular 3. Motorsport.com, hace 2 h' }));
    expect(Linking.openURL).toHaveBeenCalledWith('https://es.motorsport.com/f1/news/titular-3/');
  });

  test('a drag follows the finger 1:1 from where it was grabbed and a slow release returns to the nearest card', () => {
    open();
    const f = grabAtRest(200); // grabbed at x = 186
    f.move(150, 300);
    expect(translateX()).toBe(-36);
    f.move(149, 500);
    f.up();
    expect(Animated.spring).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: 0 }));
    avanzar(1000);
    expect(translateX()).toBe(0);
    expect(counter()).toBe('1 / 5');
  });

  test('a flick advances one card with a spring that inherits the finger velocity', () => {
    open();
    const f = grabAtRest(200);
    f.move(170, 16);
    f.move(140, 16); // 30 px in 16 ms -> 1875 px/s to the left
    expect(translateX()).toBe(-46);
    f.up();
    expect(counter()).toBe('2 / 5');
    expect(Animated.spring).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
      toValue: -WIDTH, velocity: -1875, overshootClamping: true,
    }));
    // Critically damped: it settles without passing the card.
    let lowest = 0;
    for (let frame = 0; frame < 60; frame += 1) {
      avanzar(16);
      lowest = Math.min(lowest, translateX());
    }
    expect(lowest).toBeGreaterThanOrEqual(-WIDTH);
    expect(translateX()).toBe(-WIDTH);
  });

  test('mostly vertical movements are left to the page scroll', () => {
    open();
    const f = finger();
    expect(f.down(200, 100)).toBe(false);
    expect(f.probe(188, 40)).toBe(false); // |dx| 12 > 10 but |dy| 40 is larger
    expect(f.probe(200 - DRAG_THRESHOLD, 0)).toBe(false); // exactly the threshold
  });

  test('resists past the first card and springs back', () => {
    open();
    const f = finger();
    expect(f.down(100)).toBe(false);
    expect(f.probe(114)).toBe(true);
    f.grant(); // grabbed at x = 114
    f.move(214, 300); // 100 px past the first card
    expect(translateX()).toBeCloseTo(rubberband(100, WIDTH));
    expect(translateX()).toBeLessThan(100);
    f.move(214, 300);
    f.up();
    avanzar(1000);
    expect(translateX()).toBe(0);
    expect(counter()).toBe('1 / 5');
  });

  test('a moving carousel is caught where it is and continues from there', () => {
    open();
    fireEvent.press(next());
    avanzar(48);
    const caught = translateX();
    expect(caught).toBeLessThan(0);
    expect(caught).toBeGreaterThan(-WIDTH);

    const f = finger();
    expect(f.down(200)).toBe(true);
    f.grant();
    avanzar(100);
    expect(translateX()).toBe(caught); // stopped under the finger, no jump
    f.move(180, 300);
    expect(translateX()).toBe(caught - 20);
  });

  test('the press that ends a drag does not open the article', () => {
    open();
    const f = grabAtRest(200);
    f.move(196, 300);
    f.up();
    // On the web a click follows the mouseup of the drag.
    fireEvent.press(screen.getByRole('link', { name: 'Titular 1. Motorsport.com, hace 2 h' }));
    expect(Linking.openURL).not.toHaveBeenCalled();

    avanzar(0);
    fireEvent.press(screen.getByRole('link', { name: 'Titular 1. Motorsport.com, hace 2 h' }));
    expect(Linking.openURL).toHaveBeenCalledTimes(1);
  });

  test('with "Reduce motion" the card changes without a spring', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    open();
    await act(async () => {});
    Animated.spring.mockClear();
    fireEvent.press(next());
    expect(translateX()).toBe(-WIDTH);
    expect(counter()).toBe('2 / 5');

    const f = grabAtRest(200);
    f.move(170, 16);
    f.move(140, 16);
    f.up();
    expect(translateX()).toBe(-2 * WIDTH);
    expect(Animated.spring).not.toHaveBeenCalled();
  });

  test('a single headline is a plain card without controls', () => {
    open([item(1)]);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.queryByRole('adjustable')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Noticia siguiente' })).toBeNull();
    expect(screen.queryByText('1 / 1')).toBeNull();
  });

  test('renders nothing without headlines', () => {
    render(<NewsCarousel items={[]} />);
    expect(screen.queryByTestId('news-carousel', hidden)).toBeNull();
  });
});
