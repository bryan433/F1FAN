# A1 — Persistencia de temporada en Histórico

## Alcance

Histórico guarda únicamente la temporada elegida explícitamente por el usuario.
Reutiliza AsyncStorage y los métodos existentes de LocalStorageManager con el
ámbito `historico`, clave `@f1fan_history_season` y valor de texto, por ejemplo `1950`.
La preferencia es independiente de Calendario, Clasificación y favoritos.

No se modifica Comparador, el hook compartido useSeasonSelection, servicios de
Jolpica/OpenF1, Supabase ni el service worker. No hay nuevas dependencias ni una
nueva política de almacenamiento offline deportivo. Se conserva la caché existente.

## Comportamiento

- La lista de temporadas y la preferencia se leen en paralelo. Se decide el año
  válido antes de consultar sus carreras, evitando una consulta provisional.
- La preferencia debe tener cuatro dígitos, ser al menos 1950 y figurar en la lista
  publicada. Si no es válida o no existe, se utiliza el año más reciente de esa lista,
  aunque no coincida con el año actual de Santiago.
- Con una lista vacía no se inventa una temporada ni se consultan carreras.
- El selector permanece en carga hasta resolver la lista y la lectura inicial.
  Una lectura fallida informa y permite usar el año más reciente publicado.
- Reintentar la lista no vuelve a leer la preferencia inicial ni reemplaza una
  selección manual todavía disponible. Las respuestas de carreras anteriores se
  descartan, igual que las respuestas que llegan tras abandonar la pantalla.
- Las escrituras se ordenan mediante LocalStorageManager. La última selección gana.
  Un error de guardado se informa sin revertir el año visible. El error tardío de una
  escritura anterior no se atribuye a otra selección posterior.
- Elegir el mismo año visible también lo guarda, sin volver a cargar las carreras.
- No se guarda búsqueda, modal abierto, errores, cargas ni reintentos. La búsqueda
  conserva su comportamiento durante el uso y se reinicia al montar una pantalla nueva.
- Los valores predeterminados y las restauraciones no se guardan automáticamente:
  un fallo transitorio o un año retirado no sobrescribe la preferencia anterior.

## Validaciones automatizadas

Las pruebas ejecutan los servicios, almacenamiento, pantalla y navegación reales
con fetch y AsyncStorage simulados. No demuestran persistencia física en un navegador
ni en Android, ni validan el contenido de respuestas HTTP reales de Jolpica.

Resultados ejecutados en `feature/persistencia-historico`, sobre
`faf8adf0eaa2151602547add550863489450d7f9`:

| Comprobación | Resultado real |
| --- | --- |
| Pruebas relacionadas | 41 aprobadas en 3 suites |
| `npm test -- --runInBand` | 541 aprobadas en 43 suites; 0 fallidas |
| `npm run build:web` | Aprobado; 601 módulos, shell de 30 recursos |
| `npm run pwa:check` | Aprobado; manifiesto, íconos, entrada Expo e inventario |
| `git diff --check` | Sin errores |

En Windows se ejecutó `npm.cmd`. El comando específico fue:

```powershell
npm test -- --runInBand __tests__/screens/HistorialWebScreen.test.js __tests__/screens/HistorySeasonPersistence.test.js __tests__/storage/SeasonPreferences.test.js
```

Se añadieron **20 casos** en `HistorySeasonPersistence.test.js`. Los tests anteriores
de Histórico solo incorporan mocks de los dos métodos de preferencias; mantienen
sus expectativas. Se amplió el caso existente de independencia de preferencias
para incluir Histórico. Las 521 pruebas previas continúan aprobando.

El build produjo los artefactos ignorados de `dist/`, con versión de shell
`e40120758ebe3f53097aa8fd3581497f9bbeec99efc6de9af080b1395ccd5e0c`, sin cambiar la
plantilla del service worker ni la configuración. Emitió advertencias del entorno
sobre `NO_COLOR`/`FORCE_COLOR`, sin impedir la exportación.

El árbol Git solo contiene los seis archivos de esta mejora; no se crearon commits,
ramas, publicaciones ni Pull Requests. Las validaciones manuales siguientes siguen
pendientes; los PASS no equivalen a su ejecución.

## Validación manual web/PWA — pendiente

1. Desde la raíz del repositorio, ejecutar `npm run build:web` y `npm run pwa:check`.
2. Servir la compilación con la configuración existente, sin `-s`:

   ```powershell
   npx serve dist -l 8080 --config "C:\Users\nikol\Documents\GitHub\F1FAN-pwa-investigacion\serve.pwa.json"
   ```

3. Abrir `http://localhost:8080`. Si hay una PWA anterior, cerrar sus ventanas y
   comprobar que la compilación nueva esté activa antes de validar.
4. Entrar desde Más → Histórico o Calendario → Registro Histórico. Sin preferencia,
   comprobar que el año inicial coincide con el más reciente publicado en la lista.
5. Seleccionar 1950 u otro año publicado; comprobar las carreras, buscar y limpiar
   el buscador. Volver con la flecha y abrir Histórico otra vez: debe mantener el año.
6. Recargar, y después cerrar y reabrir la web/PWA. Histórico debe recuperar ese año,
   con el buscador vacío. Comprobar que Calendario y Clasificación conservan sus propias
   temporadas y que no se han alterado favoritos.
7. En DevTools → Application → Local Storage, comprobar `@f1fan_history_season`.
   Con la app cerrada, probar valores como `abc`, `1949` y un año ausente de la lista:
   al abrir debe utilizar el más reciente publicado. No borrar todo el almacenamiento.
8. Cambiar rápidamente entre años y reabrir: debe conservar la última elección.
   En una prueba aparte, bloquear la petición de temporadas sin copia disponible y
   comprobar error/reintento. Los errores de almacenamiento se verifican automáticamente
   con mocks; no se afirma haberlos reproducido manualmente.

Usar siempre el mismo origen: dominio, puerto o protocolo diferentes tienen otro
almacenamiento. La persistencia no garantiza obtener carreras sin conexión.

## Validación manual Android — pendiente

1. Abrir esta revisión usando el flujo Expo existente (`npm run android` o
   `npx expo start` con un entorno compatible con SDK 51).
2. Entrar en Histórico, seleccionar una temporada publicada y navegar de regreso.
3. Volver a entrar, cerrar el proceso de la aplicación y abrir de nuevo el mismo
   proyecto. Verificar el año, listado, buscador vacío, modal y botón de regreso.
4. Cambiar rápidamente de año y repetir el cierre/reapertura. Verificar también que
   Calendario, Clasificación y favoritos mantienen sus preferencias independientes.

No reinstalar ni borrar datos durante la prueba de cierre normal: esas acciones
pueden eliminar AsyncStorage. La validación nativa física sigue pendiente.
