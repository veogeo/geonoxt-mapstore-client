import { refreshSuccess, updateRequestsRules } from '@mapstore/framework/actions/security';
import { getStore } from '@mapstore/framework/utils/StateUtils';
import { getRequestRules } from '@js/api/geonode/security';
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

const matchingBearerRule = (rules, requestUrl) => (rules || []).find((rule) => {
    const authorization = rule?.headers?.Authorization || rule?.headers?.authorization;
    if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) return false;
    if (rule.expires) {
        const expiresAt = typeof rule.expires === 'number'
            ? (rule.expires < 1e12 ? rule.expires * 1000 : rule.expires)
            : Date.parse(rule.expires);
        if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() + 30000) return false;
    }
    try {
        return !!rule.urlPattern && new RegExp(rule.urlPattern, 'i').test(requestUrl);
    } catch (error) {
        return false;
    }
});

let requestRulesPromise;
const loadRequestRules = () => {
    if (!requestRulesPromise) {
        requestRulesPromise = getRequestRules()
            .then(({ rules = [] } = {}) => rules)
            .finally(() => { requestRulesPromise = undefined; });
    }
    return requestRulesPromise;
};

const getGeoServerBearerRule = async(requestUrl, security, store) => {
    let rule = matchingBearerRule(security?.rules, requestUrl);
    if (rule) return rule;

    const rules = await loadRequestRules();
    store?.dispatch?.(updateRequestsRules(rules));
    rule = matchingBearerRule(rules, requestUrl);
    if (!rule) {
        throw new Error(
            'GeoNode did not provide a valid Bearer rule for the configured GeoServer URL.'
        );
    }
    return rule;
};

export const applyGeoServerBearerAuthorization = async(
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
    const oidcConfig = security?.user?.oidc_config;
    if (!oidcConfig?.enabled) return requestConfig;

    let requestUrl;
    try {
        requestUrl = resolveRequestUrl(requestConfig, currentUrl);
    } catch (error) {
        return requestConfig;
    }
    if (!isConfiguredGeoServerRequest(requestUrl, currentUrl, oidcConfig.geoserver_public_location)) {
        return requestConfig;
    }

    // Use GeoNode's short-lived, GeoServer-scoped rule for Cloud Run's separate
    // origin. The OIDC provider token is never forwarded to a different host.
    if (!isSameOriginGeoServerRequest(requestUrl, currentUrl, oidcConfig.geoserver_public_location)) {
        const rule = await getGeoServerBearerRule(requestUrl, security, store);
        const authorization = rule.headers.Authorization || rule.headers.authorization;
        return {
            ...requestConfig,
            headers: {
                ...(requestConfig.headers || {}),
                Authorization: authorization
            }
        };
    }

    let accessToken = security?.token;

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
        throw new Error('A valid OIDC access token is required for GeoServer Cloud requests.');
    }

    return {
        ...requestConfig,
        headers: {
            ...(requestConfig.headers || {}),
            Authorization: `Bearer ${accessToken}`
        }
    };
};

let interceptorId;

export const installGeoServerOidcRequestInterceptor = (axios) => {
    if (interceptorId !== undefined) axios.interceptors.request.eject(interceptorId);
    interceptorId = axios.interceptors.request.use((requestConfig) =>
        applyGeoServerBearerAuthorization(requestConfig, getStore())
    );
};
