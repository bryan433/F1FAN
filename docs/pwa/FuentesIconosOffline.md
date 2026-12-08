# Fuentes de Expo Vector Icons sin conexión

## Alcance y causa

Corrección independiente de PWA Etapa 3A, sobre `fix/pwa-offline-icon-fonts`, con base en `2f4538e`. No incorpora el calendario offline de `a548801`.

El shell ya precarga las fuentes `.ttf`. Expo SDK 51 solicita Ionicons con `@expo` y `?platform=web&hash=...`, mientras el inventario usa `%40expo` sin consulta. El worker anterior rechazaba cualquier consulta y exigía una ruta idéntica. Así, una fuente presente en Cache Storage podía intentar descargarse de internet y fallar sin conexión. La carga asíncrona de fuentes de Expo Vector Icons puede propagar ese rechazo desde `componentDidMount`.

## Corrección y límites

- Solo se reconocen archivos `.ttf` de `@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/` presentes en el inventario de esta compilación, con nombre e identificador hexadecimal de 32 caracteres.
- Se aceptan las variantes literales `@expo` y `%40expo`. No se decodifican rutas arbitrarias.
- Se acepta la ruta sin consulta o exactamente `platform=web` y `hash=<identificador del archivo>`, en cualquiera de los dos órdenes. Otros parámetros, duplicados, codificaciones alternativas, valores incompletos o hashes diferentes no se interceptan.
- El identificador de Metro en el nombre **no es** el SHA-256 de integridad. La recuperación conserva la verificación SHA-256 del inventario, las opciones de descarga y las restricciones de respuesta existentes.
- Todos los alias usan la misma entrada canónica `%40expo`, sin consulta. No se crean copias adicionales.
- Se mantienen origen local, método GET, exclusión de autorización y rangos, y navegación solo al HTML permitido. No se amplía la caché a APIs, respuestas privadas ni datos deportivos.
- Instalación, actualización y limpieza de versiones no cambian: el nuevo worker espera su activación normal y elimina únicamente versiones anteriores del shell al activarse.

No modifica `node_modules`, dependencias, generador, registro, Vercel, pantallas ni servicios. Si el navegador elimina una fuente y no hay red, sigue siendo imposible recuperarla; no se ocultan los fallos mediante datos de respaldo.

## Comprobaciones automatizadas

`__tests__/pwa/OfflineShell.test.js` ejecuta el worker generado en un entorno de caché y red simuladas. Las fuentes de los casos Jest tienen bytes sintéticos, con el nombre exportado de Ionicons; no equivalen a una validación visual del navegador.

Se comprueban alias, parámetros válidos e inválidos, aislamiento de origen, recuperación canónica, rechazo de bytes alterados, fuente ausente y actualización de versiones. Permanecen las pruebas previas de integridad, instalación y exclusiones de APIs.

Resultados reales de esta corrección:

| Comprobación | Resultado |
| --- | --- |
| `npm test -- --runInBand __tests__/pwa/OfflineShell.test.js` | 78 pruebas aprobadas en 1 suite; 45 casos nuevos y 33 previos. |
| `npm test -- --runInBand` | 586 pruebas aprobadas en 43 suites; ninguna fallida ni omitida. |
| `npm run build:web` | Exportación correcta; `dist/sw.js` y `dist/pwa-precache.json` generados. |
| `npm run pwa:check` | Aprobado: 30 recursos, manifiesto, iconos y entrada Expo verificados. |
| `git diff --check` | Sin errores. |

Versión generada del shell: `052e1e90da1c63a430f441c65285f6ecd4e91132cce7662200836a7595904365`.

Se realizó además una comprobación de solo lectura mediante un script temporal fuera del repositorio: ejecutó `dist/sw.js` con los 30 archivos reales del inventario y Cache Storage simulado en memoria. Tras la instalación, simuló ausencia de red y verificó 114 solicitudes (19 fuentes × 2 formas de `@expo` × 3 variantes de consulta). Todas devolvieron HTTP 200 con tamaño y SHA-256 correctos, sin descargas adicionales ni entradas duplicadas. No es una prueba HTTP contra un servidor ni una ejecución en Chrome.

No se ejecutó una nueva medición de cobertura: esta corrección se verificó con las pruebas de comportamiento del worker y la suite estándar. No se publicaron ni confirmaron cambios en Git.

## Validación manual local en Chrome

1. Generar y comprobar la exportación con `npm run build:web` y `npm run pwa:check`.
2. Ejecutar desde la raíz:

   ```powershell
   npx serve dist -l 8080 --config "C:\Users\nikol\Documents\GitHub\F1FAN-pwa-investigacion\serve.pwa.json"
   ```

3. Abrir `http://localhost:8080` con conexión. En Application → Service Workers comprobar que el nuevo worker termina instalado y activo. Si queda en espera, cerrar todas las pestañas y ventanas de la PWA de ese origen y volver a abrir. Recargar para tener una página controlada. Mantener desactivado «Bypass for network».
4. En Cache Storage comprobar la fuente Ionicons con la ruta `%40expo`, sin parámetros, dentro de la caché `f1fan-shell-v1-...`. No borrar los datos del sitio: eso eliminaría también el worker y su precaché.
5. En Network activar «Disable cache» para evitar que la caché HTTP oculte el problema y seleccionar Offline. Recargar manteniendo DevTools abierto para volver a cargar las fuentes. Verificar que la solicitud dinámica `.ttf?platform=web&hash=...` responde desde ServiceWorker y que no aparece el rechazo de carga de fuentes.
6. Revisar visualmente flechas, búsqueda, pestañas, estrellas y selectores. Los iconos deben conservar sus glifos, sin cuadrados. La disponibilidad de datos deportivos no forma parte de esta corrección; otras consultas pueden fallar sin conexión.
7. Volver a Online y repetir una apertura. No debe generarse una segunda entrada de caché para la misma fuente por tener parámetros.

## Vercel Preview y dispositivo

Después de publicar los cambios mediante el flujo del equipo, repetir los pasos con el origen HTTPS del Preview: preparar con conexión, comprobar la versión activa, pasar a Offline y recargar. No desactivar la protección del despliegue. La cabecera que evita inyectar Vercel Toolbar en el HTML y las verificaciones de integridad se conservan.

En una PWA instalada, cerrarla y abrirla sin red después de preparar esa misma versión permite comprobar el caso real del dispositivo. Para localhost, desconectar internet puede dejar accesible el servidor local: la opción Offline de DevTools sirve para comprobar la ausencia efectiva de red de la página.

Validaciones visuales en Chrome, Vercel Preview y dispositivo: **pendientes de ejecución por el usuario**. Esta documentación no registra capturas ni resultados manuales nuevos.
