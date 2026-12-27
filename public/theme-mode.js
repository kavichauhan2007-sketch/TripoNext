// TripoNext Theme Controller — Light (current v67) <-> Obsidian Dark (#0B0B0C / #8A8D93 / #C8102E)
// Runs immediately in <head> so there is ZERO white/black flash on page load.
(function () {
    const STORAGE_KEY = 'theme';
    const LIGHT_HERO = 'assets/hero-twilight-pavilion.jpg';
    const DARK_HERO = 'assets/hero-dark-obsidian.jpg';

    function getSavedTheme() {
        try {
            return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
        } catch (e) {
            return 'light';
        }
    }

    function swapHeroArtwork(isDark) {
        const nextSrc = isDark ? DARK_HERO : LIGHT_HERO;
        const hero = document.querySelector('header.hero');
        if (hero) {
            hero.style.backgroundImage = `url('${nextSrc}')`;
        }
        document.querySelectorAll('.tn-hero-showcase-frame img, .tn-login-scenic-frame img').forEach(img => {
            if (img.getAttribute('src') !== nextSrc) {
                img.setAttribute('src', nextSrc);
            }
        });
    }

    const SUN_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg>';
    const MOON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path></svg>';

    function syncSystemBars(isDark) {
        const isMobile = typeof window !== 'undefined' && window.innerWidth <= 868;
        const statusColor = isDark ? '#0B0B0C' : '#8DB9F0';
        const navColor = isDark ? '#0B0B0C' : (isMobile ? '#CFE2FA' : '#8DB9F0');

        document.documentElement.style.backgroundColor = navColor;

        let metaTheme = document.querySelector('meta[name="theme-color"]');
        if (!metaTheme && document.head) {
            metaTheme = document.createElement('meta');
            metaTheme.setAttribute('name', 'theme-color');
            document.head.appendChild(metaTheme);
        }
        if (metaTheme) metaTheme.setAttribute('content', statusColor);

        let metaScheme = document.querySelector('meta[name="color-scheme"]');
        if (!metaScheme && document.head) {
            metaScheme = document.createElement('meta');
            metaScheme.setAttribute('name', 'color-scheme');
            document.head.appendChild(metaScheme);
        }
        if (metaScheme) metaScheme.setAttribute('content', isDark ? 'dark' : 'light');

        if (document.body) {
            let safeBottom = document.getElementById('tn-safe-bottom-bar');
            if (!safeBottom) {
                safeBottom = document.createElement('div');
                safeBottom.id = 'tn-safe-bottom-bar';
                document.body.appendChild(safeBottom);
            }
            safeBottom.style.backgroundColor = navColor;
        }

        // Sync native Android APK status bar & gesture navigation bar when running in Capacitor
        try {
            if (window.TripoNextNative && typeof window.TripoNextNative.setSystemBars === 'function') {
                window.TripoNextNative.setSystemBars(statusColor, navColor, isDark);
            }
        } catch (e) {}
    }

    function updateToggleButtons(isDark) {
        document.querySelectorAll('.tn-theme-toggle-btn').forEach(btn => {
            btn.setAttribute('aria-label', isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode');
            btn.setAttribute('title', isDark ? 'Light Mode' : 'Dark Mode');
            btn.innerHTML = isDark ? SUN_SVG : MOON_SVG;
        });
        syncSystemBars(isDark);
    }

    function applyTheme(mode, persist = true) {
        const isDark = mode === 'dark';
        document.documentElement.classList.toggle('dark-mode', isDark);
        if (document.body) {
            document.body.classList.toggle('dark-mode', isDark);
            document.body.classList.toggle('light-theme', !isDark);
        }
        if (persist) {
            try { localStorage.setItem(STORAGE_KEY, isDark ? 'dark' : 'light'); } catch (e) {}
        }
        swapHeroArtwork(isDark);
        updateToggleButtons(isDark);
    }

    function toggleTheme() {
        const currentlyDark = document.documentElement.classList.contains('dark-mode');
        applyTheme(currentlyDark ? 'light' : 'dark', true);
        if (window.showAppToast) {
            window.showAppToast(currentlyDark ? 'Light Mode active' : 'Dark Mode active', 'info');
        }
    }

    function injectNavbarToggle() {
        if (document.querySelector('.tn-theme-toggle-btn')) return;

        // Place neatly inside Login card top-right or main app navbar
        if (document.body && document.body.classList.contains('login-bg')) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'tn-theme-toggle-btn tn-login-theme-btn';
            btn.addEventListener('click', toggleTheme);
            document.body.appendChild(btn);
            updateToggleButtons(document.documentElement.classList.contains('dark-mode'));
            return;
        }

        const nav = document.querySelector('.navbar, .explore-modern-navbar');
        if (!nav) return;

        const target =
            nav.querySelector('.settings-group') ||
            nav.querySelector('.user-profile')?.parentElement ||
            nav;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tn-theme-toggle-btn';
        btn.addEventListener('click', toggleTheme);

        const profileEl = target.querySelector('.user-profile');
        if (profileEl && profileEl.parentElement === target) {
            target.insertBefore(btn, profileEl);
        } else {
            target.appendChild(btn);
        }
        updateToggleButtons(document.documentElement.classList.contains('dark-mode'));
    }

    function removeAnyNavbarToggle() {
        document.querySelectorAll('.tn-theme-toggle-btn').forEach(btn => btn.remove());
    }

    // Immediate pre-paint apply (zero FOUC)
    applyTheme(getSavedTheme(), false);

    window.setTripoNextTheme = (mode) => applyTheme(mode, true);
    window.toggleTripoNextTheme = toggleTheme;
    window.syncTripoNextHeroArtwork = () => swapHeroArtwork(document.documentElement.classList.contains('dark-mode'));

    document.addEventListener('DOMContentLoaded', () => {
        applyTheme(getSavedTheme(), false);
        removeAnyNavbarToggle();
        // Re-sync after mobile-shell.js creates showcase/login frames
        setTimeout(() => swapHeroArtwork(document.documentElement.classList.contains('dark-mode')), 80);
    });
})();
