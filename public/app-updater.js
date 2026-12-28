// TripoNext In-App Native APK Updater (Zero Chrome + Zero Popup Loop)
// - Reads real Android versionCode/versionName from TripoNextNative bridge when inside APK
// - Checks at most once per app session (never spams while navigating between pages)
// - Inside v2.8.0+ APK: downloads APK directly inside the modal with progress bar and launches Android's native installer
// - Older APKs without native downloader: snoozes immediately after tap so popup never loops endlessly
(function () {
    const BUNDLED_VERSION = '3.5.0';
    const BUNDLED_BUILD = 350;
    const SNOOZE_KEY = 'triponext_update_snooze_v2';
    const DOWNLOADED_KEY = 'triponext_update_downloaded_build_v2';
    const SESSION_CHECKED_KEY = 'triponext_update_checked_session_v2';
    const SNOOZE_MS = 24 * 60 * 60 * 1000; // 24 hours
    const DEFAULT_APK_URL = 'https://github.com/kavichauhan2007-sketch/TripoNext/releases/latest/download/TripoNext-latest.apk';

    function getNativeBridge() {
        return (window.TripoNextNative && typeof window.TripoNextNative.downloadAndInstallApk === 'function')
            ? window.TripoNextNative
            : null;
    }

    function getInstalledVersionInfo() {
        const bridge = getNativeBridge();
        if (bridge && typeof bridge.getAppVersionCode === 'function') {
            try {
                const code = Number(bridge.getAppVersionCode() || 0);
                const name = String(bridge.getAppVersionName() || BUNDLED_VERSION);
                if (code > 0) return { version: name, build: code };
            } catch (e) {}
        }
        return { version: BUNDLED_VERSION, build: BUNDLED_BUILD };
    }

    const INSTALLED = getInstalledVersionInfo();
    window.TRIPONEXT_APP_VERSION = INSTALLED.version;
    window.TRIPONEXT_APP_BUILD = INSTALLED.build;

    // Clean stale downloaded APK cache once the new build is actually installed
    try {
        const dlBuild = Number(localStorage.getItem(DOWNLOADED_KEY) || 0);
        if (dlBuild > 0 && INSTALLED.build >= dlBuild) {
            localStorage.removeItem(DOWNLOADED_KEY);
            localStorage.removeItem(SNOOZE_KEY);
            const b = getNativeBridge();
            if (b && typeof b.clearCachedApk === 'function') b.clearCachedApk();
        }
    } catch (e) {}

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function compareVersions(remoteVer, remoteBuild, localVer, localBuild) {
        if (Number.isFinite(Number(remoteBuild)) && Number.isFinite(Number(localBuild))) {
            if (Number(remoteBuild) !== Number(localBuild)) {
                return Number(remoteBuild) > Number(localBuild);
            }
        }
        const a = String(remoteVer || '0.0.0').split('.').map(n => parseInt(n, 10) || 0);
        const b = String(localVer || '0.0.0').split('.').map(n => parseInt(n, 10) || 0);
        for (let i = 0; i < Math.max(a.length, b.length); i++) {
            const x = a[i] || 0;
            const y = b[i] || 0;
            if (x !== y) return x > y;
        }
        return false;
    }

    function isSnoozedOrDownloaded(remoteBuild) {
        try {
            const dlBuild = Number(localStorage.getItem(DOWNLOADED_KEY) || 0);
            if (dlBuild && Number(remoteBuild) <= dlBuild) return true;
            const raw = localStorage.getItem(SNOOZE_KEY);
            if (!raw) return false;
            const parsed = JSON.parse(raw);
            if (String(parsed.build) !== String(remoteBuild)) return false;
            return Date.now() < Number(parsed.until || 0);
        } catch (e) {
            return false;
        }
    }

    function snoozeUpdate(remoteBuild) {
        try {
            localStorage.setItem(SNOOZE_KEY, JSON.stringify({
                build: remoteBuild,
                until: Date.now() + SNOOZE_MS
            }));
        } catch (e) {}
    }

    function markDownloaded(remoteBuild) {
        try {
            localStorage.setItem(DOWNLOADED_KEY, String(remoteBuild));
            snoozeUpdate(remoteBuild);
        } catch (e) {}
    }

    function isSafeHttpsUrl(url) {
        return typeof url === 'string' && /^https:\/\//i.test(url.trim());
    }

    function openLegacyExternalDownload(url) {
        const safeUrl = isSafeHttpsUrl(url) ? url.trim() : DEFAULT_APK_URL;
        try {
            const opened = window.open(safeUrl, '_system');
            if (!opened) {
                const a = document.createElement('a');
                a.href = safeUrl;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                document.body.appendChild(a);
                a.click();
                a.remove();
            }
        } catch (e) {
            window.location.href = safeUrl;
        }
    }

    function closeUpdateModal() {
        const el = document.getElementById('tn-update-modal');
        if (el) el.style.display = 'none';
    }

    let _activeUpdateInfo = null;

    window.__onTripoNextUpdateProgress = function (percent, status, message) {
        const wrap = document.getElementById('tn-update-progress-wrap');
        const bar = document.getElementById('tn-update-progress-bar');
        const txt = document.getElementById('tn-update-progress-text');
        const nowBtn = document.getElementById('tn-update-now-btn');
        const laterBtn = document.getElementById('tn-update-later-btn');

        if (wrap) wrap.style.display = 'block';
        if (bar) bar.style.width = `${Math.max(0, Math.min(100, Number(percent) || 0))}%`;
        if (txt) txt.textContent = message || `${percent}%`;

        if (status === 'downloading') {
            if (nowBtn) {
                nowBtn.disabled = true;
                nowBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Downloading ${Math.round(Number(percent) || 0)}%`;
            }
            if (laterBtn) laterBtn.disabled = true;
        } else if (status === 'ready' || status === 'installing') {
            if (_activeUpdateInfo) markDownloaded(_activeUpdateInfo.build || _activeUpdateInfo.version);
            if (nowBtn) {
                nowBtn.disabled = false;
                nowBtn.innerHTML = `<i class="fa-solid fa-rotate-right"></i> Install Update`;
                nowBtn.onclick = () => {
                    const b = getNativeBridge();
                    if (b && typeof b.installCachedApk === 'function') b.installCachedApk();
                };
            }
            if (laterBtn) {
                laterBtn.disabled = false;
                laterBtn.textContent = 'Close';
            }
            updateProfileBadge(true, _activeUpdateInfo ? _activeUpdateInfo.version : '', true);
        } else if (status === 'permission_required' || status === 'permission_denied') {
            if (_activeUpdateInfo) markDownloaded(_activeUpdateInfo.build || _activeUpdateInfo.version);
            if (nowBtn) {
                nowBtn.disabled = false;
                nowBtn.innerHTML = `<i class="fa-solid fa-shield-halved"></i> Allow &amp; Install`;
                nowBtn.onclick = () => {
                    const b = getNativeBridge();
                    if (b && typeof b.installCachedApk === 'function') b.installCachedApk();
                };
            }
            if (laterBtn) laterBtn.disabled = false;
        } else if (status === 'error') {
            if (nowBtn) {
                nowBtn.disabled = false;
                nowBtn.innerHTML = `<i class="fa-solid fa-rotate-right"></i> Retry Update`;
            }
            if (laterBtn) laterBtn.disabled = false;
        }
    };

    function showUpdateModal(info) {
        _activeUpdateInfo = info;
        let overlay = document.getElementById('tn-update-modal');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'tn-update-modal';
            overlay.className = 'tn-update-overlay';
            document.body.appendChild(overlay);
        }
        const notes = Array.isArray(info.notes) && info.notes.length
            ? info.notes
            : ['Performance, design, and security improvements'];
        const apkUrl = isSafeHttpsUrl(info.apk_url) ? info.apk_url.trim() : DEFAULT_APK_URL;
        const bridge = getNativeBridge();
        const isAlreadyCached = bridge && typeof bridge.hasCachedApk === 'function'
            && Number(localStorage.getItem(DOWNLOADED_KEY) || 0) === Number(info.build || 0)
            && bridge.hasCachedApk();

        const btnLabel = isAlreadyCached
            ? '<i class="fa-solid fa-mobile-screen-button"></i> Install Downloaded Update'
            : (bridge
                ? '<i class="fa-solid fa-bolt"></i> Update Inside App'
                : '<i class="fa-solid fa-download"></i> Download Update (APK)');

        const hintText = bridge
            ? 'Updates right inside TripoNext — no Chrome needed. Your login & data stay safe.'
            : 'After download finishes, tap Install over the old app to stop this reminder.';

        overlay.innerHTML = `
            <div class="tn-update-card" role="dialog" aria-modal="true" aria-labelledby="tn-update-title">
                <div class="tn-update-icon">
                    <i class="fa-solid fa-cloud-arrow-down"></i>
                </div>
                <span class="tn-update-badge">New Update · v${esc(info.version)}</span>
                <h3 id="tn-update-title" class="tn-update-title">Fresh TripoNext Ready!</h3>
                <p class="tn-update-sub">
                    Installed: <strong>v${esc(INSTALLED.version)}</strong> &rarr; Latest: <strong>v${esc(info.version)}</strong>
                </p>
                <ul class="tn-update-notes">
                    ${notes.slice(0, 6).map(n => `<li><i class="fa-solid fa-circle-check"></i><span>${esc(n)}</span></li>`).join('')}
                </ul>
                <div id="tn-update-progress-wrap" class="tn-update-progress-wrap" style="display:none;">
                    <div class="tn-update-progress-track">
                        <div id="tn-update-progress-bar" class="tn-update-progress-bar" style="width:0%;"></div>
                    </div>
                    <div id="tn-update-progress-text" class="tn-update-progress-text">Starting...</div>
                </div>
                <div class="tn-update-actions">
                    <button type="button" class="tn-update-primary-btn" id="tn-update-now-btn">${btnLabel}</button>
                    ${info.force_update ? '' : `<button type="button" class="tn-update-later-btn" id="tn-update-later-btn">Later</button>`}
                </div>
                <div class="tn-update-hint">${hintText}</div>
            </div>
        `;
        overlay.style.display = 'flex';

        const nowBtn = document.getElementById('tn-update-now-btn');
        if (nowBtn) {
            nowBtn.onclick = () => {
                if (bridge) {
                    if (isAlreadyCached) {
                        bridge.installCachedApk();
                    } else {
                        bridge.downloadAndInstallApk(apkUrl);
                    }
                } else {
                    // Legacy APK fallback: snooze immediately so popup never repeats endlessly!
                    markDownloaded(info.build || info.version);
                    updateProfileBadge(true, info.version, true);
                    openLegacyExternalDownload(apkUrl);
                    if (!info.force_update) closeUpdateModal();
                }
            };
        }
        const laterBtn = document.getElementById('tn-update-later-btn');
        if (laterBtn) {
            laterBtn.onclick = () => {
                snoozeUpdate(info.build || info.version);
                closeUpdateModal();
            };
        }
    }

    function updateProfileBadge(hasUpdate, latestVersion, isDownloaded) {
        const badge = document.getElementById('app-update-status-badge');
        const sub = document.getElementById('app-update-status-sub');
        if (badge) {
            if (hasUpdate) {
                badge.textContent = isDownloaded ? `Install v${latestVersion}` : `v${latestVersion} New`;
                badge.classList.add('has-update');
            } else {
                badge.textContent = `v${INSTALLED.version}`;
                badge.classList.remove('has-update');
            }
        }
        if (sub) {
            sub.textContent = hasUpdate
                ? (isDownloaded ? `Update downloaded · Tap to install v${latestVersion}` : `Tap to update inside app to v${latestVersion}`)
                : `Up to date · Check anytime`;
        }
    }

    window.checkForTripoNextUpdate = async function (manual) {
        if (!navigator.onLine) {
            if (manual && window.showAppToast) {
                window.showAppToast('Connect to the internet to check for updates.', 'info');
            }
            return { available: false, offline: true };
        }
        try {
            const res = await fetch('/api/app/version', { cache: 'no-store' });
            if (!res.ok) throw new Error('Version endpoint unavailable');
            const info = await res.json();
            const hasUpdate = compareVersions(info.version, info.build, INSTALLED.version, INSTALLED.build);
            window._latestTripoNextUpdate = hasUpdate ? info : null;
            const downloaded = Number(localStorage.getItem(DOWNLOADED_KEY) || 0) === Number(info.build || 0);
            updateProfileBadge(hasUpdate, info.version, downloaded);

            if (hasUpdate) {
                if (manual || info.force_update || !isSnoozedOrDownloaded(info.build || info.version)) {
                    showUpdateModal(info);
                }
                return { available: true, info };
            }
            if (manual && window.showAppToast) {
                window.showAppToast(`You're on the latest version (v${INSTALLED.version}) ✓`, 'success');
            }
            return { available: false, info };
        } catch (e) {
            if (manual && window.showAppToast) {
                window.showAppToast('Could not check updates right now. Try again shortly.', 'error');
            }
            return { available: false, error: true };
        }
    };

    window.showTripoNextUpdateModal = showUpdateModal;

    // Auto-check ONCE per app launch (never spams across page navigations)
    document.addEventListener('DOMContentLoaded', () => {
        try {
            if (sessionStorage.getItem(SESSION_CHECKED_KEY) === '1') return;
        } catch (e) {}
        setTimeout(() => {
            if (!navigator.onLine) return;
            try { sessionStorage.setItem(SESSION_CHECKED_KEY, '1'); } catch (e) {}
            window.checkForTripoNextUpdate(false);
        }, 2800);
    });
})();
