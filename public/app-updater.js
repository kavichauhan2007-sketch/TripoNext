// TripoNext Hybrid In-App Update Checker (Offline-safe + One-Tap APK Update)
// Compares the version bundled inside the installed APK against live /api/app/version.
(function () {
    const INSTALLED_VERSION = '2.6.0';
    const INSTALLED_BUILD = 260;
    const SNOOZE_KEY = 'triponext_update_snooze_v1';
    const SNOOZE_MS = 24 * 60 * 60 * 1000; // 24 hours
    const DEFAULT_APK_URL = 'https://github.com/kavichauhan2007-sketch/TripoNext/releases/latest/download/TripoNext-latest.apk';

    window.TRIPONEXT_APP_VERSION = INSTALLED_VERSION;
    window.TRIPONEXT_APP_BUILD = INSTALLED_BUILD;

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

    function isSnoozed(remoteBuild) {
        try {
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

    function isSafeHttpsUrl(url) {
        return typeof url === 'string' && /^https:\/\//i.test(url.trim());
    }

    function openExternalApkDownload(url) {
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

    function showUpdateModal(info) {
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

        overlay.innerHTML = `
            <div class="tn-update-card" role="dialog" aria-modal="true" aria-labelledby="tn-update-title">
                <div class="tn-update-icon">
                    <i class="fa-solid fa-cloud-arrow-down"></i>
                </div>
                <span class="tn-update-badge">New Update · v${esc(info.version)}</span>
                <h3 id="tn-update-title" class="tn-update-title">Fresh TripoNext Ready!</h3>
                <p class="tn-update-sub">
                    Installed: <strong>v${esc(INSTALLED_VERSION)}</strong> &rarr; Latest: <strong>v${esc(info.version)}</strong>
                </p>
                <ul class="tn-update-notes">
                    ${notes.slice(0, 6).map(n => `<li><i class="fa-solid fa-circle-check"></i><span>${esc(n)}</span></li>`).join('')}
                </ul>
                <div class="tn-update-actions">
                    <button type="button" class="tn-update-primary-btn" id="tn-update-now-btn">
                        <i class="fa-solid fa-download"></i> Update Now (APK)
                    </button>
                    ${info.force_update ? '' : `<button type="button" class="tn-update-later-btn" id="tn-update-later-btn">Later</button>`}
                </div>
                <div class="tn-update-hint">
                    Downloads directly — install over your current app to keep your login.
                </div>
            </div>
        `;
        overlay.style.display = 'flex';

        const nowBtn = document.getElementById('tn-update-now-btn');
        if (nowBtn) {
            nowBtn.onclick = () => {
                openExternalApkDownload(apkUrl);
                if (!info.force_update) closeUpdateModal();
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

    function updateProfileBadge(hasUpdate, latestVersion) {
        const badge = document.getElementById('app-update-status-badge');
        const sub = document.getElementById('app-update-status-sub');
        if (badge) {
            if (hasUpdate) {
                badge.textContent = `v${latestVersion} New`;
                badge.classList.add('has-update');
            } else {
                badge.textContent = `v${INSTALLED_VERSION}`;
                badge.classList.remove('has-update');
            }
        }
        if (sub) {
            sub.textContent = hasUpdate
                ? `Tap to install v${latestVersion} APK update`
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
            const hasUpdate = compareVersions(info.version, info.build, INSTALLED_VERSION, INSTALLED_BUILD);
            window._latestTripoNextUpdate = hasUpdate ? info : null;
            updateProfileBadge(hasUpdate, info.version);

            if (hasUpdate) {
                if (manual || info.force_update || !isSnoozed(info.build || info.version)) {
                    showUpdateModal(info);
                }
                return { available: true, info };
            }
            if (manual && window.showAppToast) {
                window.showAppToast(`You're on the latest version (v${INSTALLED_VERSION}) ✓`, 'success');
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

    // Gentle background check after first paint (never blocks offline/cold startup)
    document.addEventListener('DOMContentLoaded', () => {
        setTimeout(() => {
            if (navigator.onLine) {
                window.checkForTripoNextUpdate(false);
            }
        }, 2800);
    });
})();
