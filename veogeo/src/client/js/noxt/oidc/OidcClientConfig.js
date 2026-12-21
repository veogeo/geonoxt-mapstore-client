// Share discovery across startup and request authorization.
export const fetchJson = async(url, options = {}, timeoutMs = 30000, fetchImpl = fetch) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetchImpl(url, { ...options, signal: controller.signal });
        if (!response.ok) {
            const error = new Error(`Request failed with HTTP ${response.status}.`);
            error.status = response.status;
            throw error;
        }
        return await response.json();
    } finally {
        clearTimeout(timer);
    }
};

export const createOidcConfigLoader = ({
    request = fetchJson,
    now = Date.now,
    wait = ms => new Promise(resolve => setTimeout(resolve, ms))
} = {}) => {
    const entries = new Map();
    return url => {
        const previous = entries.get(url);
        if (previous && (!previous.expires || previous.expires > now())) return previous.promise;
        const entry = {};
        const load = async() => {
            for (let attempt = 0; ; attempt++) {
                try {
                    return await request(url, {
                        cache: 'no-store',
                        credentials: 'same-origin',
                        headers: { Accept: 'application/json' }
                    });
                } catch (error) {
                    if (attempt >= 1 || (error.status && ![502, 503, 504].includes(error.status))) throw error;
                    await wait(1000);
                }
            }
        };
        entry.promise = load().then(value => {
            entry.expires = now() + 5000;
            return value;
        }, error => {
            if (entries.get(url) === entry) entries.delete(url);
            throw error;
        });
        entries.set(url, entry);
        return entry.promise;
    };
};

export const loadOidcClientConfig = createOidcConfigLoader();
