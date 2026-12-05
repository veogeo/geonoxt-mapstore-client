# Reparación de WFS-T, estilos y OIDC

**Estado al 2 de diciembre de 2026.** GitHub Actions publicó el wheel del commit `040da7d2951dcb122212cd9ec80f83f3f6b16c24` en el run `46973296762`. Incluye la corrección de selección del catálogo. La revisión anterior, `geonoxt-dev-geonode-00025-vhk`, seguía mostrando el error. WFS-T ya se había confirmado con Bearer, QName `geonode:prueba_ex_1` y `totalUpdated=1`.

## Repositorios y ubicación del código

- GeoNode: /Users/nijisaeba/PycharmProjects/geonoxt.
- Cliente MapStore: /Users/nijisaeba/PycharmProjects/geonoxt-mapstore-client.
- Trabajar solo en esos checkouts; no duplicar cambios en Documents/ChatGPT ni en otras copias.
- Todo el código y los parches específicos de GeoNoXT para MapStore viven en `veogeo/` dentro del repo `geonoxt-mapstore-client`. `veogeo/apply-overlay.sh` los aplica durante el build. No se mantienen copias de estas personalizaciones en el repo GeoNode.
- El paquete base y el puntero del submódulo MapStore2 permanecen sin cambios locales. Los parches al framework son entradas temporales del build; no son commits al repo upstream del submódulo.
- El gateway /gsxt sí es necesario: autentica con Bearer y sustituye /gs para estilos, impresión y operaciones relacionadas. No cambiar estas solicitudes a GeoServer directo para evitar el gateway.

## WFS-T y Bearer

La petición del caso debe usar el QName que anuncia la capa seleccionada, por ejemplo geonode:prueba_ex_1, y conservar el targetNamespace entregado por DescribeFeatureType. No enviar solo prueba_ex_1 ni inventar un prefijo.

La regresión ocurrió cuando el constructor de la transacción recibió `featureTypes[0].typeName` sin calificar y envió `prueba_ex_1`. El overlay recompone el prefijo a partir del QName WFS de la capa seleccionada, conserva el nombre local descrito y el `targetNamespace`, y usa la misma preparación al guardar y borrar. No fija `geonode` como prefijo.

WFS-T usa Axios de MapStore. El interceptor OIDC instala el token actual en llamadas al GeoServer configurado y a las rutas GeoNode del mismo origen. La regla local de MapStore queda para solicitudes OGC que no usan Axios. La captura anterior de DevTools mostraba un POST sin Authorization porque el catálogo aún servía un bundle anterior desde los estáticos persistidos. Después de la corrección de estáticos hay que confirmar de nuevo con el bundle actual que el POST incluye Authorization y que el preflight solicita y permite authorization.

## Editor de estilos y /gsxt

Las llamadas de edición y creación permanecen bajo /gsxt/datasets/<id>/rest/.... El gateway valida el Bearer y los permisos del dataset antes de reenviar a GeoServer.

El MapStore original descubre dinámicamente los formatos compatibles consultando rest/about/version, rest/about/manifest y rest/fonts, además de rest/sldservice/capabilities.json. El gateway GSXT actual permite esas lecturas bajo /gsxt/datasets/<id>/rest/ y mantiene las escrituras de estilos dentro de ese mismo ámbito, con Bearer y permisos del dataset. El overlay debe dejar el servicio dinámico (isStatic=false); fijarlo como estático y declarar formats=['sld'] eliminaba el descubrimiento y dejaba solo Base SLD.

La segunda omisión estaba después del descubrimiento: MapStore construye un nuevo objeto de servicio y no conserva campos específicos del overlay. Al perder datasetScoped y datasetId, el siguiente flujo de edición podía volver a la URL directa de GeoServer. El overlay ahora conserva esos dos campos en el servicio actualizado, de modo que las capacidades, lecturas y escrituras siguientes siguen bajo /gsxt/datasets/<id>/rest/.

Se conserva el comportamiento de la versión original de MapStore: sus reglas de edición para estilos integrados permanecen intactas; los estilos que sí son editables deben poder abrirse, guardarse y persistir, y la creación debe ofrecer todos los formatos que anuncie el manifiesto del servidor. La disponibilidad de plantillas CSS depende de que GeoServer anuncie la extensión correspondiente. La edición y creación siguen respetando change_dataset_style y el alcance del dataset.

### Diferencia comprobada entre Stable y GeoNoXT

En Stable, al abrir el editor, el navegador solicita `rest/about/version`, `rest/about/manifest`, `rest/fonts`, `rest/sldservice/capabilities.json`, `rest/layers/<QName>.json` y `rest/workspaces/<workspace>/styles/<style>.json`. En GeoNoXT esas lecturas deben pasar por `/gsxt/datasets/<id>/rest/...` con Bearer; solo cambian la URL del gateway y el tipo de token, no se elimina la cadena de descubrimiento del editor.

En la captura de GeoNoXT del 2 de diciembre a las 3:04 p. m. no aparecen solicitudes a SLDService; los registros de Cloud Run del intervalo de la prueba tampoco muestran llamadas a `/gsxt/datasets/...`. El editor termina en `StyleEditor error`. La causa en el overlay era escuchar la selección del nodo de MapStore (`SELECT_NODE`) y el inicio del servicio, pero no la selección de capa que usa la vista de recurso de GeoNode (`SET_SELECTED_LAYER`). Así, la vista del catálogo podía dejar el servicio sin inicializar y el editor no llegaba a descubrir formatos ni a cargar la capa/estilo.

El parche de selección escucha `SET_SELECTED_LAYER` para actualizar permisos y toma la capa del evento. En el build `6c50c6768`, esta comprobación también emitía `INIT_STYLE_SERVICE`, volver a abrir un dataset podía encadenar esa acción con `SET_SELECTED_LAYER` y bloquear el visor aunque la API devolviera 200. El chequeo de permisos conserva la selección y los permisos de edición. El servicio de estilos se inicializa al abrir el editor mediante `mapstore-core-gsxt-style-rest.patch` y usa la ruta del dataset en GSXT.

El build `46973296762` todavía conservaba otra salida temprana al abrir el editor. El dataset 5 anuncia WMS en `/ows` y WFS en `/wfs`. La detección original de GeoServer requiere un segmento como `/geoserver/` o `/gs/`. Con `/ows` terminaba en la lista WMS de solo lectura, incluso si la selección del catálogo ya había preparado GSXT.

`mapstore-core-gsxt-style-rest.patch` ahora resuelve GSXT al abrir el editor, a partir del ID del dataset y del WMS del GeoServer configurado. Después aplica el reconocimiento original de GeoServer para las capas que no pasan por el gateway. Para el dataset 5 la base es `/gsxt/datasets/5/` y el servicio descubre la versión, formatos, fuentes y capacidades en cada base por dataset. El cambio requiere recompilar los estáticos de MapStore.

En desarrollo, WhiteNoise sirve los estáticos del commit `040da7d2951d` con el parche de `/ows` aplicado, identificados por `gsxt-9aaf994db0db`. En `geonoxt-dev-geonode-00027-vtr` se observaron HTTP 200 para versión, manifiesto, fuentes, capa, metadatos del estilo y SLD. GeoNode corrigió en su propio gateway la reescritura de enlaces que producía `//rest`. Los registros confirmaron la creación de la vista previa temporal (201) y un fallo de actualización (503) por agotamiento de conexiones. El 404 de SLDService pertenece a GeoServer Cloud, cuya imagen activa de `restconfig` carecía de la extensión. El wheel de GitHub citado al inicio precede a la corrección de `/ows`. Los builds posteriores deben incorporar ese parche para conservar el arreglo.

La revisión de GeoServer Cloud `geonoxt-dev-geoserver-sld-activebase` lleva la extensión y devuelve HTTP 200 con el documento de capacidades en la lectura REST autenticada. Cloud SQL quedó en 45 conexiones. WhiteNoise sirve con HTTP 200 el fragmento del editor que había fallado y la lectura WFS sigue respondiendo. Queda por verificar desde Firefox el guardado de un estilo y su persistencia al recargar.

## OIDC actual y futuro cambio de proveedor

Hoy el proveedor OIDC es GeoNode. La configuración publicada por GeoNode define discovery, URLs, cliente, callback, scopes y audience. El cliente usa esa configuración para PKCE, cuenta y renovación. No se implementa un validador genérico ni se migra a Keycloak en esta corrección.

Si la navegación vuelve a un callback OIDC cuyo estado ya no coincide, MapStore descarta los parámetros del retorno, conserva el resto de la URL y reanuda con el token vigente o un flujo nuevo. Solo intercambia un código si corresponde a la solicitud PKCE guardada en la pestaña. Las solicitudes concurrentes comparten el intercambio de ese retorno.

El inicio de sesión interactivo es opcional. GeoNode publica `require_login`
desde `NOXT_MAPSTORE_OIDC_REQUIRE_LOGIN` y `has_session` desde su sesión web.
Sin la variable, los visitantes consultan los recursos públicos con lecturas
anónimas. Los usuarios con sesión conservan el flujo silencioso y las
operaciones de escritura OIDC siguen exigiendo un Bearer válido. Con la
variable en `true`, MapStore solicita autenticación para entrar al catálogo.

Si después se cambia a Keycloak u otro proveedor, revisar toda la cadena: configuración y discovery publicados por GeoNode; inicio PKCE, callback y renovación de MapStore; recuperación de cuenta; token enviado a GeoNode API, /gsxt y GeoServer OGC; validación de issuer, audience y claves en cada backend; CORS/preflight de Authorization; asignación de identidad a permisos GeoNode; URLs y secretos de despliegue. Cada proveedor conserva sus propias URLs y configuración estándar. Un token válido autentica; no concede permisos sobre el recurso.

## Estáticos y almacenamiento

Los bundles y mapstore/version.txt se construyen dentro de la imagen y WhiteNoise los sirve. STATIC_ROOT no debe montarse en GCSFuse. GCSFuse se reserva para uploads/media y Assets de usuarios. La configuración de infraestructura se mantiene en `/Users/nijisaeba/PycharmProjects/geonoxt/veogeo/deployment/taskferry/cloudrun`; su README registra `STATIC_ROOT` dentro de la imagen y WhiteNoise en runtime.

El límite de conexiones de Cloud SQL se documenta en la guía operativa del repositorio GeoNode (`veogeo/deployment/taskferry/cloudrun/README.md`). La revisión geonoxt-dev-geonode-00023-pct sirvió el bundle publicado por WhiteNoise; confirmar el SHA del bundle al cerrar el siguiente build.

## Verificación para cerrar el incidente

Después del próximo build y despliegue, con una sesión autenticada:

1. Confirmar que el catálogo carga el commit nuevo desde static/mapstore/version.txt.
2. Confirmar que POST /wfs lleva Authorization: Bearer, que el preflight permite authorization y que el XML usa el QName exacto de GetCapabilities.
3. Guardar un cambio reversible, comprobar respuesta WFS-T exitosa y releer el valor.
4. Confirmar en Network las lecturas de formato y capacidades bajo `/gsxt/datasets/<id>/rest/` con Bearer; luego listar estilos, editar y guardar uno, crear otro mediante `/gsxt`, recargar y confirmar persistencia.

Un HTTP 200 cuyo cuerpo es ows:ExceptionReport no es una transacción WFS exitosa. Hasta confirmar los cuatro pasos en el servicio desplegado, el incidente sigue abierto.

## 2026-12-05: autorización WFS y regresiones de interfaz

- La identidad pertenece al interceptor OIDC; la autorización corresponde a GeoServer ACL y a los permisos del dataset en GeoNode. No bloquear WFS por el método HTTP o por ausencia de token: GetFeature usa POST, al igual que Transaction. Sin token válido, enviar la solicitud sin Authorization y dejar que el servidor evalúe sus reglas. Con token válido, conservar el Bearer.
- En Cloud Run, POST GetFeature anónimo para `geonode:prueba_ex_1`, namespace publicado `http://geonode`, devuelve FeatureCollection. Una Update anónima filtrada a un FeatureId inexistente recibe la excepción `Feature type 'prueba_ex_1' is not available`; no se modifica ningún dato. GeoServer oculta así el tipo no autorizado para escritura. No tomar HTTP 200 por éxito: revisar el cuerpo OGC.
- `feature-save-notification.patch` registra una notificación al recibir SAVE_SUCCESS del WFS-T. Es independiente del recálculo de bbox y no anuncia éxito antes de la respuesta de la transacción.
- `mapstore-style-initialization.patch` solicita los metadatos de versión, módulos y fuentes como JSON. Antes se ponía Content-Type como opción Axios, sin pedir JSON en Accept. También rechaza metadatos incompletos sin guardarlos en caché y finaliza el indicador de carga si falla la inicialización, para que el error sea visible y se pueda reintentar.
- El submódulo MapStore2 del checkout permanece limpio. Los parches se comprueban en una copia temporal; los cambios permanentes están bajo veogeo.
- Estas correcciones requieren publicar otra wheel y desplegarla; el runtime 83929252 no contiene estos cambios. No confundir el resultado de pruebas locales con confirmación del flujo desplegado en navegador.

### Resultado de publicación y despliegue

Actions run `47487265977` finalizó correctamente para el commit `ef768a6aec16c009c7d87d476a2b26d5c7055b41`. La wheel publicada tiene SHA-256 `5b9d79e414a83ba4f4515d6891cff78c8e94b02c7b36b14cb47288d3222b4aa4`. La imagen compartida pasó Compose con Django y Celery saludables y se desplegó como `geonoxt-dev-geonode-ef768a6aec16`, 100% del tráfico. Se verificó visualmente en Chrome sin sesión que la tabla del dataset 5 muestra filas y contador de 20 entidades. Con sesión administrativa, las rutas GSXT de metadatos y clasificación devuelven HTTP 200 JSON; impresión anónima responde 200. El toast y el editor con sesión no se verificaron visualmente; sus regresiones están cubiertas por la suite local de 376 pruebas aprobadas. No se modificaron estilos ni entidades en la comprobación de clasificación.
