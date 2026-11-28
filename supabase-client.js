(() => {
    'use strict';

    const SUPABASE_URL = 'https://ayzktzyklovilgvpiyhr.supabase.co';
    const publishableKey = 'sb_publishable_cJA5PcOVoMRGkjsHGcMXTQ_meu2jgn-';
    const requestTimeoutMs = 15000;
    const fetchWithTimeout = (input, init = {}) => {
        const controller = new AbortController();
        let timedOut = false;
        const abortFromCaller = () => controller.abort();
        if (init.signal) {
            if (init.signal.aborted) controller.abort();
            else init.signal.addEventListener('abort', abortFromCaller, { once: true });
        }
        const timeoutId = window.setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, requestTimeoutMs);

        return window.fetch(input, { ...init, signal: controller.signal })
            .catch((error) => {
                if (timedOut) {
                    throw new Error('Network error, please refresh.');
                }
                throw error;
            })
            .finally(() => {
                window.clearTimeout(timeoutId);
                if (init.signal) init.signal.removeEventListener('abort', abortFromCaller);
            });
    };

    window.skyNationSupabaseReady = (window.supabaseSdkReady || Promise.resolve()).then(() => {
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
    });
})();
