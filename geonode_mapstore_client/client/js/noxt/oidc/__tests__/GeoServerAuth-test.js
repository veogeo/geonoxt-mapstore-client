import expect from 'expect';
import { refreshSuccess } from '@mapstore/framework/actions/security';
import {
    applyGeoServerBearerAuthorization,
    isSameOriginGeoServerRequest
} from '../GeoServerAuth';

const makeAccessToken = (expiresAt) => {
    const payload = btoa(JSON.stringify({ exp: expiresAt }))
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
    return `header.${payload}.signature`;
};

describe('OIDC request authentication', () => {
    it('matches only direct same-origin GeoServer paths', () => {
        expect(isSameOriginGeoServerRequest('/geoserver/wfs', 'http://localhost/catalogue/')).toBe(true);
        expect(isSameOriginGeoServerRequest('/gs/wfs', 'http://localhost/catalogue/')).toBe(false);
        expect(isSameOriginGeoServerRequest('https://other.example/geoserver/wfs', 'http://localhost/')).toBe(false);
        expect(isSameOriginGeoServerRequest('/api/v2/datasets', 'http://localhost/')).toBe(false);
    });

    it('handles header objects with a non-callable get property', async() => {
        const token = makeAccessToken(Math.floor(Date.now() / 1000) + 3600);
        const store = {
            getState: () => ({ security: { token, user: { oidc_config: {
                enabled: true,
                geoserver_public_location: 'http://localhost/geoserver'
            } } } }),
            dispatch: () => {}
        };
        const request = await applyGeoServerBearerAuthorization(
            { url: '/geoserver/wfs', headers: { get: 'header-value' } },
            store,
            'http://localhost/catalogue/'
        );
        expect(request.headers.Authorization).toBe(`Bearer ${token}`);
    });

    it('adds the current OIDC JWT only to GeoNode and configured GeoServer requests', async() => {
        const token = makeAccessToken(Math.floor(Date.now() / 1000) + 3600);
        const oidcConfig = { enabled: true, geoserver_public_location: 'http://localhost/geoserver' };
        const store = {
            getState: () => ({ security: { token, user: { oidc_config: oidcConfig } } }),
            dispatch: () => {}
        };
        const request = await applyGeoServerBearerAuthorization(
            { url: '/geoserver/wfs', headers: { 'Content-Type': 'application/xml' } },
            store,
            'http://localhost/catalogue/'
        );
        expect(request.headers.Authorization).toBe(`Bearer ${token}`);

        const apiRequest = { url: '/api/v2/datasets', headers: {} };
        const authenticatedApiRequest = await applyGeoServerBearerAuthorization(apiRequest, store, 'http://localhost/');
        expect(authenticatedApiRequest.headers.Authorization).toBe(`Bearer ${token}`);

        oidcConfig.geoserver_public_location = 'https://geoserver.example/geoserver';
        const configuredGeoServerRequest = await applyGeoServerBearerAuthorization(
            { url: 'https://geoserver.example/geoserver/wfs', headers: {} },
            store,
            'http://localhost/'
        );
        expect(configuredGeoServerRequest.headers.Authorization).toBe(`Bearer ${token}`);

        const unrelatedRequest = { url: 'https://external.example/api/v2/datasets', headers: {} };
        const unchangedRequest = await applyGeoServerBearerAuthorization(
            unrelatedRequest,
            store,
            'http://localhost/'
        );
        expect(unchangedRequest).toBe(unrelatedRequest);
    });

    it('recovers a missing Redux token through the active OIDC provider session', async() => {
        const recoveredToken = makeAccessToken(Math.floor(Date.now() / 1000) + 3600);
        const store = {
            getState: () => ({ security: { user: { oidc_config: {
                enabled: true,
                geoserver_public_location: 'http://localhost/geoserver'
            } } } }),
            dispatch: () => {}
        };
        let recoveryOptions;
        const request = await applyGeoServerBearerAuthorization(
            { url: '/geoserver/wfs', headers: {} },
            store,
            'http://localhost/catalogue/',
            () => Promise.resolve(null),
            (_config, options) => {
                recoveryOptions = options;
                return Promise.resolve({ access_token: recoveredToken, expires_in: 3600 });
            }
        );
        expect(request.headers.Authorization).toBe(`Bearer ${recoveredToken}`);
        expect(recoveryOptions).toEqual({ allowSilentAuthorization: true });
    });

    it('recovers an expired token from the provider session after refresh fails', async() => {
        const expiredToken = makeAccessToken(Math.floor(Date.now() / 1000) - 30);
        const recoveredToken = makeAccessToken(Math.floor(Date.now() / 1000) + 3600);
        const store = {
            getState: () => ({ security: { token: expiredToken, user: { oidc_config: {
                enabled: true,
                geoserver_public_location: 'http://localhost/geoserver'
            } } } }),
            dispatch: () => {}
        };
        const request = await applyGeoServerBearerAuthorization(
            { url: '/geoserver/wfs', headers: {} },
            store,
            'http://localhost/catalogue/',
            () => Promise.reject(new Error('Refresh token rejected')),
            () => Promise.resolve({ access_token: recoveredToken, expires_in: 3600 })
        );
        expect(request.headers.Authorization).toBe(`Bearer ${recoveredToken}`);
    });

    it('lets GeoServer ACL authorize anonymous requests for every WFS operation', async() => {
        const config = { enabled: true, geoserver_public_location: 'http://localhost/geoserver' };
        const recover = (request) => applyGeoServerBearerAuthorization(
            request,
            { getState: () => ({ security: { user: { oidc_config: config } } }) },
            'http://localhost/catalogue/',
            () => Promise.resolve(null),
            () => Promise.resolve(null)
        );

        const request = await recover({
            url: '/api/v2/datasets',
            headers: { Authorization: 'Bearer ${securityToken}', Accept: 'application/json' }
        });
        expect(request.headers).toEqual({ Accept: 'application/json' });
        for (const operation of ['GetFeature', 'Transaction']) {
            const result = await recover({
                url: '/geoserver/wfs',
                method: 'post',
                data: `<wfs:${operation} xmlns:wfs="http://www.opengis.net/wfs"/>`,
                headers: { Authorization: 'Bearer ' }
            });
            expect(result.headers).toEqual({});
            expect(result.data).toContain(operation);
        }

        config.require_login = true;
        const anonymousRead = await recover({
            url: '/api/v2/datasets',
            headers: { Authorization: 'Bearer ${securityToken}' }
        });
        expect(anonymousRead.headers).toEqual({});
    });

    it('uses and publishes a refreshed OIDC token before sending the request', async() => {
        const currentToken = makeAccessToken(Math.floor(Date.now() / 1000) + 30);
        const refreshedToken = makeAccessToken(Math.floor(Date.now() / 1000) + 3600);
        const dispatched = [];
        const store = {
            getState: () => ({ security: { token: currentToken, user: { oidc_config: {
                enabled: true,
                geoserver_public_location: 'http://localhost/geoserver'
            } } } }),
            dispatch: (action) => dispatched.push(action)
        };
        const refreshTokenIfNeeded = () => Promise.resolve({
            access_token: refreshedToken,
            refresh_token: 'rotated-refresh-token',
            expires_in: 3600
        });

        const request = await applyGeoServerBearerAuthorization(
            { url: '/geoserver/wfs', headers: {} },
            store,
            'http://localhost/catalogue/',
            refreshTokenIfNeeded
        );
        expect(request.headers.Authorization).toBe(`Bearer ${refreshedToken}`);
        expect(dispatched[0]).toEqual(refreshSuccess({
            access_token: refreshedToken,
            refresh_token: 'rotated-refresh-token',
            expires: 3600
        }, 'oidc'));
    });
});
