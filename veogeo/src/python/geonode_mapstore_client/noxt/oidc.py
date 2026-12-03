import os

from django.conf import settings
from rest_framework.authentication import SessionAuthentication
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView


class OIDCClientConfigView(APIView):
    """Expose the public OIDC client configuration used by this MapStore fork."""

    authentication_classes = [SessionAuthentication]
    permission_classes = [AllowAny]

    def get(self, request, *args, **kwargs):
        if not getattr(settings, "NOXT_GEOSERVER_CLOUD_ENABLED", False):
            return Response({"enabled": False}, headers={"Cache-Control": "no-store"})

        return Response(
            {
                "enabled": True,
                "require_login": os.getenv("NOXT_MAPSTORE_OIDC_REQUIRE_LOGIN", "").strip().lower()
                in {"1", "true", "yes", "on"},
                "has_session": request.user.is_authenticated,
                "client_id": settings.NOXT_MAPSTORE_OIDC_CLIENT_ID,
                "discovery_uri": settings.NOXT_MAPSTORE_OIDC_DISCOVERY_URI,
                "redirect_uri": settings.NOXT_MAPSTORE_OIDC_REDIRECT_URI,
                "geoserver_public_location": settings.GEOSERVER_PUBLIC_LOCATION,
                "audience": settings.NOXT_GEOSERVER_CLOUD_AUDIENCE,
                "resource": settings.NOXT_MAPSTORE_OIDC_RESOURCE,
                "scopes": settings.NOXT_MAPSTORE_OIDC_SCOPES,
            },
            headers={"Cache-Control": "no-store"},
        )
