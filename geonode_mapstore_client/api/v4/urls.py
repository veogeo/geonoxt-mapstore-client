from django.urls import path

from .views import MapStoreOidcConfigView, MapStoreRequestRulesView

app_name = "mapstore_api_v4"
urlpatterns = [
    path("oidc/config/", MapStoreOidcConfigView.as_view(), name="oidc-config"),
    path("reqrules/", MapStoreRequestRulesView.as_view(), name="request-rules"),
]

schema_contracts = {
    "oidc": {"description": "MapStore public client configuration and the caller's session state."},
    "reqrules": {"description": "Request-scoped MapStore rules; anonymous callers receive no rules."},
}
