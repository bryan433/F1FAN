# Persistencia del selector de temporadas

## Alcance y decisiones

Calendario y Clasificación conservan preferencias **independientes**. Cambiar el año
en una pantalla no cambia el de la otra. El comportamiento previo permitía consultar
años distintos; una preferencia global introduciría un cambio ajeno a esta mejora.

Se reutiliza AsyncStorage y LocalStorageManager, sin dependencias nuevas:

| Pantalla | Clave | Valor |
| --- | --- | --- |
| Calendario | `@f1fan_calendar_season` | Año como texto, por ejemplo `2025` |
| Clasificación | `@f1fan_standings_season` | Año como texto, por ejemplo `2024` |

Estas claves no tienen TTL. Son preferencias locales del dispositivo/origen,
independientes de favoritos, ajustes, Supabase y de la caché deportiva existente.
No se implementa almacenamiento offline deportivo ni se modifica el service worker.

## Restauración y errores

- Sin preferencia válida se mantiene el año actual de `America/Santiago`, incluso
  cuando UTC ya pertenece al año siguiente. No se consulta la lista de años al
  iniciar si no hace falta validar una preferencia.
- Un año guardado debe tener cuatro dígitos, ser al menos 1950 y pertenecer a la
  lista de `getSeasons()` (incluida su caché existente).
- La consulta deportiva espera a la restauración: no se descarga primero el año
  actual para luego reemplazarlo por el guardado.
- Un error leyendo almacenamiento, validando años o una lista vacía/no coincidente
  conserva el comportamiento predeterminado. Los fallos de lectura/validación se
  informan; no se sobrescribe ni se elimina la preferencia guardada por esos fallos.
- Se puede abrir el selector durante la restauración. Ambas operaciones comparten
  la consulta de años; una selección manual gana a lecturas tardías.
- Las escrituras se ordenan por pantalla. La última elección prevalece. Si guardar
  falla, se conserva el año visible y se informa que solo vale para esta sesión.
- En Clasificación, una temporada explícita y válida recibida por navegación tiene
  prioridad sobre la guardada. Esa navegación no sobrescribe la preferencia: solo
  elegir una opción del selector la guarda, incluso si se elige el año ya visible.
- Búsqueda, filtros, pestañas, favoritos y contratos deportivos permanecen vigentes.

## Validación automatizada

Pruebas con HTTP y AsyncStorage simulados; se ejecutan los componentes, el hook,
LocalStorageManager, servicios y adaptadores reales. Cubren guardado/restauración,
preferencias independientes, año de Santiago, datos inválidos/no publicados, errores
de almacenamiento/HTTP, caché, orden de escrituras, respuestas tardías y navegación.
Resultados ejecutados en `feature/persistencia-temporadas`, partiendo de
`27a5fb2dacb0dda9cc89d25b88dd936177e6d856`:

| Comprobación | Resultado real |
| --- | --- |
| Suite inicial: `npm test -- --runInBand` | 479 aprobadas, 40 suites |
| Pruebas relacionadas (archivos indicados debajo) | 152 aprobadas, 8 suites |
| Suite final: `npm test -- --runInBand` | 521 aprobadas, 42 suites; 0 fallidas |
| `npm run build:web` | Exportación correcta; shell PWA de 30 recursos |
| `npm run pwa:check` | Aprobado; manifiesto, íconos, entrada Expo e inventario |
| `git diff --check` | Sin errores |

En Windows se invocó `npm.cmd`. Las 42 pruebas nuevas se distribuyen en
`__tests__/screens/SeasonPersistence.test.js` (31) y
`__tests__/storage/SeasonPreferences.test.js` (11).
El comando relacionado fue `npm test -- --runInBand` seguido de estos ocho archivos:

- `__tests__/screens/CalendarioScreen.test.js`
- `__tests__/screens/CalendarioSeasonSelector.test.js`
- `__tests__/screens/ClasificacionSeasonSelector.test.js`
- `__tests__/screens/ChampionshipScreens.test.js`
- `__tests__/screens/FavoritesSync.test.js`
- `__tests__/components/SeasonSelector.test.js`
- `__tests__/screens/SeasonPersistence.test.js`
- `__tests__/storage/SeasonPreferences.test.js`

Se adaptó una prueba anterior de `ChampionshipScreens.test.js`: el segundo evento
de foco invoca el listener vigente después de restaurar la preferencia, en lugar
del listener inicial ya sustituido. Se mantienen las expectativas de caché y dos
solicitudes HTTP. No se eliminaron ni se debilitaron casos anteriores.

El build emitió advertencias del entorno sobre `NO_COLOR`/`FORCE_COLOR`; terminó
correctamente. La versión generada del shell es
`e3e52a91203c524f6d2b9330555014c03a8c0127dfe920cd32d03796c3ce9253`.
Los artefactos `dist/` están ignorados por Git; no se cambió la implementación
del service worker, sus verificaciones, las dependencias ni la configuración.

## Comprobación manual en web/PWA — pendiente

1. Ejecutar `npm run build:web` y `npm run pwa:check`.
2. Servir `dist` con la configuración existente (sin `-s`):
   `npx serve dist -l 8080 --config "C:\Users\nikol\Documents\GitHub\F1FAN-pwa-investigacion\serve.pwa.json"`.
3. Si hay una PWA anterior, permitir que se active la versión nueva y cerrar sus
   ventanas anteriores. Probar siempre en el mismo origen, por ejemplo
   `http://localhost:8080`: otro puerto, dominio o protocolo tiene otro almacenamiento.
4. En Calendario seleccionar 2025; en Clasificación, 2024. Confirmar los encabezados,
   carreras/tablas y horarios de Santiago. Probar búsqueda, filtros y ambas pestañas.
5. Recargar y luego cerrar/reabrir la aplicación o PWA. Abrir ambas pantallas y
   comprobar que cada una conserva su año sin mostrar primero datos del año actual.
6. Abrir el detalle de un GP histórico y regresar. Comprobar temporada/ronda y selección.
   En Clasificación, abrir Comparador/perfil y volver; comprobar el año recibido.
7. En DevTools → Application → Local Storage comprobar las dos claves. Con la app
   cerrada, cambiar una a `abc` y reabrir: debe usarse el año actual. Repetir con un
   año no publicado, por ejemplo `1949` (inválido) o uno de cuatro dígitos ausente
   de la lista de Jolpica. No modificar las claves de favoritos ni borrar datos globales.
8. Para revisar un fallo de validación, guardar un año válido, quitar únicamente la
   caché de temporadas si es necesario y bloquear la petición `seasons.json` en
   DevTools. Reabrir: debe informarse el fallo, utilizar el año actual y conservar
   la preferencia. Desbloquear y reabrir: debe restaurarse el año guardado.

## Comprobación manual en Android — pendiente

1. Abrir esta revisión en un dispositivo/emulador mediante el flujo existente de
   Expo (`npm run android` o `npx expo start` y Expo Go compatible con SDK 51).
2. Seleccionar años distintos en Calendario y Clasificación, salir y cerrar el proceso
   de la aplicación. Reabrir el mismo proyecto y verificar ambos años.
3. Cambiar rápidamente entre años, comprobar la última elección y repetir el cierre.
4. Probar filtros, búsqueda, pestañas, favoritos y regreso del detalle. No borrar los
   datos de la aplicación ni reinstalarla durante esta prueba: esas acciones pueden
   eliminar el almacenamiento local y no representan un cierre normal.

No se afirma una validación manual en navegador o Android por ejecutar Jest o la
exportación web. Tampoco se garantiza consultar datos deportivos nuevos sin conexión:
eso depende de la caché deportiva existente y queda fuera de esta implementación.
