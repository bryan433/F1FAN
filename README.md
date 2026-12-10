# F1FAN - Aplicación Multiplataforma de Fórmula 1

Aplicación móvil y web **PWA** multiplataforma desarrollada en **React Native con Expo**, conectada a **Jolpica API**, **OpenF1 API** y **Supabase Cloud**, diseñada conforme a las especificaciones del **Informe SRS de F1Fan** y los diseños de **F1FAN MOCKUPS**.

---

## 🏎️ Descripción y Funcionalidades Principales

La aplicación centraliza resultados, posiciones, clasificaciones, calendarios y seguimiento personal del aficionado en una plataforma multiplataforma (Android, iOS y Web/PWA):

- **Horarios de Santiago (`America/Santiago`):** Calculados desde fechas y horas UTC publicadas; los datos ausentes se indican explícitamente sin inventar horarios.
- **Datos Reales Multi-API:**
  - **Jolpica API:** Calendarios multi-temporada, próxima carrera, historial histórico (desde 1950) y tablas de Pilotos/Constructores, con caché local persistente y lectura offline.
  - **OpenF1 API:** Resultados confirmados de sesión (RF-04) y búsqueda de Grandes Premios con proyección del **trazado real del circuito** en la vista AR (`BuscarCarreraScreen` + `OpenF1TrackService`).
- **Gestión del Aficionado y Nube (Supabase + AsyncStorage):**
  - Autenticación real con **Supabase Auth** (registro e inicio de sesión) y respaldo bidireccional en PostgreSQL (`perfiles` y `favoritos`).
  - Colección múltiple de pilotos favoritos, escuderías favoritas, registro de **carreras vistas**, calificaciones (1–5 estrellas) y **notas personales** por Gran Premio.
  - Ajustes funcionales en tiempo real: **Unidades (`km/h` ↔ `mph`)**, **Modo Experto** (micro-sectores en telemetría) y **Modo Anti-Spoilers** (ocultamiento bajo demanda de resultados y ganadores).
- **PWA Instalable y Resiliencia Offline:** Exportación web lista para Vercel con `manifest.webmanifest`, íconos PWA y Service Worker (`scripts/generate-sw.cjs` y `scripts/check-pwa.cjs`).
- El plan maestro y evidencias de pruebas se encuentran en [`docs/pruebas/PlanMaestro-F1Fan.md`](docs/pruebas/PlanMaestro-F1Fan.md) y [`docs/pruebas/PlanMaestro-F1Fan-Final.pdf`](docs/pruebas/PlanMaestro-F1Fan-Final.pdf).

---

## 📱 Pantallas Implementadas

1. **HomeScreen (Inicio):** Saludo dinámico al usuario, próximo Gran Premio con cuenta regresiva, marcado rápido de carrera vista, sesiones de la ronda y accesos directos a Detalle, Comparador, Demo AR y Buscador de Trazado Real OpenF1.
2. **LiveScreen (En Vivo - Demostración):** Torre de tiempos con favoritos reales del usuario, Safety Car interactivo, mapa del circuito, radios y telemetría reactiva a **unidades (`km/h`/`mph`)** y **Modo Experto**.
3. **ClasificacionScreen (Tablas):** Selector de temporadas persistente, buscador en tiempo real, conmutador Pilotos/Constructores, marcado de favoritos y estado de procedencia/caché offline.
4. **CalendarioScreen:** Selector de temporadas persistente, buscador en tiempo real por GP/país/circuito/ronda, filtros (`TODO`, `PRÓXIMAS`, `ANTERIORES`), insignia `✓ VISTA` y acceso al historial.
5. **DetalleGPScreen:** Ficha técnica del circuito, sesiones en hora de Santiago, resultados OpenF1 y resumen de carrera con la vuelta más rápida, clima y mensajes de control publicados (con protección **Anti-Spoilers** si está activada y reintento ante errores), calificación por estrellas, **notas personales** del GP y acceso a trazado real OpenF1.
6. **PerfilPilotoScreen & ComparadorScreen:** Perfil de piloto con favorito múltiple y comparador cabeza a cabeza con barras proporcionales.
7. **ARScreen & BuscarCarreraScreen:** Búsqueda de Grandes Premios reales en OpenF1 por temporada y visualización interactiva de su trazado real o demostración 3D de Marina Bay.
8. **FavoritosScreen & PerfilScreen:** Gestión de pilotos/escuderías favoritas, alertas, métricas reales del aficionado (carreras vistas, favoritos y progreso de temporada), edición de perfil local, autenticación Supabase y ajustes de la app.
9. **MasScreen & HistorialWebScreen:** Hub de recursos, artículos, acceso a trazado real OpenF1 e historial web multi-temporada con buscador por piloto y soporte Anti-Spoilers.

---

## 🏗️ Arquitectura Modular del Proyecto

El código fuente sigue una arquitectura **Modular por Dominios (`src/features/` y `src/core/`)** documentada en [`src/README.md`](src/README.md):

```text
F1FAN/
├── App.js                              # Punto de entrada con SafeAreaProvider, ErrorBoundary y AlertModalHost
├── app.json                            # Configuración de Expo (Android, iOS y Web)
├── vercel.json                         # Configuración de headers PWA y rewrites SPA para Vercel
├── package.json                        # Scripts de ejecución, pruebas Jest y build PWA
├── config/
│   └── jest/                           # Configuraciones centralizadas de Jest
│       ├── jest.config.js              # Suite principal (excluye integridad-usabilidad)
│       ├── jest.unit.config.js         # Suite unitaria y configuración de cobertura
│       └── jest.qa.config.js           # Suite de auditoría QA (integridad-usabilidad)
├── public/                             # Recursos PWA (manifest.webmanifest, íconos, index.html, register-sw.js)
├── scripts/                            # Generación y verificación del Service Worker offline
├── server/                             # Backend auxiliar Express para Render (/health, proxy Jolpica, sync Supabase)
├── docs/                               # Documentación de pruebas, PWA, temporadas y evidencias
├── diagramas/                          # Fuentes históricas PlantUML (.puml)
├── __tests__/                          # Pruebas unitarias, integración, PWA y QA
└── src/
    ├── core/                           # Núcleo compartido (components, hooks, models, services, storage, theme, utils)
    ├── features/                       # Módulos por dominio (home, races, standings, telemetry, user)
    ├── navigation/                     # Navegadores Stack y Bottom Tabs
    └── data/                           # Catálogos locales y datos de demostración
```

---

## 🚀 Instrucciones de Ejecución

Desde la carpeta `F1FAN/`:

```bash
npm ci

# Iniciar servidor de desarrollo Expo
npx expo start

# Ejecutar en navegador web (Expo Web)
npx expo start --web

# Compilar Web + Service Worker PWA y validar recursos
npm run build:web
npm run pwa:check

# Ejecutar en Android o iOS
npx expo start --android
npx expo start --ios
```

---

## 🧪 Pruebas y Calidad

```bash
# Ejecutar suite principal de pruebas (unitarias, integración y regresiones)
npm test

# Ejecutar solo pruebas unitarias (con o sin cobertura)
npm run test:unit
npm run test:unit:coverage

# Ejecutar suite completa en modo CI (GitHub Actions)
npm run test:ci

# Ejecutar auditoría de integridad y usabilidad (QA)
npm run test:qa
```

El pipeline de **Integración Continua (CI)** está configurado en [`.github/workflows/ci.yml`](.github/workflows/ci.yml).
