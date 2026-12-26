// TripoNext API Bridge & Mobile APK / Web Runtime Configuration
// Automatically routes relative /api/* calls to the live backend when running inside an Android APK (Capacitor/WebView)
// and enforces a safety timeout so screens never hang indefinitely.
(function () {
    const DEFAULT_LIVE_BACKEND = 'https://triponext-backend.onrender.com';

    function isNativeOrFileRuntime() {
        try {
            if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
                return true;
            }
            const proto = window.location.protocol;
            const host = window.location.hostname;
            if (proto === 'capacitor:' || proto === 'file:' || proto === 'ionic:') return true;
            // Capacitor Android serves assets at http://localhost or https://localhost without port
            if ((host === 'localhost' || host === '127.0.0.1') && !window.location.port) {
                return true;
            }
        } catch (e) {}
        return false;
    }

    function getApiBaseUrl() {
        try {
            const override = localStorage.getItem('triponext_api_base');
            if (override && override.startsWith('http')) return override.replace(/\/+$/, '');
        } catch (e) {}
        return isNativeOrFileRuntime() ? DEFAULT_LIVE_BACKEND : '';
    }

    window.TRIPONEXT_API_BASE = getApiBaseUrl();
    window.isTripoNextAPK = isNativeOrFileRuntime;

    const nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
        let url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        const options = init ? { ...init } : {};

        if (typeof url === 'string' && url.startsWith('/api')) {
            const base = getApiBaseUrl();
            if (base) {
                url = base + url;
                if (typeof input === 'string') {
                    input = url;
                } else if (input instanceof Request) {
                    input = new Request(url, input);
                }
            }

            // Guard against infinite loading when backend is sleeping or unreachable
            if (!options.signal && typeof AbortController !== 'undefined') {
                const controller = new AbortController();
                const timeoutMs = url.includes('/ai-') ? 14000 : 10000;
                const timerId = setTimeout(() => controller.abort(), timeoutMs);
                options.signal = controller.signal;
                return nativeFetch(input, options).finally(() => clearTimeout(timerId));
            }
        }

        return nativeFetch(input, options);
    };
})();
