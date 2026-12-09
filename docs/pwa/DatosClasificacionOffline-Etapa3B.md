# PWA Etapa 3B: Clasificación offline

## Alcance

Base `a548801` (Etapa 3A), rama `feature/pwa-etapa3-clasificacion-offline`. Esta etapa permite consultar pilotos y constructores descargados previamente. No descarga otras temporadas en segundo plano ni incorpora la corrección independiente de iconos `e0888d1`.

Se reutilizan Jolpica, F1DataService y AsyncStorage mediante LocalStorageManager. No se modifica Service Worker, Vercel, Calendario, Histórico, Comparador, OpenF1, favoritos, autenticación ni Supabase.

## Almacenamiento y contratos

Las claves existentes se conservan, sin una segunda caché:

- `@f1fan_cache_jolpica_v2_driver_standings_<año>`.
- `@f1fan_cache_jolpica_v2_constructor_standings_<año>`.

Cada entrada mantiene `{ timestamp, data }`, con datos públicos de Jolpica y su identidad original. El TTL sigue siendo una hora. Una copia dentro de ese plazo evita la consulta de red habitual; no demuestra que Jolpica no haya cambiado. Una copia vencida se conserva y se utiliza si la consulta falla.

Los métodos públicos `getSeasonDriverStandings(year)`, `getSeasonConstructorStandings(year)` y `getChampionshipStandings(year)` conservan sus datos y campos existentes. Admiten el segundo argumento opcional `{ forceRefresh: true }`. Agregan metadatos por tabla: `storedAt` (milisegundos o null si no se confirmó el guardado), `stale`, `persisted` e `incomplete`. La procedencia sigue usando `api`, `cache` o `stale-cache`. Los errores de ambas tablas permanecen independientes.

`getCachedSeasonStandings(year)` lee solo almacenamiento local, valida las dos tablas y devuelve `{ drivers, teams }`, con null por tabla ausente o inválida; devuelve null si ninguna es válida. No transforma ni descarga datos. Se usa para acreditar la preferencia de Clasificación cuando la lista de temporadas falla. Una copia vacía válida también acredita ese año. La lista remota disponible mantiene su prioridad; una copia local no añade años al selector ni valida años que una lista disponible haya descartado.

Las copias previas válidas siguen siendo legibles. Una copia corrupta, de otro año, con identidades repetidas o datos malformados se ignora, sin borrarla ni presentarla como clasificación. Las respuestas completas vacías sí se guardan. Los valores opcionales ausentes permanecen desconocidos; no se completan puntos, posiciones ni participantes con constantes locales.

## Resumen compacto de estado

Debajo del selector de temporada y encima del buscador se muestra un único bloque, con el mismo criterio de posición y estilo del control Actualizar calendario. El botón visible se llama **Actualizar clasificación**, informa cuando está actualizando y se deshabilita durante la carga.

Si ambas tablas comparten procedencia y fecha, se presenta un único resumen y una fecha de guardado. Si difieren, se identifican en líneas breves como `Pilotos: copia local vigente · ronda 20` y `Constructores: API Jolpica · ronda 20`. La agrupación compara la fecha/hora mostrada en Santiago con precisión de minutos, para no duplicar líneas por diferencias de milisegundos entre escrituras. Las fechas distintas se identifican por tabla; una fecha compartida se muestra una sola vez. Las rondas distintas se conservan sin asignar una a la otra tabla.

Los errores, avisos y estados vacíos idénticos se agrupan. Los fallos parciales conservan el nombre de la tabla afectada. El error y la procedencia local explican el fallback, sin repetir su párrafo. Los avisos de guardado fallido y de campos desconocidos se mantienen; la nota sobre actualidad de la copia aparece una sola vez. No cambian contratos, caché, TTL, persistencia ni consultas deportivas.

Los fallos de consulta usan avisos comprensibles. Con una copia local validada y participantes: «No se pudo actualizar. Se muestran los últimos datos guardados». Sin copia válida: «No se pudo actualizar. Los datos no están disponibles». Una copia válida vacía conserva el estado vacío y aclara que no contiene clasificaciones. Un fallo parcial lleva el nombre de la tabla afectada; los avisos iguales se agrupan sin duplicarlos. Mensajes como `Failed to fetch` o códigos HTTP no se renderizan en Clasificación: la causa técnica permanece en `error` de la respuesta del servicio o en el estado del fallo general para depuración. No se modifican las reglas de lectura, guardado ni actualización.

## Actualización y concurrencia

El botón Actualizar clasificación y el gesto de recarga fuerzan ambas consultas con `cache: no-store`, aunque las copias sean vigentes. Un fallo conserva el último respaldo válido y muestra el error y su procedencia local. Un fallo de escritura permite mostrar la respuesta API, pero informa que no se guardó; la copia anterior permanece disponible.

La paginación debe completarse y validarse antes del guardado confirmado. Las solicitudes simultáneas por tabla y año comparten trabajo. Una actualización forzada puede reemplazar una consulta normal pendiente; la respuesta antigua no puede sobrescribir la nueva copia. Las escrituras utilizan la cola existente de LocalStorageManager. La pantalla descarta resultados de una temporada anterior y conserva búsqueda, pestaña y navegación.

## Verificación automatizada

Las pruebas nuevas ejecutan servicios, modelos, hook y componentes reales con HTTP, AsyncStorage, reloj e iconos nativos simulados. Cubren copias vigentes, vencidas, ausentes, corruptas y vacías; actualización explícita; errores de almacenamiento; recuperación de conexión; resultados parciales; identidad y temporada; restauración offline; y concurrencia.

Resultados reales después del ajuste de avisos:

| Comprobación | Resultado |
| --- | --- |
| Pruebas afectadas: Clasificación offline, pantallas de campeonato y selector de Clasificación | 75 pruebas aprobadas en 3 suites. |
| `npm test -- --runInBand` | 670 pruebas aprobadas en 47 suites; ninguna fallida ni omitida en la suite estándar. |
| `npm run build:web` | Exportación Expo correcta; generados `dist/sw.js` y `dist/pwa-precache.json`. |
| `npm run pwa:check` | Aprobado: 30 recursos del shell y los controles del manifiesto y recursos públicos. |
| `git diff --check` | Sin errores. |

La implementación offline agregó inicialmente 71 casos: 56 de servicios y 15 de pantalla. El ajuste compacto actualiza las expectativas de presentación afectadas y añade 6 casos de agrupación, ubicación, estados diferentes y precisión de fecha: 21 casos de pantalla offline y los mismos 56 de servicios en ese momento. El ajuste de avisos añade 7 regresiones más: fallos parciales en ambas direcciones, con y sin respaldo, ausencia total, copia vacía y fallo general; son ahora 28 casos de pantalla offline y 56 de servicios. Se mantienen las comprobaciones funcionales y el estado vacío válido aunque falle su actualización. La suite estándar mantiene su configuración previa: los casos de QA intencionalmente fallidos se ejecutan aparte y no se incluyen en estas cifras.

Las pruebas afectadas se ejecutaron con:

```powershell
npm test -- --runInBand __tests__/screens/StandingsOfflineScreen.test.js __tests__/screens/ChampionshipScreens.test.js __tests__/screens/ClasificacionSeasonSelector.test.js
```

Versión del shell generado: `68955487be01232902ac082fa9711b8a9de34599e6617cfd54c2f57beaf28394`. Cambia por el bundle de la aplicación; la plantilla y el generador del worker permanecen sin modificaciones. No se incorporó `e0888d1`.

No se han realizado validaciones HTTP reales ni manuales nuevas como parte de esta implementación. No se ejecutó una nueva medición de cobertura: no se pidió para esta etapa y no se cambió su configuración.

## Procedimiento manual: Chrome local

1. Ejecutar `npm run build:web` y `npm run pwa:check`. Servir esa compilación desde la raíz:

   ```powershell
   npx serve dist -l 8080 --config "C:\Users\nikol\Documents\GitHub\F1FAN-pwa-investigacion\serve.pwa.json"
   ```

2. Abrir `http://localhost:8080` online. Esperar el worker activo de esta compilación; si está en espera, cerrar todas las ventanas de ese origen y volver a abrir. Recargar para que la página esté controlada. No activar Bypass for network.
3. Entrar a Clasificación, seleccionar una temporada y revisar PILOTOS y CONSTRUCTORES. Confirmar dos consultas Jolpica, temporada correcta y el resumen de procedencia y fecha de guardado. Si ambas tablas comparten el estado, debe aparecer una sola vez; si difieren, se identifican por tabla. En Application → Local Storage, revisar sus dos claves, sin alterar favoritos ni sesiones.
4. Mantener DevTools abierto, activar Disable cache y Offline, y recargar. Se debe conservar la temporada elegida y aparecer la procedencia local vigente y la fecha de guardado en Santiago, agrupadas cuando coinciden. Abrir el perfil, volver y comprobar pestañas, búsqueda y favoritos sin modificar las estadísticas.
5. Pulsar Actualizar clasificación offline. Debe intentar consultar y conservar los datos locales; el fallo no debe borrar ni cambiar la fecha del respaldo. Confirmar el aviso «No se pudo actualizar. Se muestran los últimos datos guardados», sin texto técnico, solo si hay registros guardados; con una copia vacía debe indicarse que no contiene clasificaciones y sin copia deben indicarse datos no disponibles. En fallos parciales el aviso identifica Pilotos o Constructores. Volver a Online y actualizar: debe consultar incluso dentro del TTL y mostrar API Jolpica si la respuesta es válida.
6. Para comprobar una copia vencida sin esperar una hora, guardar previamente una copia del valor original y modificar únicamente `timestamp` de las dos entradas de prueba a más de una hora en el pasado; no modificar sus datos. Offline, recargar y comprobar copia local vencida y fecha original modificada. Esa manipulación es una prueba controlada, no evidencia de permanencia durante una hora real. Después, online, actualizar para restaurar entradas válidas.
7. Para comprobar ausencia parcial, respaldar y eliminar solo la clave de pilotos de esa temporada (no todos los datos del sitio). Offline, recargar: constructores sigue disponible y pilotos informa que no hay copia válida. Repetir de forma inversa. Con ambas claves ausentes debe informar ausencia sin participantes inventados. Online, actualizar para volver a preparar esa temporada.
8. Para restauración sin lista, conservar las tablas y `@f1fan_standings_season`, eliminar solo `@f1fan_cache_jolpica_v1_seasons` y recargar offline. Debe conservar el año guardado si cualquiera de sus tablas es válida y advertir que la lista no pudo consultarse. La apertura del selector puede mostrar el error de lista; no inventa opciones.
9. Con red lenta, cambiar rápidamente entre dos temporadas y comprobar que datos, título, procedencia y navegación corresponden a la última selección. No debe haber consultas de otras temporadas en segundo plano.

La apertura del shell offline proviene de Etapa 2. La corrección separada de fuentes no se incorpora aquí: el posible problema visual de iconos de esa base debe registrarse por separado del resultado de recuperación de clasificaciones.

## Vercel Preview y offline real

Después de publicar por el flujo autorizado del equipo, repetir el procedimiento con el mismo origen HTTPS del Preview. Las copias pertenecen al origen: localhost, cada Preview y producción no comparten almacenamiento. Preparar la versión con conexión y verificar su worker activo antes de probar offline. No desactivar protección de Vercel ni guardar contenido privado.

En una PWA instalada, preparar una temporada con conexión, cerrar todas sus ventanas, desconectar la red y volver a abrirla. Verificar ambas tablas y sus metadatos. La recuperación deportiva usa AsyncStorage, por lo que también es compatible con Android; comprobar por separado cierre y reapertura en dispositivo. No se afirma validación física de Android ni de Vercel Preview en esta entrega.

## Límites y evidencia pendiente

- El navegador o sistema puede borrar el almacenamiento; no se garantiza retención indefinida.
- Offline no se obtienen novedades ni temporadas nunca descargadas. Los datos almacenados representan la última consulta guardada, no una certificación de actualidad oficial.
- Un fallo HTTP se identifica como fallo de consulta, no automáticamente como desconexión.
- No se incluyen E2E, capturas ni validación manual o HTTP real nueva. Pendientes: Chrome local, Preview y dispositivo offline con sus evidencias.
