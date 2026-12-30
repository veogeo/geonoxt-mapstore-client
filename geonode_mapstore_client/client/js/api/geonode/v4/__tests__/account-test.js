import expect from 'expect';
import MockAdapter from 'axios-mock-adapter';
import axios from '@mapstore/framework/libs/ajax';
import { getAccountInfo } from '../index';

describe('GeoNode v4 account adapter', () => {
    let mockAxios;
    let originalFetch;
    let tokenStorageKey;

    beforeEach(() => {
        global.__DEVTOOLS__ = true;
        mockAxios = new MockAdapter(axios);
        originalFetch = window.fetch;
    });

    afterEach(() => {
        window.fetch = originalFetch;
        if (tokenStorageKey) sessionStorage.removeItem(tokenStorageKey);
        tokenStorageKey = null;
        delete global.__DEVTOOLS__;
        mockAxios.restore();
    });

    it('retains the active OIDC token and configuration for MapStore refresh', async() => {
        const issuer = 'https://v4-account.example.test/';
        const config = {
            enabled: true,
            client_id: 'v4-account-test',
            discovery_uri: `${issuer}.well-known/openid-configuration`,
            redirect_uri: `${window.location.origin}/catalogue/`,
            audience: 'geoserver-cloud',
            has_session: false
        };
        const discovery = {
            issuer,
            authorization_endpoint: `${issuer}authorize`,
            token_endpoint: `${issuer}token`
        };
        const expiresAt = Math.floor(Date.now() / 1000) + 3600;
        const payload = btoa(JSON.stringify({ exp: expiresAt, iss: issuer, aud: config.audience }))
            .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
        const accessToken = `header.${payload}.signature`;
        tokenStorageKey = `geonode:oidc:token:${encodeURIComponent(issuer)}:${config.client_id}`;
        sessionStorage.setItem(tokenStorageKey, JSON.stringify({
            access_token: accessToken,
            refresh_token: null,
            expires_at: expiresAt * 1000
        }));

        window.fetch = async(url) => {
            const requestUrl = typeof url === 'string' ? url : url.url;
            const data = requestUrl.includes('/api/v4/oidc/config/')
                ? config
                : requestUrl === config.discovery_uri ? discovery : null;
            if (!data) throw new Error(`Unexpected fetch: ${requestUrl}`);
            return { ok: true, json: async() => data };
        };
        mockAxios.onGet(/\/api\/v4\/userinfo\/?$/).reply(200, {
            sub: '17', preferred_username: 'ana'
        });

        const account = await getAccountInfo();
        const userInfoRequest = mockAxios.history.get.find(({ url }) => url.includes('/api/v4/userinfo/'));

        expect(account.pk).toBe(17);
        expect(account.username).toBe('ana');
        expect(account.access_token).toBe(accessToken);
        expect(account.oidc_config).toEqual(config);
        expect(userInfoRequest.headers.Authorization).toBe(`Bearer ${accessToken}`);
    });
});
