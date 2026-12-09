# PWA Etapa 3A — Calendario consultado sin conexión

## Alcance y contratos

Se conserva una sola copia por año en `@f1fan_cache_jolpica_v1_calendar_{year}`,
con el formato existente `{timestamp,data}`. No se descargan otras temporadas ni
se incorpora otra base de datos. Las copias anteriores válidas siguen siendo legibles.

`getCalendar(year)` conserva el arreglo de modelos GranPremio. El nuevo
`getCalendarSnapshot(year, {forceRefresh})` añade metadatos por respuesta:
`origin` (`api`, `cache`, `stale-cache`), `storedAt`, `stale`, `persisted`,
`incomplete`, `warning` y `error`. `getSeasonCalendar()` conserva `{data,warning}`;
la nueva consulta Jolpica con metadatos y la anterior comparten caché y coordinación.

`getCachedSeasonCalendar(year)` solo lee una copia validada; no inicia HTTP. El hook
de temporadas utiliza esa prueba únicamente para Calendario cuando falla la lista
de años. Clasificación conserva su comportamiento y sus preferencias independientes.

## Integridad y comportamiento

- TTL: una hora. Una copia dentro del TTL evita HTTP; no demuestra conexión ni
  actualidad oficial. La UI lo aclara y muestra fecha local de guardado en Santiago.
- Copia vencida: se intenta actualizar; ante un fallo se devuelve la última copia
  del mismo año con advertencia y fecha original. No se renueva su timestamp.
- Actualizar calendario y el gesto de refresco omiten el TTL. Las peticiones de
  calendario usan `cache: no-store` para evitar también la caché HTTP del navegador. Un fallo conserva la
  copia anterior; un HTTP 404/503 no se describe automáticamente como desconexión.
- Sin copia válida y sin respuesta, se muestra ausencia de datos locales y reintento.
- Un calendario completo con cero carreras se guarda como `[]`; una respuesta vacía
  válida puede reemplazar la copia anterior. No equivale a una descarga fallida.
- Identidad season/round, rondas únicas, metadatos de almacenamiento y paginación
  completa se validan antes de aceptar/guardar. JSON corrupto o fecha de guardado
  inválida no se presenta como copia utilizable. No se borra para ocultar el fallo.
- Datos opcionales ausentes se conservan desconocidos y se identifican como información
  parcial. Una descarga cortada/paginación fallida no reemplaza la copia anterior.
- Los avisos de la nueva consulta son propios de Calendario: un error de escritura
  no notifica una desconexión global a otras pantallas.
- El guardado confirmado propaga fallos. La respuesta API puede mostrarse, pero si
  no se guardó no se anuncia disponible offline. Una copia previa permanece intacta.
- Consultas del mismo año comparten trabajo. Las actualizaciones explícitas pueden
  sustituir una consulta normal pendiente; sus respuestas antiguas no sobrescriben
  la copia más reciente. Las escrituras se ordenan por clave.
- Se conservan filtros por fechas programadas, búsqueda y navegación con season/round.
  No se declaran resultados oficiales ni estados en vivo por comparar fechas.

No se cambia el service worker, Vercel, Histórico, Comparador, autenticación,
Supabase, favoritos ni OpenF1. No se guardan datos privados o respuestas autenticadas.
El build regenera artefactos ignorados de `dist/` mediante el proceso existente.

## Pruebas automatizadas

HTTP y AsyncStorage simulados, con servicios, adaptadores, hook y pantalla reales.
Resultados reales en `feature/pwa-etapa3-calendario-offline`, partiendo de
`2f4538ed33efec8ec199d9176d041d673771303b`:

| Comprobación | Resultado |
| --- | --- |
| Pruebas relacionadas, siete suites | 171 aprobadas |
| `npm test -- --runInBand` | 586 aprobadas en 45 suites; 0 fallidas |
| `npm run build:web` | Aprobado; 601 módulos, 30 recursos PWA |
| `npm run pwa:check` | Aprobado; manifiesto, íconos, bundle e inventario |
| `git diff --check` | Sin errores |

En Windows se invocó `npm.cmd`. Se agregaron 45 casos: 34 en
`__tests__/services/CalendarOffline.test.js` y 11 en
`__tests__/screens/CalendarOfflineScreen.test.js`. Las 541 pruebas previas siguen
aprobando. Las pruebas anteriores de Calendario/persistencia ahora observan
`getCalendarSnapshot` en la pantalla, conservando las verificaciones de año,
solicitudes, filtros, navegación y datos. Los mocks unitarios de Jolpica simulan
la nueva lectura de metadatos y el guardado confirmado.

El comando relacionado fue `npm test -- --runInBand` seguido de:

- `__tests__/services/CalendarOffline.test.js`
- `__tests__/screens/CalendarOfflineScreen.test.js`
- `__tests__/services/JolpicaService.test.js`
- `__tests__/services/F1DataService.test.js`
- `__tests__/screens/CalendarioScreen.test.js`
- `__tests__/screens/CalendarioSeasonSelector.test.js`
- `__tests__/screens/SeasonPersistence.test.js`

Versión de shell generada automáticamente:
`5b7ac5f084c48d26e8f19a15433bc7804710a855e26c73832ed795ef3ca6108d`.
El build emitió advertencias `NO_COLOR`/`FORCE_COLOR` del entorno, sin impedir la
exportación. Los archivos generados de dist están ignorados; no se modificó la
implementación del service worker ni su política de actualización/integridad.

Las comprobaciones físicas de los procedimientos siguientes **no se ejecutaron**.
No se creó ningún despliegue, commit, push ni Pull Request.

## Validación manual Chrome local — pendiente

1. Ejecutar `npm run build:web`, `npm run pwa:check` y servir sin fallback SPA:

   ```powershell
   npx serve dist -l 8080 --config "C:\Users\nikol\Documents\GitHub\F1FAN-pwa-investigacion\serve.pwa.json"
   ```

2. Abrir `http://localhost:8080` con red, confirmar service worker activo/controlador
   de la compilación nueva. Cerrar ventanas anteriores si queda una actualización waiting.
3. Abrir Calendario, elegir un año publicado y esperar sus carreras y confirmación de
   guardado. Anotar año, fuente, URL, fecha/hora y capturar Local Storage/Network.
4. En Application → Local Storage comprobar la clave del calendario y su timestamp.
   La copia deportiva está en Local Storage, no en Cache Storage del service worker.
5. Desconectar mediante DevTools → Network → Offline. Recargar, abrir Calendario y
   confirmar el mismo año, carreras, procedencia local y fecha de guardado. Probar
   búsqueda, TODO/PRÓXIMAS/ANTERIORES, detalle del GP y regreso.
6. Con la aplicación cerrada, modificar únicamente el timestamp del calendario probado
   a más de una hora de antigüedad. Reabrir offline: debe mostrar copia vencida y aviso,
   sin cambiar la fecha original. No cambiar los datos ni borrar favoritos/sesiones.
7. Para la validación sin lista de temporadas, quitar solo
   `@f1fan_cache_jolpica_v1_seasons`, conservando la preferencia y copia del calendario.
   Reabrir offline: debe mantener el año guardado. El selector puede informar que
   no pudo cargar la lista; eso no debe impedir leer el calendario acreditado localmente.
8. Pulsar Actualizar offline: debe conservar la copia e informar. Volver a Online y
   actualizar: observar una petición real incluso con TTL vigente, y nuevo guardado.
9. Probar un año sin copia (preparando su selección online sin completar su calendario,
   o quitando únicamente su clave de prueba). Offline debe indicar que no hay copia
   válida, sin mostrar carreras de otro año. Registrar el procedimiento exacto.
10. Cerrar/reabrir la PWA sin red, desactivando Wi-Fi/datos para impedir peticiones
    reales a Jolpica. DevTools Offline puede dejar de aplicarse al cerrar su ventana;
    no usarlo como única evidencia de una reapertura física. En localhost el servidor
    puede seguir accesible: la prueba del shell requiere además el escenario Offline
    del navegador. Confirmar que no basta con dejar una pantalla cargada en memoria. Restaurar la red y los datos de prueba al finalizar.

## Vercel Preview — pendiente

Después de que el usuario publique esta revisión, repetir el procedimiento en una
URL de Preview estable, en el mismo navegador/origen. No se ha creado un despliegue
durante esta tarea. Producción, localhost y otro dominio Preview no comparten datos.
Confirmar que la protección de acceso permita servir los recursos públicos conforme
a la configuración existente; no desactivarla ni introducir tokens de bypass.

Esperar activación del shell nuevo y preparar el año online en ese mismo Preview
antes de cortar la red. Capturar service worker, Network, claves y pantallas; comprobar
reapertura offline, copia vencida, actualización fallida y vuelta online.
Una actualización del shell no debe borrar las preferencias ni la copia deportiva.

## Límites

El almacenamiento puede ser borrado o quedar sin espacio; no se garantiza retención
indefinida. No se han medido tamaños máximos reales ni cuotas en dispositivos físicos.
Una red que no responde puede esperar el timeout existente de 10 segundos por petición
antes de recuperar la copia vencida. No hay actualización automática en segundo plano.
Los resultados Jest no validan CORS/contenido real de Jolpica, instalación PWA ni
persistencia física. Las pruebas manuales local/Preview/Android siguen pendientes.

## Comprobación Android — pendiente

Con un entorno compatible con el Expo SDK 51 existente, consultar el año online,
verificar su guardado y cerrar el proceso. Activar modo avión y reabrir el mismo
proyecto/aplicación sin borrar datos; comprobar año, origen local y fecha. Volver a
conectar y actualizar explícitamente. La disponibilidad del propio bundle en un
entorno Expo Go/Metro es distinta de la caché deportiva; no atribuir un fallo de
carga del entorno de desarrollo a esta caché. No se compiló ni se validó un binario
Android durante esta tarea.
