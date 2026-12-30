from veogeo_geonode_api.discovery import ApiV4Plugin

plugin = ApiV4Plugin(
    name="mapstore",
    prefix="",
    namespace="mapstore_api_v4",
    urlconf="geonode_mapstore_client.api.v4.urls",
)
