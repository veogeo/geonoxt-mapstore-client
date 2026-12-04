import { refreshSuccess } from '@mapstore/framework/actions/security';
import { getStore } from '@mapstore/framework/utils/StateUtils';
import { getConfigProp } from '@mapstore/framework/utils/ConfigUtils';
import { getEndpointUrl, OIDC_CONFIG } from '@js/api/geonode/v2/constants';
import {
    getOidcAccessToken,
    getOidcAccessTokenExpiresAt,
    refreshOidcAccessTokenIfNeeded
} from './OidcTokenUtils';

export const isSameOriginGeoServerRequest = (requestUrl, currentUrl, geoserverPublicLocation) => {
    try {
        const page = new URL(currentUrl);
        const request = new URL(requestUrl, page);
        if (request.origin !== page.origin) return false;

        if (!geoserverPublicLocation) {
            return /(?:^|\/)geoserver(?:\/|$)/i.test(request.pathname);
        }

        const geoserver = new URL(geoserverPublicLocation, page);
        const basePath = geoserver.pathname.replace(/\/+$/, '');
        if (geoserver.origin !== page.origin || !basePath || basePath === '/') return false;

        return request.pathname === basePath || request.pathname.startsWith(basePath + '/');
    } catch (error) {
        return false;
    }
};

/**
 * GeoNode's API and dataset-scoped GSXT gateway share the active OIDC access
 * token. Keep this rule same-origin and exclude the public OIDC config route.
 */
export const isGeoNodeBearerRequest = (requestUrl, currentUrl) => {
    try {
        const page = new URL(currentUrl);
        const request = new URL(requestUrl, page);
        if (request.origin !== page.origin) return false;
        const pathname = request.pathname.replace(/\/+$/, '') || '/';
        if (/\/api\/v2\/oidc\/config$/.test(pathname)) return false;
        return /\/(?:api\/v2|gsxt)(?:\/|$)/.test(pathname);
    } catch (error) {
        return false;
    }
};

const resolveRequestUrl = (requestConfig, currentUrl) => {
    const requestUrl = requestConfig.url || '';
    if (/^[a-z][a-z\d+.-]*:/i.test(requestUrl)) return new URL(requestUrl).href;
    if (requestConfig.baseURL) {
        const baseUrl = requestConfig.baseURL.replace(/\/+$/, '');
        return new URL(`${baseUrl}/${requestUrl.replace(/^\/+/, '')}`, currentUrl).href;
    }
    return new URL(requestUrl, currentUrl).href;
};

/**
 * Match GeoServer's configured public URL even when Cloud Run serves it from
 * a different origin than GeoNode. A root-path URL is accepted only for a
 * separate origin, so it cannot turn into a same-origin catch-all rule.
 */
export const isConfiguredGeoServerRequest = (
    requestUrl,
    currentUrl,
    geoserverPublicLocation
) => {
    if (!geoserverPublicLocation) {
        return isSameOriginGeoServerRequest(requestUrl, currentUrl);
    }
    try {
        const page = new URL(currentUrl);
        const request = new URL(requestUrl, page);
        const geoserver = new URL(geoserverPublicLocation, page);
        if (request.origin !== geoserver.origin) return false;

        const basePath = geoserver.pathname.replace(/\/+$/, '');
        if (!basePath) return request.origin !== page.origin;
        return request.pathname === basePath || request.pathname.startsWith(`${basePath}/`);
    } catch (error) {
        return false;
    }
};

let oidcClientConfigPromise;
const loadOidcClientConfig = () => {
    if (!oidcClientConfigPromise) {
        oidcClientConfigPromise = fetch(getEndpointUrl(OIDC_CONFIG), {
            cache: 'no-store',
            credentials: 'same-origin',
            headers: { Accept: 'application/json' }
        })
            .then((response) => {
                if (!response.ok) throw new Error(`GeoNode OIDC config failed with HTTP ${response.status}.`);
                return response.json();
            })
            .finally(() => { oidcClientConfigPromise = undefined; });
    }
    return oidcClientConfigPromise;
};

const getConfiguredGeoServerLocation = (oidcConfig) => oidcConfig?.geoserver_public_location
    || getConfigProp('geoNodeSettings')?.geoserverUrl;

const removeAuthorizationHeader = (requestConfig) => {
    const headers = { ...(requestConfig.headers || {}) };
    delete headers.Authorization;
    delete headers.authorization;
    return { ...requestConfig, headers };
};

export const applyOidcBearerAuthorization = async(
    requestConfig,
    store,
    currentUrl = window.location.href,
    refreshTokenIfNeeded = refreshOidcAccessTokenIfNeeded,
    recoverAccessToken = getOidcAccessToken
) => {
    // GeoNode pages can issue Axios requests before a MapStore Redux store is
    // created (or without a MapStore store entirely). StateUtils.getStore()
    // returns an empty object in that case, so guard the method itself.
    const security = typeof store?.getState === 'function' ? store.getState()?.security : undefined;
    let oidcConfig = security?.user?.oidc_config;
    const configuredGeoServerLocation = getConfiguredGeoServerLocation(oidcConfig);

    let requestUrl;
    try {
        requestUrl = resolveRequestUrl(requestConfig, currentUrl);
    } catch (error) {
        return requestConfig;
    }
    // The page's public GeoServer URL is available before the account adapter
    // finishes OIDC initialization. Use it to scope the lookup so we don't load
    // auth configuration for unrelated requests.
    const isGeoNodeRequest = isGeoNodeBearerRequest(requestUrl, currentUrl);
    const isConfiguredRequest = configuredGeoServerLocation
        ? isConfiguredGeoServerRequest(requestUrl, currentUrl, configuredGeoServerLocation)
        : isSameOriginGeoServerRequest(requestUrl, currentUrl);
    if (!isGeoNodeRequest && !isConfiguredRequest) {
        return requestConfig;
    }

    const getHeader = requestConfig.headers?.get;
    const configuredAuthorization = requestConfig.headers?.Authorization
        || requestConfig.headers?.authorization
        || (typeof getHeader === 'function'
            ? getHeader.call(requestConfig.headers, 'Authorization')
            : undefined);
    const authorizationValue = String(configuredAuthorization || '');
    const configuredBearerToken = /^Bearer\s+(.+)$/i.exec(authorizationValue)?.[1];
    const hasBearerScheme = /^Bearer(?:\s|$)/i.test(authorizationValue);
    if (configuredAuthorization
        && !authorizationValue.includes('${securityToken}')
        && !hasBearerScheme) {
        return requestConfig;
    }

    // MapStore can expand `Bearer ${securityToken}` before this interceptor
    // runs. For a public visitor that leaves a bare `Bearer` header, which
    // GeoServer correctly rejects instead of evaluating the anonymous ACL.
    // Remove only the incomplete scheme; valid tokens continue through the
    // normal refresh/validation path below.
    const hasEmptyBearer = /^Bearer\s*$/i.test(authorizationValue);
    const authRequestConfig = hasEmptyBearer
        ? removeAuthorizationHeader(requestConfig)
        : requestConfig;

    if (!oidcConfig?.enabled) {
        oidcConfig = await loadOidcClientConfig();
        if (!oidcConfig?.enabled) return authRequestConfig;
    }
    const oidcGeoServerLocation = oidcConfig.geoserver_public_location || configuredGeoServerLocation;
    if (!isGeoNodeRequest && !isConfiguredGeoServerRequest(requestUrl, currentUrl, oidcGeoServerLocation)) {
        throw new Error('GeoServer OIDC configuration does not match the request URL.');
    }

    // Resolve the active provider's OIDC JWT directly. GeoNode API/GSXT calls
    // are limited to same-origin paths; OGC calls are limited to GeoServer's
    // configured public origin and path.

    let accessToken = security?.token || configuredBearerToken;

    let recoveryAttempted = false;
    let tokenSet;
    const recoverFromProviderSession = async() => {
        recoveryAttempted = true;
        tokenSet = await recoverAccessToken(oidcConfig, { allowSilentAuthorization: true });
        if (tokenSet?.access_token) {
            accessToken = tokenSet.access_token;
            store?.dispatch?.(refreshSuccess({
                access_token: tokenSet.access_token,
                refresh_token: tokenSet.refresh_token,
                expires: tokenSet.expires_in
            }, 'oidc'));
            tokenSet = undefined;
        }
    };

    if (accessToken) {
        try {
            tokenSet = await refreshTokenIfNeeded(oidcConfig, accessToken);
        } catch (error) {
            const expiresAt = getOidcAccessTokenExpiresAt(accessToken);
            if (!expiresAt || expiresAt <= Date.now()) await recoverFromProviderSession();
        }
        if (tokenSet?.access_token) {
            accessToken = tokenSet.access_token;
            store?.dispatch?.(refreshSuccess({
                access_token: tokenSet.access_token,
                refresh_token: tokenSet.refresh_token,
                expires: tokenSet.expires_in
            }, 'oidc'));
        }
    } else {
        await recoverFromProviderSession();
    }

    let expiresAt = getOidcAccessTokenExpiresAt(accessToken);
    if ((!expiresAt || expiresAt <= Date.now()) && !recoveryAttempted) {
        await recoverFromProviderSession();
        expiresAt = getOidcAccessTokenExpiresAt(accessToken);
    }
    if (!expiresAt || expiresAt <= Date.now()) {
        const method = (authRequestConfig.method || 'get').toUpperCase();
        // OIDC identifies the caller; GeoNode and GeoServer permissions decide
        // whether an anonymous read is allowed. Let safe reads reach those
        // servers even when interactive login is configured as mandatory.
        if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
            return removeAuthorizationHeader(authRequestConfig);
        }
        throw new Error(`A valid OIDC access token is required for ${isGeoNodeRequest ? 'GeoNode' : 'GeoServer'} requests.`);
    }

    return {
        ...authRequestConfig,
        headers: {
            ...(authRequestConfig.headers || {}),
            Authorization: `Bearer ${accessToken}`
        }
    };
};

// Retain the old export name for the existing focused GeoServer call sites.
export const applyGeoServerBearerAuthorization = applyOidcBearerAuthorization;

let interceptorId;

export const installOidcRequestInterceptor = (axios) => {
    if (interceptorId !== undefined) axios.interceptors.request.eject(interceptorId);
    interceptorId = axios.interceptors.request.use((requestConfig) =>
        applyOidcBearerAuthorization(requestConfig, getStore())
    );
};

export const installGeoServerOidcRequestInterceptor = installOidcRequestInterceptor;
