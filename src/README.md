# F1FAN - Arquitectura Modular del Código Fuente (`src/`)

El código fuente de **F1FAN** se encuentra estructurado bajo un enfoque **Modular por Dominios (Feature-Driven Architecture)**, separando de manera estricta las funcionalidades de negocio de los componentes y servicios transversales del sistema.

---

## 📁 Mapa de Estructura de Directorios

```text
src/
├── core/                               # Núcleo compartido del sistema
│   ├── components/                     # Componentes UI transversales
│   │   ├── BottomSheet.js              # Hoja modal deslizable con gestos y física de resorte
│   │   ├── ErrorBoundary.js            # Capturador global de errores de renderizado
│   │   ├── Header.js                   # Cabecera de usuario con avatar y saludo
│   │   ├── LoadingScreen.js            # Spinner de carga reactivo
│   │   ├── OfflineBanner.js            # Banner indicador de modo sin conexión
│   │   ├── PressableScale.js           # Botón táctil con respuesta inmediata y escala
│   │   ├── SeasonSelector.js           # Selector modal de temporadas
│   │   ├── SegmentedControl.js         # Control segmentado animado
│   │   └── index.js                    # Barrel export de componentes core
│   ├── hooks/                          # Hooks reutilizables compartidos
│   │   ├── useReduceMotion.js          # Preferencia de accesibilidad "Reducir movimiento"
│   │   ├── useSeasonSelection.js       # Estado y persistencia de temporada seleccionada
│   │   └── index.js                    # Barrel export de hooks
│   ├── models/                         # Entidades del dominio F1
│   │   ├── Circuito.js                 # Modelo de circuito y trazado
│   │   ├── Escuderia.js                # Modelo de equipo / constructor
│   │   ├── GranPremio.js               # Modelo de evento / meeting
│   │   ├── Piloto.js                   # Modelo de piloto
│   │   ├── ResultadoSesion.js          # Modelo de tiempos y posiciones
│   │   ├── Sesion.js                   # Modelo de sesión (Práctica, Clasificación, Carrera)
│   │   └── index.js                    # Barrel export de modelos
│   ├── services/                       # Acceso a datos, APIs y Supabase
│   │   ├── F1DataService.js            # Fachada con datos de API y caché validada
│   │   ├── OpenF1Client.js             # Cliente HTTP con rate-limiting para OpenF1
│   │   ├── OpenF1TrackService.js       # Búsqueda de GPs OpenF1 y obtención de trazado real
│   │   ├── JolpicaService.js           # Servicio para calendario, temporadas e historial
│   │   ├── JolpicaCalendarAdapter.js   # Normalizador de fechas UTC a hora de Santiago
│   │   ├── SupabaseClient.js           # Cliente PostgreSQL Supabase Cloud
│   │   ├── AuthService.js              # Gestión de sesiones y sincronización de nube
│   │   └── index.js                    # Barrel export de servicios
│   ├── storage/                        # Persistencia local reactiva
│   │   ├── LocalStorageManager.js      # AsyncStorage: caché, favoritos, carreras vistas y temporadas
│   │   └── index.js                    # Barrel export de storage
│   ├── theme/                          # Sistema de diseño
│   │   ├── colors.js                   # Paleta oficial F1 en modo oscuro profundo
│   │   └── index.js                    # Barrel export de tema
│   ├── utils/                          # Utilidades puras
│   │   ├── favorites.js                # Resolución de favoritos y migraciones
│   │   ├── motion.js                   # Utilidades de física y resortes para Animated
│   │   ├── timezone.js                 # Cálculos precisos para America/Santiago
│   │   ├── trackGeometry.js            # Normalización y muestreo 2D de coordenadas de circuitos
│   │   └── index.js                    # Barrel export de utils
│   └── index.js                        # Export general de todo el core
│
├── features/                           # Módulos de Negocio / Dominio
│   ├── home/                           # Módulo de Inicio y Hub Central
│   │   ├── screens/
│   │   │   ├── HomeScreen.js           # Pantalla principal con próximo GP y accesos rápidos
│   │   │   ├── MasScreen.js            # Centro de recursos y accesos al sistema
│   │   │   └── HistorialWebScreen.js   # Consulta de historial por temporada para navegador
│   │   └── index.js
│   │
│   ├── races/                          # Módulo de Carreras y Calendario Oficial
│   │   ├── components/
│   │   │   ├── CountdownTimer.js       # Contador regresivo al siguiente evento
│   │   │   ├── RaceCard.js             # Tarjeta de GP con estado e indicador '✓ VISTA'
│   │   │   └── SessionCard.js          # Tarjeta detallada de cada sesión
│   │   ├── screens/
│   │   │   ├── CalendarioScreen.js     # Calendario completo con buscador en tiempo real
│   │   │   └── DetalleGPScreen.js      # Detalle del GP, resultados OpenF1 y calificación ★
│   │   └── index.js
│   │
│   ├── standings/                      # Módulo de Campeonatos y Clasificaciones
│   │   ├── components/
│   │   │   ├── DriverCard.js           # Tarjeta individual de piloto
│   │   │   └── StandingsTable.js       # Tabla interactiva Pilotos / Constructores
│   │   ├── screens/
│   │   │   ├── ClasificacionScreen.js  # Tablas de posiciones oficiales con búsqueda
│   │   │   ├── ComparadorScreen.js     # Cara a cara (Head-to-head) entre dos pilotos
│   │   │   └── PerfilPilotoScreen.js   # Perfil según clasificación actual y botón de favorito
│   │   └── index.js
│   │
│   ├── telemetry/                      # Resultados y geometría de sesiones disponibles
│   │   ├── components/
│   │   │   ├── TelemetryWidget.js      # Indicadores que requieren métricas disponibles
│   │   │   └── TrackMap.js             # Geometría real de circuito OpenF1
│   │   ├── screens/
│   │   │   ├── LiveScreen.js           # Últimos resultados publicados; vacíos explícitos
│   │   │   ├── ARScreen.js             # Visualización 2D; no simula cámara ni posiciones
│   │   │   └── BuscarCarreraScreen.js  # Buscador OpenF1 por temporada para consultar geometría
│   │   └── index.js
│   │
│   ├── user/                           # Módulo de Aficionado y Preferencias
│   │   ├── screens/
│   │   │   ├── PerfilScreen.js         # Perfil del usuario, métricas reales y auth modal
│   │   │   └── FavoritosScreen.js      # Gestión de pilotos y escuderías favoritas + alertas
│   │   └── index.js
│   │
│   └── index.js                        # Barrel export de todas las features
│
├── navigation/                         # Configuración de Rutas y Menús
│   ├── AppNavigator.js                 # Pila principal (Stack Navigator)
│   ├── BottomTabNavigator.js           # Barra inferior con las 5 pestañas principales
│   └── index.js
│
└── index.js                            # Punto de exportación superior del frontend
```

Los datos deportivos se consultan desde Jolpica/OpenF1 y se reutilizan desde cachés
validadas cuando corresponde. No hay un catálogo deportivo de demostración en producción:
si la fuente no entrega un dato, la interfaz lo marca como no disponible. Las noticias,
telemetría actual, radio y realidad aumentada no están integradas y no se simulan.

---

## 🚀 Ventajas de esta Arquitectura

1. **Claridad Inmediata ("Saber qué cosa es qué"):**
   - Si trabajas en carreras, todo está en `features/races`.
   - Si trabajas en clasificaciones, todo está en `features/standings`.
   - Si trabajas en telemetría o AR, todo está en `features/telemetry`.
   - Si trabajas en servicios de red, storage o modelos, todo está en `core/`.
2. **Alta Cohesión y Bajo Acoplamiento:**
   - Los componentes específicos de un módulo (como `RaceCard` o `DriverCard`) conviven directamente con sus pantallas.
3. **Importaciones Limpias vía Barrel Exports:**
   ```javascript
   // En lugar de rutas largas dispersas:
   import { CalendarioScreen, RaceCard } from '../features/races';
   import { F1DataService, LocalStorageManager } from '../core';
   ```
4. **Mantenimiento y Pruebas Seguras:**
   - Todas las 36 suites de pruebas y 397 tests unitarios/integración pasan al 100%.

