(() => {
    'use strict';

    const SUPABASE_URL = 'https://ayzktzyklovilgvpiyhr.supabase.co';
    const publishableKey = 'sb_publishable_cJA5PcOVoMRGkjsHGcMXTQ_meu2jgn-';
    const requestTimeoutMs = 25000;
    const readOnlyRpcNames = new Set([
        'can_read_all_articles',
        'get_article_content',
        'get_public_article_previews',
        'is_sky_nation_admin',
        'is_sky_nation_admin_identity'
    ]);

    const isReadRequest = (input, init) => {
        const method = String(init.method || (input && input.method) || 'GET').toUpperCase();
        if (method === 'GET') return true;
        if (method !== 'POST') return false;

        const inputUrl = typeof input === 'string'
            ? input
            : input && typeof input.url === 'string'
                ? input.url
                : String(input);
        let url;
        try {
            url = new URL(inputUrl, window.location.href);
        } catch (error) {
            return false;
        }
        const rpcMatch = url.pathname.match(/\/rest\/v1\/rpc\/([^/]+)\/?$/i);
        if (!rpcMatch) return false;
        let rpcName;
        try {
            rpcName = decodeURIComponent(rpcMatch[1]).toLowerCase();
        } catch (error) {
            return false;
        }
        return readOnlyRpcNames.has(rpcName);
    };

    const fetchOnceWithTimeout = (input, init) => {
        const controller = new AbortController();
        let timedOut = false;
        const callerSignal = init.signal || (input && input.signal);
        const abortFromCaller = () => controller.abort();
        if (callerSignal) {
            if (callerSignal.aborted) controller.abort();
            else callerSignal.addEventListener('abort', abortFromCaller, { once: true });
        }
        const timeoutId = window.setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, requestTimeoutMs);

        const requestInput = typeof Request !== 'undefined' && input instanceof Request
            ? input.clone()
            : input;
        return window.fetch(requestInput, { ...init, signal: controller.signal })
            .catch((error) => {
                if (timedOut) {
                    throw new Error('Network error, please refresh.');
                }
                throw error;
            })
            .finally(() => {
                window.clearTimeout(timeoutId);
                if (callerSignal) callerSignal.removeEventListener('abort', abortFromCaller);
            });
    };

    const fetchWithTimeout = async (input, init = {}) => {
        const maxAttempts = isReadRequest(input, init) ? 3 : 1;
        const callerSignal = init.signal || (input && input.signal);
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            try {
                return await fetchOnceWithTimeout(input, init);
            } catch (error) {
                if (attempt === maxAttempts || (callerSignal && callerSignal.aborted)) throw error;
                await new Promise((resolve) => window.setTimeout(resolve, attempt * 600));
            }
        }
        throw new Error('Network error, please refresh.');
    };

    window.skyNationSupabaseReady = (async () => {
        await (window.supabaseSdkReady || Promise.resolve());
        if (!window.supabase || typeof window.supabase.createClient !== 'function') {
            throw new Error('Network error, please refresh.');
        }

        window.skyNationSupabase = window.supabase.createClient(SUPABASE_URL, publishableKey, {
            global: {
                fetch: fetchWithTimeout
            },
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true
            }
        });
        return window.skyNationSupabase;
    })();
})();
