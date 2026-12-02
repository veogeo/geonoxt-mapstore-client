# Reparación de WFS-T, estilos y OIDC

**Estado al 2 de diciembre de 2026:** el Actions run 46959500694 publicó el commit `3ff5407c5b4c02fdb6be51fa01434fda856ce4dc`, desplegado en Cloud Run como revisión `geonoxt-dev-geonode-00025-vhk`. WFS-T ya había sido confirmado con `Authorization: Bearer`, QName `geonode:prueba_ex_1` y `totalUpdated=1`; el cambio de estilos está solo en el overlay de MapStore y no modifica WFS. Las capturas posteriores confirman que el editor de estilos sigue fallando.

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

El parche corregido escucha `SET_SELECTED_LAYER`, toma la capa del evento y empieza la inicialización dataset-scoped por `/gsxt` en ese punto. Emite la inicialización antes de sincronizar la selección y no vuelve a emitir `SET_SELECTED_LAYER` al recibir esa misma acción, para evitar un ciclo. El cambio vive en `veogeo/patches/gsxt-style-rest-print.patch`; no edita el submódulo MapStore2 ni los parches WFS-T.

## OIDC actual y futuro cambio de proveedor

Hoy el proveedor OIDC es GeoNode. La configuración publicada por GeoNode define discovery, URLs, cliente, callback, scopes y audience. El cliente usa esa configuración para PKCE, cuenta y renovación. No se implementa un validador genérico ni se migra a Keycloak en esta corrección.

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
