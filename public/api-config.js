// TripoNext API Bridge, Strict Auth Guard & Per-User Privacy Storage
// - Routes /api/* to the live Render backend inside Android APK (Capacitor)
// - Auto-attaches Bearer JWT token on all /api/* requests
// - Redirects immediately to login.html on 401 or missing/legacy session token
// - Isolates every user's localStorage data by user.id so accounts never leak on a shared device
(function () {
    const DEFAULT_LIVE_BACKEND = 'https://triponext-backend.onrender.com';
    const PUBLIC_AUTH_PATHS = ['/api/login', '/api/register', '/api/auth/otp/send', '/api/auth/otp/verify', '/api/auth/mfa/verify', '/api/auth/mfa/email-otp/send', '/api/auth/password/reset/request', '/api/auth/password/reset/confirm', '/api/payments/config', '/api/trending-destinations', '/api/health', '/api/app/version', '/api/ai-status', '/api/ai-chat', '/api/ai-itinerary'];
    const LEGACY_SHARED_KEYS = [
        'localTrips', 'myBookings', 'savedGems', 'triponext_packing',
        'triponext_real_notifications', 'user_profile_cover', 'user_profile_photo',
        'tripExpenses', 'postedTrips', 'feedbacks', 'localUsers', 'user_profile_cache',
        'triponext_user_origin'
    ];

    function isNativeOrFileRuntime() {
        try {
            if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
                return true;
            }
            const proto = window.location.protocol;
            const host = window.location.hostname;
            if (proto === 'capacitor:' || proto === 'file:' || proto === 'ionic:') return true;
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

    function isLoginPage() {
        const p = (window.location.pathname || '').toLowerCase();
        return p.endsWith('/login.html') || p.endsWith('login.html') || p === '/login';
    }

    function hasValidTokenShape(token) {
        if (!token || typeof token !== 'string') return false;
        if (token.startsWith('guest-token') || token.startsWith('local-token')) return false;
        return token.split('.').length === 3;
    }

    function getCurrentUserId() {
        try {
            const raw = localStorage.getItem('user');
            if (!raw) return null;
            const u = JSON.parse(raw);
            if (u && u.id) return String(u.id).replace(/[^a-zA-Z0-9_-]/g, '');
            if (u && u.email) return u.email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
        } catch (e) {}
        return null;
    }

    function tnUserKey(key) {
        const uid = getCurrentUserId();
        return uid ? `tn_u_${uid}_${key}` : `tn_anon_${key}`;
    }

    function tnGetUserStorage(key, fallback) {
        try {
            const raw = localStorage.getItem(tnUserKey(key));
            if (raw === null || raw === undefined) return fallback;
            return JSON.parse(raw);
        } catch (e) {
            return fallback;
        }
    }

    function tnSetUserStorage(key, value) {
        try {
            localStorage.setItem(tnUserKey(key), JSON.stringify(value));
        } catch (e) {
            console.warn('[PrivacyStorage] Could not persist key:', key, e.message);
        }
    }

    function tnRemoveUserStorage(key) {
        try {
            localStorage.removeItem(tnUserKey(key));
        } catch (e) {}
    }

    function tnClearUserSession(wipeCurrentUserLocalData) {
        const uid = getCurrentUserId();
        try {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            LEGACY_SHARED_KEYS.forEach(k => localStorage.removeItem(k));
            if (wipeCurrentUserLocalData && uid) {
                const prefix = `tn_u_${uid}_`;
                const toRemove = [];
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith(prefix)) toRemove.push(k);
                }
                toRemove.forEach(k => localStorage.removeItem(k));
            }
            sessionStorage.clear();
            sessionStorage.setItem('triponext_explicit_logout', 'true');
            if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
                navigator.serviceWorker.controller.postMessage({ action: 'CLEAR_OFFLINE_CACHE' });
            }
        } catch (e) {}
    }

    function tnEscapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function enforceAuthGate() {
        if (isLoginPage()) return;
        const token = localStorage.getItem('token');
        if (!hasValidTokenShape(token)) {
            tnClearUserSession(false);
            window.location.replace('login.html');
        }
    }

    // Immediate pre-paint auth check on all protected app pages
    enforceAuthGate();

    window.TRIPONEXT_API_BASE = getApiBaseUrl();
    window.isTripoNextAPK = isNativeOrFileRuntime;
    window.getTripoNextUserId = getCurrentUserId;
    window.hasValidTripoNextToken = hasValidTokenShape;
    window.tnUserKey = tnUserKey;
    window.tnGetUserStorage = tnGetUserStorage;
    window.tnSetUserStorage = tnSetUserStorage;
    window.tnRemoveUserStorage = tnRemoveUserStorage;
    window.tnClearUserSession = tnClearUserSession;
    window.tnEscapeHtml = tnEscapeHtml;

    const nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
        let url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        const options = init ? { ...init } : {};

        if (typeof url === 'string' && url.startsWith('/api')) {
            const isPublicAuth = PUBLIC_AUTH_PATHS.some(p => url.startsWith(p));
            const base = getApiBaseUrl();
            if (base) {
                url = base + url;
                if (typeof input === 'string') {
                    input = url;
                } else if (input instanceof Request) {
                    input = new Request(url, input);
                }
            }

            // Auto-attach JWT Authorization header if logged in
            const token = localStorage.getItem('token');
            if (token && hasValidTokenShape(token)) {
                const headers = new Headers(options.headers || (input instanceof Request ? input.headers : undefined));
                if (!headers.has('Authorization')) {
                    headers.set('Authorization', `Bearer ${token}`);
                }
                options.headers = headers;
            }

            // Guard against infinite loading when backend is sleeping or unreachable
            let timerId = null;
            if (!options.signal && typeof AbortController !== 'undefined') {
                const controller = new AbortController();
                const timeoutMs = url.includes('/ai-') ? 22000 : 15000;
                timerId = setTimeout(() => controller.abort(), timeoutMs);
                options.signal = controller.signal;
            }

            return nativeFetch(input, options)
                .then(res => {
                    if (res && res.status === 401 && !isPublicAuth && !isLoginPage()) {
                        tnClearUserSession(false);
                        window.location.replace('login.html');
                    }
                    return res;
                })
                .finally(() => {
                    if (timerId) clearTimeout(timerId);
                });
        }

        return nativeFetch(input, options);
    };
})();
