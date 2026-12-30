from rest_framework import serializers
from rest_framework.response import Response
from veogeo_geonode_api.http import JSONAPIErrorMixin, JSONAPIRenderer
from veogeo_geonode_api.openapi import JSONAPIErrorDocumentSerializer, JSONAPIVersionSerializer

from geonode_mapstore_client.views import OIDCClientConfigView, RequestConfigurationView


class OidcAttributesSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()
    require_login = serializers.BooleanField(required=False)
    has_session = serializers.BooleanField(required=False)
    client_id = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    discovery_uri = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    redirect_uri = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    geoserver_public_location = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    audience = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    resource = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    scopes = serializers.JSONField(required=False)


class RequestRulesAttributesSerializer(serializers.Serializer):
    rules = serializers.ListField(child=serializers.DictField())


class OidcConfigurationResourceSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=["mapstore-oidc-configurations"])
    id = serializers.ChoiceField(choices=["current"])
    attributes = OidcAttributesSerializer()


class RequestRulesResourceSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=["mapstore-request-rules"])
    id = serializers.ChoiceField(choices=["current"])
    attributes = RequestRulesAttributesSerializer()


class OidcConfigurationDocumentSerializer(serializers.Serializer):
    jsonapi = JSONAPIVersionSerializer()
    data = OidcConfigurationResourceSerializer()


class RequestRulesDocumentSerializer(serializers.Serializer):
    jsonapi = JSONAPIVersionSerializer()
    data = RequestRulesResourceSerializer()


_ERRORS = dict.fromkeys((401, 403, 405, 406), JSONAPIErrorDocumentSerializer)


class MapStoreDocumentMixin(JSONAPIErrorMixin):
    renderer_classes = [JSONAPIRenderer]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response

    def document(self, attributes):
        return Response({
            "jsonapi": {"version": "1.1"},
            "data": {"type": self.resource_type, "id": "current", "attributes": attributes},
        })


class MapStoreOidcConfigView(MapStoreDocumentMixin, OIDCClientConfigView):
    """Return only the public client configuration and the caller's session state."""

    resource_type = "mapstore-oidc-configurations"
    openapi_response_serializers = {200: OidcConfigurationDocumentSerializer, **_ERRORS}

    def get(self, request, *args, **kwargs):
        return self.document(super().get(request, *args, **kwargs).data)


class MapStoreRequestRulesView(MapStoreDocumentMixin, RequestConfigurationView):
    """Return rules for the authenticated caller; anonymous callers get no rules."""

    resource_type = "mapstore-request-rules"
    openapi_response_serializers = {200: RequestRulesDocumentSerializer, **_ERRORS}

    def get(self, request, *args, **kwargs):
        if not request.user.is_authenticated:
            return self.document({"rules": []})
        return self.document(super().get(request, *args, **kwargs).data)
