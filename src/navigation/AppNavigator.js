import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Colors } from '../core/theme/colors';

import BottomTabNavigator from './BottomTabNavigator';
import DetalleGPScreen from '../features/races/screens/DetalleGPScreen';
import PerfilPilotoScreen from '../features/standings/screens/PerfilPilotoScreen';
import ComparadorScreen from '../features/standings/screens/ComparadorScreen';
import ARScreen from '../features/telemetry/screens/ARScreen';
import BuscarCarreraScreen from '../features/telemetry/screens/BuscarCarreraScreen';
import FavoritosScreen from '../features/user/screens/FavoritosScreen';
import PerfilScreen from '../features/user/screens/PerfilScreen';
import HistorialWebScreen from '../features/home/screens/HistorialWebScreen';

const Stack = createNativeStackNavigator();

export default function AppNavigator() {
  return (
    <NavigationContainer>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: Colors.background },
          animation: 'slide_from_right'
        }}
      >
        <Stack.Screen name="MainTabs" component={BottomTabNavigator} />
        <Stack.Screen name="DetalleGP" component={DetalleGPScreen} />
        <Stack.Screen name="PerfilPiloto" component={PerfilPilotoScreen} />
        <Stack.Screen name="Comparador" component={ComparadorScreen} />
        <Stack.Screen name="RealidadAumentada" component={ARScreen} />
        <Stack.Screen name="Favoritos" component={FavoritosScreen} />
        <Stack.Screen name="Perfil" component={PerfilScreen} />
        <Stack.Screen name="HistorialWeb" component={HistorialWebScreen} />
        <Stack.Screen name="BuscarCarrera" component={BuscarCarreraScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

