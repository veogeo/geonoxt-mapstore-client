import expect from 'expect';
import { createOidcConfigLoader, fetchJson } from '../OidcClientConfig';

describe('OIDC configuration discovery', () => {
    it('shares pending and recent requests and refreshes after expiry', async() => {
        let calls = 0;
        let time = 1;
        let resolve;
        const load = createOidcConfigLoader({
            now: () => time,
            request: () => { calls++; return new Promise(r => { resolve = r; }); }
        });
        const first = load('/config');
        expect(load('/config')).toBe(first);
        resolve({ enabled: true });
        await first;
        expect(load('/config')).toBe(first);
        time += 5001;
        const next = load('/config');
        expect(calls).toBe(2);
        resolve({ enabled: false });
        await next;
    });
    it('retries transient failures and permits a new request after failure', async() => {
        let calls = 0;
        const load = createOidcConfigLoader({
            wait: () => Promise.resolve(),
            request: () => ++calls === 1 ? Promise.reject({ status: 503 }) : Promise.resolve({ enabled: true })
        });
        expect(await load('/config')).toEqual({ enabled: true });
        expect(calls).toBe(2);
        let denied = 0;
        const reject = createOidcConfigLoader({
            request: () => { denied++; return Promise.reject({ status: 403 }); }
        });
        await reject('/config').catch(() => null);
        await reject('/config').catch(() => null);
        expect(denied).toBe(2);
    });
    it('rejects unsuccessful JSON responses', async() => {
        const error = await fetchJson('/config', {}, 1000, () => Promise.resolve({ ok: false, status: 403 }))
            .catch(e => e);
        expect(error.status).toBe(403);
    });
});
