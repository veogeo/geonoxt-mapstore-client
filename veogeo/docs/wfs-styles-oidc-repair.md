# Reparación de WFS-T, estilos y OIDC

**Estado al 1 de diciembre de 2026:** los cambios MapStore están publicados en `cn-vg` (commit `9908ba5fd`). Cloud SQL ya tiene `max_connections=35` y está `RUNNABLE`; WFS-T y estilos siguen pendientes de verificación funcional en el servicio desplegado.

Este documento conserva las correcciones de alcance que indicó el usuario y la evidencia usada para esta reparación. No se debe marcar el incidente como resuelto por generar o publicar un wheel.

## Decisiones que se deben conservar

- El proveedor OIDC actual es GeoNode/Django. Esta reparación usa la configuración que existe hoy y no se detiene para migrar a Keycloak.
- Más adelante el proveedor podría ser Keycloak u otro. No existe un validador universal ni URLs intercambiables: cada servicio debe configurarse con el emisor, descubrimiento/JWKS, cliente, claims y audiencia del proveedor elegido. Aquí se dejan documentados los puntos que habrá que revisar, sin implementar esa migración.
- Los cambios propios de MapStore viven en este fork, bajo `veogeo/src/`, `veogeo/patches/` y `veogeo/docs/`. No duplicar parches o lógica MapStore en un overlay Django externo.
- La versión que el usuario comprobó como funcional precedió al primer cambio a Cloud Run. Los commits históricos son referencias de comportamiento; no afirmar cuál fue el último build funcional hasta relacionar esos commits con la fecha del cambio de infraestructura.
- No afirmar que algo quedó resuelto hasta que el navegador muestre el Bearer donde corresponde, el servicio confirme la operación y una lectura posterior pruebe que el dato o estilo persistió.

## WFS-T: hallazgo y cambio

El XML de la captura usa `typeName="geonode:prueba_ex_1"` y `fid="prueba_ex_1.1"`. La consulta WFS directa mostró que ambos coinciden con el servicio actual: `GetCapabilities` publica ese tipo en el namespace `http://geonode`, `DescribeFeatureType` confirma su elemento y `GetFeature` devuelve el mismo `gml:id`. El valor leído seguía siendo `PARQUE XICOTENCATL`; por tanto, la transacción falló. No se envió una transacción de prueba durante la inspección.

La ruta WFS-T de MapStore no pasa por Axios: usa las reglas `requestsConfigurationRules`. En los registros de Cloud Run de la captura del editor, la revisión `geonoxt-dev-geonode-00019-fmq` devolvió errores en `/api/v2/reqrules` porque PostgreSQL rechazó nuevas conexiones con `remaining connection slots are reserved for non-replication superuser connections`. Si la regla dinámica no se puede cargar, WFS-T sale sin Bearer. La captura también muestra que el POST no llevaba `Authorization`.

El patch `patches/geonode-oidc-integration.patch` ahora agrega una regla local a `localConfig.requestsConfigurationRules`. La regla:

- toma el Bearer de `${securityToken}`, que MapStore resuelve con el token de seguridad actual;
- se limita a los endpoints OGC (`ows`, `wms`, `wfs`, `wcs`, `wps`) del `GEOSERVER_PUBLIC_LOCATION` configurado;
- no requiere que `/api/v2/reqrules` responda para que WFS-T tenga la regla de GeoServer.

El código OIDC en `src/client/js/noxt/oidc/GeoServerAuth.js` aplica el token vigente de GeoNode a `/api/v2` y `/gsxt` del mismo origen y a la URL OGC configurada. No se envía a hosts ajenos. La configuración CORS de Cloud Run y una comprobación posterior del servicio público muestran `content-type, authorization` permitidos. Después del build hay que comprobar que el navegador solicite `authorization` en el preflight y que la respuesta lo acepte.

La corrección de namespace existente en `patches/mapstore-wfst-namespace-fallback.patch` mantiene lo descrito por el servicio y no inventa `geonode` ni reemplaza el tipo descrito por el nombre visible de la capa.

## Estilos: causa confirmada y límite de este cambio

El editor falló al cargar `GET /api/v2/datasets`. Los registros de Cloud Run para esa misma hora muestran HTTP 503 del servicio y agotamiento de conexiones PostgreSQL. Cloud SQL está en `db-f1-micro`. Esto explica el error `StyleEditor error` y no se corrige cambiando permisos del cliente.

El patch `patches/gsxt-style-rest-print.patch` conserva la autorización adecuada al contexto: `change_resourcebase` para editar estilos desde un mapa y `change_dataset_style` para un dataset. Reutiliza los imports de `getResourcePerms`, `getViewedResourceType` y `ResourceTypes` que ya existen en la rama base; no debe volver a declararlos porque ESLint rechaza los bindings duplicados. La ruta REST utiliza `/gsxt` y recibe el Bearer OIDC por el interceptor.

El cambio MapStore no elimina por sí mismo el 503. El usuario prefirió aumentar solo el límite de conexiones. El workspace GeoNode establece `sql_max_connections=35`; Cloud SQL ya aplicó la bandera, reinició y volvió a `RUNNABLE`, conservando el tier `db-f1-micro`. La consulta de verificación confirmó `max_connections=35`. Cada conexión inactiva consume aproximadamente 2–3 MB, y las consultas activas pueden consumir memoria adicional; vigilar memoria y conexiones abiertas. Falta confirmar que `GET /api/v2/datasets` y `/api/v2/reqrules` respondan tras el cambio; hasta entonces el editor no puede validarse.

## Lint del overlay

El workflow ejecuta `veogeo/apply-overlay.sh` antes de `npm run lint:ci`. El primer hunk del parche OIDC insertaba `getOidcAccessToken` dentro del comentario de copyright por una posición de línea incorrecta; se movió para que quede junto a los imports. El parche de estilos también repetía en `epics/index.js` los imports de permisos y tipo de recurso que ya están en la rama base. Se corrigieron ambos archivos bajo `veogeo/patches/`.

Validación: el overlay completo se aplicó en un checkout temporal y `npm run lint:ci` terminó con código 0 usando Node 24.21.0. Esto verifica lint; no confirma todavía la escritura WFS-T ni la persistencia de estilos en el servicio.

## CI de autenticación

El usuario compartió cuatro fallos donde las pruebas esperaban `Authorization` y recibían `undefined`. Los fixtures no especificaban `geoserver_public_location`, aunque el código consulta esa URL global cuando falta en el usuario OIDC. Cada fixture de esas pruebas ahora declara explícitamente `http://localhost/geoserver`; así el runner no depende de configuración global de otro test. La aserción de `/api/v2/datasets` también refleja el requisito actual: debe llevar el mismo Bearer, mientras una URL externa no.

Las pruebas unitarias no se ejecutaron en esta reparación. El resultado de lint anterior no se presenta como validación funcional de OIDC.

## Historial de comportamiento útil

- `49d012692` — `use active OIDC JWT for GeoNode and OGC requests`: referencia de token activo para GeoNode API y OGC.
- `8f441d4a6` — `Preserve GeoServer namespace for vector WFS-T edits`: referencia de preservación del namespace para escritura WFS.
- `8a124bb62` y `b06ec9cc5` — referencias del editor y el enrutamiento REST de estilos. Se conserva la rama de permisos para recurso mapa y para dataset.

Estas anclas coinciden con lo que el usuario recuerda que funcionaba antes de Cloud Run, pero por sí solas no prueban cuál fue el último artefacto desplegado exitosamente.

## Puntos de migración futura del proveedor

| Parte de la cadena | Ubicación actual | Al cambiar de proveedor |
| --- | --- | --- |
| Cliente OIDC de MapStore | `src/client/js/noxt/oidc/OidcTokenUtils.js` | Cambiar descubrimiento, issuer, cliente, callback, scopes, audiencia/recurso y requisitos de PKCE/refresh según el proveedor seleccionado. |
| Configuración pública | `src/python/geonode_mapstore_client/noxt/oidc.py` | Actualizar URL de discovery y valores del cliente; este endpoint publica configuración, no valida tokens. |
| Perfil de cuenta | `src/client/js/noxt/oidc/account.js` | Confirmar qué claim identifica al usuario y cómo se asocia con la cuenta GeoNode. |
| API GeoNode | validación OIDC del servicio GeoNode | Cambiar issuer/JWKS/audiencias y mapeo de identidad; confirmar todas las rutas MapStore protegidas. |
| WFS/WMS/otros OGC | seguridad JWT de GeoServer Cloud | Cambiar issuer/JWKS/audiencias y claims/roles aceptados por GeoServer. |
| Estilos y PDF | gateway Django `/gsxt` | Cambiar validación y mapeo de identidad; conservar autorización por recurso y credenciales del gateway a GeoServer. |
| Publicación | variables, secretos, CORS y URLs de los servicios | Alinear GeoNode y GeoServer con el mismo proveedor configurado y permitir `Authorization` en el preflight del origen real. |

No se debe confundir autenticación con permisos: aceptar el JWT no concede por sí solo permiso de editar datos o estilos.

## Cierre requerido

1. Publicar un build que incluya esta regla local y las correcciones del token.
2. En Firefox, confirmar que el POST `/wfs` incluye `Authorization: Bearer ...`; que el preflight permite `authorization`; y que GeoServer devuelve un resultado WFS-T de éxito, no un `ows:ExceptionReport` bajo HTTP 200.
3. Leer otra vez el registro y comprobar el nuevo valor persistido.
4. Confirmar que `/api/v2/datasets` y `/api/v2/reqrules` responden tras elevar `max_connections` a 35 y vigilar memoria/conexiones.
5. Abrir el editor, guardar un estilo existente y uno nuevo, recargar ambos y comprobar persistencia.

Hasta completar esos pasos, el código está publicado y el límite de conexiones está aplicado, pero WFS-T y estilos siguen sin validación funcional y el incidente permanece abierto.
