import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { BottomTabBar, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Colors } from '../theme/colors';
import { Type } from '../theme/typography';
import { Ionicons } from '@expo/vector-icons';
import { SPRINGS, USE_NATIVE_DRIVER } from '../utils/motion';
import useReduceMotion from '../hooks/useReduceMotion';

import HomeScreen from '../screens/HomeScreen';
import LiveScreen from '../screens/LiveScreen';
import ClasificacionScreen from '../screens/ClasificacionScreen';
import CalendarioScreen from '../screens/CalendarioScreen';
import MasScreen from '../screens/MasScreen';

const Tab = createBottomTabNavigator();

// Horizontal inset of the active-tab indicator inside each tab slot.
const INDICATOR_INSET = 18;

/**
 * Standard tab bar plus a red bar along its top edge that springs to the active tab, like the
 * highlight of a timing screen. It is decorative: it does not take touches or focus. It is
 * placed without animation on first layout, and with reduce motion on it jumps between tabs.
 */
function TabBarWithIndicator(props) {
  const reduceMotion = useReduceMotion();
  const [barWidth, setBarWidth] = useState(0);
  const { index, routes } = props.state;
  const slot = routes.length > 0 ? barWidth / routes.length : 0;
  const indicatorWidth = Math.max(0, slot - INDICATOR_INSET * 2);
  const translateX = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);

  useEffect(() => {
    if (!(slot > 0)) return undefined;
    const target = index * slot + INDICATOR_INSET;
    if (!placed.current || reduceMotion) {
      placed.current = true;
      translateX.setValue(target);
      return undefined;
    }
    const animation = Animated.spring(translateX, { toValue: target, ...SPRINGS.move, useNativeDriver: USE_NATIVE_DRIVER });
    animation.start();
    return () => animation.stop();
  }, [index, slot, reduceMotion, translateX]);

  return (
    <View onLayout={event => setBarWidth(event.nativeEvent.layout.width)}>
      <BottomTabBar {...props} />
      {indicatorWidth > 0 && (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.indicator, { width: indicatorWidth, transform: [{ translateX }] }]}
        />
      )}
    </View>
  );
}

export default function BottomTabNavigator() {
  return (
    <Tab.Navigator
      tabBar={props => <TabBarWithIndicator {...props} />}
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarStyle: {
          backgroundColor: Colors.backgroundDark,
          borderTopColor: Colors.hairline,
          borderTopWidth: 1,
          height: 64,
          paddingBottom: 10,
          paddingTop: 8,
          elevation: 0,
          shadowOpacity: 0,
        },
        tabBarActiveTintColor: Colors.primaryRed,
        tabBarInactiveTintColor: Colors.textMuted,
        // Design: Archivo 700 uppercase with slight tracking. The size stays at the current 10pt:
        // at 12pt the uppercase "CALENDARIO" (~81pt wide) would be truncated in a ~75–78pt tab.
        tabBarLabelStyle: {
          ...Type.tabLabel,
          fontSize: 10,
          letterSpacing: 0.4,
          marginTop: 2,
        },
        tabBarIcon: ({ focused, color, size }) => {
          let iconName;

          if (route.name === 'Inicio') {
            iconName = focused ? 'home' : 'home-outline';
          } else if (route.name === 'En Vivo') {
            iconName = focused ? 'pulse' : 'pulse-outline';
          } else if (route.name === 'Tablas') {
            iconName = focused ? 'trophy' : 'trophy-outline';
          } else if (route.name === 'Calendario') {
            iconName = focused ? 'calendar' : 'calendar-outline';
          } else if (route.name === 'Más') {
            iconName = focused ? 'grid' : 'grid-outline';
          }

          return <Ionicons name={iconName} size={21} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Inicio" component={HomeScreen} />
      <Tab.Screen name="En Vivo" component={LiveScreen} />
      <Tab.Screen name="Tablas" component={ClasificacionScreen} />
      <Tab.Screen name="Calendario" component={CalendarioScreen} />
      <Tab.Screen name="Más" component={MasScreen} />
    </Tab.Navigator>
  );
}

const styles = StyleSheet.create({
  indicator: {
    position: 'absolute',
    top: 0,
    left: 0,
    height: 3,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    backgroundColor: Colors.primaryRed,
  },
});
