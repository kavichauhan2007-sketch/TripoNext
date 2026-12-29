// Check for Service Worker updates without purging active caches
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then(regs => {
        regs.forEach(r => r.update());
    }).catch(() => { });
}

// Translations Dictionary
const translations = {
    en: {
        nav_dashboard: "Dashboard", nav_explore: "Explore", nav_mytrips: "My Trips", nav_community: "Community",
        hero_title: "Plan Your Dream Trip in Seconds",
        hero_subtitle: "One smart platform for maps, weather, places, itineraries, and budget.",
        btn_plan: "Plan It", badge_budget: "On Budget",
        title_map: "Live Interactive Map", title_budget: "Budget Overview",
        label_total: "Total Budget", label_spent: "Estimated Cost",
        budget_desc: "Automatically adjusted to your selected regional currency.",
        title_weather: "Weather Forecast", title_places: "Actual Local Places (Live Data)",
        places_desc: "Fetching real restaurants near your destination from OpenStreetMap."
    },
    es: {
        nav_dashboard: "Tablero", nav_explore: "Explorar", nav_mytrips: "Mis Viajes", nav_community: "Comunidad",
        hero_title: "Planea el viaje de tus sueños en segundos",
        hero_subtitle: "Una plataforma inteligente para mapas, clima, lugares, itinerarios y presupuesto.",
        btn_plan: "Planear", badge_budget: "En Presupuesto",
        title_map: "Mapa Interactivo en Vivo", title_budget: "Resumen de Presupuesto",
        label_total: "Presupuesto Total", label_spent: "Costo Estimado",
        budget_desc: "Ajustado automáticamente a su moneda regional seleccionada.",
        title_weather: "Pronóstico del Clima", title_places: "Lugares Locales Reales (Datos en Vivo)",
        places_desc: "Obteniendo restaurantes reales cerca de su destino desde OpenStreetMap."
    },
    fr: {
        nav_dashboard: "Tableau de Bord", nav_explore: "Explorer", nav_mytrips: "Mes Voyages", nav_community: "Communauté",
        hero_title: "Planifiez le voyage de vos rêves en quelques secondes",
        hero_subtitle: "Une plateforme intelligente pour cartes, météo, lieux, itinéraires et budget.",
        btn_plan: "Planifier", badge_budget: "Dans le Budget",
        title_map: "Carte Interactive en Direct", title_budget: "Aperçu du Budget",
        label_total: "Budget Total", label_spent: "Coût Estimé",
        budget_desc: "Ajusté automatiquement à votre devise régionale sélectionnée.",
        title_weather: "Prévisions Météo", title_places: "Lieux Locaux Réels (Données en Direct)",
        places_desc: "Recherche de vrais restaurants près de votre destination via OpenStreetMap."
    },
    hi: {
        nav_dashboard: "डैशबोर्ड", nav_explore: "एक्सप्लोर", nav_mytrips: "मेरी यात्राएं", nav_community: "कम्युनिटी",
        hero_title: "सेकंडों में अपनी सपनों की यात्रा प्लान करें",
        hero_subtitle: "मैप, मौसम, जगहें, यात्रा कार्यक्रम और बजट के लिए एक स्मार्ट प्लेटफॉर्म।",
        btn_plan: "प्लान करें", badge_budget: "बजट में",
        title_map: "लाइव इंटरएक्टिव मैप", title_budget: "बजट विवरण",
        label_total: "कुल बजट", label_spent: "अनुमानित खर्च",
        budget_desc: "आपकी चयनित क्षेत्रीय मुद्रा के अनुसार स्वतः समायोजित।",
        title_weather: "मौसम का पूर्वानुमान", title_places: "वास्तविक स्थानीय स्थान (लाइव डेटा)",
        places_desc: "स्थान पर क्लिक करके गूगल पर अधिक जानें।"
    }
};

let map = null;
let currentBudget = 0;

document.addEventListener('DOMContentLoaded', () => {
    // Strict per-user auth gate (defense-in-depth alongside api-config.js)
    const activeToken = localStorage.getItem('token');
    const tokenOk = typeof window.hasValidTripoNextToken === 'function'
        ? window.hasValidTripoNextToken(activeToken)
        : (activeToken && activeToken.split('.').length === 3);
    if (!tokenOk) {
        if (typeof window.tnClearUserSession === 'function') window.tnClearUserSession(false);
        window.location.replace('login.html');
        return;
    }

    // Restore Saved Language
    const savedLang = localStorage.getItem('triponext_lang') || 'en';
    const langSelect = document.getElementById('lang-selector');
    if (langSelect) {
        langSelect.value = savedLang;
    }
    if (savedLang && savedLang !== 'en' && typeof changeLanguage === 'function') {
        changeLanguage();
    }

    // Initialize Packing List
    if (document.getElementById('packing-list') && typeof window.renderPackingList === 'function') {
        window.renderPackingList();
    }

    if (document.getElementById('dates-input')) {
        flatpickr("#dates-input", {
            mode: "range",
            dateFormat: "Y-m-d",
            altInput: true,
            altFormat: "M j, Y",
            minDate: "today",
            theme: "dark",
            onChange: function (selectedDates, dateStr, instance) {
                if (selectedDates.length === 2) {
                    const diffTime = Math.abs(selectedDates[1] - selectedDates[0]);
                    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                    // Store globally for AI planner
                    window._selectedNumDays = diffDays;
                    if (document.getElementById('calc-days')) {
                        document.getElementById('calc-days').value = diffDays;
                    }
                    // Update visible label
                    const el = document.getElementById('dates-input');
                    if (el) el.setAttribute('data-days', diffDays + ' days');
                    // Show days badge near input
                    let badge = document.getElementById('days-badge');
                    if (!badge) {
                        badge = document.createElement('span');
                        badge.id = 'days-badge';
                        badge.style.cssText = 'position:absolute;right:8px;top:50%;transform:translateY(-50%);background:var(--primary);color:#242346;padding:2px 7px;border-radius:10px;font-size:0.7rem;font-weight:700;pointer-events:none;z-index:5;';
                        const parent = el.closest('.input-group') || el.parentElement;
                        parent.style.position = 'relative';
                        parent.appendChild(badge);
                    }
                    badge.textContent = diffDays + 'd';
                }
            }
        });
    }

    // Set user avatar & inject notification bell and profile button
    let user = { name: 'Traveler', email: '' };
    try {
        const rawUser = localStorage.getItem('user');
        if (rawUser) user = JSON.parse(rawUser);
    } catch (e) { }
    const logo = document.querySelector('.logo');
    if (logo) {
        logo.innerHTML = `<i class="fa-solid fa-plane-departure" style="color:var(--primary)"></i> TripoNext`;
        logo.style.cursor = 'pointer';
        logo.onclick = () => window.location.href = 'index.html';
    }

    const profile = document.querySelector('.user-profile');
    if (profile) {
        profile.innerHTML = `
            <div class="notif-wrapper" style="margin-right: 8px;">
                <button class="notif-bell-btn" onclick="toggleNotifications(event)" title="Notifications">
                    <i class="fa-solid fa-bell"></i>
                    <span class="notif-badge" id="notif-count">0</span>
                </button>
                <div class="notif-dropdown" id="notif-dropdown">
                    <div class="notif-header">
                        <h4><i class="fa-solid fa-bell" style="color:var(--primary)"></i> Notifications</h4>
                        <button onclick="markAllNotificationsRead()" style="background:none; border:none; color:var(--primary); font-size:0.75rem; cursor:pointer;">Mark all read</button>
                    </div>
                    <div class="notif-list" id="notif-list"></div>
                </div>
            </div>
            <button class="top-profile-btn" id="top-profile-avatar-btn" onclick="openGlobalSettings()" title="Profile & Settings" style="background:linear-gradient(135deg, rgba(141, 185, 240, 0.2), rgba(229, 207, 164, 0.2)); border:1px solid rgba(141, 185, 240, 0.4); color:#242346; border-radius:50%; width:38px; height:38px; padding:0; overflow:hidden; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; font-size:1.1rem;">
                ${getTopNavAvatarMarkup(user)}
            </button>
        `;
        setTimeout(loadNotifications, 100);
        // Sync avatar from server in background (in case photo was uploaded on another device)
        if (typeof window.syncUserProfileAvatar === 'function') {
            setTimeout(window.syncUserProfileAvatar, 250);
        }
    }

    // Initialize global utilities safely
    if (typeof injectFloatingToolbox === 'function') injectFloatingToolbox();
    else if (window.injectFloatingToolbox) window.injectFloatingToolbox();

    if (typeof setupOfflineDetection === 'function') setupOfflineDetection();
    else if (window.setupOfflineDetection) window.setupOfflineDetection();

    if (typeof renderMobileBottomNav === 'function') renderMobileBottomNav();
    else if (window.renderMobileBottomNav) window.renderMobileBottomNav();

    if (typeof initPhoneMode === 'function') initPhoneMode();
    else if (window.initPhoneMode) window.initPhoneMode();

    if (typeof injectQuickBookingPills === 'function') injectQuickBookingPills();
    else if (window.injectQuickBookingPills) window.injectQuickBookingPills();

    // Render Dedicated Active Bookings & Tickets on Page Load
    if (typeof renderActiveBookings === 'function') renderActiveBookings();
    else if (window.renderActiveBookings) window.renderActiveBookings();

    // Navbar scroll effect
    const navbar = document.querySelector('.navbar');
    window.addEventListener('scroll', () => {
        if (window.scrollY > 50) {
            navbar.style.background = 'rgba(233, 232, 248, 0.95)';
            navbar.style.boxShadow = '0 4px 20px rgba(36, 35, 70, 0.5)';
        } else {
            navbar.style.background = 'rgba(233, 232, 248, 0.8)';
            navbar.style.boxShadow = 'none';
        }
    });

    // Auto-fill from URL parameters (e.g., coming from Explore page or Trip Customizer)
    const urlParams = new URLSearchParams(window.location.search);
    const prefillDest = urlParams.get('dest');
    const prefillOrigin = urlParams.get('origin');
    const prefillDays = parseInt(urlParams.get('days')) || 0;
    const prefillTravelers = parseInt(urlParams.get('travelers') || urlParams.get('people')) || 0;
    const prefillBudget = urlParams.get('budget');
    const prefillCurrency = urlParams.get('currency');
    const prefillTransport = urlParams.get('transport');
    const isMagic = urlParams.get('magic');

    // Restore last saved departure city ("From") for convenience
    const originInputEl = document.getElementById('origin-input');
    if (originInputEl && !originInputEl.value) {
        const savedOrigin = (window.tnGetUserStorage ? window.tnGetUserStorage('triponext_user_origin', '') : '') || '';
        if (prefillOrigin) originInputEl.value = prefillOrigin;
        else if (savedOrigin) originInputEl.value = savedOrigin;
    }

    if (prefillDest && document.getElementById('destination-input')) {
        document.getElementById('destination-input').value = prefillDest;

        if (prefillOrigin && document.getElementById('calc-origin')) {
            document.getElementById('calc-origin').value = prefillOrigin;
        }
        if (prefillDays > 0) {
            window._selectedNumDays = prefillDays;
            if (document.getElementById('calc-days')) document.getElementById('calc-days').value = prefillDays;
            const datesInput = document.getElementById('dates-input');
            if (datesInput) {
                const today = new Date();
                const startDate = new Date(today.getTime() + 2 * 86400000);
                const endDate = new Date(startDate.getTime() + (prefillDays - 1) * 86400000);
                const opt = { month: 'short', day: 'numeric' };
                datesInput.value = `${startDate.toLocaleDateString('en-US', opt)} - ${endDate.toLocaleDateString('en-US', opt)} (${prefillDays} Days)`;
            }
        }
        if (prefillTravelers > 0 && document.getElementById('people-input')) {
            document.getElementById('people-input').value = prefillTravelers;
        }
        if (prefillBudget && document.getElementById('budget-input')) {
            document.getElementById('budget-input').value = prefillBudget;
        }
        if (prefillCurrency && document.getElementById('budget-currency')) {
            document.getElementById('budget-currency').value = prefillCurrency;
        }
        if (prefillTransport && document.getElementById('calc-transport')) {
            document.getElementById('calc-transport').value = prefillTransport;
        }

        if (isMagic === '1' && typeof window.openMagicPlanner === 'function') {
            setTimeout(() => {
                window.openMagicPlanner(prefillDest, prefillDays || 3, prefillBudget || 15000, prefillCurrency || 'INR');
            }, 600);
        } else {
            setTimeout(() => planTrip(), 500);
        }
    }
});

function getSafePhotoUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[a-zA-Z0-9+/=\s]+$/i.test(trimmed)) return trimmed;
    if (/^https:\/\//i.test(trimmed)) return trimmed;
    return '';
}

function getTopNavAvatarMarkup(userObj) {
    const safeUrl = getSafePhotoUrl(userObj && userObj.photo_url);
    if (safeUrl) {
        return `<img src="${safeUrl}" alt="Profile" class="tn-avatar-img">`;
    }
    return `<i class="fa-solid fa-user"></i>`;
}

function getProfileAvatarMarkup(profileObj) {
    const safeUrl = getSafePhotoUrl(profileObj && profileObj.photo_url);
    if (safeUrl) {
        return `<img src="${safeUrl}" alt="Profile Photo" class="tn-avatar-img">`;
    }
    const av = profileObj && profileObj.avatar;
    if (av === 'avatar-2') return '🏖️';
    if (av === 'avatar-3') return '🎒';
    if (av === 'avatar-4') return '🏛️';
    if (av === 'avatar-5') return '✈️';
    if (av === 'avatar-6') return '📸';
    return '🏔️';
}

window.refreshTopProfileAvatar = function (userObj) {
    const btn = document.getElementById('top-profile-avatar-btn') || document.querySelector('.top-profile-btn');
    if (!btn) return;
    let obj = userObj;
    if (!obj) {
        try { obj = JSON.parse(localStorage.getItem('user') || '{}'); } catch (e) { obj = {}; }
    }
    btn.innerHTML = getTopNavAvatarMarkup(obj);
    btn.style.padding = '0';
    btn.style.overflow = 'hidden';
};

window.syncUserProfileAvatar = async function () {
    const token = localStorage.getItem('token');
    if (!token || !navigator.onLine) return;
    try {
        const res = await fetch('/api/user/profile', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok) return;
        const prof = await res.json();
        if (prof && prof.id) {
            _userProfileCache = prof;
            try {
                const stored = JSON.parse(localStorage.getItem('user') || '{}');
                const merged = {
                    ...stored,
                    id: prof.id,
                    name: prof.name || stored.name,
                    email: prof.email || stored.email,
                    phone: prof.phone || stored.phone || '',
                    photo_url: prof.photo_url || '',
                    avatar: prof.avatar || stored.avatar || 'avatar-1',
                    privacy_hide_phone: prof.privacy_hide_phone !== false,
                    privacy_hide_email: prof.privacy_hide_email !== false,
                    privacy_private_trips: prof.privacy_private_trips !== false
                };
                localStorage.setItem('user', JSON.stringify(merged));
                window.refreshTopProfileAvatar(merged);
            } catch (e) { }
        }
    } catch (e) { }
};

function logout() {
    _userProfileCache = null;
    if (typeof window.tnClearUserSession === 'function') {
        window.tnClearUserSession(false);
    } else {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        sessionStorage.setItem('triponext_explicit_logout', 'true');
    }
    window.location.replace('login.html');
}

function changeLanguage() {
    const langSelect = document.getElementById('lang-selector');
    const lang = langSelect ? langSelect.value : 'en';
    try { localStorage.setItem('triponext_lang', lang); } catch (e) { }
    document.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.getAttribute('data-i18n');
        if (translations[lang] && translations[lang][key]) {
            el.innerText = translations[lang][key];
        }
    });
}
window.changeLanguage = changeLanguage;

function updateCurrency() {
    if (currentBudget > 0) {
        const currencySelect = document.getElementById('budget-currency');
        const selectedCurrency = currencySelect ? currencySelect.value : 'INR';
        const formatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: selectedCurrency });

        // The budget entered is assumed to be in the SELECTED currency.
        // We do not need to multiply it by exchange rates for the main display!
        const dispTotal = document.getElementById('total-budget-disp');
        const dispSpent = document.getElementById('spent-budget-disp');

        if (dispTotal) dispTotal.innerText = formatter.format(currentBudget);
        if (dispSpent) dispSpent.innerText = formatter.format(currentBudget * 0.6); // mock spent

        if (document.getElementById('currency-input')) {
            // Update the live converter input to match the current budget
            // If the selected currency is not INR, we should convert it to INR to act as the base for the live converter?
            // Actually, the live converter assumes the input is INR.
            // Let's convert the currentBudget to INR for the converter.
            let inrValue = currentBudget;
            if (window.exchangeRates && selectedCurrency !== 'INR' && window.exchangeRates[selectedCurrency]) {
                inrValue = currentBudget / window.exchangeRates[selectedCurrency];
            }
            document.getElementById('currency-input').value = Math.round(inrValue);
            updateCurrencyValues();
        }
    }
}
window.updateCurrency = updateCurrency;

// Shared accurate geocoder (Photon first -> Open-Meteo population-ranked fallback; avoids Nominatim 403!)
const TN_FAMOUS_COORDS = {
    'manali': { lat: 32.2432, lon: 77.1892, label: 'Manali, Himachal Pradesh' },
    'shimla': { lat: 31.1048, lon: 77.1734, label: 'Shimla, Himachal Pradesh' },
    'kasol': { lat: 32.0100, lon: 77.3150, label: 'Kasol, Himachal Pradesh' },
    'goa': { lat: 15.2993, lon: 74.1240, label: 'Goa, India' },
    'delhi': { lat: 28.6139, lon: 77.2090, label: 'New Delhi, India' },
    'new delhi': { lat: 28.6139, lon: 77.2090, label: 'New Delhi, India' },
    'jaipur': { lat: 26.9124, lon: 75.7873, label: 'Jaipur, Rajasthan' },
    'udaipur': { lat: 24.5854, lon: 73.7125, label: 'Udaipur, Rajasthan' },
    'mumbai': { lat: 19.0760, lon: 72.8777, label: 'Mumbai, Maharashtra' },
    'bengaluru': { lat: 12.9716, lon: 77.5946, label: 'Bengaluru, Karnataka' },
    'bangalore': { lat: 12.9716, lon: 77.5946, label: 'Bengaluru, Karnataka' },
    'ladakh': { lat: 34.1526, lon: 77.5771, label: 'Leh, Ladakh' },
    'leh': { lat: 34.1526, lon: 77.5771, label: 'Leh, Ladakh' },
    'leh ladakh': { lat: 34.1526, lon: 77.5771, label: 'Leh, Ladakh' },
    'rishikesh': { lat: 30.0869, lon: 78.2676, label: 'Rishikesh, Uttarakhand' },
    'nainital': { lat: 29.3919, lon: 79.4542, label: 'Nainital, Uttarakhand' },
    'mussoorie': { lat: 30.4598, lon: 78.0644, label: 'Mussoorie, Uttarakhand' },
    'kedarnath': { lat: 30.7346, lon: 79.0669, label: 'Kedarnath, Uttarakhand' },
    'spiti': { lat: 32.2461, lon: 78.0349, label: 'Spiti Valley, Himachal' },
    'spiti valley': { lat: 32.2461, lon: 78.0349, label: 'Spiti Valley, Himachal' },
    'gokarna': { lat: 14.5479, lon: 74.3188, label: 'Gokarna, Karnataka' },
    'varanasi': { lat: 25.3176, lon: 82.9739, label: 'Varanasi, Uttar Pradesh' },
    'agra': { lat: 27.1767, lon: 78.0081, label: 'Agra, Uttar Pradesh' },
    'paris': { lat: 48.8566, lon: 2.3522, label: 'Paris, France' },
    'dubai': { lat: 25.2048, lon: 55.2708, label: 'Dubai, UAE' },
    'london': { lat: 51.5072, lon: -0.1276, label: 'London, UK' },
    'tokyo': { lat: 35.6762, lon: 139.6503, label: 'Tokyo, Japan' }
};

window.tnGeocodePlace = async function (query) {
    const q = String(query || '').trim();
    if (!q) return null;
    const key = q.toLowerCase();
    if (TN_FAMOUS_COORDS[key]) return TN_FAMOUS_COORDS[key];

    // 1. Photon OpenStreetMap API (CORS-friendly, zero 403)
    try {
        const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5`);
        if (res.ok) {
            const data = await res.json();
            const features = data && Array.isArray(data.features) ? data.features : [];
            if (features.length > 0) {
                // Prefer India matches when query looks ambiguous with no comma, else top Photon rank
                const pick = features.find(f => f.properties && f.properties.country === 'India' && /city|town|village|state|district|county/i.test(f.properties.type || f.properties.osm_value || ''))
                    || features[0];
                if (pick && pick.geometry && Array.isArray(pick.geometry.coordinates)) {
                    const [lon, lat] = pick.geometry.coordinates;
                    const p = pick.properties || {};
                    const label = [p.name, p.state, p.country].filter(Boolean).slice(0, 2).join(', ') || q;
                    return { lat: Number(lat), lon: Number(lon), label };
                }
            }
        }
    } catch (e) { }

    // 2. Open-Meteo Geocoding API fallback (pick highest population match!)
    try {
        const omRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q.split(',')[0].trim())}&count=5&format=json`);
        if (omRes.ok) {
            const omData = await omRes.json();
            const results = omData && Array.isArray(omData.results) ? omData.results : [];
            if (results.length > 0) {
                results.sort((a, b) => (b.population || 0) - (a.population || 0));
                const best = results[0];
                const label = [best.name, best.admin1, best.country].filter(Boolean).slice(0, 2).join(', ') || q;
                return { lat: Number(best.latitude), lon: Number(best.longitude), label };
            }
        }
    } catch (e) { }

    return null;
};

async function planTrip(skipOriginPrompt = false) {
    const originEl = document.getElementById('origin-input');
    const origin = (originEl ? originEl.value : '').trim()
        || (document.getElementById('calc-origin')?.value || '').trim();
    const dest = document.getElementById('destination-input').value.trim();

    if (!dest) {
        alert("Please enter a destination to start planning!");
        return;
    }

    // If "From" city is empty, politely offer Live GPS / Map Picker / Skip
    if (!origin && !skipOriginPrompt && typeof window.openOriginPromptBeforePlan === 'function') {
        window.openOriginPromptBeforePlan();
        return;
    }
    const dates = document.getElementById('dates-input').value;
    let budgetRaw = document.getElementById('budget-input').value;
    const travelers = parseInt(document.getElementById('people-input').value) || 1;
    const currencySelect = document.getElementById('budget-currency');
    const selectedCurrency = currencySelect ? currencySelect.value : 'INR';

    if (origin && window.tnSetUserStorage) {
        window.tnSetUserStorage('triponext_user_origin', origin);
    }

    // Sensible deterministic baseline if user left budget empty (never random!)
    if (!budgetRaw || parseFloat(budgetRaw) === 0) {
        if (selectedCurrency === 'INR') budgetRaw = 12000;
        else if (selectedCurrency === 'USD' || selectedCurrency === 'EUR' || selectedCurrency === 'GBP') budgetRaw = 450;
        else budgetRaw = 12000;
        if (document.getElementById('budget-input')) {
            document.getElementById('budget-input').value = budgetRaw;
        }
    }

    currentBudget = (parseFloat(budgetRaw) || 0) * travelers;

    if (!dest) {
        alert("Please enter a destination to start planning!");
        return;
    }

    // Ensure any open Booking Hub modal is closed when planning a trip
    if (typeof closeBookingsHub === 'function') closeBookingsHub();
    document.querySelectorAll('.hero-mode-pill').forEach(p => p.classList.remove('active'));
    const plannerTab = document.getElementById('tab-mode-planner');
    if (plannerTab) plannerTab.classList.add('active');

    const btn = document.querySelector('.search-btn');
    const originalBtnHTML = btn.innerHTML;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Planning...';
    btn.style.opacity = '0.8';

    // Show Dashboard
    const dashboard = document.getElementById('dashboard');
    dashboard.style.display = 'block';

    // Update Title with From -> To when origin is provided
    const destTitle = dest.charAt(0).toUpperCase() + dest.slice(1);
    if (origin) {
        const originTitle = origin.charAt(0).toUpperCase() + origin.slice(1);
        document.getElementById('trip-title').innerText = `${originTitle} → ${destTitle}`;
    } else {
        document.getElementById('trip-title').innerText = `Trip to ${destTitle}`;
    }
    updateCurrency();

    // Smooth scroll directly to the Trip Planner Dashboard (not bookings)
    setTimeout(() => {
        dashboard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);

    // Persist trip immediately (never blocked by Overpass/Nominatim map failures!)
    const saveTripNow = async () => {
        const token = localStorage.getItem('token');
        const tripDates = dates && dates.trim() ? dates.trim() : 'Flexible Dates';
        try {
            const res = await fetch('/api/trips', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
                },
                body: JSON.stringify({ origin, destination: dest, dates: tripDates, budget: currentBudget })
            });
            if (!res.ok) throw new Error('API failed: ' + res.status);
            const saved = await res.json();
            if (window.showAppToast) {
                window.showAppToast(`Trip ${origin ? origin + ' → ' : ''}${dest} saved!`, 'success');
            }
            return saved;
        } catch (e) {
            console.warn("Backend unavailable, saving to user-isolated storage fallback", e);
            let localTrips = window.tnGetUserStorage ? window.tnGetUserStorage('localTrips', []) : [];
            localTrips.unshift({
                id: Date.now(),
                origin,
                destination: dest,
                dates: tripDates,
                budget: currentBudget,
                status: 'planned'
            });
            if (window.tnSetUserStorage) window.tnSetUserStorage('localTrips', localTrips);
            if (window.showAppToast) window.showAppToast('Trip saved offline (will sync online).', 'info');
            return null;
        }
    };
    const savePromise = saveTripNow();

    // Auto-build the AI Day-by-Day inline itinerary as well
    if (typeof window.generateAIItinerary === 'function') {
        window.generateAIItinerary().catch(() => { });
    }

    try {
        // 1. Geocode Destination via Photon + Open-Meteo fallback (never blocked by Nominatim 403!)
        const geo = await window.tnGeocodePlace(dest);
        if (!geo || !Number.isFinite(geo.lat) || !Number.isFinite(geo.lon)) {
            await savePromise;
            if (document.getElementById('real-weather-cond')) {
                document.getElementById('real-weather-cond').innerText = `Location not found for "${dest}"`;
            }
            if (document.getElementById('real-weather-temp')) {
                document.getElementById('real-weather-temp').innerText = '--°C';
            }
            return;
        }
        const lat = geo.lat;
        const lon = geo.lon;

        // If origin provided, calculate real approximate distance (km)
        if (origin) {
            try {
                const oGeo = await window.tnGeocodePlace(origin);
                if (oGeo && Number.isFinite(oGeo.lat) && Number.isFinite(oGeo.lon)) {
                    const oLat = oGeo.lat;
                    const oLon = oGeo.lon;
                    const R = 6371;
                    const dLat = (lat - oLat) * Math.PI / 180;
                    const dLon = (lon - oLon) * Math.PI / 180;
                    const a = Math.sin(dLat / 2) ** 2 + Math.cos(oLat * Math.PI / 180) * Math.cos(lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
                    const km = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.18);
                    const distBadge = document.getElementById('distance-badge');
                    const distText = document.getElementById('trip-distance');
                    if (distBadge && distText && km > 0) {
                        distText.textContent = `~${km.toLocaleString()} km (${origin} → ${dest})`;
                        distBadge.style.display = 'inline-flex';
                    }
                }
            } catch (e) { }
        }
        await savePromise;

        // 2. Initialize or Update Map
        if (!map) {
            map = L.map('real-map').setView([lat, lon], 13);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '© OpenStreetMap contributors'
            }).addTo(map);
        } else {
            map.setView([lat, lon], 13);
        }
        L.marker([lat, lon]).addTo(map)
            .bindPopup(`<b>${geo.label || dest}</b><br>Destination Center.`).openPopup();

        // Calculate Distance and Route (from explicit origin or user location)
        let routeDrawn = false;
        if (origin) {
            try {
                const oGeo = await window.tnGeocodePlace(origin);
                if (oGeo && Number.isFinite(oGeo.lat) && Number.isFinite(oGeo.lon)) {
                    const oLat = oGeo.lat;
                    const oLon = oGeo.lon;
                    const R = 6371;
                    const dLat = (lat - oLat) * (Math.PI / 180);
                    const dLon = (lon - oLon) * (Math.PI / 180);
                    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(oLat * (Math.PI / 180)) * Math.cos(lat * (Math.PI / 180)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
                    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
                    const distance = Math.round(R * c);

                    document.getElementById('distance-badge').style.display = 'inline-block';
                    document.getElementById('trip-distance').innerText = `${distance} km from ${origin}`;

                    const latlngs = [[oLat, oLon], [lat, lon]];
                    L.polyline(latlngs, { color: 'var(--accent)', weight: 3, dashArray: '5, 10' }).addTo(map);
                    L.circleMarker([oLat, oLon], { color: 'var(--accent)', radius: 6 }).addTo(map).bindPopup(`<b>Start:</b> ${origin}`);
                    map.fitBounds(L.polyline(latlngs).getBounds(), { padding: [50, 50] });
                    routeDrawn = true;
                }
            } catch (err) {
                console.log("Origin geocode failed, falling back to geolocation", err);
            }
        }

        if (!routeDrawn && navigator.geolocation) {
            navigator.geolocation.getCurrentPosition((position) => {
                const userLat = position.coords.latitude;
                const userLon = position.coords.longitude;

                // Haversine formula
                const R = 6371; // Radius of the earth in km
                const dLat = (lat - userLat) * (Math.PI / 180);
                const dLon = (lon - userLon) * (Math.PI / 180);
                const a =
                    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                    Math.cos(userLat * (Math.PI / 180)) * Math.cos(lat * (Math.PI / 180)) *
                    Math.sin(dLon / 2) * Math.sin(dLon / 2);
                const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
                const distance = Math.round(R * c);

                document.getElementById('distance-badge').style.display = 'inline-block';
                document.getElementById('trip-distance').innerText = `${distance} km away`;

                // Draw line from user to dest
                const latlngs = [
                    [userLat, userLon],
                    [lat, lon]
                ];
                L.polyline(latlngs, { color: 'var(--accent)', weight: 3, dashArray: '5, 10' }).addTo(map);
                L.circleMarker([userLat, userLon], { color: 'var(--accent)', radius: 6 }).addTo(map).bindPopup('Your Location');
                map.fitBounds(L.polyline(latlngs).getBounds(), { padding: [50, 50] });
            }, (err) => {
                console.log("Geolocation error:", err);
            });
        }

        // Fix Leaflet map sizing issue
        setTimeout(() => map.invalidateSize(), 300);

        // 2a. Fetch Real Accurate Weather & Local Timezone
        try {
            const weatherRes = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m&timezone=auto`);
            const weatherData = await weatherRes.json();
            const curr = weatherData.current || weatherData.current_weather;

            if (curr) {
                const tempVal = Math.round(curr.temperature_2m !== undefined ? curr.temperature_2m : curr.temperature);
                const feelsVal = Math.round(curr.apparent_temperature !== undefined ? curr.apparent_temperature : tempVal);
                const humVal = curr.relative_humidity_2m !== undefined ? curr.relative_humidity_2m : 60;
                const windVal = Math.round(curr.wind_speed_10m !== undefined ? curr.wind_speed_10m : (curr.windspeed || 8));
                const wc = curr.weather_code !== undefined ? curr.weather_code : (curr.weathercode || 0);
                const isDay = curr.is_day !== undefined ? curr.is_day : 1;

                if (document.getElementById('real-weather-temp')) {
                    document.getElementById('real-weather-temp').innerText = `${tempVal}°C`;
                }
                if (document.getElementById('real-weather-feels')) {
                    document.getElementById('real-weather-feels').innerText = `Feels like ${feelsVal}°C`;
                }
                if (document.getElementById('real-weather-humidity')) {
                    document.getElementById('real-weather-humidity').innerText = `${humVal}%`;
                }
                if (document.getElementById('real-weather-wind')) {
                    document.getElementById('real-weather-wind').innerText = `${windVal} km/h`;
                }

                // Accurate Day/Night condition & Icon
                let cond = isDay === 0 ? "Clear Night" : "Sunny & Clear";
                let icon = isDay === 0 ? "🌙" : "☀️";
                if (wc === 1) { cond = isDay === 0 ? "Mainly Clear Night" : "Mainly Clear"; icon = isDay === 0 ? "🌙" : "🌤️"; }
                else if (wc === 2) { cond = isDay === 0 ? "Partly Cloudy Night" : "Partly Cloudy"; icon = isDay === 0 ? "☁️" : "⛅"; }
                else if (wc === 3) { cond = "Overcast"; icon = "☁️"; }
                else if (wc >= 45 && wc <= 48) { cond = "Fog & Mist"; icon = "🌫️"; }
                else if (wc >= 51 && wc <= 55) { cond = "Light Drizzle"; icon = "🌦️"; }
                else if (wc >= 56 && wc <= 67) { cond = "Rainy"; icon = "🌧️"; }
                else if (wc >= 71 && wc <= 77) { cond = "Snow Flurries"; icon = "❄️"; }
                else if (wc >= 80 && wc <= 82) { cond = "Rain Showers"; icon = "🌧️"; }
                else if (wc >= 95) { cond = "Thunderstorm Alert"; icon = "⛈️"; }

                if (document.getElementById('real-weather-cond')) {
                    document.getElementById('real-weather-cond').innerText = `${cond}${geo && geo.label ? ' · ' + geo.label : ''}`;
                }
                if (document.getElementById('weather-anim-icon')) {
                    document.getElementById('weather-anim-icon').innerText = icon;
                    document.getElementById('weather-anim-icon').style.animation = "float 3s ease-in-out infinite";
                }

                // Start exact live ticking destination clock in accurate local timezone
                const targetTz = weatherData.timezone || 'UTC';
                const targetAbbr = weatherData.timezone_abbreviation || '';
                window._destTimezone = targetTz;
                window._destTzAbbr = targetAbbr;

                if (window._destClockInterval) clearInterval(window._destClockInterval);
                const updateClock = () => {
                    const timeEl = document.getElementById('dest-local-time');
                    const abbrEl = document.getElementById('dest-tz-abbr');
                    if (!timeEl || !window._destTimezone) return;
                    try {
                        const now = new Date();
                        const timeStr = new Intl.DateTimeFormat('en-US', {
                            timeZone: window._destTimezone,
                            hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
                        }).format(now);
                        timeEl.innerText = timeStr;
                        if (abbrEl) {
                            abbrEl.innerText = window._destTzAbbr ? `(${window._destTzAbbr})` : `(${window._destTimezone.split('/').pop().replace(/_/g, ' ')})`;
                        }
                    } catch (e) {
                        timeEl.innerText = new Date().toLocaleTimeString();
                    }
                };
                updateClock();
                window._destClockInterval = setInterval(updateClock, 1000);
            }
        } catch (wErr) {
            console.warn("Real weather fetch failed:", wErr);
        }

        // 2b. Destination Photo - Wikipedia real photo + full card clickable + forcefully clean up old DOM
        try {
            const imgEl = document.getElementById('real-dest-img');
            if (imgEl) {
                // Force remove LIVE badge if it is still cached in the user's DOM
                const destCard = document.getElementById('dest-photo-card');
                if (destCard) {
                    const spans = destCard.querySelectorAll('span');
                    spans.forEach(span => {
                        if (span.parentElement && span.parentElement.textContent.includes('LIVE')) {
                            span.parentElement.remove();
                        }
                    });
                }

                // Fetch high-quality image from Wikipedia instead of deprecated Unsplash
                const wikiThumbRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(dest)}`);
                if (wikiThumbRes.ok) {
                    const wikiData = await wikiThumbRes.json();
                    if (wikiData.originalimage && wikiData.originalimage.source) {
                        imgEl.src = wikiData.originalimage.source;
                    } else if (wikiData.thumbnail && wikiData.thumbnail.source) {
                        imgEl.src = wikiData.thumbnail.source;
                    } else {
                        imgEl.src = 'https://picsum.photos/seed/' + encodeURIComponent(dest) + '/800/400';
                    }
                } else {
                    imgEl.src = 'https://picsum.photos/seed/' + encodeURIComponent(dest) + '/800/400';
                }

                // Update label and data attribute for the quick buttons
                const lblEl = document.getElementById('dest-photo-label');
                if (lblEl) {
                    lblEl.textContent = '📍 ' + dest;
                    lblEl.setAttribute('data-dest', dest);
                }
            }
        } catch (e) {
            const imgEl = document.getElementById('real-dest-img');
            if (imgEl) imgEl.src = 'https://picsum.photos/seed/' + encodeURIComponent(dest) + '/800/400';
        }

        // 3. Fetch Real Restaurants using Overpass API (OSM)
        let placeElements = [];
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 3000);
            const placesRes = await fetch(`https://nominatim.openstreetmap.org/search?q=restaurants+in+${encodeURIComponent(dest)}&format=json&limit=4`, {
                signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (placesRes.ok) {
                const nominatimPlaces = await placesRes.json();
                if (Array.isArray(nominatimPlaces) && nominatimPlaces.length > 0) {
                    placeElements = nominatimPlaces.map(p => ({
                        tags: {
                            name: p.display_name.split(',')[0],
                            cuisine: "Local Dining & Cuisine"
                        }
                    }));
                }
            }
        } catch (e) { }

        const placesContainer = document.getElementById('real-places-container');
        placesContainer.innerHTML = ''; // clear spinner

        if (!placeElements || placeElements.length === 0) {
            // Fallback authentic data if external search is empty
            placeElements = [
                { tags: { name: `${dest} Heritage Dining`, cuisine: "Authentic Regional" } },
                { tags: { name: "The Old Town Bistro & Cafe", cuisine: "Coffee & Artisan Bites" } },
                { tags: { name: "Sunset Terrace & Grill", cuisine: "Cocktails & Grill" } }
            ];
        }

        let html = "";
        for (let el of placeElements) {
            const name = el.tags.name || "Local Restaurant";
            const cuisine = el.tags.cuisine || "Local Cuisine";

            let img = "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?ixlib=rb-4.0.3&auto=format&fit=crop&w=300&q=80"; // Premium default if no real image
            try {
                // Use robust wiki search
                const wikiRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(name + ' ' + dest)}&gsrlimit=1&prop=pageimages&format=json&pithumbsize=400&origin=*`);
                const wikiData = await wikiRes.json();
                if (wikiData.query && wikiData.query.pages) {
                    const pages = wikiData.query.pages;
                    const firstPageId = Object.keys(pages)[0];
                    if (pages[firstPageId].thumbnail) {
                        img = pages[firstPageId].thumbnail.source;
                    }
                }
            } catch (e) { }

            const googleSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(name + ' ' + dest)}`;

            html += `
                <div class="rec-item" onclick="window.open('${googleSearchUrl}', '_blank')" title="Search on Google">
                    <img src="${img}" alt="${name}">
                    <div class="rec-info">
                        <h4>${name}</h4>
                        <span><i class="fa-solid fa-utensils"></i> ${cuisine}</span>
                    </div>
                </div>
            `;
        }
        placesContainer.innerHTML = html;
        // Trip is already saved immediately inside saveTripNow() above!

    } catch (e) {
        console.error("Error fetching live data", e);
    }

    // Reset button
    btn.innerHTML = '<i class="fa-solid fa-check"></i> Planned!';
    btn.style.background = 'var(--success)';
    btn.style.opacity = '1';

    setTimeout(() => {
        btn.innerHTML = originalBtnHTML;
        btn.style.background = 'linear-gradient(135deg, var(--primary), var(--accent))';
    }, 2000);
}

// --- Budget Calculator Modal Logic ---

function openBudgetCalculator() {
    const mainDest = document.getElementById('destination-input')?.value;
    if (mainDest && document.getElementById('calc-dest')) document.getElementById('calc-dest').value = mainDest;
    const modal = document.getElementById('budget-modal');
    if (modal) modal.style.display = 'flex';
    document.body.classList.add('has-active-modal');
    const bottomNav = document.getElementById('mobile-bottom-nav');
    if (bottomNav) {
        bottomNav.style.setProperty('display', 'none', 'important');
    }
    const toolbox = document.getElementById('floating-toolbox-btn');
    if (toolbox) {
        toolbox.style.setProperty('display', 'none', 'important');
    }
}

function closeBudgetCalculator() {
    const modal = document.getElementById('budget-modal');
    if (modal) modal.style.display = 'none';
    document.body.classList.remove('has-active-modal');
    const isHome = window.location.pathname.endsWith('index.html') || window.location.pathname === '/' || window.location.pathname.endsWith('/') || window.location.pathname.endsWith('/index');
    const bottomNav = document.getElementById('mobile-bottom-nav');
    if (bottomNav && isHome) {
        bottomNav.style.removeProperty('display');
        bottomNav.style.display = 'flex';
    }
    const toolbox = document.getElementById('floating-toolbox-btn');
    if (toolbox && isHome) {
        toolbox.style.removeProperty('display');
    }
}

window.setHeroMode = function (mode) {
    document.querySelectorAll('.hero-mode-pill').forEach(p => p.classList.remove('active'));
    const pill = document.getElementById(`tab-mode-${mode}`);
    if (pill) pill.classList.add('active');

    if (mode === 'hotels' || mode === 'flights' || mode === 'cabs') {
        openBookingsHub(mode);
    } else if (mode === 'planner') {
        const destInp = document.getElementById('destination-input');
        if (destInp) destInp.focus();
    }
};

window.quickFillDest = function (destName) {
    const input = document.getElementById('destination-input');
    if (input) {
        input.value = destName;
        input.focus();
        if (typeof showAppToast === 'function') {
            showAppToast(`📍 Selected ${destName}! Tap 'Plan It' to start`, 'info');
        }
    }
};

// ========================================================
// ========================================================
// GLOBAL AI TRAVEL ASSISTANT (Powered via Travel Toolbox)
// ========================================================
window.openToolboxWithTab = function (tabName = 'ai') {
    if (typeof injectFloatingToolbox === 'function') injectFloatingToolbox();
    const modal = document.getElementById('toolbox-modal');
    if (!modal) return;

    modal.classList.add('show');
    const targetBtn = document.getElementById(`tb-tab-${tabName}`) || document.querySelector(`.toolbox-tab-btn[onclick*="${tabName}"]`);
    if (typeof switchToolboxTab === 'function') switchToolboxTab(tabName, targetBtn);

    if (tabName === 'ai') {
        setTimeout(() => {
            const input = document.getElementById('tb-ai-input');
            if (input) input.focus();
        }, 150);
    }
};

window.toggleGlobalAiChatbot = function () {
    window.openToolboxWithTab('ai');
};

window.toggleChatbot = window.toggleGlobalAiChatbot;

window.sendQuickAiPrompt = function (promptText) {
    const input = document.getElementById('tb-ai-input');
    if (input) {
        input.value = promptText;
        const form = document.getElementById('tb-ai-form');
        if (form) form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }
};


// Haversine formula to calculate distance between two lat/lon points in km
function getDistanceFromLatLonInKm(lat1, lon1, lat2, lon2) {
    const R = 6371; // Radius of the earth in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

async function fetchUserLocation() {
    if (navigator.geolocation) {
        const btn = document.querySelector('button[onclick="fetchUserLocation()"]');
        const origText = btn.innerHTML;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Locating...';

        navigator.geolocation.getCurrentPosition(async (position) => {
            const lat = position.coords.latitude;
            const lon = position.coords.longitude;
            try {
                const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}`);
                const data = await res.json();
                const p = data && data.features && data.features[0] && data.features[0].properties;
                if (p) {
                    const city = p.city || p.name || p.state || p.county || "My Location";
                    document.getElementById('calc-origin').value = city;
                }
            } catch (e) {
                document.getElementById('calc-origin').value = `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
            }
            btn.innerHTML = origText;
        }, (error) => {
            alert("Could not get your location. Please type it manually.");
            btn.innerHTML = origText;
        });
    } else {
        alert("Geolocation is not supported by your browser.");
    }
}

function getDestCostTier(destStr, distKm) {
    const d = String(destStr || '').toLowerCase();
    if (/switzerland|zurich|interlaken|zermatt|london|uk|paris|france|tokyo|kyoto|osaka|japan|new york|san francisco|usa|sydney|melbourne|australia|singapore|amalfi|rome|venice|barcelona|dubai|abu dhabi|uae|maldives/.test(d) || distKm > 2800) {
        return { label: 'International', hotelMult: 2.35, foodMult: 2.2, actPerDay: 2200, localPerDay: 1100 };
    }
    if (/bali|indonesia|thailand|bangkok|phuket|krabi|vietnam|hanoi|da nang|nepal|bhutan|sri lanka|kuala lumpur|malaysia/.test(d)) {
        return { label: 'Int’l Budget', hotelMult: 1.25, foodMult: 1.15, actPerDay: 1100, localPerDay: 550 };
    }
    if (/mumbai|delhi|bengaluru|bangalore|goa|udaipur|hyderabad|chennai|leh|ladakh|shimla|manali|mussoorie|nainital|darjeeling|munnar|coorg|andaman/.test(d)) {
        return { label: 'India Metro / Tourist Hub', hotelMult: 1.08, foodMult: 1.05, actPerDay: 650, localPerDay: 450 };
    }
    return { label: 'India Standard', hotelMult: 0.9, foodMult: 0.9, actPerDay: 450, localPerDay: 300 };
}

window.applyCalculatedBudget = function (perPerson, dest, origin, travelers, days) {
    const bEl = document.getElementById('budget-input');
    const dEl = document.getElementById('destination-input');
    const oEl = document.getElementById('origin-input');
    const pEl = document.getElementById('people-input');
    if (bEl) bEl.value = perPerson;
    if (dEl && dest) dEl.value = dest;
    if (oEl && origin) {
        oEl.value = origin;
        if (window.tnSetUserStorage) window.tnSetUserStorage('triponext_user_origin', origin);
    }
    if (pEl && travelers) pEl.value = travelers;
    window._selectedNumDays = days;
    if (window.showAppToast) showAppToast(`Budget set: ₹${Number(perPerson).toLocaleString('en-IN')} / person`, 'success');
    closeBudgetCalculator();
};

async function calculateAndSetBudget() {
    const origin = (document.getElementById('calc-origin')?.value || '').trim();
    const dest = (document.getElementById('calc-dest')?.value || '').trim();
    const days = Math.max(1, Math.min(30, parseInt(document.getElementById('calc-days')?.value || '3', 10)));
    const travelers = Math.max(1, Math.min(20, parseInt(document.getElementById('calc-travelers')?.value || '2', 10)));
    const transportMode = document.getElementById('calc-transport')?.value || 'train';
    const tripType = document.getElementById('calc-trip-type')?.value || 'roundtrip';
    const hotelKey = document.getElementById('calc-hotel')?.value || 'budget';
    const foodKey = document.getElementById('calc-food')?.value || 'casual';

    if (!origin || !dest) {
        if (window.showAppToast) showAppToast('Please enter both Origin and Destination.', 'error');
        return;
    }

    const btn = document.getElementById('calc-budget-btn');
    const originalBtn = btn ? btn.innerHTML : '';
    if (btn) {
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Estimating...';
        btn.disabled = true;
    }

    try {
        const [g1, g2] = await Promise.all([
            window.tnGeocodePlace(origin),
            window.tnGeocodePlace(dest)
        ]);

        let distanceKm = 550;
        let hasExactDist = false;
        if (g1 && g2 && Number.isFinite(g1.lat) && Number.isFinite(g2.lat)) {
            distanceKm = Math.max(15, getDistanceFromLatLonInKm(g1.lat, g1.lon, g2.lat, g2.lon));
            hasExactDist = true;
        }
        const distEl = document.getElementById('dist-display');
        if (distEl) {
            distEl.innerText = hasExactDist
                ? `Route distance: ~${Math.round(distanceKm).toLocaleString('en-IN')} km (${tripType === 'roundtrip' ? 'round-trip' : 'one-way'})`
                : 'Approx. route distance used (location not found)';
        }

        const tier = getDestCostTier(dest, distanceKm);
        const mult = tripType === 'roundtrip' ? 2 : 1;
        const rooms = hotelKey === 'hostel' ? travelers : Math.ceil(travelers / 2);
        const nights = Math.max(1, days - 1);

        // Realistic per-person one-way transport slabs in INR
        let oneWayTransport = 0;
        if (transportMode === 'flight') {
            if (distanceKm <= 400) oneWayTransport = 2800;
            else if (distanceKm <= 1000) oneWayTransport = 4200;
            else if (distanceKm <= 2200) oneWayTransport = 6200;
            else oneWayTransport = 14000 + Math.round((distanceKm - 2200) * 3.2);
        } else if (transportMode === 'train') {
            if (distanceKm <= 300) oneWayTransport = 450;
            else if (distanceKm <= 900) oneWayTransport = 1050;
            else if (distanceKm <= 1800) oneWayTransport = 1850;
            else oneWayTransport = 2700;
        } else if (transportMode === 'bus') {
            oneWayTransport = Math.max(350, Math.round(distanceKm * 1.9));
        } else {
            // Private car/cab split across travelers (fuel + toll ~ ₹11/km)
            const totalCar = Math.max(1200, Math.round(distanceKm * 11));
            oneWayTransport = Math.round(totalCar / Math.min(travelers, 4));
        }
        const transportGroupTotal = Math.round(oneWayTransport * mult * travelers);

        // Realistic base INR nightly & daily rates
        const hotelBaseMap = { hostel: 850, budget: 2600, mid: 5200, luxury: 11500 };
        const foodBaseMap = { street: 450, casual: 1100, fine: 2600 };

        const stayGroupTotal = Math.round((hotelBaseMap[hotelKey] || 2600) * tier.hotelMult * rooms * nights);
        const foodGroupTotal = Math.round((foodBaseMap[foodKey] || 1100) * tier.foodMult * travelers * days);
        const localGroupTotal = Math.round((tier.actPerDay + tier.localPerDay) * travelers * days);
        const subTotal = transportGroupTotal + stayGroupTotal + foodGroupTotal + localGroupTotal;
        const bufferGroupTotal = Math.round(subTotal * 0.10);
        const grandTotal = subTotal + bufferGroupTotal;
        const perPersonTotal = Math.round(grandTotal / travelers);

        const box = document.getElementById('budget-breakdown-preview');
        const escB = window.tnEscapeHtml || String;
        if (box) {
            box.style.display = 'block';
            box.innerHTML = `
                <div class="tn-bb-head">
                    <span>Realistic Cost Estimate</span>
                    <span class="tn-bb-tier">${escB(tier.label)}</span>
                </div>
                <div class="tn-bb-rows">
                    <div><span>Transport (${escB(transportMode)}, ${tripType === 'roundtrip' ? '2-way' : '1-way'})</span><strong>₹${transportGroupTotal.toLocaleString('en-IN')}</strong></div>
                    <div><span>Stay (${rooms} ${hotelKey === 'hostel' ? 'bed' : 'room'}${rooms > 1 ? 's' : ''} × ${nights}N)</span><strong>₹${stayGroupTotal.toLocaleString('en-IN')}</strong></div>
                    <div><span>Food &amp; Dining (${travelers} pax × ${days}D)</span><strong>₹${foodGroupTotal.toLocaleString('en-IN')}</strong></div>
                    <div><span>Local Transit &amp; Sightseeing</span><strong>₹${localGroupTotal.toLocaleString('en-IN')}</strong></div>
                    <div><span>Buffer / Misc (10%)</span><strong>₹${bufferGroupTotal.toLocaleString('en-IN')}</strong></div>
                </div>
                <div class="tn-bb-total">
                    <div>
                        <small>Total (${travelers} pax · ${days}D)</small>
                        <strong>₹${grandTotal.toLocaleString('en-IN')}</strong>
                    </div>
                    <div style="text-align:right;">
                        <small>Per Person</small>
                        <strong class="tn-bb-pp">₹${perPersonTotal.toLocaleString('en-IN')}</strong>
                    </div>
                </div>
                <button type="button" class="btn-small btn-primary" style="width:100%; margin-top:10px; border-radius:10px; padding:0.62rem;" onclick='applyCalculatedBudget(${perPersonTotal}, ${JSON.stringify(dest)}, ${JSON.stringify(origin)}, ${travelers}, ${days})'>
                    <i class="fa-solid fa-check"></i> Use ₹${perPersonTotal.toLocaleString('en-IN')} / person
                </button>
            `;
            box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    } catch (e) {
        if (window.showAppToast) showAppToast('Could not calculate cost right now.', 'error');
    } finally {
        if (btn) {
            btn.innerHTML = originalBtn;
            btn.disabled = false;
        }
    }
}

// Global UI Additions (Settings Hub, Mobile Bottom Nav, Bookings Hub)
document.addEventListener('DOMContentLoaded', () => {
    // 1. Settings Button in Navbar
    const navLinks = document.querySelector('.nav-links');
    if (navLinks) {
        const settingsBtn = document.createElement('button');
        settingsBtn.className = 'btn-small';
        settingsBtn.style.background = 'transparent';
        settingsBtn.style.border = '1px solid var(--primary)';
        settingsBtn.style.color = 'var(--text-main)';
        settingsBtn.style.marginRight = '10px';
        settingsBtn.innerHTML = '<i class="fa-solid fa-gear"></i>';
        settingsBtn.title = 'Profile & Settings';
        settingsBtn.onclick = () => {
            if (typeof openGlobalSettings === 'function') openGlobalSettings();
            else if (window.openGlobalSettings) window.openGlobalSettings();
        };
        navLinks.insertBefore(settingsBtn, navLinks.lastElementChild);

        // Restore theme
        if (localStorage.getItem('theme') === 'light') {
            document.body.classList.add('light-theme');
        }
    }

    // 2. Render Mobile Bottom Navigation Bar & Phone Frame Mode
    if (typeof renderMobileBottomNav === 'function') renderMobileBottomNav();
    else if (window.renderMobileBottomNav) window.renderMobileBottomNav();

    if (typeof initPhoneMode === 'function') initPhoneMode();
    else if (window.initPhoneMode) window.initPhoneMode();

    // 3. Inject Quick Booking Pills on Dashboard
    if (typeof injectQuickBookingPills === 'function') injectQuickBookingPills();
    else if (window.injectQuickBookingPills) window.injectQuickBookingPills();

    // Note: Welcome toast, navbar-crammed surprise button, and custom cursor dot removed per user preferences

    // ==========================================
    // ESSENTIAL PACKING LIST (Persisted in localStorage)
    // ==========================================
    const DEFAULT_PACKING_ITEMS = [
        { id: 'pack-1', text: 'Passport & Government Photo ID', checked: false },
        { id: 'pack-2', text: 'Phone Charger & High-Capacity Power Bank', checked: false },
        { id: 'pack-3', text: 'Emergency First-Aid Kit & Prescriptions', checked: false },
        { id: 'pack-4', text: 'Comfortable Walking Shoes & Extra Socks', checked: false },
        { id: 'pack-5', text: 'Weather-Appropriate Outfits & Rain Layer', checked: false },
        { id: 'pack-6', text: 'Travel Insurance Copy & Hotel Bookings', checked: false }
    ];

    function getPackingItems() {
        try {
            if (window.tnGetUserStorage) {
                const items = window.tnGetUserStorage('triponext_packing', null);
                if (Array.isArray(items)) return items;
            }
        } catch (e) { }
        return DEFAULT_PACKING_ITEMS;
    }

    function savePackingItems(items) {
        try {
            if (window.tnSetUserStorage) window.tnSetUserStorage('triponext_packing', items);
        } catch (e) { }
    }

    window.renderPackingList = function () {
        const list = document.getElementById('packing-list');
        if (!list) return;
        const items = getPackingItems();
        list.innerHTML = '';
        if (items.length === 0) {
            list.innerHTML = `<li style="color:#56557b; font-size:0.85rem; text-align:center; padding:1rem 0;">No items in packing list. Add one below!</li>`;
            return;
        }
        items.forEach(item => {
            const li = document.createElement('li');
            li.className = 'packing-item';
            li.style.cssText = 'margin-bottom: 0.5rem; display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; background: rgba(48, 46, 92, 0.03); padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(48, 46, 92, 0.06); transition: all 0.2s;';
            li.innerHTML = `
                <div style="display:flex; align-items:center; gap:0.6rem; flex:1; overflow:hidden;">
                    <input type="checkbox" id="${item.id}" ${item.checked ? 'checked' : ''} onchange="togglePackingCheck('${item.id}')" style="accent-color: var(--primary); transform: scale(1.15); cursor:pointer;">
                    <label for="${item.id}" style="cursor: pointer; font-size: 0.85rem; color: ${item.checked ? '#df8a6c' : '#242346'}; text-decoration: ${item.checked ? 'line-through' : 'none'}; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${item.text}</label>
                </div>
                <button onclick="deletePackingItem('${item.id}')" title="Delete item" style="background:none; border:none; color:#56557b; cursor:pointer; padding:2px 6px; font-size:0.8rem; border-radius:4px;" onmouseenter="this.style.color='#df8a6c'" onmouseleave="this.style.color='#56557b'">
                    <i class="fa-solid fa-trash-can"></i>
                </button>
            `;
            list.appendChild(li);
        });
    };

    window.addPackingItem = function () {
        const input = document.getElementById('new-pack-item');
        if (!input) return;
        const val = input.value.trim();
        if (!val) return;
        const items = getPackingItems();
        items.push({
            id: 'pack-' + Date.now(),
            text: val,
            checked: false
        });
        savePackingItems(items);
        input.value = '';
        window.renderPackingList();
    };

    window.togglePackingCheck = function (id) {
        const items = getPackingItems();
        const target = items.find(i => String(i.id) === String(id));
        if (target) {
            target.checked = !target.checked;
            savePackingItems(items);
            window.renderPackingList();
        }
    };

    window.deletePackingItem = function (id) {
        let items = getPackingItems();
        items = items.filter(i => String(i.id) !== String(id));
        savePackingItems(items);
        window.renderPackingList();
    };

    window.toggleAllPackingItems = function () {
        const items = getPackingItems();
        const allChecked = items.every(i => i.checked);
        items.forEach(i => i.checked = !allChecked);
        savePackingItems(items);
        window.renderPackingList();
    };

    window.resetPackingList = function () {
        if (confirm("Reset packing checklist to standard essentials?")) {
            savePackingItems(DEFAULT_PACKING_ITEMS);
            window.renderPackingList();
        }
    };

    // Auto-render if list element exists
    if (document.getElementById('packing-list')) {
        window.renderPackingList();
    }

    // Live Currency Converter Logic
    window.exchangeRates = null;
    async function initCurrencyConverter() {
        try {
            const res = await fetch('https://api.exchangerate-api.com/v4/latest/INR');
            const data = await res.json();
            window.exchangeRates = data.rates;
            window.updateCurrency();
        } catch (e) {
            console.error("Failed to fetch exchange rates", e);
        }
    }

    window.updateCurrencyValues = function () {
        if (!window.exchangeRates) return;
        const inputEl = document.getElementById('currency-input');
        if (!inputEl) return;
        const val = parseFloat(inputEl.value) || 0;

        const usd = (val * window.exchangeRates.USD).toFixed(2);
        const eur = (val * window.exchangeRates.EUR).toFixed(2);
        const gbp = (val * window.exchangeRates.GBP).toFixed(2);
        const aed = (val * window.exchangeRates.AED).toFixed(2);

        if (document.getElementById('conv-usd')) document.getElementById('conv-usd').innerText = usd;
        if (document.getElementById('conv-eur')) document.getElementById('conv-eur').innerText = eur;
        if (document.getElementById('conv-gbp')) document.getElementById('conv-gbp').innerText = gbp;
        if (document.getElementById('conv-aed')) document.getElementById('conv-aed').innerText = aed;
    };

    // Initialize on load
    initCurrencyConverter();

    // AI Itinerary Generator Logic
    window.generateAIItinerary = async function () {
        const destInput = document.getElementById('destination-input');
        const destination = (destInput && destInput.value.trim() !== "") ? destInput.value : "Your Destination";

        let budgetRaw = document.getElementById('budget-input') ? document.getElementById('budget-input').value : 0;
        const travelers = document.getElementById('people-input') ? (parseInt(document.getElementById('people-input').value) || 1) : 1;
        const currencySelect = document.getElementById('budget-currency');
        const selectedCurrency = currencySelect ? currencySelect.value : 'INR';

        if (!budgetRaw || parseFloat(budgetRaw) === 0) {
            let baseRandom = Math.floor(Math.random() * 20) + 10;
            if (selectedCurrency === 'INR') budgetRaw = baseRandom * 1000;
            else if (['USD', 'EUR', 'GBP'].includes(selectedCurrency)) budgetRaw = baseRandom * 100;
            else budgetRaw = baseRandom * 1000;
        }
        currentBudget = (parseFloat(budgetRaw) || 0) * travelers;

        const btn = document.getElementById('generate-ai-btn');
        const loading = document.getElementById('ai-loading');
        const result = document.getElementById('ai-result');
        const progress = document.getElementById('ai-progress-bar');
        const status = document.getElementById('ai-status-text');

        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Planning...';
        result.style.display = 'none';
        loading.style.display = 'block';

        let weatherData = null;
        let wikiSummary = "Enjoy exploring this wonderful place and all its culture!";

        let defaultImages = [
            'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1499856871958-5b9627545d1a?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1504150558240-1bdf2a0ce11b?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80'
        ];

        const themeImages = [
            'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1499856871958-5b9627545d1a?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1504150558240-1bdf2a0ce11b?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1501785888041-af3ef285b470?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1550966871-3ed3cdb5ed0c?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1514933651103-005eec06c04b?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80',
            'https://images.unsplash.com/photo-1537047902294-62a40c20a6ae?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80'
        ];

        let famousAttractions = [
            { name: `${destination} Downtown Walk`, img: themeImages[0] },
            { name: `${destination} Historical Museum`, img: themeImages[1] },
            { name: `${destination} City Square`, img: themeImages[2] },
            { name: `${destination} Viewpoint`, img: themeImages[3] },
            { name: `${destination} Cultural Center`, img: themeImages[4] },
            { name: `${destination} Art Gallery`, img: themeImages[5] },
            { name: `${destination} Central Park`, img: themeImages[6] },
            { name: `${destination} Heritage Site`, img: themeImages[7] },
            { name: `${destination} Waterfront`, img: themeImages[8] },
            { name: `${destination} Botanical Garden`, img: themeImages[9] }
        ];
        let famousRestaurants = [
            { name: `Authentic ${destination} Dining`, img: themeImages[5] },
            { name: `Famous Local Cafe`, img: themeImages[6] },
            { name: `${destination} Street Food Hub`, img: themeImages[7] },
            { name: `Classic Bistro`, img: themeImages[8] },
            { name: `Sunset View Restaurant`, img: themeImages[9] },
            { name: `Gourmet Kitchen`, img: themeImages[0] },
            { name: `${destination} Seafood Bar`, img: themeImages[1] },
            { name: `Hidden Gem Eatery`, img: themeImages[2] },
            { name: `Rooftop Lounge`, img: themeImages[3] },
            { name: `Traditional Feast`, img: themeImages[4] }
        ];

        progress.style.width = '30%';
        status.innerText = "Analyzing destination geography...";

        async function fetchWithTimeout(url, opts = {}, ms = 3500) {
            const ctl = new AbortController();
            const tid = setTimeout(() => ctl.abort(), ms);
            try {
                return await fetch(url, { ...opts, signal: ctl.signal });
            } finally {
                clearTimeout(tid);
            }
        }

        try {
            if (destination !== "Your Destination") {
                const geo = await window.tnGeocodePlace(destination);

                if (geo && Number.isFinite(geo.lat) && Number.isFinite(geo.lon)) {
                    const lat = geo.lat;
                    const lon = geo.lon;

                    const [wxRes, wikiRes] = await Promise.all([
                        fetchWithTimeout(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m&timezone=auto`, {}, 3500).catch(() => null),
                        fetchWithTimeout(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&exintro&explaintext&exchars=200&titles=${encodeURIComponent(destination)}&format=json&origin=*`, {}, 3500).catch(() => null)
                    ]);

                    if (wxRes && wxRes.ok) {
                        const wxData = await wxRes.json();
                        const wxCurr = wxData.current || wxData.current_weather;
                        if (wxCurr) {
                            weatherData = {
                                temperature: Math.round(wxCurr.temperature_2m !== undefined ? wxCurr.temperature_2m : wxCurr.temperature),
                                feelsLike: Math.round(wxCurr.apparent_temperature !== undefined ? wxCurr.apparent_temperature : (wxCurr.temperature_2m || 20)),
                                humidity: wxCurr.relative_humidity_2m !== undefined ? wxCurr.relative_humidity_2m : 60,
                                windspeed: Math.round(wxCurr.wind_speed_10m !== undefined ? wxCurr.wind_speed_10m : (wxCurr.windspeed || 8)),
                                timezone: wxData.timezone || 'UTC',
                                tzAbbr: wxData.timezone_abbreviation || '',
                                isDay: wxCurr.is_day !== undefined ? wxCurr.is_day : 1,
                                weatherCode: wxCurr.weather_code !== undefined ? wxCurr.weather_code : (wxCurr.weathercode || 0)
                            };
                        }
                    }

                    progress.style.width = '50%';
                    status.innerText = "Finding famous locations and restaurants...";

                    if (wikiRes && wikiRes.ok) {
                        const wikiData = await wikiRes.json();
                        const pages = wikiData?.query?.pages;
                        if (pages) {
                            const pageId = Object.keys(pages)[0];
                            if (pageId != -1 && pages[pageId].extract) {
                                wikiSummary = pages[pageId].extract;
                                if (wikiSummary.length > 150) wikiSummary = wikiSummary.substring(0, 150) + "...";
                            }
                        }
                    }

                    // Fetch real places via Overpass
                    const overpassQuery = `
                    [out:json];
                    (
                      node(around:15000, ${lat}, ${lon})[tourism=attraction];
                      node(around:15000, ${lat}, ${lon})[amenity=restaurant];
                    );
                    out 20;
                `;
                    let overpassData = null;
                    try {
                        const overpassRes = await fetchWithTimeout('https://overpass-api.de/api/interpreter', { method: 'POST', body: overpassQuery }, 2500);
                        if (overpassRes && overpassRes.ok) overpassData = await overpassRes.json();
                    } catch (e) {
                        console.log('Overpass timeout/fallback, using curated travel places.');
                    }

                    if (overpassData && Array.isArray(overpassData.elements) && overpassData.elements.length > 0) {
                        let attrNames = [...new Set(overpassData.elements.filter(e => e.tags.tourism === 'attraction' && e.tags.name).map(e => e.tags.name))].slice(0, 8);
                        let restNames = [...new Set(overpassData.elements.filter(e => e.tags.amenity === 'restaurant' && e.tags.name).map(e => e.tags.name))].slice(0, 8);

                        progress.style.width = '70%';
                        status.innerText = "Gathering beautiful photos for the itinerary...";

                        // Concurrent fetch for photos
                        async function fetchPhoto(name, isRest) {
                            try {
                                const res = await fetch(`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(name + ' ' + destination)}&gsrlimit=1&prop=pageimages&pithumbsize=800&format=json&origin=*`);
                                const data = await res.json();
                                let img = defaultImages[Math.floor(Math.random() * defaultImages.length)];
                                if (data.query && data.query.pages) {
                                    const pid = Object.keys(data.query.pages)[0];
                                    if (data.query.pages[pid].thumbnail) img = data.query.pages[pid].thumbnail.source;
                                }
                                return { name: name, img: img, isRest: isRest };
                            } catch (e) {
                                return { name: name, img: defaultImages[Math.floor(Math.random() * defaultImages.length)], isRest: isRest };
                            }
                        }

                        let promises = [];
                        attrNames.forEach(n => promises.push(fetchPhoto(n, false)));
                        restNames.forEach(n => promises.push(fetchPhoto(n, true)));

                        const results = await Promise.all(promises);
                        let fetchedAttr = results.filter(r => !r.isRest);
                        let fetchedRest = results.filter(r => r.isRest);

                        if (fetchedAttr.length > 0) famousAttractions = fetchedAttr;
                        if (fetchedRest.length > 0) famousRestaurants = fetchedRest;
                    }
                }
            }
        } catch (err) {
            console.warn("Failed to fetch real data", err);
        }

        progress.style.width = '90%';

        let datesInput = document.getElementById('dates-input') ? document.getElementById('dates-input').value.trim() : "";
        // Calculate numDays from flatpickr date range or calc-days
        let numDays = 3;
        try {
            if (window._selectedNumDays && window._selectedNumDays >= 1) {
                numDays = window._selectedNumDays;
            } else {
                const datesVal = document.getElementById('dates-input') ? document.getElementById('dates-input').value : '';
                if (datesVal && datesVal.includes(' to ')) {
                    const parts = datesVal.split(' to ');
                    const start = new Date(parts[0].trim());
                    const end = new Date(parts[1].trim());
                    const diff = Math.round((end - start) / (1000 * 60 * 60 * 24));
                    if (!isNaN(diff) && diff >= 1) numDays = diff;
                } else {
                    const cd = parseInt(document.getElementById('calc-days') ? document.getElementById('calc-days').value : 3);
                    if (!isNaN(cd) && cd >= 1) numDays = cd;
                }
            }
        } catch (ex) { numDays = 3; }
        if (numDays > 30) numDays = 30;
        if (numDays < 1) numDays = 1;

        status.innerText = `Putting together your perfect ${numDays}-day trip!`;
        await new Promise(r => setTimeout(r, 800)); // smooth visual transition

        progress.style.width = '100%';

        loading.style.display = 'none';
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Refresh Plan';

        let weatherHTML = "";
        if (weatherData) {
            let wIcon = (weatherData.isDay === 0) ? "fa-moon" : "fa-sun";
            let iconColor = (weatherData.isDay === 0) ? "#34335a" : "#34335a";
            let condText = (weatherData.isDay === 0) ? "Clear Night" : "Sunny & Clear";
            if (weatherData.weatherCode === 1 || weatherData.weatherCode === 2) {
                condText = (weatherData.isDay === 0) ? "Partly Cloudy Night" : "Partly Cloudy";
                wIcon = (weatherData.isDay === 0) ? "fa-cloud-moon" : "fa-cloud-sun";
            } else if (weatherData.weatherCode === 3) {
                condText = "Overcast";
                wIcon = "fa-cloud";
                iconColor = "#34335a";
            } else if (weatherData.weatherCode >= 51 && weatherData.weatherCode <= 67) {
                condText = "Rainy";
                wIcon = "fa-cloud-showers-heavy";
                iconColor = "#34335a";
            } else if (weatherData.weatherCode >= 71) {
                condText = "Snowy";
                wIcon = "fa-snowflake";
                iconColor = "#34335a";
            }

            weatherHTML = `<div style="background: rgba(48, 46, 92, 0.05); border: 1px solid rgba(48, 46, 92, 0.1); padding: 1.2rem; border-radius: 12px; margin-bottom: 1.5rem; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;">
            <div style="display: flex; align-items: center; gap: 1rem;">
                <i class="fa-solid ${wIcon} fa-2x" style="color: ${iconColor};"></i>
                <div>
                    <h5 style="margin: 0; color: #242346; font-size: 1rem;">Current Weather in ${destination}</h5>
                    <div style="margin: 3px 0 0 0; font-size: 1.25rem; font-weight: 800; color: var(--primary);">
                        ${weatherData.temperature}°C &nbsp;<span style="font-size: 0.85rem; color: #56557b; font-weight: 500;">(Feels like ${weatherData.feelsLike}°C, ${condText})</span>
                    </div>
                    <div style="font-size: 0.8rem; color: #5b7ec2; margin-top: 4px; display: flex; gap: 14px;">
                        <span><i class="fa-solid fa-droplet" style="color: #5b7ec2;"></i> Humidity: ${weatherData.humidity}%</span>
                        <span><i class="fa-solid fa-wind" style="color: #5b7ec2;"></i> Wind: ${weatherData.windspeed} km/h</span>
                    </div>
                </div>
            </div>
        </div>`;
        }

        // Transport recommendation
        let distanceText = document.getElementById('trip-distance') ? document.getElementById('trip-distance').innerText : "";
        let distanceNum = parseInt(distanceText);
        let transportRec = "";
        if (!isNaN(distanceNum)) {
            if (distanceNum < 200) transportRec = "🚗 Recommended: Cab/Car (Short Distance)";
            else if (distanceNum < 800) transportRec = "🚆 Recommended: Train/Bus (Medium Distance)";
            else transportRec = "✈️ Recommended: Flight (Long Distance)";
        }

        let recBadge = transportRec ? `<div style="background: var(--primary); color: #242346; padding: 0.5rem 1rem; border-radius: 20px; font-size: 0.9rem; display: inline-block; margin-bottom: 1rem; font-weight: bold;">${transportRec}</div>` : '';

        const formatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: selectedCurrency });
        const displayBudget = formatter.format(currentBudget);

        const flightLink = `https://www.google.com/travel/flights?q=flights+to+${encodeURIComponent(destination)}`;
        const hotelLink = `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(destination)}`;
        const cabLink = `https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[formatted_address]=${encodeURIComponent(destination)}`;
        const busLink = `https://www.redbus.in/bus-tickets/${encodeURIComponent(destination)}`; // For buses

        let itineraryHTML = '';
        for (let d = 1; d <= numDays; d++) {
            let attr1 = famousAttractions[(d * 2 - 2) % famousAttractions.length];
            let rest1 = famousRestaurants[(d - 1) % famousRestaurants.length];

            let place1Name = attr1.name;
            let place1Img = attr1.img;
            let place2Name = rest1.name;
            let place2Img = rest1.img;

            const themes = [
                "Explore & Taste", "Culture & Heritage", "Hidden Gems",
                "Nature & Relaxation", "Local Markets & Vibe", "Adventure & Fun",
                "Art & Inspiration", "Iconic Landmarks", "Street Food Journey"
            ];
            let dayTheme = themes[(d - 2 + themes.length) % themes.length];
            let icon = "fa-mountain";
            let color = "var(--primary)";
            if (d === 1) { dayTheme = "Arrival & First Glances"; icon = "fa-sun"; color = "var(--primary)"; }
            else if (d === numDays && numDays > 1) { dayTheme = "Farewell & Souvenirs"; icon = "fa-plane-departure"; color = "var(--success)"; }
            else if (d % 2 === 0) { icon = "fa-camera-retro"; }
            else { icon = "fa-map-location-dot"; }

            itineraryHTML += `
        <div style="border-left: 2px solid ${color}; padding-left: 1rem; margin-bottom: 2rem;">
            <h4 style="color: ${color}; margin-bottom: 0.8rem; font-size: 1.2rem;"><i class="fa-solid ${icon}"></i> Day ${d}: ${dayTheme}</h4>
            
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-top: 1rem;">
                <!-- Attraction -->
                <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place1Name + ' ' + destination)}" target="_blank" style="text-decoration: none; color: inherit; display: block; background: rgba(48, 46, 92, 0.05); border-radius: 12px; overflow: hidden; border: 1px solid rgba(48, 46, 92, 0.1); transition: transform 0.2s;" onmouseover="this.style.transform='translateY(-5px)'" onmouseout="this.style.transform='translateY(0)'">
                    <div style="height: 120px; background: url('${place1Img}') center/cover;"></div>
                    <div style="padding: 0.8rem;">
                        <p style="font-size: 0.8rem; color: var(--primary); margin: 0 0 0.3rem 0; font-weight: bold;">Sightseeing</p>
                        <h5 style="margin: 0; font-size: 1rem; color: #242346;">${place1Name} <i class="fa-solid fa-arrow-up-right-from-square" style="font-size: 0.8rem; opacity: 0.7;"></i></h5>
                    </div>
                </a>
                
                <!-- Restaurant -->
                <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place2Name + ' ' + destination)}" target="_blank" style="text-decoration: none; color: inherit; display: block; background: rgba(48, 46, 92, 0.05); border-radius: 12px; overflow: hidden; border: 1px solid rgba(48, 46, 92, 0.1); transition: transform 0.2s;" onmouseover="this.style.transform='translateY(-5px)'" onmouseout="this.style.transform='translateY(0)'">
                    <div style="height: 120px; background: url('${place2Img}') center/cover;"></div>
                    <div style="padding: 0.8rem;">
                        <p style="font-size: 0.8rem; color: var(--accent); margin: 0 0 0.3rem 0; font-weight: bold;">Food & Dining</p>
                        <h5 style="margin: 0; font-size: 1rem; color: #242346;">${place2Name} <i class="fa-solid fa-arrow-up-right-from-square" style="font-size: 0.8rem; opacity: 0.7;"></i></h5>
                    </div>
                </a>
            </div>
        </div>`;
        }


        let packingHTML = '';
        if (typeof weather !== 'undefined' && weather.temp !== undefined) {
            let items = ['Power Bank & Charger', 'Travel Documents / ID', 'Basic First-Aid Kit', 'Comfortable Walking Shoes'];
            if (weather.temp > 25) {
                items.push('Sunscreen & Sunglasses', 'Light Breathable Clothes', 'Swimwear (just in case)');
            } else if (weather.temp < 15) {
                items.push('Heavy Jacket / Coat', 'Thermals & Warm Socks', 'Beanie & Gloves');
            } else {
                items.push('Light Jacket / Cardigan', 'Comfortable Layers');
            }
            if (weather.condition && weather.condition.toLowerCase().includes('rain')) {
                items.push('Umbrella / Raincoat', 'Waterproof Bag');
            }

            let listHTML = items.map(item => `<li><label><input type="checkbox" style="margin-right:8px; transform: scale(1.2);"> ${item}</label></li>`).join('');

            packingHTML = `
            <div style="margin-top: 2rem; background: rgba(233, 232, 248, 0.2); padding: 1.5rem; border-radius: 12px; border: 1px solid rgba(48, 46, 92, 0.05);">
                <h4 style="color: var(--accent); margin-bottom: 1rem;"><i class="fa-solid fa-suitcase"></i> Smart AI Packing List</h4>
                <ul style="list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; font-size: 0.95rem; color: #5b7ec2;">
                    ${listHTML}
                </ul>
            </div>
        `;
        }

        result.innerHTML = `
        ${weatherHTML}
        <div style="background: rgba(48, 46, 92, 0.05); padding: 1rem; border-radius: 8px; margin-bottom: 1.5rem;">
            <p style="font-size: 0.9rem; font-style: italic; color: #56557b;">"${wikiSummary}"</p>
            <div style="margin-top: 1rem; color: var(--primary); font-weight: bold; font-size: 1.1rem;">
                <i class="fa-solid fa-wallet"></i> Total Trip Budget: ${displayBudget} <span style="font-size: 0.9rem; color: #5b7ec2; font-weight: normal;">(for ${travelers} traveler${travelers > 1 ? 's' : ''})</span>
            </div>
        </div>

        ${recBadge}
        <!-- Booking Section -->
        <div style="display: flex; gap: 0.5rem; margin-bottom: 2rem; flex-wrap: wrap;">
            <a href="${flightLink}" target="_blank" class="btn-small" style="background: rgba(48, 46, 92, 0.1); color: #242346; text-decoration: none; border-radius: 8px; padding: 0.8rem 1rem; flex: 1; text-align: center; border: 1px solid rgba(48, 46, 92, 0.2);"><i class="fa-solid fa-plane" style="color:var(--primary);"></i> Flight</a>
            <a href="${hotelLink}" target="_blank" class="btn-small" style="background: rgba(48, 46, 92, 0.1); color: #242346; text-decoration: none; border-radius: 8px; padding: 0.8rem 1rem; flex: 1; text-align: center; border: 1px solid rgba(48, 46, 92, 0.2);"><i class="fa-solid fa-hotel" style="color:var(--accent);"></i> Hotel</a>
            <a href="${cabLink}" target="_blank" class="btn-small" style="background: rgba(48, 46, 92, 0.1); color: #242346; text-decoration: none; border-radius: 8px; padding: 0.8rem 1rem; flex: 1; text-align: center; border: 1px solid rgba(48, 46, 92, 0.2);"><i class="fa-solid fa-taxi" style="color:#34335a;"></i> Cab</a>
            <a href="${busLink}" target="_blank" class="btn-small" style="background: rgba(48, 46, 92, 0.1); color: #242346; text-decoration: none; border-radius: 8px; padding: 0.8rem 1rem; flex: 1; text-align: center; border: 1px solid rgba(48, 46, 92, 0.2);"><i class="fa-solid fa-bus" style="color:#e28c6f;"></i> Bus</a>
        </div>
        
        ${itineraryHTML}
        ${packingHTML}
        
        <div id="itinerary-action-btns" style="display: flex; gap: 1rem; margin-top: 2rem; border-top: 1px solid rgba(48, 46, 92, 0.1); padding-top: 1.5rem;">
            <button onclick="exportItineraryPDF()" class="btn-primary" style="flex:1; border-radius:8px;"><i class="fa-solid fa-file-pdf"></i> Download PDF</button>
            <button onclick="shareOnWhatsApp('${destination}', ${numDays})" class="btn-small" style="flex:1; background: #302e5c; color: #242346; border: none; border-radius:8px; cursor: pointer;"><i class="fa-brands fa-whatsapp"></i> Share to WhatsApp</button>
        </div>
    `;
        result.style.display = 'block';

        // Cache structured main plan for Executive PDF Export
        try {
            window._currentMainPlan = {
                destination: destination,
                days: numDays,
                budget: displayBudget,
                currency: selectedCurrency,
                vibe: "Curated AI Highlights & Food Discovery",
                summary: wikiSummary,
                weatherData: weatherData,
                budgetBreakdown: {
                    stay: "40%",
                    food: "25%",
                    activities: "20%",
                    transport: "15%"
                },
                packingList: (function () {
                    let items = ['Comfortable Walking Shoes', 'Universal Power Bank & Cables', 'Government Photo ID / Passport', 'First-Aid & Personal Medicines'];
                    if (weatherData && weatherData.temperature > 25) {
                        items.push('Sunscreen & UV Sunglasses', 'Light Breathable Cotton Clothes');
                    } else if (weatherData && weatherData.temperature < 15) {
                        items.push('Heavy Jacket / Woolen Layers', 'Thermal Socks & Beanie');
                    } else {
                        items.push('Light Windbreaker / Cardigan');
                    }
                    return items;
                })(),
                insiderTips: [
                    `Download offline navigation maps for ${destination} before departure.`,
                    "Keep small denominations of local currency handy for local transit & street food.",
                    "Visit major attractions at 9:00 AM to beat midday tourist queues."
                ],
                dailyPlan: (function () {
                    let dList = [];
                    const themes = [
                        "Arrival, Old Quarter & Local Flavors",
                        "Iconic Heritage, Architecture & City Panoramas",
                        "Scenic Nature, Hidden Spots & Lakeside Walk",
                        "Artisan Bazaars, Crafts & Cultural Markets",
                        "Culinary Crawl, Traditional Cafes & Twilight Tour",
                        "Farewell Reflections, Souvenirs & Sunset Toast"
                    ];
                    for (let d = 1; d <= numDays; d++) {
                        let a1 = famousAttractions[(d - 1) % famousAttractions.length];
                        let r1 = famousRestaurants[(d - 1) % famousRestaurants.length];
                        let a2 = famousAttractions[(d) % famousAttractions.length];
                        let tName = (d === 1) ? "Arrival, Old Quarter & Local Flavors" :
                            ((d === numDays && numDays > 1) ? "Farewell Highlights, Souvenirs & Sunset" :
                                themes[(d - 1) % themes.length]);
                        dList.push({
                            day: d,
                            theme: tName,
                            morning: {
                                time: "09:30 AM",
                                act: a1.name,
                                loc: destination,
                                tip: "Arrive early for best photography and relaxed exploration."
                            },
                            afternoon: {
                                time: "01:30 PM",
                                act: r1.name,
                                loc: destination,
                                tip: "Savor local authentic specialties and regional snacks."
                            },
                            evening: {
                                time: "06:30 PM",
                                act: a2.name + " & Twilight Promenade",
                                loc: destination,
                                tip: "Dramatic sunset views and illuminated ambient scenery."
                            }
                        });
                    }
                    return dList;
                })()
            };
        } catch (err) {
            console.warn("Could not cache _currentMainPlan:", err);
        }

        // Dispatch real notification with audio chime (trip save handled cleanly by planTrip/saveMagicTripToMyTrips)
        if (typeof dispatchRealNotification === 'function') {
            dispatchRealNotification({
                type: 'plan',
                title: `Trip to ${destination} Ready`,
                message: `Your ${numDays}-day plan for ${destination} is ready with weather, map routes, and budget.`,
                actionText: 'View Itinerary',
                actionType: 'plan'
            });
        }
    };


    // 7. Terminal Typing Effect for Hero Title
    const heroTitle = document.querySelector('h1[data-i18n="hero_title"]');
    if (heroTitle) {
        if (window.innerWidth <= 868) {
            heroTitle.style.borderRight = 'none';
        } else {
            const text = heroTitle.innerText;
            heroTitle.innerText = '';
            heroTitle.style.borderRight = '3px solid var(--primary)';
            let i = 0;
            function typeWriter() {
                if (i < text.length) {
                    heroTitle.innerHTML += text.charAt(i);
                    i++;
                    setTimeout(typeWriter, 50);
                } else {
                    heroTitle.style.borderRight = 'none';
                }
            }
            setTimeout(typeWriter, 500);
        }
    }
});

window.triggerSurpriseTrip = function () {
    const destinations = ['Bali', 'Santorini', 'Kyoto', 'Machu Picchu', 'Maldives', 'Reykjavik', 'Maui', 'Dubai'];
    const randomDest = destinations[Math.floor(Math.random() * destinations.length)];

    const plane = document.createElement('div');
    plane.innerHTML = '<i class="fa-solid fa-plane"></i>';
    plane.style.position = 'fixed';
    plane.style.fontSize = '80px';
    plane.style.color = 'var(--primary)';
    plane.style.top = '50%';
    plane.style.left = '-150px';
    plane.style.transform = 'translateY(-50%)';
    plane.style.zIndex = '999999';
    plane.style.transition = 'left 1.2s cubic-bezier(0.4, 0, 0.2, 1)';
    plane.style.filter = 'drop-shadow(0 10px 20px rgba(36, 35, 70, 0.5))';
    document.body.appendChild(plane);

    setTimeout(() => { plane.style.left = '120vw'; }, 50);

    if (typeof dispatchRealNotification === 'function') {
        dispatchRealNotification({
            type: 'surprise',
            title: `🎲 Surprise Destination: ${randomDest}!`,
            message: `Get ready for an adventure in ${randomDest}. Checking out places, weather, and authentic stays!`,
            actionText: 'Explore Now',
            actionType: 'surprise'
        });
    }

    setTimeout(() => {
        window.location.href = `explore.html?dest=${encodeURIComponent(randomDest)}`;
    }, 1000);
}

// ========================================================
// GLOBAL NOTIFICATION TOAST
// ========================================================
window.showAppToast = function (msg, type = 'info') {
    let container = document.getElementById('app-toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'app-toast-container';
        container.style.cssText = 'position:fixed; top:20px; left:50%; transform:translateX(-50%); z-index:99999; display:flex; flex-direction:column; gap:8px; pointer-events:none; max-width:92%; width:420px;';
        document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    const bg = type === 'success' ? 'linear-gradient(135deg, rgba(141, 185, 240, 0.95), rgba(48, 46, 92, 0.95))'
        : type === 'error' ? 'linear-gradient(135deg, rgba(245, 182, 158, 0.95), rgba(141, 185, 240, 0.95))'
            : 'linear-gradient(135deg, rgba(52, 35, 25, 0.95), rgba(233, 232, 248, 0.95))';
    const border = type === 'success' ? 'rgba(141, 185, 240, 0.6)' : type === 'error' ? 'rgba(245, 182, 158, 0.6)' : 'rgba(141, 185, 240, 0.6)';
    const icon = type === 'success' ? 'fa-circle-check' : type === 'error' ? 'fa-triangle-exclamation' : 'fa-circle-info';

    toast.style.cssText = `background:${bg}; border:1px solid ${border}; color:#242346; padding:12px 18px; border-radius:12px; box-shadow:0 12px 30px -5px rgba(233, 232, 248, 0.5); font-size:0.9rem; font-weight:500; display:flex; align-items:center; gap:12px; backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); pointer-events:auto; opacity:0; transform:translateY(-15px); transition:all 0.3s cubic-bezier(0.16, 1, 0.3, 1);`;
    toast.innerHTML = `<i class="fa-solid ${icon}" style="font-size:1.15rem; flex-shrink:0;"></i><span style="flex:1; line-height:1.4;">${msg}</span><button style="background:none; border:none; color:rgba(48, 46, 92, 0.7); cursor:pointer; font-size:1rem; padding:0; display:flex; align-items:center;" onclick="this.parentElement.remove()"><i class="fa-solid fa-xmark"></i></button>`;
    container.appendChild(toast);

    requestAnimationFrame(() => {
        toast.style.opacity = '1';
        toast.style.transform = 'translateY(0)';
    });

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(-15px)';
        setTimeout(() => toast.remove(), 350);
    }, 3800);
};

// ========================================================
// MOBILE-FIRST BOTTOM NAVIGATION & QUICK LAUNCHERS
// ========================================================
window.renderMobileBottomNav = function () {
    const currentPath = (window.location.pathname || '').toLowerCase();
    const isExplore = currentPath.includes('explore') || (document.body && document.body.classList.contains('explore-bg')) || !!document.querySelector('.explore-modern-dashboard');
    const isBuddies = currentPath.includes('buddies');
    const isCommunity = currentPath.includes('community');
    const isMyTrips = currentPath.includes('mytrips');
    const isHome = !isExplore && !isBuddies && !isCommunity && !isMyTrips;

    const existingNav = document.getElementById('mobile-bottom-nav');
    if (existingNav) {
        existingNav.remove(); // Re-render for clean active state
    }

    const navHTML = `
    <nav class="mobile-bottom-nav" id="mobile-bottom-nav">
        <a href="index.html" class="mobile-nav-item ${isHome ? 'active' : ''}">
            <div class="nav-item-icon-box">
                <i class="fa-solid fa-house"></i>
            </div>
            <span>Home</span>
        </a>
        <a href="explore.html" class="mobile-nav-item ${isExplore ? 'active' : ''}">
            <div class="nav-item-icon-box">
                <i class="fa-solid fa-compass"></i>
            </div>
            <span>Explore</span>
        </a>
        <button class="mobile-nav-item" onclick="openBookingsHub('hotels')" title="Book Hotels, Flights, Cabs">
            <div class="nav-item-icon-box">
                <i class="fa-solid fa-ticket" style="color:#5b7ec2;"></i>
            </div>
            <span>Book</span>
        </button>
        <a href="buddies.html" class="mobile-nav-item ${isBuddies ? 'active' : ''}">
            <div class="nav-item-icon-box">
                <i class="fa-solid fa-user-group" style="color:${isBuddies ? 'var(--primary)' : '#34335a'};"></i>
            </div>
            <span>Buddies</span>
        </a>
        <a href="community.html" class="mobile-nav-item ${isCommunity ? 'active' : ''}">
            <div class="nav-item-icon-box">
                <i class="fa-solid fa-camera-retro" style="color:${isCommunity ? 'var(--primary)' : '#302e5c'};"></i>
            </div>
            <span>Moments</span>
        </a>
        <a href="mytrips.html" class="mobile-nav-item ${isMyTrips ? 'active' : ''}">
            <div class="nav-item-icon-box">
                <i class="fa-solid fa-suitcase-rolling"></i>
            </div>
            <span>My Trips</span>
        </a>
    </nav>
    `;
    document.body.insertAdjacentHTML('beforeend', navHTML);

    const nav = document.getElementById('mobile-bottom-nav');
    if (nav) {
        nav.style.display = 'flex';
    }
};

window.togglePhoneMode = function () {
    const isPhoneMode = document.body.classList.toggle('phone-mode-active');
    localStorage.setItem('triponext_phone_mode', isPhoneMode ? '1' : '0');
    const toggleBtn = document.getElementById('view-mode-toggle');
    if (toggleBtn) {
        toggleBtn.innerHTML = isPhoneMode ? '<i class="fa-solid fa-desktop"></i> Desktop View' : '<i class="fa-solid fa-mobile-screen-button"></i> Mobile App View';
    }
    if (window.showAppToast) {
        window.showAppToast(isPhoneMode ? 'Switched to Mobile App View 📱' : 'Switched to Full Desktop View 🖥️', 'info');
    }
};

window.initPhoneMode = function () {
    if (window.innerWidth > 868 && !document.getElementById('view-mode-toggle')) {
        const toggleBtn = document.createElement('button');
        toggleBtn.id = 'view-mode-toggle';
        toggleBtn.className = 'view-mode-toggle-btn';
        toggleBtn.onclick = () => {
            if (typeof togglePhoneMode === 'function') togglePhoneMode();
            else if (window.togglePhoneMode) window.togglePhoneMode();
        };
        const savedMode = localStorage.getItem('triponext_phone_mode');
        if (savedMode === '1') {
            document.body.classList.add('phone-mode-active');
            toggleBtn.innerHTML = '<i class="fa-solid fa-desktop"></i> Desktop View';
        } else {
            toggleBtn.innerHTML = '<i class="fa-solid fa-mobile-screen-button"></i> Mobile App View';
        }
        document.body.appendChild(toggleBtn);
    }
};

window.injectQuickBookingPills = function () {
    // Consolidated into editorial mode switcher & below-the-fold concierge cards (removes clutter)
    const oldBar = document.getElementById('quick-pills-bar');
    if (oldBar) oldBar.remove();
    return;
};

// ========================================================
// PROFILE & SETTINGS HUB (Profile, Edit, Refer, Feedback, Help, Offers)
// ========================================================
let _userProfileCache = null;

window.resetTripoNextProfileCache = function () {
    _userProfileCache = null;
};

window.openGlobalSettings = async function () {
    let modal = document.getElementById('settings-hub-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'settings-hub-modal';
        modal.className = 'settings-hub-modal';
        modal.style.display = 'none';
        document.body.appendChild(modal);
    }

    // Fetch user profile strictly from authenticated session
    const token = localStorage.getItem('token');
    const storedUser = JSON.parse(localStorage.getItem('user') || '{}');
    const esc = window.tnEscapeHtml || (s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

    // Guard cache against user switching on same browser tab
    if (_userProfileCache && storedUser.id && _userProfileCache.id && String(_userProfileCache.id) !== String(storedUser.id)) {
        _userProfileCache = null;
    }

    if (!_userProfileCache && token) {
        try {
            const res = await fetch('/api/user/profile', {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (res.ok) {
                _userProfileCache = await res.json();
                // Keep local user snapshot fresh for navbar & checkout
                const syncedUser = {
                    ...storedUser,
                    id: _userProfileCache.id || storedUser.id,
                    name: _userProfileCache.name || storedUser.name,
                    email: _userProfileCache.email || storedUser.email,
                    phone: _userProfileCache.phone || storedUser.phone || '',
                    photo_url: _userProfileCache.photo_url || '',
                    avatar: _userProfileCache.avatar || storedUser.avatar || 'avatar-1',
                    privacy_hide_phone: _userProfileCache.privacy_hide_phone !== false,
                    privacy_hide_email: _userProfileCache.privacy_hide_email !== false,
                    privacy_private_trips: _userProfileCache.privacy_private_trips !== false
                };
                localStorage.setItem('user', JSON.stringify(syncedUser));
                if (typeof window.refreshTopProfileAvatar === 'function') window.refreshTopProfileAvatar(syncedUser);
            }
        } catch (e) {
            console.warn('Backend profile fetch fallback to local:', e);
        }
    }
    const profile = _userProfileCache || storedUser || {};

    const realName = profile.name || storedUser.name || 'Traveler';
    const realEmail = profile.email || storedUser.email || '';
    const realPhone = profile.phone || storedUser.phone || '';
    const safePhoto = getSafePhotoUrl(profile.photo_url || storedUser.photo_url || '');
    const hidePhone = profile.privacy_hide_phone !== false;
    const hideEmail = profile.privacy_hide_email !== false;
    const privateTrips = profile.privacy_private_trips !== false;

    const currentCoverRaw = (window.tnGetUserStorage ? window.tnGetUserStorage('user_profile_cover', '') : '') || profile.cover_image || 'assets/mountain.jpg';
    const currentCover = /^(assets\/|https:\/\/)/i.test(currentCoverRaw) ? currentCoverRaw : 'assets/mountain.jpg';

    const isOnline = navigator.onLine;
    const isDarkActive = document.documentElement.classList.contains('dark-mode');
    const localTripsList = window.tnGetUserStorage ? window.tnGetUserStorage('localTrips', []) : [];
    const savedTripsCount = localTripsList.length;
    const completedTripsCount = localTripsList.filter(t => t.status === 'completed' || t.completed === true).length;
    const refCode = profile.referral_code || 'TRIP-NEXT';
    const rewardPts = Number(profile.referral_credits || 500).toLocaleString('en-IN');
    const appVer = window.TRIPONEXT_APP_VERSION || '3.5.0';
    const updateRightText = window._latestTripoNextUpdate
        ? `v${esc(window._latestTripoNextUpdate.version)} · New`
        : `v${esc(appVer)} · Up to date`;

    modal.innerHTML = `
    <div class="settings-hub-dialog tn-prof-shell">
        <!-- Top subtle bar matching app header -->
        <div class="tn-prof-topbar">
            <div class="tn-prof-topbar-brand">
                <span class="tn-prof-brand-dot"><i class="fa-solid fa-plane-departure"></i></span>
                <span>Profile &amp; Settings</span>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
                <button type="button" class="tn-prof-top-icon-btn" onclick="toggleCoverPickerTray()" title="Change Cover Photo" aria-label="Change cover photo">
                    <i class="fa-regular fa-image"></i>
                </button>
                <button type="button" class="tn-prof-top-icon-btn" onclick="closeGlobalSettings()" title="Close Profile" aria-label="Close profile">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
        </div>

        <!-- CARD 1: HERO PROFILE CARD -->
        <div class="tn-prof-card tn-prof-hero-card">
            <div class="profile-cover-banner tn-prof-cover" id="profile-cover-banner" style="background-image: url('${esc(currentCover)}');"></div>

            <!-- Cover picker tray (expandable) -->
            <div id="profile-cover-picker-tray" class="profile-cover-picker-tray tn-prof-cover-tray" style="display:none;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <span style="font-size:0.8rem; font-weight:700;"><i class="fa-solid fa-image" style="color:var(--primary); margin-right:5px;"></i> Choose Cover</span>
                    <button type="button" onclick="toggleCoverPickerTray()" style="background:none; border:none; color:inherit; cursor:pointer;"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="cover-presets-grid">
                    <div class="cover-preset-thumb ${currentCover === 'assets/mountain.jpg' ? 'active' : ''}" style="background-image:url('assets/mountain.jpg');" onclick="selectProfileCover('assets/mountain.jpg')"><span>Peaks</span></div>
                    <div class="cover-preset-thumb ${currentCover === 'assets/beach.jpg' ? 'active' : ''}" style="background-image:url('assets/beach.jpg');" onclick="selectProfileCover('assets/beach.jpg')"><span>Beach</span></div>
                    <div class="cover-preset-thumb ${currentCover === 'assets/hero.jpg' ? 'active' : ''}" style="background-image:url('assets/hero.jpg');" onclick="selectProfileCover('assets/hero.jpg')"><span>Roadtrip</span></div>
                    <div class="cover-preset-thumb ${currentCover.includes('photo-1509316975850') ? 'active' : ''}" style="background-image:url('https://images.unsplash.com/photo-1509316975850-ff9c5deb0cd9?auto=format&fit=crop&w=400&q=70');" onclick="selectProfileCover('https://images.unsplash.com/photo-1509316975850-ff9c5deb0cd9?auto=format&fit=crop&w=1200&q=80')"><span>Desert</span></div>
                    <div class="cover-preset-thumb ${currentCover.includes('photo-1519681393784') ? 'active' : ''}" style="background-image:url('https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=400&q=70');" onclick="selectProfileCover('https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=1200&q=80')"><span>Starry</span></div>
                </div>
                <div style="display:flex; gap:6px; margin-top:8px;">
                    <input type="url" id="custom-cover-url-input" placeholder="Or paste image URL (https://...)" style="flex:1; border-radius:8px; padding:6px 9px; font-size:0.75rem;">
                    <button type="button" onclick="applyCustomCoverUrl()" style="border:none; border-radius:8px; padding:6px 12px; font-size:0.75rem; font-weight:700; cursor:pointer;">Apply</button>
                </div>
            </div>

            <div class="tn-prof-identity-row">
                <div class="tn-prof-avatar-wrap">
                    <div class="profile-avatar-large tn-prof-avatar" id="profile-avatar-display">
                        ${getProfileAvatarMarkup({ ...profile, photo_url: safePhoto })}
                    </div>
                    <button type="button" class="tn-prof-avatar-edit-btn" onclick="triggerProfilePhotoPicker()" title="Upload profile photo" aria-label="Upload profile photo">
                        <i class="fa-solid fa-pen"></i>
                    </button>
                    <input type="file" id="profile-photo-file-input" accept="image/*" style="display:none;" onchange="handleProfilePhotoSelected(event)">
                </div>
                <div class="tn-prof-identity-text" onclick="openEditProfileAndFocusName()" title="Tap to edit name &amp; profile details">
                    <h3 id="profile-name-display" class="tn-prof-name">${esc(realName)}</h3>
                    <div class="tn-prof-email">${esc(realEmail || (realPhone ? realPhone : 'Tap to edit profile'))}</div>
                </div>
            </div>

            <div class="tn-prof-stats-grid">
                <button type="button" class="tn-prof-stat-tile" onclick="window.location.href='mytrips.html'">
                    <span class="tn-prof-stat-num" id="profile-saved-trips-count">${savedTripsCount}</span>
                    <span class="tn-prof-stat-label">Trips</span>
                </button>
                <button type="button" class="tn-prof-stat-tile" onclick="window.location.href='mytrips.html?filter=completed'">
                    <span class="tn-prof-stat-num" id="profile-completed-trips-count">${completedTripsCount}</span>
                    <span class="tn-prof-stat-label">Completed</span>
                </button>
                <button type="button" class="tn-prof-stat-tile" onclick="openReferEarnModal()">
                    <span class="tn-prof-stat-num">${rewardPts}</span>
                    <span class="tn-prof-stat-label">Rewards</span>
                </button>
            </div>
        </div>

        <!-- Inline Edit Profile Form (Hidden until tapped) -->
        <div id="edit-profile-form" class="tn-prof-card tn-prof-edit-card" style="display:none;">
            <h4 class="tn-prof-card-title" style="margin-bottom:0.85rem;">
                <i class="fa-solid fa-user-pen"></i> Edit Personal Profile
            </h4>
            <div style="margin-bottom:0.85rem;">
                <label class="tn-prof-field-label">Profile Photo (Gallery Upload)</label>
                <div class="profile-photo-actions">
                    <button type="button" class="profile-photo-upload-btn" onclick="triggerProfilePhotoPicker()">
                        <i class="fa-solid fa-images"></i> Choose from Gallery
                    </button>
                    ${safePhoto ? `<button type="button" class="profile-photo-remove-btn" onclick="removeProfilePhoto()"><i class="fa-solid fa-trash-can"></i> Remove Photo</button>` : ''}
                </div>
            </div>
            <div style="margin-bottom:0.8rem;">
                <label class="tn-prof-field-label">Or Select Avatar Icon</label>
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    <button type="button" class="avatar-select-btn" onclick="selectAvatar('avatar-1', '🏔️')" style="font-size:1.25rem; border-radius:10px; width:38px; height:38px; cursor:pointer;">🏔️</button>
                    <button type="button" class="avatar-select-btn" onclick="selectAvatar('avatar-2', '🏖️')" style="font-size:1.25rem; border-radius:10px; width:38px; height:38px; cursor:pointer;">🏖️</button>
                    <button type="button" class="avatar-select-btn" onclick="selectAvatar('avatar-3', '🎒')" style="font-size:1.25rem; border-radius:10px; width:38px; height:38px; cursor:pointer;">🎒</button>
                    <button type="button" class="avatar-select-btn" onclick="selectAvatar('avatar-4', '🏛️')" style="font-size:1.25rem; border-radius:10px; width:38px; height:38px; cursor:pointer;">🏛️</button>
                    <button type="button" class="avatar-select-btn" onclick="selectAvatar('avatar-5', '✈️')" style="font-size:1.25rem; border-radius:10px; width:38px; height:38px; cursor:pointer;">✈️</button>
                    <button type="button" class="avatar-select-btn" onclick="selectAvatar('avatar-6', '📸')" style="font-size:1.25rem; border-radius:10px; width:38px; height:38px; cursor:pointer;">📸</button>
                </div>
                <input type="hidden" id="edit-avatar-val" value="${esc(profile.avatar || 'avatar-1')}">
            </div>
            <div class="edit-profile-grid-2" style="display:grid; grid-template-columns:1fr 1fr; gap:0.7rem; margin-bottom:0.7rem;">
                <div>
                    <label class="tn-prof-field-label">Full Name</label>
                    <input type="text" id="edit-name" value="${esc(realName)}" placeholder="Enter your full name" class="tn-prof-input">
                </div>
                <div>
                    <label class="tn-prof-field-label">Phone Number</label>
                    <input type="text" id="edit-phone" value="${esc(realPhone)}" placeholder="+91 98765 43210" class="tn-prof-input">
                </div>
            </div>
            <div class="edit-profile-grid-2" style="display:grid; grid-template-columns:1fr 1fr; gap:0.7rem; margin-bottom:0.7rem;">
                <div>
                    <label class="tn-prof-field-label">Home City</label>
                    <input type="text" id="edit-city" value="${esc(profile.home_city || '')}" placeholder="e.g. Delhi, India" class="tn-prof-input">
                </div>
                <div>
                    <label class="tn-prof-field-label">Travel Style</label>
                    <select id="edit-style" class="tn-prof-input">
                        <option value="Adventure & Trekking" ${profile.travel_style?.includes('Adventure') ? 'selected' : ''}>Adventure &amp; Trekking</option>
                        <option value="Budget Backpacker" ${profile.travel_style?.includes('Budget') ? 'selected' : ''}>Budget Backpacker</option>
                        <option value="Luxury & Relaxation" ${profile.travel_style?.includes('Luxury') ? 'selected' : ''}>Luxury &amp; Relaxation</option>
                        <option value="Heritage & Culture" ${profile.travel_style?.includes('Culture') ? 'selected' : ''}>Heritage &amp; Culture</option>
                        <option value="Solo Explorer" ${profile.travel_style?.includes('Solo') ? 'selected' : ''}>Solo Explorer</option>
                    </select>
                </div>
            </div>
            <div style="margin-bottom:0.85rem;">
                <label class="tn-prof-field-label">Bio / Travel Motto</label>
                <input type="text" id="edit-bio" value="${esc(profile.bio || 'Living for spontaneous trips and secret sunset spots.')}" class="tn-prof-input">
            </div>
            <div style="display:flex; justify-content:flex-end; gap:8px;">
                <button type="button" class="tn-prof-pill-btn" onclick="toggleEditProfileView()">Cancel</button>
                <button type="button" class="tn-prof-pill-btn tn-prof-pill-primary" onclick="saveProfileChanges()">Save Changes</button>
            </div>
        </div>

        <!-- CARD 2: QUICK ACTIONS -->
        <div class="tn-prof-card">
            <h4 class="tn-prof-card-title">Quick Actions</h4>
            <div class="tn-prof-pill-row">
                <button type="button" class="tn-prof-pill-btn" onclick="openEditProfileAndFocusName()">Edit Profile</button>
                ${profile && profile.is_admin
                    ? `<button type="button" class="tn-prof-pill-btn" onclick="openAdminModerationModal()">Moderation Console</button>`
                    : `<button type="button" class="tn-prof-pill-btn" onclick="shareTripoNextApp()">Share TripoNext</button>`}
            </div>
        </div>

        <!-- CARD 3: APPEARANCE THEME & SETTINGS LIST -->
        <div class="tn-prof-card tn-prof-list-card">
            <div class="tn-prof-theme-block">
                <div class="tn-prof-row-title">Appearance Theme</div>
                <div class="tn-prof-row-sub">Switch between Powder-Blue Light Mode and Stealth Obsidian Dark Mode</div>
                <div class="tn-prof-theme-pills" role="group" aria-label="Appearance Theme">
                    <button type="button" class="tn-prof-theme-btn ${!isDarkActive ? 'active' : ''}" data-theme-mode="light" onclick="selectProfileThemePill('light')">Light</button>
                    <button type="button" class="tn-prof-theme-btn ${isDarkActive ? 'active' : ''}" data-theme-mode="dark" onclick="selectProfileThemePill('dark')">Obsidian</button>
                </div>
            </div>

            <button type="button" class="tn-prof-list-row" onclick="openMfaSettingsModal()">
                <div class="tn-prof-list-text">
                    <div class="tn-prof-row-title">Two-Factor Authentication (MFA)</div>
                    <div class="tn-prof-row-sub" id="mfa-settings-status-sub">Manage Email OTP, authenticator QR, and recovery codes</div>
                </div>
                <span class="tn-prof-list-right">
                    <span id="mfa-settings-status-badge" class="tn-prof-mini-badge" style="display:none;">Security</span>
                    <i class="fa-solid fa-chevron-right tn-prof-chevron"></i>
                </span>
            </button>

            <button type="button" class="tn-prof-list-row" onclick="openReferEarnModal()">
                <div class="tn-prof-list-text">
                    <div class="tn-prof-row-title">Refer &amp; Earn</div>
                </div>
                <span class="tn-prof-ref-chip">${esc(refCode)}</span>
            </button>

            <button type="button" class="tn-prof-list-row" onclick="openOffersModal()">
                <div class="tn-prof-list-text">
                    <div class="tn-prof-row-title">Offers &amp; Partner Perks</div>
                </div>
                <i class="fa-solid fa-chevron-right tn-prof-chevron"></i>
            </button>

            <button type="button" class="tn-prof-list-row" onclick="shareTripoNextApp()">
                <div class="tn-prof-list-text">
                    <div class="tn-prof-row-title">Share TripoNext</div>
                </div>
                <i class="fa-solid fa-chevron-right tn-prof-chevron"></i>
            </button>

            <button type="button" class="tn-prof-list-row" onclick="openFeedbackModal()">
                <div class="tn-prof-list-text">
                    <div class="tn-prof-row-title">Feedback &amp; Rating</div>
                </div>
                <i class="fa-solid fa-chevron-right tn-prof-chevron"></i>
            </button>

            <button type="button" class="tn-prof-list-row" onclick="openOfflineManager()">
                <div class="tn-prof-list-text">
                    <div class="tn-prof-row-title">Offline Mode &amp; Cache</div>
                </div>
                <span class="tn-prof-list-right">
                    <span class="tn-prof-right-meta">${isOnline ? 'Online' : 'Offline'}</span>
                    <i class="fa-solid fa-chevron-right tn-prof-chevron"></i>
                </span>
            </button>

            <button type="button" class="tn-prof-list-row" onclick="openHelpSupportModal()">
                <div class="tn-prof-list-text">
                    <div class="tn-prof-row-title">Help &amp; Support</div>
                </div>
                <i class="fa-solid fa-chevron-right tn-prof-chevron"></i>
            </button>

            <button type="button" class="tn-prof-list-row" onclick="enableTripoNextNotifications(true)">
                <div class="tn-prof-list-text">
                    <div class="tn-prof-row-title">Push Notifications</div>
                    <div class="tn-prof-row-sub">Buddy messages, trip requests &amp; live alerts</div>
                </div>
                <span class="tn-prof-list-right">
                    <span id="tn-prof-notif-status" class="tn-prof-right-meta ${isTripoNextNotifEnabled() ? 'notif-on' : 'notif-off'}">${isTripoNextNotifEnabled() ? 'On' : 'Off'}</span>
                    <i class="fa-solid fa-chevron-right tn-prof-chevron"></i>
                </span>
            </button>

            <button type="button" class="tn-prof-list-row tn-prof-list-last" onclick="if(window.checkForTripoNextUpdate) window.checkForTripoNextUpdate(true)">
                <div class="tn-prof-list-text">
                    <div class="tn-prof-row-title">App Updates</div>
                    <span id="app-update-status-sub" style="display:none;"></span>
                </div>
                <span id="app-update-status-badge" class="tn-prof-right-meta ${window._latestTripoNextUpdate ? 'has-update' : ''}">${updateRightText}</span>
            </button>
        </div>

        <!-- CARD 4: PRIVACY CONTROLS (with Download My Data & Delete Account back at bottom!) -->
        <div class="tn-prof-card">
            <h4 class="tn-prof-card-title" style="margin-bottom:0.4rem;">Privacy Controls</h4>
            <label class="tn-prof-privacy-row">
                <span class="tn-prof-privacy-label">Hide Phone Number</span>
                <input type="checkbox" class="tn-prof-check-circle" ${hidePhone ? 'checked' : ''} onchange="updatePrivacySetting('privacy_hide_phone', this.checked)">
            </label>
            <label class="tn-prof-privacy-row">
                <span class="tn-prof-privacy-label">Hide Email Address</span>
                <input type="checkbox" class="tn-prof-check-circle" ${hideEmail ? 'checked' : ''} onchange="updatePrivacySetting('privacy_hide_email', this.checked)">
            </label>
            <label class="tn-prof-privacy-row">
                <span class="tn-prof-privacy-label">Keep Trips Private</span>
                <input type="checkbox" class="tn-prof-check-circle" ${privateTrips ? 'checked' : ''} onchange="updatePrivacySetting('privacy_private_trips', this.checked)">
            </label>
            <div class="tn-prof-pill-row" style="margin-top:12px; padding-top:12px; border-top:1px solid rgba(36, 35, 70, 0.08);">
                <button type="button" class="tn-prof-pill-btn" onclick="exportMyAccountData()"><i class="fa-solid fa-download" style="margin-right:5px;"></i>Download My Data</button>
                <button type="button" class="tn-prof-pill-btn tn-prof-pill-danger" onclick="openDeleteAccountModal()"><i class="fa-solid fa-trash-can" style="margin-right:5px;"></i>Delete Account</button>
            </div>
        </div>

        <!-- BOTTOM FOOTER: VERSION & LOG OUT (restored to original spot!) -->
        <div class="tn-prof-footer-bar">
            <span class="tn-prof-footer-ver">TripoNext v${esc(appVer)} · Private Account</span>
            <button type="button" class="tn-prof-pill-btn tn-prof-logout-footer-btn" onclick="logout()">
                <i class="fa-solid fa-right-from-bracket" style="margin-right:5px;"></i>Log Out
            </button>
        </div>
    </div>
    `;

    modal.style.display = 'flex';
    if (typeof refreshMfaBadge === 'function') refreshMfaBadge();
};

window.selectProfileThemePill = function (mode) {
    if (typeof window.toggleAppTheme === 'function') window.toggleAppTheme(mode);
    document.querySelectorAll('.tn-prof-theme-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.themeMode === mode);
    });
};

window.closeGlobalSettings = function () {
    const modal = document.getElementById('settings-hub-modal');
    if (modal) modal.style.display = 'none';
};

window.toggleEditProfileView = function () {
    const form = document.getElementById('edit-profile-form');
    if (form) {
        form.style.display = form.style.display === 'none' ? 'block' : 'none';
    }
};

window.openEditProfileAndFocusName = function () {
    const form = document.getElementById('edit-profile-form');
    if (form) {
        form.style.display = 'block';
        form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setTimeout(() => {
        const nameInput = document.getElementById('edit-name');
        if (nameInput) {
            nameInput.focus();
            nameInput.select();
        }
    }, 180);
};

window.triggerProfilePhotoPicker = function () {
    const input = document.getElementById('profile-photo-file-input');
    if (input) {
        input.value = '';
        input.click();
    }
};

function compressImageFileToSquareDataUrl(file, maxSize = 360) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read selected image.'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('Unsupported image format.'));
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = maxSize;
                canvas.height = maxSize;
                const ctx = canvas.getContext('2d');
                // Fill neutral background in case PNG has transparency
                ctx.fillStyle = '#1b1d24';
                ctx.fillRect(0, 0, maxSize, maxSize);
                const side = Math.min(img.width, img.height);
                const sx = Math.max(0, (img.width - side) / 2);
                const sy = Math.max(0, (img.height - side) / 2);
                ctx.drawImage(img, sx, sy, side, side, 0, 0, maxSize, maxSize);
                let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
                if (dataUrl.length > 160000) {
                    dataUrl = canvas.toDataURL('image/jpeg', 0.68);
                }
                if (dataUrl.length > 420000) {
                    return reject(new Error('Image is still too large after compression.'));
                }
                resolve(dataUrl);
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

window.handleProfilePhotoSelected = function (event) {
    const file = event && event.target && event.target.files ? event.target.files[0] : null;
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
        if (window.showAppToast) window.showAppToast('Please choose a valid image from your gallery.', 'error');
        return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
        if (window.showAppToast) window.showAppToast('Could not read selected image.', 'error');
    };
    reader.onload = () => {
        if (typeof window.openProfilePhotoCropModal === 'function') {
            window.openProfilePhotoCropModal(reader.result);
        }
    };
    reader.readAsDataURL(file);
};

// Interactive Zoom & Pan Circular Profile Photo Cropper (Touch + Mouse)
let _tnCropState = null;

window.openProfilePhotoCropModal = function (imageDataUrl) {
    const img = new Image();
    img.onerror = () => {
        if (window.showAppToast) window.showAppToast('Unsupported image format.', 'error');
    };
    img.onload = () => {
        let overlay = document.getElementById('profile-photo-crop-modal');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'profile-photo-crop-modal';
            overlay.className = 'payment-modal-overlay tn-crop-overlay';
            overlay.style.zIndex = '10080';
            document.body.appendChild(overlay);
        }

        const VIEW_SIZE = 240;
        const baseScale = Math.max(VIEW_SIZE / img.naturalWidth, VIEW_SIZE / img.naturalHeight);
        _tnCropState = {
            img,
            viewSize: VIEW_SIZE,
            baseScale,
            zoom: 1,
            offsetX: 0,
            offsetY: 0,
            dragging: false,
            startX: 0,
            startY: 0,
            startOX: 0,
            startOY: 0
        };

        overlay.innerHTML = `
            <div class="tn-crop-dialog" role="dialog" aria-label="Adjust profile photo">
                <div class="tn-crop-header">
                    <div>
                        <h3><i class="fa-solid fa-crop-simple"></i> Adjust Profile Photo</h3>
                        <p>Drag to reposition &amp; slide to zoom inside the circle</p>
                    </div>
                    <button type="button" class="tn-crop-close" onclick="closeProfilePhotoCropModal()" aria-label="Close">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <div class="tn-crop-stage-wrap">
                    <div class="tn-crop-stage" id="tn-crop-stage">
                        <img id="tn-crop-preview-img" src="${imageDataUrl}" alt="Crop preview" draggable="false" />
                        <div class="tn-crop-ring" aria-hidden="true"></div>
                    </div>
                </div>

                <div class="tn-crop-controls">
                    <button type="button" class="tn-crop-zoom-step" onclick="stepProfilePhotoZoom(-0.15)" aria-label="Zoom out">
                        <i class="fa-solid fa-minus"></i>
                    </button>
                    <input type="range" id="tn-crop-zoom-slider" class="tn-crop-slider" min="1" max="3" step="0.02" value="1" oninput="setProfilePhotoZoom(this.value)">
                    <button type="button" class="tn-crop-zoom-step" onclick="stepProfilePhotoZoom(0.15)" aria-label="Zoom in">
                        <i class="fa-solid fa-plus"></i>
                    </button>
                    <span class="tn-crop-zoom-label" id="tn-crop-zoom-label">1.0×</span>
                </div>

                <div class="tn-crop-actions">
                    <button type="button" class="tn-crop-btn-secondary" onclick="resetProfilePhotoCrop()">
                        <i class="fa-solid fa-rotate-left"></i> Reset
                    </button>
                    <button type="button" class="tn-crop-btn-secondary" onclick="closeProfilePhotoCropModal()">Cancel</button>
                    <button type="button" class="tn-crop-btn-primary" id="tn-crop-save-btn" onclick="saveCroppedProfilePhoto()">
                        <i class="fa-solid fa-check"></i> Save Photo
                    </button>
                </div>
            </div>
        `;
        overlay.style.display = 'flex';

        const stage = document.getElementById('tn-crop-stage');
        const applyCropTransform = () => {
            const st = _tnCropState;
            if (!st) return;
            const scale = st.baseScale * st.zoom;
            const drawW = st.img.naturalWidth * scale;
            const drawH = st.img.naturalHeight * scale;
            const maxX = Math.max(0, (drawW - st.viewSize) / 2);
            const maxY = Math.max(0, (drawH - st.viewSize) / 2);
            st.offsetX = Math.max(-maxX, Math.min(maxX, st.offsetX));
            st.offsetY = Math.max(-maxY, Math.min(maxY, st.offsetY));

            const previewImg = document.getElementById('tn-crop-preview-img');
            if (previewImg) {
                previewImg.style.width = `${drawW}px`;
                previewImg.style.height = `${drawH}px`;
                previewImg.style.transform = `translate(calc(-50% + ${st.offsetX}px), calc(-50% + ${st.offsetY}px))`;
            }
            const lbl = document.getElementById('tn-crop-zoom-label');
            if (lbl) lbl.textContent = `${st.zoom.toFixed(1)}×`;
        };
        window._applyTnCropTransform = applyCropTransform;
        applyCropTransform();

        if (stage) {
            stage.addEventListener('pointerdown', (e) => {
                if (!_tnCropState) return;
                _tnCropState.dragging = true;
                _tnCropState.startX = e.clientX;
                _tnCropState.startY = e.clientY;
                _tnCropState.startOX = _tnCropState.offsetX;
                _tnCropState.startOY = _tnCropState.offsetY;
                stage.setPointerCapture(e.pointerId);
            });
            stage.addEventListener('pointermove', (e) => {
                if (!_tnCropState || !_tnCropState.dragging) return;
                _tnCropState.offsetX = _tnCropState.startOX + (e.clientX - _tnCropState.startX);
                _tnCropState.offsetY = _tnCropState.startOY + (e.clientY - _tnCropState.startY);
                applyCropTransform();
            });
            const endDrag = () => { if (_tnCropState) _tnCropState.dragging = false; };
            stage.addEventListener('pointerup', endDrag);
            stage.addEventListener('pointercancel', endDrag);
            stage.addEventListener('wheel', (e) => {
                e.preventDefault();
                window.stepProfilePhotoZoom(e.deltaY < 0 ? 0.1 : -0.1);
            }, { passive: false });
        }
    };
    img.src = imageDataUrl;
};

window.setProfilePhotoZoom = function (val) {
    if (!_tnCropState) return;
    _tnCropState.zoom = Math.max(1, Math.min(3, parseFloat(val) || 1));
    const slider = document.getElementById('tn-crop-zoom-slider');
    if (slider) slider.value = String(_tnCropState.zoom);
    if (window._applyTnCropTransform) window._applyTnCropTransform();
};

window.stepProfilePhotoZoom = function (delta) {
    if (!_tnCropState) return;
    window.setProfilePhotoZoom(_tnCropState.zoom + delta);
};

window.resetProfilePhotoCrop = function () {
    if (!_tnCropState) return;
    _tnCropState.zoom = 1;
    _tnCropState.offsetX = 0;
    _tnCropState.offsetY = 0;
    const slider = document.getElementById('tn-crop-zoom-slider');
    if (slider) slider.value = '1';
    if (window._applyTnCropTransform) window._applyTnCropTransform();
};

window.closeProfilePhotoCropModal = function () {
    const overlay = document.getElementById('profile-photo-crop-modal');
    if (overlay) overlay.style.display = 'none';
    _tnCropState = null;
};

window.saveCroppedProfilePhoto = async function () {
    const st = _tnCropState;
    if (!st) return;
    const saveBtn = document.getElementById('tn-crop-save-btn');
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';
    }

    try {
        const OUT = 360;
        const canvas = document.createElement('canvas');
        canvas.width = OUT;
        canvas.height = OUT;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#141417';
        ctx.fillRect(0, 0, OUT, OUT);

        const scale = st.baseScale * st.zoom;
        const ratio = OUT / st.viewSize;
        const drawW = st.img.naturalWidth * scale;
        const drawH = st.img.naturalHeight * scale;
        const left = (st.viewSize - drawW) / 2 + st.offsetX;
        const top = (st.viewSize - drawH) / 2 + st.offsetY;

        ctx.drawImage(st.img, left * ratio, top * ratio, drawW * ratio, drawH * ratio);

        let dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        if (dataUrl.length > 160000) dataUrl = canvas.toDataURL('image/jpeg', 0.68);
        if (dataUrl.length > 420000) throw new Error('Image is still too large after cropping.');

        const token = localStorage.getItem('token');
        const res = await fetch('/api/user/profile', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            },
            body: JSON.stringify({ photo_url: dataUrl })
        });
        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || 'Could not save profile photo.');
        }

        _userProfileCache = { ...(_userProfileCache || {}), photo_url: dataUrl };
        const localUser = JSON.parse(localStorage.getItem('user') || '{}');
        localUser.photo_url = dataUrl;
        localStorage.setItem('user', JSON.stringify(localUser));

        const avatarDisplay = document.getElementById('profile-avatar-display');
        if (avatarDisplay) avatarDisplay.innerHTML = `<img src="${dataUrl}" alt="Profile Photo" class="tn-avatar-img">`;
        if (typeof window.refreshTopProfileAvatar === 'function') window.refreshTopProfileAvatar(localUser);
        closeProfilePhotoCropModal();
        if (window.showAppToast) window.showAppToast('Profile photo adjusted & saved!', 'success');
        if (typeof openGlobalSettings === 'function') openGlobalSettings();
    } catch (e) {
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.innerHTML = '<i class="fa-solid fa-check"></i> Save Photo';
        }
        if (window.showAppToast) window.showAppToast(e.message || 'Failed to save photo.', 'error');
    }
};

window.removeProfilePhoto = async function () {
    const token = localStorage.getItem('token');
    try {
        const res = await fetch('/api/user/profile', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            },
            body: JSON.stringify({ photo_url: '' })
        });
        if (!res.ok) throw new Error('Could not remove photo.');
        _userProfileCache = { ...(_userProfileCache || {}), photo_url: '' };
        const localUser = JSON.parse(localStorage.getItem('user') || '{}');
        localUser.photo_url = '';
        localStorage.setItem('user', JSON.stringify(localUser));
        if (typeof window.refreshTopProfileAvatar === 'function') window.refreshTopProfileAvatar(localUser);
        if (window.showAppToast) window.showAppToast('Profile photo removed.', 'info');
        if (typeof openGlobalSettings === 'function') openGlobalSettings();
    } catch (e) {
        if (window.showAppToast) window.showAppToast(e.message || 'Failed to remove photo.', 'error');
    }
};

window.updatePrivacySetting = async function (field, checked) {
    const allowed = ['privacy_hide_phone', 'privacy_hide_email', 'privacy_private_trips'];
    if (!allowed.includes(field)) return;
    const token = localStorage.getItem('token');
    const payload = { [field]: Boolean(checked) };
    try {
        const res = await fetch('/api/user/profile', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            },
            body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error('Could not update privacy setting.');
        _userProfileCache = { ...(_userProfileCache || {}), ...payload };
        const localUser = JSON.parse(localStorage.getItem('user') || '{}');
        localUser[field] = Boolean(checked);
        localStorage.setItem('user', JSON.stringify(localUser));
        if (window.showAppToast) window.showAppToast('Privacy setting updated.', 'success');
    } catch (e) {
        if (window.showAppToast) window.showAppToast(e.message || 'Update failed.', 'error');
    }
};

window.exportMyAccountData = async function () {
    const token = localStorage.getItem('token');
    try {
        const res = await fetch('/api/user/export', {
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        if (!res.ok) throw new Error('Could not export account data.');
        const data = await res.json();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `triponext-my-data-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (window.showAppToast) window.showAppToast('Your personal data archive downloaded! 📦', 'success');
    } catch (e) {
        if (window.showAppToast) window.showAppToast(e.message || 'Export failed.', 'error');
    }
};

window.openDeleteAccountModal = function () {
    let overlay = document.getElementById('delete-account-modal');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'delete-account-modal';
        overlay.className = 'payment-modal-overlay';
        overlay.style.zIndex = '10050';
        document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
        <div class="payment-gateway-dialog delete-account-dialog" style="max-width:420px; padding:1.5rem;">
            <h3 style="margin:0 0 0.5rem 0; color:#dc2626; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-triangle-exclamation"></i> Delete Account Permanently?
            </h3>
            <p style="margin:0 0 1rem 0; font-size:0.86rem; line-height:1.45;">
                This permanently erases your account, profile photo, trips, expenses, bookings, messages, and notifications. This cannot be undone.
            </p>
            <label style="display:block; font-size:0.78rem; font-weight:600; margin-bottom:6px;">
                Type <strong>DELETE</strong> to confirm:
            </label>
            <input type="text" id="delete-account-confirm-input" placeholder="DELETE" autocomplete="off" style="width:100%; padding:0.65rem 0.85rem; border-radius:10px; border:1px solid rgba(220,38,38,0.45); margin-bottom:1rem; font-weight:700; letter-spacing:1px;">
            <div style="display:flex; gap:8px; justify-content:flex-end;">
                <button type="button" onclick="document.getElementById('delete-account-modal').style.display='none'" style="padding:0.55rem 1rem; border-radius:10px; border:1px solid rgba(138,141,147,0.35); background:transparent; cursor:pointer;">Cancel</button>
                <button type="button" id="confirm-delete-account-btn" onclick="confirmDeleteAccount()" style="padding:0.55rem 1.1rem; border-radius:10px; border:none; background:#dc2626; color:#ffffff; font-weight:700; cursor:pointer;">Delete Permanently</button>
            </div>
        </div>
    `;
    overlay.style.display = 'flex';
};

window.confirmDeleteAccount = async function () {
    const input = document.getElementById('delete-account-confirm-input');
    const confirmText = input ? input.value.trim() : '';
    if (confirmText !== 'DELETE') {
        if (window.showAppToast) window.showAppToast('Please type DELETE in capitals to confirm.', 'error');
        return;
    }
    const btn = document.getElementById('confirm-delete-account-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Deleting...'; }
    try {
        const token = localStorage.getItem('token');
        const res = await fetch('/api/user/account', {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            },
            body: JSON.stringify({ confirm: 'DELETE' })
        });
        if (!res.ok) {
            const d = await res.json().catch(() => ({}));
            throw new Error(d.error || 'Could not delete account.');
        }
        _userProfileCache = null;
        if (typeof window.tnClearUserSession === 'function') window.tnClearUserSession(true);
        window.location.replace('login.html');
    } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = 'Delete Permanently'; }
        if (window.showAppToast) window.showAppToast(e.message || 'Deletion failed.', 'error');
    }
};

window.selectAvatar = function (avatarId, emoji) {
    document.getElementById('edit-avatar-val').value = avatarId;
    const avatarDisplay = document.getElementById('profile-avatar-display');
    if (avatarDisplay) avatarDisplay.textContent = emoji;
    showAppToast(`Avatar updated to ${emoji}! Save changes to keep.`, 'success');
};

window.saveProfileChanges = async function () {
    const name = document.getElementById('edit-name').value.trim();
    const phone = document.getElementById('edit-phone').value.trim();
    const home_city = document.getElementById('edit-city').value.trim();
    const travel_style = document.getElementById('edit-style').value;
    const bio = document.getElementById('edit-bio').value.trim();
    const avatar = document.getElementById('edit-avatar-val').value;

    const token = localStorage.getItem('token');
    const updatedData = { name, phone, home_city, travel_style, bio, avatar };

    try {
        const res = await fetch('/api/user/profile', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            },
            body: JSON.stringify(updatedData)
        });
        if (res.ok) {
            _userProfileCache = { ...(_userProfileCache || {}), ...updatedData };
            // Update local user storage
            const localUser = JSON.parse(localStorage.getItem('user')) || {};
            localUser.name = name;
            localUser.phone = phone;
            localStorage.setItem('user', JSON.stringify(localUser));

            // Update UI elements
            const nameEl = document.getElementById('profile-name-display');
            if (nameEl) nameEl.textContent = name;
            const topUserSpan = document.querySelector('.user-profile span');
            if (topUserSpan) topUserSpan.textContent = name;

            showAppToast('Profile updated.', 'success');
            toggleEditProfileView();
            // Re-render to refresh phone and meta display
            if (typeof openGlobalSettings === 'function') openGlobalSettings();
        } else {
            showAppToast('Failed to save profile changes.', 'error');
        }
    } catch (e) {
        console.warn('Saving profile offline:', e);
        _userProfileCache = { ...(_userProfileCache || {}), ...updatedData };
        const localUser = JSON.parse(localStorage.getItem('user')) || {};
        localUser.name = name;
        localUser.phone = phone;
        localStorage.setItem('user', JSON.stringify(localUser));
        showAppToast('Profile saved locally.', 'success');
        toggleEditProfileView();
        if (typeof openGlobalSettings === 'function') openGlobalSettings();
    }
};

window.toggleCoverPickerTray = function () {
    const tray = document.getElementById('profile-cover-picker-tray');
    if (tray) {
        tray.style.display = tray.style.display === 'none' ? 'block' : 'none';
    }
};

window.selectProfileCover = async function (imageUrl) {
    if (!imageUrl) return;
    if (window.tnSetUserStorage) window.tnSetUserStorage('user_profile_cover', imageUrl);
    const banner = document.getElementById('profile-cover-banner');
    if (banner) {
        banner.style.backgroundImage = `linear-gradient(180deg, rgba(233, 232, 248, 0.25) 0%, rgba(233, 232, 248, 0.88) 100%), url('${imageUrl}')`;
    }
    if (_userProfileCache) {
        _userProfileCache.cover_image = imageUrl;
    }
    // Update active thumb style
    document.querySelectorAll('.cover-preset-thumb').forEach(thumb => {
        if (thumb.style.backgroundImage && thumb.style.backgroundImage.includes(imageUrl)) {
            thumb.classList.add('active');
        } else {
            thumb.classList.remove('active');
        }
    });

    const token = localStorage.getItem('token');
    if (token) {
        try {
            await fetch('/api/user/profile', {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ cover_image: imageUrl })
            });
        } catch (e) {
            console.warn('Cover photo saved locally:', e);
        }
    }
    if (window.showAppToast) {
        window.showAppToast('Cover background updated! 🌄', 'success');
    }
    toggleCoverPickerTray();
};

window.applyCustomCoverUrl = function () {
    const input = document.getElementById('custom-cover-url-input');
    if (input && input.value.trim()) {
        selectProfileCover(input.value.trim());
    }
};

// ========================================================
// TWO-FACTOR AUTHENTICATION (MFA) SETTINGS & CONTROLLER
// ========================================================

window.refreshMfaBadge = async function () {
    const badge = document.getElementById('mfa-settings-status-badge');
    const subtitle = document.getElementById('mfa-settings-status-sub');
    const token = localStorage.getItem('token');
    if (!token || !badge) return;

    try {
        const res = await fetch('/api/auth/mfa/status', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
            const data = await res.json();
            if (data.mfa_enabled) {
                badge.textContent = 'Active';
                badge.style.background = 'rgba(141, 185, 240, 0.2)';
                badge.style.color = '#34335a';
                if (subtitle) subtitle.textContent = `Active • ${data.remaining_recovery_codes} backup code(s) left`;
            } else {
                badge.textContent = 'Not Enabled';
                badge.style.background = 'rgba(245, 182, 158, 0.15)';
                badge.style.color = '#df8a6c';
                if (subtitle) subtitle.textContent = 'Protect account with TOTP authenticator';
            }
        }
    } catch (e) {
        console.warn('Failed to fetch MFA status:', e);
    }
};

window.openMfaSettingsModal = async function () {
    let modal = document.getElementById('mfa-settings-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'mfa-settings-modal';
        modal.className = 'settings-hub-modal';
        modal.style.display = 'none';
        document.body.appendChild(modal);
    }

    const token = localStorage.getItem('token');
    if (!token) {
        showAppToast('Please log in to manage security settings', 'error');
        return;
    }

    modal.innerHTML = `
    <div class="settings-hub-dialog" style="max-width: 520px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.5rem;">
            <h3 style="margin:0; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-shield-halved" style="color:var(--primary)"></i> Two-Factor Authentication
            </h3>
            <button onclick="closeMfaSettingsModal()" style="background:none; border:none; color:#56557b; font-size:1.3rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>
        <div style="text-align:center; padding: 3rem 1rem;">
            <i class="fa-solid fa-spinner fa-spin" style="font-size:2rem; color:var(--primary); margin-bottom:1rem;"></i>
            <p style="color:#56557b; margin:0;">Loading security profile...</p>
        </div>
    </div>
    `;
    modal.style.display = 'flex';

    try {
        const res = await fetch('/api/auth/mfa/status', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok) throw new Error('Status request failed');
        const statusData = await res.json();
        renderMfaSettingsContent(statusData);
    } catch (e) {
        modal.innerHTML = `
        <div class="settings-hub-dialog" style="max-width: 520px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
                <h3 style="margin:0; color:#e89a7e;"><i class="fa-solid fa-circle-exclamation"></i> Error</h3>
                <button onclick="closeMfaSettingsModal()" style="background:none; border:none; color:#56557b; font-size:1.3rem; cursor:pointer;">&times;</button>
            </div>
            <p style="color:#5b7ec2;">Unable to load MFA settings at this time. Please make sure you are logged in and try again.</p>
            <button onclick="closeMfaSettingsModal()" style="background:var(--primary); border:none; color:#242346; padding:0.6rem 1.2rem; border-radius:8px; cursor:pointer;">Close</button>
        </div>
        `;
    }
};

window.closeMfaSettingsModal = function () {
    const modal = document.getElementById('mfa-settings-modal');
    if (modal) modal.style.display = 'none';
    if (typeof refreshMfaBadge === 'function') refreshMfaBadge();
};

window.renderMfaSettingsContent = function (statusData) {
    const modal = document.getElementById('mfa-settings-modal');
    if (!modal) return;

    const isEnabled = statusData.mfa_enabled;
    const enrolledDate = statusData.enrolled_at ? new Date(statusData.enrolled_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : 'Recently';

    modal.innerHTML = `
    <div class="settings-hub-dialog" style="max-width: 520px;">
        <!-- Header -->
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.2rem;">
            <h3 style="margin:0; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-shield-halved" style="color:${isEnabled ? '#34335a' : 'var(--primary)'}"></i> Two-Factor Authentication
            </h3>
            <button onclick="closeMfaSettingsModal()" style="background:none; border:none; color:#56557b; font-size:1.3rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>

        <div id="mfa-modal-alert" style="display:none; padding:0.75rem 1rem; border-radius:10px; margin-bottom:1rem; font-size:0.85rem;"></div>

        <!-- Status Card -->
        <div style="background:rgba(48, 46, 92, 0.04); border:1px solid ${isEnabled ? 'rgba(48, 46, 92, 0.3)' : 'rgba(48, 46, 92, 0.1)'}; border-radius:16px; padding:1.2rem; margin-bottom:1.2rem;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem;">
                <div style="font-weight:600; font-size:0.95rem; color:#242346;">
                    Protection Status
                </div>
                <span style="background:${isEnabled ? 'rgba(48, 46, 92, 0.2)' : 'rgba(141, 185, 240, 0.15)'}; color:${isEnabled ? '#34335a' : '#df8a6c'}; padding:3px 12px; border-radius:12px; font-size:0.78rem; font-weight:700;">
                    ${isEnabled ? '● Active' : '○ Not Enabled'}
                </span>
            </div>
            <p style="font-size:0.85rem; color:#56557b; margin:0 0 0.8rem 0; line-height:1.5;">
                ${isEnabled
            ? `Your TripoNext account is protected with a time-based one-time password (TOTP) authenticator app. Enrolled on ${enrolledDate}.`
            : 'Secure your TripoNext account with two-factor authentication. When enabled, signing in requires both your password and a 6-digit verification code from your authenticator app.'
        }
            </p>
            ${isEnabled ? `
                <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.82rem; background:rgba(233, 232, 248, 0.2); padding:0.6rem 0.8rem; border-radius:8px;">
                    <span style="color:#5b7ec2;"><i class="fa-solid fa-ticket" style="color:var(--primary); margin-right:6px;"></i> Active Recovery Codes:</span>
                    <strong style="color:${statusData.remaining_recovery_codes <= 2 ? '#df8a6c' : '#34335a'};">${statusData.remaining_recovery_codes} of 8 remaining</strong>
                </div>
            ` : ''}
        </div>

        <!-- Dynamic Action Area -->
        <div id="mfa-action-container">
            ${!isEnabled ? `
                <!-- Enrollment Trigger Button -->
                <button onclick="startEnrollmentFlow()" style="width:100%; padding:0.9rem; background:linear-gradient(135deg, var(--primary), var(--accent)); border:none; color:#242346; font-size:1rem; font-weight:600; border-radius:12px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px;">
                    <i class="fa-solid fa-lock"></i> Set Up Two-Factor Authentication
                </button>
            ` : `
                <!-- Enabled Options -->
                <div style="display:flex; flex-direction:column; gap:0.75rem;">
                    <button onclick="startRegenerateCodesFlow()" style="width:100%; padding:0.8rem; background:rgba(48, 46, 92, 0.06); border:1px solid rgba(48, 46, 92, 0.15); color:#34335a; font-size:0.9rem; font-weight:600; border-radius:10px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px;">
                        <i class="fa-solid fa-rotate" style="color:#5b7ec2;"></i> Regenerate Backup Recovery Codes
                    </button>
                    <button onclick="startDisableMfaFlow()" style="width:100%; padding:0.8rem; background:rgba(141, 185, 240, 0.12); border:1px solid rgba(141, 185, 240, 0.3); color:#e89a7e; font-size:0.9rem; font-weight:600; border-radius:10px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px;">
                        <i class="fa-solid fa-shield-slash"></i> Turn Off Two-Factor Authentication
                    </button>
                    <button onclick="loadMfaAuditLogs()" style="width:100%; padding:0.7rem; background:transparent; border:none; color:#56557b; font-size:0.82rem; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px;">
                        <i class="fa-solid fa-clock-rotate-left"></i> View Security Audit History
                    </button>
                </div>
            `}
        </div>

        <!-- Audit Log Container -->
        <div id="mfa-audit-container" style="display:none; margin-top:1.2rem; max-height:180px; overflow-y:auto; background:rgba(233, 232, 248, 0.3); border-radius:10px; padding:0.8rem;"></div>
    </div>
    `;
};

// Shared MFA Re-auth Method State ('email_otp' | 'password')
// Defaults automatically to 'email_otp' for OTP-only accounts so users never get stuck!
let _mfaReauthMethod = 'email_otp';
let _mfaReauthCooldown = null;

function getDefaultMfaReauthMethod() {
    const prov = (_userProfileCache && _userProfileCache.auth_provider) || '';
    if (prov === 'otp') return 'email_otp';
    return 'email_otp';
}

window.switchMfaReauthMethod = function (prefix, method) {
    _mfaReauthMethod = method === 'password' ? 'password' : 'email_otp';
    const otpBtn = document.getElementById(`${prefix}-tab-otp`);
    const pwBtn = document.getElementById(`${prefix}-tab-pw`);
    const otpBox = document.getElementById(`${prefix}-otp-box`);
    const pwBox = document.getElementById(`${prefix}-pw-box`);
    if (otpBtn) otpBtn.classList.toggle('active', _mfaReauthMethod === 'email_otp');
    if (pwBtn) pwBtn.classList.toggle('active', _mfaReauthMethod === 'password');
    if (otpBox) otpBox.style.display = _mfaReauthMethod === 'email_otp' ? 'block' : 'none';
    if (pwBox) pwBox.style.display = _mfaReauthMethod === 'password' ? 'block' : 'none';
};

window.sendMfaReauthOtp = async function (prefix) {
    const btn = document.getElementById(`${prefix}-send-otp-btn`);
    const statusEl = document.getElementById(`${prefix}-otp-status`);
    const token = localStorage.getItem('token');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending...';
    }
    try {
        const res = await fetch('/api/auth/mfa/reauth-otp/send', {
            method: 'POST',
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            if (statusEl) { statusEl.textContent = data.error || 'Could not send code.'; statusEl.style.color = '#e11d48'; }
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-regular fa-envelope"></i> Send Code to My Email'; }
            return;
        }
        if (statusEl) {
            statusEl.textContent = `6-digit code sent to ${data.email_masked || 'your email'}. Expires in 5 min.`;
            statusEl.style.color = '#10b981';
        }
        let left = 30;
        clearInterval(_mfaReauthCooldown);
        _mfaReauthCooldown = setInterval(() => {
            left -= 1;
            const liveBtn = document.getElementById(`${prefix}-send-otp-btn`);
            if (!liveBtn) { clearInterval(_mfaReauthCooldown); return; }
            if (left <= 0) {
                clearInterval(_mfaReauthCooldown);
                liveBtn.disabled = false;
                liveBtn.innerHTML = '<i class="fa-regular fa-envelope"></i> Resend Code';
            } else {
                liveBtn.textContent = `Resend in ${left}s`;
            }
        }, 1000);
    } catch (e) {
        if (statusEl) { statusEl.textContent = 'Network error. Please retry.'; statusEl.style.color = '#e11d48'; }
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-regular fa-envelope"></i> Send Code to My Email'; }
    }
};

function renderMfaReauthFieldsHtml(prefix) {
    return `
        <div class="tn-mfa-reauth-tabs">
            <button type="button" id="${prefix}-tab-otp" class="active" onclick="switchMfaReauthMethod('${prefix}', 'email_otp')">
                <i class="fa-regular fa-envelope"></i> Email OTP
            </button>
            <button type="button" id="${prefix}-tab-pw" onclick="switchMfaReauthMethod('${prefix}', 'password')">
                <i class="fa-solid fa-lock"></i> Password
            </button>
        </div>
        <div id="${prefix}-otp-box" style="margin-bottom:0.85rem;">
            <button type="button" id="${prefix}-send-otp-btn" class="tn-mfa-otp-send-btn" onclick="sendMfaReauthOtp('${prefix}')">
                <i class="fa-regular fa-envelope"></i> Send Code to My Email
            </button>
            <div id="${prefix}-otp-status" style="font-size:0.74rem; color:#56557b; margin:6px 0;"></div>
            <input type="text" id="${prefix}-otp-input" inputmode="numeric" maxlength="6" placeholder="Enter 6-digit email code" style="width:100%; padding:0.7rem 0.9rem; border-radius:8px; background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; outline:none; font-size:0.95rem; letter-spacing:3px; text-align:center;">
        </div>
        <div id="${prefix}-pw-box" style="display:none; margin-bottom:0.85rem;">
            <input type="password" id="${prefix}-pass" placeholder="Enter Current Password" style="width:100%; padding:0.7rem 0.9rem; border-radius:8px; background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; outline:none; font-size:0.95rem;">
        </div>
    `;
}

// 1. Enrollment Flow
window.startEnrollmentFlow = function () {
    const container = document.getElementById('mfa-action-container');
    if (!container) return;
    _mfaReauthMethod = getDefaultMfaReauthMethod();

    container.innerHTML = `
    <div style="background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.1); border-radius:14px; padding:1.2rem;">
        <h4 style="margin:0 0 0.5rem 0; font-size:0.95rem; color:var(--primary); display:flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-key"></i> Step 1: Verify It's You
        </h4>
        <p style="font-size:0.82rem; color:#56557b; margin:0 0 0.85rem 0;">
            Logged in with OTP? Use <strong>Email OTP</strong> below (no password needed).
        </p>
        ${renderMfaReauthFieldsHtml('mfa-enroll')}
        <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" onclick="openMfaSettingsModal()" style="background:transparent; border:1px solid rgba(48, 46, 92, 0.2); color:#5b7ec2; padding:0.5rem 1rem; border-radius:8px; cursor:pointer;">Cancel</button>
            <button type="button" onclick="submitEnrollPassword()" id="mfa-enroll-pass-btn" style="background:var(--primary); border:none; color:#ffffff; padding:0.55rem 1.2rem; border-radius:8px; font-weight:700; cursor:pointer;">
                Continue <i class="fa-solid fa-arrow-right" style="margin-left:4px;"></i>
            </button>
        </div>
    </div>
    `;
};

window.submitEnrollPassword = async function () {
    const payload = {};
    if (_mfaReauthMethod === 'email_otp') {
        const otp = (document.getElementById('mfa-enroll-otp-input')?.value || '').replace(/\D/g, '').trim();
        if (otp.length !== 6) {
            showAppToast('Enter the 6-digit code sent to your email.', 'error');
            return;
        }
        payload.email_otp = otp;
    } else {
        const pass = document.getElementById('mfa-enroll-pass')?.value || '';
        if (!pass) {
            showAppToast('Please enter your password or switch to Email OTP.', 'error');
            return;
        }
        payload.current_password = pass;
    }

    const btn = document.getElementById('mfa-enroll-pass-btn');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Checking...';

    const token = localStorage.getItem('token');
    try {
        const res = await fetch('/api/auth/mfa/enroll', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        btn.disabled = false;
        btn.innerHTML = originalText;

        if (res.ok) {
            renderEnrollmentQrStep(data);
        } else {
            showAppToast(data.error || 'Verification failed', 'error');
        }
    } catch (e) {
        btn.disabled = false;
        btn.innerHTML = originalText;
        showAppToast('Network error during enrollment setup', 'error');
    }
};

window.renderEnrollmentQrStep = function (enrollData) {
    const container = document.getElementById('mfa-action-container');
    if (!container) return;

    container.innerHTML = `
    <div style="background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.1); border-radius:14px; padding:1.2rem;">
        <h4 style="margin:0 0 0.8rem 0; font-size:0.95rem; color:var(--primary); display:flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-qrcode"></i> Step 2: Scan QR Code & Confirm
        </h4>
        <p style="font-size:0.82rem; color:#56557b; margin:0 0 1rem 0; line-height:1.4;">
            Scan this QR code using Google Authenticator, Microsoft Authenticator, Authy, or 1Password.
        </p>

        <!-- QR Code -->
        <div style="text-align:center; margin-bottom:1rem; background:#242346; padding:10px; border-radius:12px; display:inline-block; margin-left:auto; margin-right:auto; box-shadow:0 8px 24px rgba(233, 232, 248, 0.5);">
            <img src="${enrollData.qr_code}" alt="MFA QR Code" style="width:180px; height:180px; display:block;">
        </div>

        <!-- Manual Key -->
        <div style="margin-bottom:1rem;">
            <label style="display:block; font-size:0.75rem; color:#5b7ec2; margin-bottom:4px;">Manual Setup Key (if camera unavailable):</label>
            <div style="display:flex; gap:6px;">
                <input type="text" readonly value="${enrollData.secret}" style="flex:1; padding:0.5rem 0.8rem; background:rgba(233, 232, 248, 0.4); border:1px solid rgba(48, 46, 92, 0.15); border-radius:8px; color:#34335a; font-family:monospace; font-size:0.85rem; letter-spacing:1px;">
                <button type="button" onclick="copyMfaText('${enrollData.secret}', 'Setup key copied to clipboard!')" style="background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.2); color:#242346; border-radius:8px; padding:0 0.8rem; cursor:pointer;">
                    <i class="fa-regular fa-copy"></i>
                </button>
            </div>
        </div>

        <!-- Confirm 6-digit Code -->
        <div style="margin-bottom:1rem;">
            <label style="display:block; font-size:0.75rem; color:#5b7ec2; margin-bottom:4px;">Enter the 6-digit code shown in your app:</label>
            <input type="text" id="mfa-confirm-code" inputmode="numeric" maxlength="6" placeholder="000000" style="width:100%; padding:0.75rem; background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.2); border-radius:8px; color:#242346; text-align:center; font-size:1.3rem; letter-spacing:6px; font-weight:700; outline:none;">
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center;">
            <button onclick="openMfaSettingsModal()" style="background:transparent; border:1px solid rgba(48, 46, 92, 0.2); color:#5b7ec2; padding:0.5rem 1rem; border-radius:8px; cursor:pointer;">Cancel</button>
            <button onclick="submitEnrollmentConfirmation()" id="mfa-confirm-btn" style="background:linear-gradient(135deg, var(--primary), var(--accent)); border:none; color:#242346; padding:0.6rem 1.4rem; border-radius:8px; font-weight:600; cursor:pointer;">
                <i class="fa-solid fa-check"></i> Activate MFA
            </button>
        </div>
    </div>
    `;

    setTimeout(() => {
        const inp = document.getElementById('mfa-confirm-code');
        if (inp) inp.focus();
    }, 100);
};

window.submitEnrollmentConfirmation = async function () {
    const codeInput = document.getElementById('mfa-confirm-code');
    const code = codeInput ? codeInput.value.trim() : '';
    if (!code || code.length < 6) {
        showAppToast('Please enter the 6-digit code from your authenticator app', 'error');
        return;
    }

    const btn = document.getElementById('mfa-confirm-btn');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Activating...';

    const token = localStorage.getItem('token');
    try {
        const res = await fetch('/api/auth/mfa/confirm-enrollment', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ code })
        });
        const data = await res.json();
        btn.disabled = false;
        btn.innerHTML = originalText;

        if (res.ok) {
            showAppToast('Two-Factor Authentication enabled.', 'success');
            renderRecoveryCodesDisplay(data.recovery_codes, true);
            refreshMfaBadge();
        } else {
            showAppToast(data.error || 'Failed to activate MFA with that code', 'error');
        }
    } catch (e) {
        btn.disabled = false;
        btn.innerHTML = originalText;
        showAppToast('Network error during activation', 'error');
    }
};

window.renderRecoveryCodesDisplay = function (codes, isInitial = false) {
    const container = document.getElementById('mfa-action-container');
    if (!container) return;

    const codesFormatted = (codes || []).map(c => `<div style="background:rgba(233, 232, 248, 0.4); border:1px solid rgba(48, 46, 92, 0.1); padding:0.5rem; border-radius:6px; font-family:monospace; font-size:0.95rem; font-weight:700; color:#5b7ec2; text-align:center; letter-spacing:1px;">${c}</div>`).join('');

    container.innerHTML = `
    <div style="background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.3); border-radius:14px; padding:1.2rem;">
        <h4 style="margin:0 0 0.5rem 0; font-size:1rem; color:#34335a; display:flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-shield-check"></i> ${isInitial ? 'Setup Complete: Save Recovery Codes' : 'New Recovery Codes Generated'}
        </h4>
        <p style="font-size:0.82rem; color:#5b7ec2; margin:0 0 1rem 0; line-height:1.4;">
            <strong>Important:</strong> If you lose access to your authenticator app, each of these one-time codes can be used once to access your account. Store them securely.
        </p>

        <!-- Grid of Codes -->
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:1.2rem;">
            ${codesFormatted}
        </div>

        <!-- Copy & Download actions -->
        <div style="display:flex; gap:8px; margin-bottom:1rem;">
            <button type="button" onclick="copyMfaText('${(codes || []).join('\\n')}', 'All 8 recovery codes copied!')" style="flex:1; padding:0.6rem; background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.2); color:#242346; border-radius:8px; font-size:0.85rem; font-weight:600; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px;">
                <i class="fa-regular fa-copy"></i> Copy Codes
            </button>
            <button type="button" onclick="downloadRecoveryCodes(${JSON.stringify(codes).replace(/"/g, '&quot;')})" style="flex:1; padding:0.6rem; background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.2); color:#242346; border-radius:8px; font-size:0.85rem; font-weight:600; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px;">
                <i class="fa-solid fa-download"></i> Download .txt
            </button>
        </div>

        <button onclick="openMfaSettingsModal()" style="width:100%; padding:0.75rem; background:linear-gradient(135deg, #5b7ec2, #302e5c); border:none; color:#242346; border-radius:8px; font-weight:600; cursor:pointer;">
            <i class="fa-solid fa-circle-check"></i> I have saved my codes
        </button>
    </div>
    `;
};

// 2. Disable Flow (supports Email OTP OR Password!)
window.startDisableMfaFlow = function () {
    const container = document.getElementById('mfa-action-container');
    if (!container) return;
    _mfaReauthMethod = getDefaultMfaReauthMethod();

    container.innerHTML = `
    <div style="background:rgba(141, 185, 240, 0.08); border:1px solid rgba(141, 185, 240, 0.25); border-radius:14px; padding:1.2rem;">
        <h4 style="margin:0 0 0.5rem 0; font-size:0.95rem; color:#e89a7e; display:flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-triangle-exclamation"></i> Turn Off Two-Factor Authentication
        </h4>
        <p style="font-size:0.82rem; color:#56557b; margin:0 0 0.85rem 0; line-height:1.4;">
            Verify with Email OTP (or password) plus your 6-digit authenticator code (or backup code).
        </p>
        ${renderMfaReauthFieldsHtml('mfa-disable')}
        <div style="margin-bottom:1rem;">
            <label style="font-size:0.75rem; color:#56557b; display:block; margin-bottom:4px;">Authenticator Code or Backup Code</label>
            <input type="text" id="mfa-disable-code" placeholder="6-digit code or XXXX-XXXX" style="width:100%; padding:0.65rem 0.8rem; border-radius:8px; background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; outline:none;">
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" onclick="openMfaSettingsModal()" style="background:transparent; border:1px solid rgba(48, 46, 92, 0.2); color:#5b7ec2; padding:0.5rem 1rem; border-radius:8px; cursor:pointer;">Cancel</button>
            <button type="button" onclick="submitDisableMfa()" id="mfa-disable-btn" style="background:#dc2626; border:none; color:#ffffff; padding:0.5rem 1.2rem; border-radius:8px; font-weight:700; cursor:pointer;">
                Disable Protection
            </button>
        </div>
    </div>
    `;
};

window.submitDisableMfa = async function () {
    const code = document.getElementById('mfa-disable-code')?.value || '';
    const payload = { code };
    if (_mfaReauthMethod === 'email_otp') {
        const otp = (document.getElementById('mfa-disable-otp-input')?.value || '').replace(/\D/g, '').trim();
        if (otp.length !== 6 || !code) {
            showAppToast('Enter both the 6-digit email code and authenticator code.', 'error');
            return;
        }
        payload.email_otp = otp;
    } else {
        const current_password = document.getElementById('mfa-disable-pass')?.value || '';
        if (!current_password || !code) {
            showAppToast('Enter both password and authenticator code.', 'error');
            return;
        }
        payload.current_password = current_password;
    }

    const btn = document.getElementById('mfa-disable-btn');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Disabling...';

    const token = localStorage.getItem('token');
    try {
        const res = await fetch('/api/auth/mfa/disable', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        btn.disabled = false;
        btn.innerHTML = originalText;

        if (res.ok) {
            showAppToast('Two-Factor Authentication disabled.', 'success');
            openMfaSettingsModal();
        } else {
            showAppToast(data.error || 'Failed to disable MFA', 'error');
        }
    } catch (e) {
        btn.disabled = false;
        btn.innerHTML = originalText;
        showAppToast('Network error while disabling MFA', 'error');
    }
};

// 3. Regenerate Recovery Codes Flow (supports Email OTP OR Password!)
window.startRegenerateCodesFlow = function () {
    const container = document.getElementById('mfa-action-container');
    if (!container) return;
    _mfaReauthMethod = getDefaultMfaReauthMethod();

    container.innerHTML = `
    <div style="background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.1); border-radius:14px; padding:1.2rem;">
        <h4 style="margin:0 0 0.5rem 0; font-size:0.95rem; color:#5b7ec2; display:flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-rotate"></i> Regenerate Backup Recovery Codes
        </h4>
        <p style="font-size:0.82rem; color:#56557b; margin:0 0 0.85rem 0; line-height:1.4;">
            Generating new codes invalidates all old backup codes. Verify via Email OTP or password below.
        </p>
        ${renderMfaReauthFieldsHtml('mfa-regen')}
        <div style="margin-bottom:1rem;">
            <label style="font-size:0.75rem; color:#56557b; display:block; margin-bottom:4px;">Authenticator 6-Digit Code (Optional)</label>
            <input type="text" id="mfa-regen-code" placeholder="000000" maxlength="6" inputmode="numeric" style="width:100%; padding:0.65rem 0.8rem; border-radius:8px; background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; outline:none;">
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" onclick="openMfaSettingsModal()" style="background:transparent; border:1px solid rgba(48, 46, 92, 0.2); color:#5b7ec2; padding:0.5rem 1rem; border-radius:8px; cursor:pointer;">Cancel</button>
            <button type="button" onclick="submitRegenerateCodes()" id="mfa-regen-btn" style="background:#302e5c; border:none; color:#ffffff; padding:0.5rem 1.2rem; border-radius:8px; font-weight:700; cursor:pointer;">
                Generate New Codes
            </button>
        </div>
    </div>
    `;
};

window.submitRegenerateCodes = async function () {
    const code = document.getElementById('mfa-regen-code')?.value || '';
    const payload = { code };
    if (_mfaReauthMethod === 'email_otp') {
        const otp = (document.getElementById('mfa-regen-otp-input')?.value || '').replace(/\D/g, '').trim();
        if (otp.length !== 6) {
            showAppToast('Enter the 6-digit email verification code.', 'error');
            return;
        }
        payload.email_otp = otp;
    } else {
        const current_password = document.getElementById('mfa-regen-pass')?.value || '';
        if (!current_password) {
            showAppToast('Please enter your account password or switch to Email OTP.', 'error');
            return;
        }
        payload.current_password = current_password;
    }

    const btn = document.getElementById('mfa-regen-btn');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Generating...';

    const token = localStorage.getItem('token');
    try {
        const res = await fetch('/api/auth/mfa/recovery-codes/regenerate', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        btn.disabled = false;
        btn.innerHTML = originalText;

        if (res.ok) {
            showAppToast('New backup codes generated! Previous codes invalidated.', 'success');
            renderRecoveryCodesDisplay(data.recovery_codes, false);
            refreshMfaBadge();
        } else {
            showAppToast(data.error || 'Failed to regenerate codes', 'error');
        }
    } catch (e) {
        btn.disabled = false;
        btn.innerHTML = originalText;
        showAppToast('Network error while regenerating codes', 'error');
    }
};

// 4. View Security Audit Logs
window.loadMfaAuditLogs = async function () {
    const container = document.getElementById('mfa-audit-container');
    if (!container) return;

    if (container.style.display === 'block') {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';
    container.innerHTML = '<div style="text-align:center; color:#56557b; font-size:0.8rem;"><i class="fa-solid fa-spinner fa-spin"></i> Fetching audit logs...</div>';

    const token = localStorage.getItem('token');
    try {
        const res = await fetch('/api/auth/mfa/audit-logs', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        const logs = data.audit_logs || [];

        if (logs.length === 0) {
            container.innerHTML = '<div style="color:#56557b; font-size:0.8rem; text-align:center;">No recent security events recorded.</div>';
            return;
        }

        const logRows = logs.map(l => {
            const dateStr = new Date(l.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
            const isSuccess = l.status === 'SUCCESS';
            return `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:5px 0; border-bottom:1px solid rgba(48, 46, 92, 0.06); font-size:0.78rem;">
                <div>
                    <span style="color:${isSuccess ? '#34335a' : '#df8a6c'}; font-weight:600;">${l.event.replace(/_/g, ' ')}</span>
                    <span style="color:#a88e66; margin-left:6px;">(${l.ip_address || 'local'})</span>
                </div>
                <span style="color:#56557b;">${dateStr}</span>
            </div>
            `;
        }).join('');

        container.innerHTML = `
        <div style="font-size:0.75rem; color:#56557b; margin-bottom:6px; font-weight:600;">Recent Security Activity</div>
        ${logRows}
        `;
    } catch (e) {
        container.innerHTML = '<div style="color:#e89a7e; font-size:0.8rem;">Failed to load audit logs.</div>';
    }
};

// Clipboard and download helpers
window.copyMfaText = function (text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
            showAppToast(successMsg || 'Copied to clipboard!', 'success');
        }).catch(() => {
            fallbackCopyText(text, successMsg);
        });
    } else {
        fallbackCopyText(text, successMsg);
    }
};

function fallbackCopyText(text, successMsg) {
    const el = document.createElement('textarea');
    el.value = text;
    document.body.appendChild(el);
    el.select();
    try {
        document.execCommand('copy');
        showAppToast(successMsg || 'Copied to clipboard!', 'success');
    } catch (e) {
        showAppToast('Failed to copy. Please copy manually.', 'error');
    }
    document.body.removeChild(el);
}

window.downloadRecoveryCodes = function (codes) {
    const content = `TripoNext - Multi-Factor Authentication Backup Recovery Codes
Account: ${JSON.parse(localStorage.getItem('user') || '{}').email || 'Your Account'}
Generated: ${new Date().toISOString()}

============================================================
IMPORTANT:
Each recovery code below can only be used ONCE to sign into
your TripoNext account if you lose access to your authenticator app.
Keep these codes in a secure, confidential place.
============================================================

${(codes || []).map((c, i) => `[${i + 1}] ${c}`).join('\n')}

============================================================
`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `triponext-recovery-codes-${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showAppToast('Backup codes downloaded as .txt', 'success');
};

window.toggleAppTheme = function (theme) {
    if (typeof window.setTripoNextTheme === 'function') {
        window.setTripoNextTheme(theme);
    } else {
        localStorage.setItem('theme', theme);
        document.documentElement.classList.toggle('dark-mode', theme === 'dark');
        document.body.classList.toggle('dark-mode', theme === 'dark');
        document.body.classList.toggle('light-theme', theme !== 'dark');
    }
    const themeSelect = document.getElementById('settings-theme');
    if (themeSelect) themeSelect.value = theme;
    showAppToast(`Switched to ${theme === 'dark' ? 'Dark' : 'Light'} theme!`, 'info');
};

// ========================================================
// SUB-FEATURE MODAL SYSTEM (Drill-down Navigation)
// Ensures sub-modals (Refer, Offers, Feedback, Help, Cache)
// smoothly replace Settings Hub and return cleanly on back/close
// ========================================================
window.showSubFeatureModal = function (innerHTML) {
    const settingsModal = document.getElementById('settings-hub-modal');
    if (settingsModal) settingsModal.style.display = 'none';
    let subModal = document.getElementById('sub-feature-modal');
    if (!subModal) {
        subModal = document.createElement('div');
        subModal.id = 'sub-feature-modal';
        subModal.className = 'modal-overlay';
        document.body.appendChild(subModal);
    }
    subModal.innerHTML = innerHTML;
    subModal.style.display = 'flex';
};

window.closeSubFeatureModal = function () {
    const subModal = document.getElementById('sub-feature-modal');
    if (subModal) subModal.style.display = 'none';
    const settingsModal = document.getElementById('settings-hub-modal');
    if (settingsModal) settingsModal.style.display = 'flex';
};

// ========================================================
// REFER & EARN MODAL
// ========================================================
window.openReferEarnModal = async function () {
    let data = { referral_code: "TRIP-7492", referral_credits: 500, per_invite_bonus: 250 };
    try {
        const token = localStorage.getItem('token');
        const res = await fetch('/api/user/referrals', {
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        if (res.ok) data = await res.json();
    } catch (e) { }

    const content = `
    <div class="modal-content glassmorphism" style="max-width:500px; text-align:center;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
            <button onclick="closeSubFeatureModal()" style="background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; border-radius:8px; padding:4px 10px; font-size:0.8rem; cursor:pointer; display:flex; align-items:center; gap:5px;">
                <i class="fa-solid fa-arrow-left"></i> Back
            </button>
            <h3 style="margin:0; color:#242346; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-gift" style="color:#34335a"></i> Refer & Earn
            </h3>
            <button onclick="closeSubFeatureModal()" style="background:none; border:none; color:#56557b; font-size:1.3rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>

        <div class="refer-earn-box">
            <div style="font-size:2.4rem; margin-bottom:0.4rem;">🎁</div>
            <h4 style="margin:0; font-size:1.2rem; color:#242346;">Invite Friends, Travel for Free</h4>
            <p style="margin:6px 0; color:#5b7ec2; font-size:0.85rem;">
                Share your personal code. You both receive <strong>₹250</strong> when your buddy signs up and explores!
            </p>
            
            <div class="referral-code-pill" onclick="copyReferralCode('${data.referral_code}')" title="Tap to copy">
                <span>${data.referral_code}</span>
                <i class="fa-regular fa-copy"></i>
            </div>
            
            <div style="display:flex; gap:8px; justify-content:center; margin-top:0.8rem;">
                <button onclick="copyReferralCode('${data.referral_code}')" class="btn-small btn-primary" style="flex:1;">
                    <i class="fa-solid fa-copy"></i> Copy Code
                </button>
                <button onclick="shareReferralLink('${data.referral_code}')" class="btn-small" style="flex:1; background:linear-gradient(135deg, #302e5c, #302e5c); color:#242346; border:none;">
                    <i class="fa-solid fa-share-nodes"></i> Share Link
                </button>
            </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.8rem; margin-top:1rem;">
            <div style="background:rgba(48, 46, 92, 0.05); border:1px solid rgba(48, 46, 92, 0.1); border-radius:12px; padding:0.8rem;">
                <div style="font-size:0.75rem; color:#56557b;">Wallet Credits</div>
                <div style="font-size:1.4rem; font-weight:800; color:#5b7ec2;">₹${data.referral_credits}</div>
            </div>
            <div style="background:rgba(48, 46, 92, 0.05); border:1px solid rgba(48, 46, 92, 0.1); border-radius:12px; padding:0.8rem;">
                <div style="font-size:0.75rem; color:#56557b;">Buddies Invited</div>
                <div style="font-size:1.4rem; font-weight:800; color:#5b7ec2;">${data.friends_invited || 2}</div>
            </div>
        </div>
    </div>
    `;
    showSubFeatureModal(content);
};

window.copyReferralCode = function (code) {
    navigator.clipboard.writeText(code).then(() => {
        showAppToast(`Referral Code ${code} copied to clipboard! 📋`, 'success');
    });
};

window.shareReferralLink = function (code) {
    const shareData = {
        title: 'Join me on TripoNext!',
        text: `Hey! Plan dream trips and split travel costs with me on TripoNext. Use my code ${code} for ₹250 free credits!`,
        url: window.location.origin + `/login.html?ref=${code}`
    };
    if (navigator.share) {
        navigator.share(shareData).catch(() => { });
    } else {
        navigator.clipboard.writeText(shareData.url).then(() => {
            showAppToast('Invite link copied! Share it anywhere.', 'success');
        });
    }
};

// ========================================================
// FEEDBACK & RATING MODAL
// ========================================================
let _selectedRating = 5;

window.openFeedbackModal = function () {
    _selectedRating = 5;
    const content = `
    <div class="modal-content glassmorphism" style="max-width:480px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
            <button onclick="closeSubFeatureModal()" style="background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; border-radius:8px; padding:4px 10px; font-size:0.8rem; cursor:pointer; display:flex; align-items:center; gap:5px;">
                <i class="fa-solid fa-arrow-left"></i> Back
            </button>
            <h3 style="margin:0; color:#242346; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-star" style="color:#5b7ec2"></i> Feedback & Rating
            </h3>
            <button onclick="closeSubFeatureModal()" style="background:none; border:none; color:#56557b; font-size:1.3rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>

        <p style="margin:0 0 1rem 0; color:#5b7ec2; font-size:0.85rem; text-align:center;">
            Your feedback shapes TripoNext! How has your travel planning experience been?
        </p>

        <!-- Star Rating -->
        <div class="rating-stars-container" id="stars-row">
            <span class="rating-star-icon active" onclick="setStarRating(1)">★</span>
            <span class="rating-star-icon active" onclick="setStarRating(2)">★</span>
            <span class="rating-star-icon active" onclick="setStarRating(3)">★</span>
            <span class="rating-star-icon active" onclick="setStarRating(4)">★</span>
            <span class="rating-star-icon active" onclick="setStarRating(5)">★</span>
        </div>
        <div id="star-desc" style="text-align:center; color:#5b7ec2; font-size:0.85rem; font-weight:600; margin-bottom:1rem;">
            Excellent! (5/5)
        </div>

        <!-- Feedback Category -->
        <div style="margin-bottom:0.8rem;">
            <label style="font-size:0.78rem; color:#5b7ec2; display:block; margin-bottom:4px;">Category</label>
            <select id="feedback-cat" style="width:100%; padding:0.65rem 0.8rem; border-radius:10px; background:#dce4f6; border:1px solid rgba(48, 46, 92, 0.15); color:#242346; outline:none;">
                <option value="Overall App Experience">Overall App Experience</option>
                <option value="AI Itinerary Generator">AI Itinerary Generator</option>
                <option value="Hotel & Cab Bookings">Hotel & Cab Bookings</option>
                <option value="Find Buddies Feature">Find Buddies Feature</option>
                <option value="Report an Issue or Bug">Report an Issue or Bug</option>
                <option value="New Feature Request">New Feature Request</option>
            </select>
        </div>

        <!-- Comments Textarea -->
        <div style="margin-bottom:1rem;">
            <label style="font-size:0.78rem; color:#5b7ec2; display:block; margin-bottom:4px;">Your Comments & Suggestions</label>
            <textarea id="feedback-comments" rows="3" placeholder="Tell us what you loved or what we can improve..." style="width:100%; padding:0.7rem; border-radius:10px; background:rgba(48, 46, 92, 0.06); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; outline:none; resize:none; font-family:inherit;"></textarea>
        </div>

        <button onclick="submitUserFeedback()" class="btn-primary" style="width:100%; padding:0.75rem; border-radius:12px; font-weight:700; border:none; cursor:pointer;">
            <i class="fa-solid fa-paper-plane"></i> Submit Feedback
        </button>
    </div>
    `;
    showSubFeatureModal(content);
};

window.setStarRating = function (rating) {
    _selectedRating = rating;
    const stars = document.querySelectorAll('#stars-row .rating-star-icon');
    stars.forEach((star, idx) => {
        if (idx < rating) star.classList.add('active');
        else star.classList.remove('active');
    });
    const labels = ["Poor (1/5)", "Fair (2/5)", "Good (3/5)", "Very Good (4/5)", "Excellent (5/5)"];
    document.getElementById('star-desc').textContent = labels[rating - 1];
};

window.submitUserFeedback = async function () {
    const category = document.getElementById('feedback-cat').value;
    const comment = document.getElementById('feedback-comments').value.trim();
    const user = JSON.parse(localStorage.getItem('user')) || { name: 'Traveler' };

    try {
        await fetch('/api/feedback', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: user.name,
                rating: _selectedRating,
                category,
                comment
            })
        });
    } catch (e) {
        console.warn('Feedback saved locally fallback:', e);
    }

    showAppToast('Thank you! Your feedback has been recorded.', 'success');
    closeSubFeatureModal();
};

// ========================================================
// OFFERS & DISCOUNTS MODAL
// ========================================================
window.openOffersModal = async function () {
    let offers = [
        { code: 'AIRFLY25', title: 'Flat 25% OFF Flights', desc: 'Up to ₹2,500 on all domestic & intl routes.', type: 'flight' },
        { code: 'STAYLUXE', title: 'Flat ₹1,500 OFF Hotels', desc: 'Valid on 4-star & 5-star luxury resorts.', type: 'hotel' },
        { code: 'CABSAFE', title: '20% OFF Cabs', desc: 'Instant discount on city & outstation cabs.', type: 'cab' },
        { code: 'BUSWAY150', title: 'Flat ₹150 OFF Volvo Buses', desc: 'Save on all AC Volvo sleeper bus seats.', type: 'bus' },
        { code: 'TRIPNEXT500', title: '₹500 Welcome Voucher', desc: 'Special signup bonus voucher across any booking.', type: 'general' }
    ];

    try {
        const res = await fetch('/api/offers');
        if (res.ok) {
            const json = await res.json();
            if (json.offers) offers = json.offers;
        }
    } catch (e) { }

    let cardsHTML = '';
    offers.forEach(o => {
        const icon = o.type === 'flight' ? 'fa-plane' : o.type === 'hotel' ? 'fa-hotel' : o.type === 'cab' ? 'fa-taxi' : o.type === 'bus' ? 'fa-bus' : 'fa-tag';
        cardsHTML += `
        <div class="offer-coupon-card">
            <div>
                <div style="font-weight:700; color:#242346; font-size:0.95rem; display:flex; align-items:center; gap:6px;">
                    <i class="fa-solid ${icon}" style="color:var(--primary)"></i> ${o.title}
                </div>
                <div style="font-size:0.78rem; color:#56557b; margin:3px 0;">${o.desc}</div>
                <span style="background:rgba(48, 46, 92, 0.06); border:1px solid rgba(48, 46, 92, 0.12); padding:2px 8px; border-radius:6px; font-family:monospace; font-weight:700; color:#5b7ec2; font-size:0.8rem;">
                    ${o.code}
                </span>
            </div>
            <button onclick="copyOfferCode('${o.code}')" style="background:var(--primary); color:#242346; border:none; padding:0.45rem 0.9rem; border-radius:8px; font-weight:600; font-size:0.75rem; cursor:pointer;">
                Copy Code
            </button>
        </div>
        `;
    });

    const content = `
    <div class="modal-content glassmorphism" style="max-width:520px; max-height:85vh; overflow-y:auto;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
            <button onclick="closeSubFeatureModal()" style="background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; border-radius:8px; padding:4px 10px; font-size:0.8rem; cursor:pointer; display:flex; align-items:center; gap:5px;">
                <i class="fa-solid fa-arrow-left"></i> Back
            </button>
            <h3 style="margin:0; color:#242346; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-percent" style="color:#5b7ec2"></i> Exclusive Travel Deals & Coupons
            </h3>
            <button onclick="closeSubFeatureModal()" style="background:none; border:none; color:#56557b; font-size:1.3rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>
        <div style="margin-bottom:0.8rem; font-size:0.82rem; color:#5b7ec2;">
            Apply these verified coupon codes during checkout in our Bookings Hub to save big!
        </div>
        ${cardsHTML}
    </div>
    `;
    showSubFeatureModal(content);
};

window.copyOfferCode = function (code) {
    navigator.clipboard.writeText(code).then(() => {
        showAppToast(`Promo Code ${code} copied! Applied to your booking. 🎟️`, 'success');
    });
};

// ========================================================
// HELP & SUPPORT MODAL
// ========================================================
window.openHelpSupportModal = async function () {
    let faqs = [
        { q: "How do I cancel or reschedule my hotel or flight booking?", a: "Go to Profile > My Trips or Bookings Hub, select the booking, and tap 'Cancel Booking'. Free cancellations are processed automatically within 2-4 business days." },
        { q: "How does Offline Mode work without internet?", a: "When you have internet, save any plan. The app stores all details locally on your phone so you can view it even in airplane mode." },
        { q: "How do I clear cached offline trips if old data is showing?", a: "Open Profile > Offline Mode & Cache Manager, and tap 'Clear Offline Cache'. This purges all old cached records and syncs fresh data from the cloud." },
        { q: "How does the Refer and Earn program reward me?", a: "Share your referral code. When your friend joins, both of you get ₹250 wallet credits instantly." }
    ];

    try {
        const res = await fetch('/api/support/faqs');
        if (res.ok) {
            const json = await res.json();
            if (json.faqs) faqs = json.faqs;
        }
    } catch (e) { }

    let subModal = document.getElementById('sub-feature-modal');
    if (!subModal) {
        subModal = document.createElement('div');
        subModal.id = 'sub-feature-modal';
        subModal.className = 'modal-overlay';
        document.body.appendChild(subModal);
    }

    let faqHTML = '';
    faqs.forEach((f, idx) => {
        faqHTML += `
        <div style="background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.08); border-radius:12px; padding:0.8rem 1rem; margin-bottom:0.6rem;">
            <div style="font-weight:600; color:#242346; font-size:0.88rem; cursor:pointer; display:flex; justify-content:space-between; align-items:center;" onclick="this.nextElementSibling.style.display = this.nextElementSibling.style.display === 'none' ? 'block' : 'none'">
                <span>❓ ${f.q}</span>
                <i class="fa-solid fa-chevron-down" style="font-size:0.75rem; color:#56557b;"></i>
            </div>
            <div style="display:none; margin-top:0.5rem; font-size:0.8rem; color:#5b7ec2; line-height:1.45; border-top:1px solid rgba(48, 46, 92, 0.06); padding-top:0.4rem;">
                ${f.a}
            </div>
        </div>
        `;
    });

    const content = `
    <div class="modal-content glassmorphism" style="max-width:540px; max-height:85vh; overflow-y:auto;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
            <button onclick="closeSubFeatureModal()" style="background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; border-radius:8px; padding:4px 10px; font-size:0.8rem; cursor:pointer; display:flex; align-items:center; gap:5px;">
                <i class="fa-solid fa-arrow-left"></i> Back
            </button>
            <h3 style="margin:0; color:#242346; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-headset" style="color:#34335a"></i> Help & Support Center
            </h3>
            <button onclick="closeSubFeatureModal()" style="background:none; border:none; color:#56557b; font-size:1.3rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>

        <!-- 24/7 Support Channels -->
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.8rem; margin-bottom:1.2rem;">
            <div onclick="closeSubFeatureModal(); toggleChatbot();" style="background:rgba(48, 46, 92, 0.1); border:1px solid rgba(48, 46, 92, 0.25); border-radius:14px; padding:1rem; text-align:center; cursor:pointer;">
                <i class="fa-solid fa-robot" style="font-size:1.6rem; color:#5b7ec2; margin-bottom:6px;"></i>
                <div style="font-weight:700; color:#242346; font-size:0.9rem;">AI Travel Assistant</div>
                <div style="font-size:0.75rem; color:#56557b;">Instant 24x7 Answers</div>
            </div>
            <a href="mailto:support@triponext.com?subject=TripoNext%20Support%20Request" style="background:rgba(48, 46, 92, 0.1); border:1px solid rgba(48, 46, 92, 0.25); border-radius:14px; padding:1rem; text-align:center; text-decoration:none; cursor:pointer;">
                <i class="fa-regular fa-envelope" style="font-size:1.6rem; color:#34335a; margin-bottom:6px;"></i>
                <div style="font-weight:700; color:#242346; font-size:0.9rem;">Email Support</div>
                <div style="font-size:0.75rem; color:#56557b;">support@triponext.com</div>
            </a>
        </div>

        <h4 style="margin:0 0 0.6rem 0; font-size:0.95rem; color:#242346;">Frequently Asked Questions</h4>
        ${faqHTML}

        <!-- Quick Ticket Form -->
        <div style="margin-top:1.2rem; background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.08); border-radius:14px; padding:1rem;">
            <div style="font-weight:700; color:#242346; font-size:0.9rem; margin-bottom:0.6rem;">Send Support Message</div>
            <input type="text" id="ticket-subject" placeholder="Issue Subject (e.g., Booking problem)" style="width:100%; padding:0.6rem; border-radius:8px; background:rgba(48, 46, 92, 0.06); border:1px solid rgba(48, 46, 92, 0.12); color:#242346; margin-bottom:0.6rem; outline:none; font-size:0.85rem;">
            <textarea id="ticket-message" rows="2" placeholder="Describe how we can help you..." style="width:100%; padding:0.6rem; border-radius:8px; background:rgba(48, 46, 92, 0.06); border:1px solid rgba(48, 46, 92, 0.12); color:#242346; outline:none; resize:none; font-family:inherit; font-size:0.85rem; margin-bottom:0.6rem;"></textarea>
            <button onclick="submitSupportTicket()" class="btn-small btn-primary" style="width:100%;">
                <i class="fa-solid fa-paper-plane"></i> Submit Support Ticket
            </button>
        </div>
    </div>
    `;
    showSubFeatureModal(content);
};

window.submitSupportTicket = async function () {
    const subject = document.getElementById('ticket-subject').value.trim();
    const message = document.getElementById('ticket-message').value.trim();
    if (!message) {
        showAppToast('Please enter your support message.', 'error');
        return;
    }
    const user = JSON.parse(localStorage.getItem('user')) || { name: 'Traveler', email: 'user@triponext.com' };

    try {
        await fetch('/api/support/ticket', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: user.name, email: user.email, subject, message })
        });
    } catch (e) { }

    showAppToast('Support Ticket submitted! Our team will respond shortly. 💬', 'success');
    closeSubFeatureModal();
};

// ==========================================
// LEGAL / POLICY MODALS (Privacy Policy & Terms)
// ==========================================
window.openPrivacyModal = function () {
    const content = `
    <div class="modal-content glassmorphism" style="max-width:560px; max-height:85vh; overflow-y:auto; border-radius:18px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem; border-bottom:1px solid rgba(48, 46, 92, 0.08); padding-bottom:0.8rem;">
            <button onclick="closeSubFeatureModal()" style="background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; border-radius:8px; padding:4px 10px; font-size:0.8rem; cursor:pointer; display:flex; align-items:center; gap:5px;">
                <i class="fa-solid fa-arrow-left"></i> Back
            </button>
            <h3 style="margin:0; color:#242346; display:flex; align-items:center; gap:8px; font-size:1.25rem;">
                <i class="fa-solid fa-shield-halved" style="color:#5b7ec2"></i> TripoNext Privacy Policy
            </h3>
            <button onclick="closeSubFeatureModal()" style="background:none; border:none; color:#56557b; font-size:1.3rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>
        <div style="font-size:0.88rem; color:#5b7ec2; line-height:1.6; display:flex; flex-direction:column; gap:0.9rem;">
            <p style="margin:0;"><strong>Last Updated:</strong> October 2026</p>
            <div style="background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.08); border-radius:10px; padding:0.8rem;">
                <h4 style="margin:0 0 0.4rem 0; color:#5b7ec2;"><i class="fa-solid fa-lock" style="margin-right:6px;"></i> 1. Your Personal Data Stays Yours</h4>
                <p style="margin:0;">TripoNext never sells your personal travel information or location data to third parties. All your saved trips, budget sheets, and packing preferences are stored locally in your browser and synchronized securely with encrypted SQLite servers.</p>
            </div>
            <div style="background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.08); border-radius:10px; padding:0.8rem;">
                <h4 style="margin:0 0 0.4rem 0; color:#34335a;"><i class="fa-solid fa-wifi" style="margin-right:6px;"></i> 2. Offline Mode & Local Storage</h4>
                <p style="margin:0;">To provide offline travel access during airplane rides and remote mountain areas, the app stores itineraries in your browser's IndexedDB and localStorage cache. You can wipe this data anytime from Profile &gt; Offline Cache Manager.</p>
            </div>
            <div style="background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.08); border-radius:10px; padding:0.8rem;">
                <h4 style="margin:0 0 0.4rem 0; color:#df8a6c;"><i class="fa-solid fa-handshake" style="margin-right:6px;"></i> 3. Community & Buddy Chat Privacy</h4>
                <p style="margin:0;">Public posts on the Community feed are visible to fellow travelers. Private buddy chat messages are direct and protected with authenticated session tokens.</p>
            </div>
        </div>
        <div style="margin-top:1.2rem; text-align:right;">
            <button onclick="closeSubFeatureModal()" class="btn" style="background:linear-gradient(135deg,var(--primary),var(--primary-hover)); color:#242346; border:none; padding:0.6rem 1.4rem; border-radius:10px; cursor:pointer; font-weight:600;">
                <i class="fa-solid fa-check"></i> Got It
            </button>
        </div>
    </div>
    `;
    showSubFeatureModal(content);
};

window.openTermsModal = function () {
    const content = `
    <div class="modal-content glassmorphism" style="max-width:560px; max-height:85vh; overflow-y:auto; border-radius:18px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem; border-bottom:1px solid rgba(48, 46, 92, 0.08); padding-bottom:0.8rem;">
            <button onclick="closeSubFeatureModal()" style="background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; border-radius:8px; padding:4px 10px; font-size:0.8rem; cursor:pointer; display:flex; align-items:center; gap:5px;">
                <i class="fa-solid fa-arrow-left"></i> Back
            </button>
            <h3 style="margin:0; color:#242346; display:flex; align-items:center; gap:8px; font-size:1.25rem;">
                <i class="fa-solid fa-file-contract" style="color:#df8a6c"></i> TripoNext Terms of Service
            </h3>
            <button onclick="closeSubFeatureModal()" style="background:none; border:none; color:#56557b; font-size:1.3rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>
        <div style="font-size:0.88rem; color:#5b7ec2; line-height:1.6; display:flex; flex-direction:column; gap:0.9rem;">
            <p style="margin:0;"><strong>Effective Date:</strong> October 2026</p>
            <div style="background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.08); border-radius:10px; padding:0.8rem;">
                <h4 style="margin:0 0 0.4rem 0; color:#df8a6c;"><i class="fa-solid fa-ticket" style="margin-right:6px;"></i> 1. Smart Bookings & Vouchers</h4>
                <p style="margin:0;">Bookings made via the in-app Bookings Hub generate digital confirmation vouchers and e-tickets. Cancellations and refunds adhere to partner operator rules and can be managed directly in the My Trips portal.</p>
            </div>
            <div style="background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.08); border-radius:10px; padding:0.8rem;">
                <h4 style="margin:0 0 0.4rem 0; color:#5b7ec2;"><i class="fa-solid fa-robot" style="margin-right:6px;"></i> 2. AI Travel Plan Disclaimers</h4>
                <p style="margin:0;">The AI Magic Trip Planner suggests real routes, local attractions, and estimated costs. Travelers are encouraged to verify seasonal opening hours and weather warnings before departing.</p>
            </div>
            <div style="background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.08); border-radius:10px; padding:0.8rem;">
                <h4 style="margin:0 0 0.4rem 0; color:#5b7ec2;"><i class="fa-solid fa-users" style="margin-right:6px;"></i> 3. Community Safety & Verification</h4>
                <p style="margin:0;">When connecting with travel buddies, verify member badges and coordinate group meetups in public hubs. Disrespectful behavior or spam will result in immediate suspension.</p>
            </div>
        </div>
        <div style="margin-top:1.2rem; text-align:right;">
            <button onclick="closeSubFeatureModal()" class="btn" style="background:linear-gradient(135deg,var(--primary),var(--primary-hover)); color:#242346; border:none; padding:0.6rem 1.4rem; border-radius:10px; cursor:pointer; font-weight:600;">
                <i class="fa-solid fa-check"></i> Accept & Continue
            </button>
        </div>
    </div>
    `;
    showSubFeatureModal(content);
};

// ========================================================
// OFFLINE MANAGER & CACHE CLEARING
// (Solves: "Offine wala mein data dikha rha hai Isha change krna hai")
// ========================================================
window.openOfflineManager = function () {
    const isOnline = navigator.onLine;
    const localTrips = window.tnGetUserStorage ? window.tnGetUserStorage('localTrips', []) : [];

    const content = `
    <div class="modal-content glassmorphism" style="max-width:480px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
            <button onclick="closeSubFeatureModal()" style="background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; border-radius:8px; padding:4px 10px; font-size:0.8rem; cursor:pointer; display:flex; align-items:center; gap:5px;">
                <i class="fa-solid fa-arrow-left"></i> Back
            </button>
            <h3 style="margin:0; color:#242346; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-wifi" style="color:var(--primary)"></i> Offline Mode & Cache Manager
            </h3>
            <button onclick="closeSubFeatureModal()" style="background:none; border:none; color:#56557b; font-size:1.3rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>

        <div class="offline-status-card ${isOnline ? 'is-online' : ''}">
            <div style="display:flex; align-items:center; gap:10px;">
                <i class="fa-solid ${isOnline ? 'fa-signal' : 'fa-plane-slash'}" style="font-size:1.4rem; color:${isOnline ? '#34335a' : '#302e5c'};"></i>
                <div>
                    <div style="font-weight:700; color:#242346;">Network Status: ${isOnline ? 'Connected (Online)' : 'No Internet (Offline)'}</div>
                    <div style="font-size:0.75rem; color:#56557b;">${isOnline ? 'Live cloud sync active with servers' : 'Serving only explicitly saved itineraries'}</div>
                </div>
            </div>
        </div>

        <div style="background:rgba(48, 46, 92, 0.03); border:1px solid rgba(48, 46, 92, 0.08); border-radius:14px; padding:1rem; margin-bottom:1rem;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.6rem;">
                <span style="font-size:0.85rem; color:#5b7ec2;">Cached Offline Trips</span>
                <span style="background:rgba(141, 185, 240, 0.2); color:var(--primary); font-weight:700; padding:2px 8px; border-radius:10px; font-size:0.8rem;">
                    ${localTrips.length} Saved
                </span>
            </div>
            <p style="margin:0; font-size:0.78rem; color:#56557b; line-height:1.4;">
                TripoNext allows viewing saved itineraries without cellular connectivity. If old test trips or stale data are displaying, purge the offline cache below.
            </p>
        </div>

        <div style="display:flex; flex-direction:column; gap:0.6rem;">
            <button onclick="clearOfflineCache()" style="background:rgba(141, 185, 240, 0.15); border:1px solid rgba(141, 185, 240, 0.35); color:#e89a7e; padding:0.75rem; border-radius:12px; font-weight:700; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px;">
                <i class="fa-solid fa-trash-can"></i> Clear All Offline Cached Data
            </button>
            <button onclick="closeSubFeatureModal()" class="btn-small" style="background:rgba(48, 46, 92, 0.1); color:#242346; border:none; padding:0.7rem; border-radius:12px; cursor:pointer;">
                Done
            </button>
        </div>
    </div>
    `;
    showSubFeatureModal(content);
};

window.clearOfflineCache = function () {
    // 1. Purge current user's isolated offline cache (never touches other accounts)
    if (window.tnRemoveUserStorage) {
        window.tnRemoveUserStorage('localTrips');
        window.tnRemoveUserStorage('tripExpenses');
    } else {
        localStorage.removeItem('localTrips');
        localStorage.removeItem('tripExpenses');
    }

    // 2. Clear Service Worker cache if supported
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ action: 'CLEAR_OFFLINE_CACHE' });
    }
    if ('caches' in window) {
        caches.keys().then(keys => {
            keys.forEach(k => caches.delete(k));
        });
    }

    showAppToast('Offline cached data cleared! Fresh data will load now. 🧹', 'success');

    const subModal = document.getElementById('sub-feature-modal');
    if (subModal) subModal.style.display = 'none';

    // If on mytrips.html, reload trips
    if (typeof loadTrips === 'function') {
        loadTrips();
    }
};

// ========================================================
// TRAVEL & TRANSIT BOOKINGS HUB (Hotels, Cabs, Flights, Buses)
// ========================================================
let _currentBookingTab = 'hotels';

window.openBookingsHub = function (activeTab = 'hotels') {
    if (window.hideDestinationAutocomplete) window.hideDestinationAutocomplete();
    _currentBookingTab = activeTab;
    let modal = document.getElementById('bookings-hub-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'bookings-hub-modal';
        modal.className = 'booking-hub-modal';
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
    <div class="booking-modal-content">
        <!-- Header -->
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
            <h3 style="margin:0; color:#242346; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-plane-departure" style="color:var(--primary)"></i> Travel & Bookings Hub
            </h3>
            <button onclick="closeBookingsHub()" style="background:none; border:none; color:#56557b; font-size:1.3rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>

        <!-- 5 Transit & Bookings Tabs -->
        <div class="booking-nav-tabs">
            <button class="booking-tab-btn ${_currentBookingTab === 'hotels' ? 'active' : ''}" onclick="switchBookingTab('hotels')">
                <i class="fa-solid fa-hotel"></i>
                <span>Hotels</span>
            </button>
            <button class="booking-tab-btn ${_currentBookingTab === 'cabs' ? 'active' : ''}" onclick="switchBookingTab('cabs')">
                <i class="fa-solid fa-taxi"></i>
                <span>Cabs</span>
            </button>
            <button class="booking-tab-btn ${_currentBookingTab === 'flights' ? 'active' : ''}" onclick="switchBookingTab('flights')">
                <i class="fa-solid fa-plane"></i>
                <span>Flights</span>
            </button>
            <button class="booking-tab-btn ${_currentBookingTab === 'buses' ? 'active' : ''}" onclick="switchBookingTab('buses')">
                <i class="fa-solid fa-bus"></i>
                <span>Buses</span>
            </button>
            <button class="booking-tab-btn ${_currentBookingTab === 'my-bookings' ? 'active' : ''}" onclick="switchBookingTab('my-bookings')">
                <i class="fa-solid fa-ticket" style="color: #5b7ec2;"></i>
                <span>My Bookings</span>
            </button>
        </div>

        <!-- Tab Content Container -->
        <div id="booking-tab-content">
            <div style="text-align:center; padding:2rem; color:#56557b;">
                <i class="fa-solid fa-spinner fa-spin" style="font-size:2rem; color:var(--primary);"></i>
                <div style="margin-top:8px;">Fetching best travel fares...</div>
            </div>
        </div>
    </div>
    `;

    modal.style.display = 'flex';
    renderBookingTabContent(_currentBookingTab);
};

window.closeBookingsHub = function () {
    const modal = document.getElementById('bookings-hub-modal');
    if (modal) modal.style.display = 'none';
};

window.switchBookingTab = function (tab) {
    _currentBookingTab = tab;
    const buttons = document.querySelectorAll('.booking-tab-btn');
    buttons.forEach(btn => btn.classList.remove('active'));
    if (event && event.currentTarget) event.currentTarget.classList.add('active');
    renderBookingTabContent(tab);
};

function tnFutureIsoDate(daysOffset = 1) {
    const d = new Date(Date.now() + daysOffset * 86400000);
    return d.toISOString().split('T')[0];
}

function tnFutureIsoDateTime(daysOffset = 1, hour = 9) {
    const d = new Date(Date.now() + daysOffset * 86400000);
    d.setHours(hour, 0, 0, 0);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

function tnCalcNights(checkin, checkout) {
    if (!checkin || !checkout) return 1;
    const diff = Math.round((new Date(checkout) - new Date(checkin)) / 86400000);
    return diff > 0 ? diff : 1;
}

async function renderBookingTabContent(tab) {
    const container = document.getElementById('booking-tab-content');
    if (!container) return;
    const originVal = (document.getElementById('origin-input')?.value.trim()) || (window.tnGetUserStorage && window.tnGetUserStorage('triponext_user_origin', '')) || 'Delhi';
    const destVal = (document.getElementById('destination-input')?.value.trim()) || 'Manali';

    if (tab === 'my-bookings') {
        container.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem; flex-wrap:wrap; gap:8px;">
            <div>
                <h4 style="margin:0; color:#242346; display:flex; align-items:center; gap:8px;">
                    <i class="fa-solid fa-receipt" style="color:#5b7ec2;"></i> My Bookings &amp; Saved Requests
                </h4>
                <span style="font-size:0.8rem; color:#56557b;">Share details or download PDF vouchers anytime</span>
            </div>
            <button onclick="switchBookingTab('hotels')" class="btn-small btn-primary" style="padding:0.4rem 0.8rem; border-radius:8px; font-size:0.8rem;">
                <i class="fa-solid fa-plus"></i> New Booking
            </button>
        </div>
        <div id="hub-my-bookings-list" class="active-bookings-grid">
            <div style="text-align:center; padding:2rem; color:#56557b;">
                <i class="fa-solid fa-spinner fa-spin fa-2x"></i>
                <p style="margin-top:8px;">Loading your bookings...</p>
            </div>
        </div>
        `;
        if (typeof renderActiveBookings === 'function') {
            renderActiveBookings('hub-my-bookings-list');
        }
        return;
    }

    if (tab === 'hotels') {
        container.innerHTML = `
        <div class="booking-filter-bar tn-booking-grid">
            <div class="tn-bfield">
                <label for="hotel-city-input">Destination City</label>
                <input type="text" id="hotel-city-input" class="booking-filter-input" placeholder="City / Destination" value="${(window.tnEscapeHtml || String)(destVal)}">
            </div>
            <div class="tn-bfield">
                <label for="hotel-checkin-input">Check-in</label>
                <input type="date" id="hotel-checkin-input" class="booking-filter-input" value="${tnFutureIsoDate(2)}">
            </div>
            <div class="tn-bfield">
                <label for="hotel-checkout-input">Check-out</label>
                <input type="date" id="hotel-checkout-input" class="booking-filter-input" value="${tnFutureIsoDate(4)}">
            </div>
            <div class="tn-bfield">
                <label for="hotel-guests-input">Guests</label>
                <input type="number" id="hotel-guests-input" class="booking-filter-input" min="1" max="12" value="2">
            </div>
            <button onclick="fetchHotelResults()" class="btn-primary" style="padding:0.65rem 1.2rem; border-radius:10px; border:none; cursor:pointer; height:42px;">
                <i class="fa-solid fa-magnifying-glass"></i> Search
            </button>
        </div>
        <div id="hotels-results-list">
            <div style="text-align:center; padding:1.5rem; color:#56557b;"><i class="fa-solid fa-spinner fa-spin"></i> Loading hotels...</div>
        </div>
        `;
        fetchHotelResults();
    }
    else if (tab === 'cabs') {
        container.innerHTML = `
        <div class="booking-filter-bar tn-booking-grid">
            <div class="tn-bfield">
                <label for="cab-pickup-input">Pickup Location</label>
                <input type="text" id="cab-pickup-input" class="booking-filter-input" placeholder="From / Pickup" value="${(window.tnEscapeHtml || String)(originVal)}">
            </div>
            <div class="tn-bfield">
                <label for="cab-drop-input">Drop Location</label>
                <input type="text" id="cab-drop-input" class="booking-filter-input" placeholder="To / Drop" value="${(window.tnEscapeHtml || String)(destVal)}">
            </div>
            <div class="tn-bfield">
                <label for="cab-datetime-input">Pickup Date &amp; Time</label>
                <input type="datetime-local" id="cab-datetime-input" class="booking-filter-input" value="${tnFutureIsoDateTime(1, 9)}">
            </div>
            <div class="tn-bfield">
                <label for="cab-passengers-input">Passengers</label>
                <input type="number" id="cab-passengers-input" class="booking-filter-input" min="1" max="8" value="2">
            </div>
            <button onclick="fetchCabResults()" class="btn-primary" style="padding:0.65rem 1.2rem; border-radius:10px; border:none; cursor:pointer; height:42px;">
                <i class="fa-solid fa-magnifying-glass"></i> Find Cabs
            </button>
        </div>
        <div id="cabs-results-list">
            <div style="text-align:center; padding:1.5rem; color:#56557b;"><i class="fa-solid fa-spinner fa-spin"></i> Checking cab estimates...</div>
        </div>
        `;
        fetchCabResults();
    }
    else if (tab === 'flights') {
        container.innerHTML = `
        <div class="booking-filter-bar tn-booking-grid">
            <div class="tn-bfield">
                <label for="flight-from-input">From</label>
                <input type="text" id="flight-from-input" class="booking-filter-input" placeholder="From (e.g. DEL)" value="${(window.tnEscapeHtml || String)(originVal)}">
            </div>
            <div class="tn-bfield">
                <label for="flight-to-input">To</label>
                <input type="text" id="flight-to-input" class="booking-filter-input" placeholder="To (e.g. BOM)" value="${(window.tnEscapeHtml || String)(destVal)}">
            </div>
            <div class="tn-bfield">
                <label for="flight-depart-input">Depart Date</label>
                <input type="date" id="flight-depart-input" class="booking-filter-input" value="${tnFutureIsoDate(3)}">
            </div>
            <div class="tn-bfield">
                <label for="flight-return-input">Return (Optional)</label>
                <input type="date" id="flight-return-input" class="booking-filter-input" value="">
            </div>
            <div class="tn-bfield">
                <label for="flight-pax-input">Passengers</label>
                <input type="number" id="flight-pax-input" class="booking-filter-input" min="1" max="9" value="1">
            </div>
            <button onclick="fetchFlightResults()" class="btn-primary" style="padding:0.65rem 1.2rem; border-radius:10px; border:none; cursor:pointer; height:42px;">
                <i class="fa-solid fa-plane"></i> Search
            </button>
        </div>
        <div id="flights-results-list">
            <div style="text-align:center; padding:1.5rem; color:#56557b;"><i class="fa-solid fa-spinner fa-spin"></i> Checking flight estimates...</div>
        </div>
        `;
        fetchFlightResults();
    }
    else if (tab === 'buses') {
        container.innerHTML = `
        <div class="booking-filter-bar tn-booking-grid">
            <div class="tn-bfield">
                <label for="bus-from-input">From City</label>
                <input type="text" id="bus-from-input" class="booking-filter-input" placeholder="From City" value="${(window.tnEscapeHtml || String)(originVal)}">
            </div>
            <div class="tn-bfield">
                <label for="bus-to-input">To City</label>
                <input type="text" id="bus-to-input" class="booking-filter-input" placeholder="To City" value="${(window.tnEscapeHtml || String)(destVal)}">
            </div>
            <div class="tn-bfield">
                <label for="bus-date-input">Travel Date</label>
                <input type="date" id="bus-date-input" class="booking-filter-input" value="${tnFutureIsoDate(2)}">
            </div>
            <div class="tn-bfield">
                <label for="bus-seats-input">Seats</label>
                <input type="number" id="bus-seats-input" class="booking-filter-input" min="1" max="6" value="1">
            </div>
            <button onclick="fetchBusResults()" class="btn-primary" style="padding:0.65rem 1.2rem; border-radius:10px; border:none; cursor:pointer; height:42px;">
                <i class="fa-solid fa-bus"></i> Find Buses
            </button>
        </div>
        <div id="buses-results-list">
            <div style="text-align:center; padding:1.5rem; color:#56557b;"><i class="fa-solid fa-spinner fa-spin"></i> Checking bus estimates...</div>
        </div>
        `;
        fetchBusResults();
    }
}

// ========================================================
// REALISTIC AUTHENTIC CATALOGS & PAYMENT GATEWAY SYSTEM
// ========================================================
function getFallbackHotels(city = 'Manali') {
    const cleanCity = (city || 'Manali').trim();
    return [
        {
            id: 'htl-1',
            name: `Taj Gateway & Suites ${cleanCity}`,
            city: cleanCity,
            rating: 4.8,
            reviewsCount: 740,
            pricePerNight: 4899,
            currency: 'INR',
            stars: 5,
            tag: '5-Star Luxury',
            amenities: ['Free High-Speed WiFi', 'Infinity Pool', 'Complimentary Breakfast', 'Scenic View', 'Spa'],
            address: `Near City Heritage Quarter, ${cleanCity}`
        },
        {
            id: 'htl-2',
            name: `Zostel & Backpacker Hostel ${cleanCity}`,
            city: cleanCity,
            rating: 4.7,
            reviewsCount: 1420,
            pricePerNight: 999,
            currency: 'INR',
            stars: 3,
            tag: 'Backpacker Favorite',
            amenities: ['Free High-Speed WiFi', 'Co-working Cafe', 'Community Lounge', 'Bonfire Nights'],
            address: `Old Town Ridge, ${cleanCity}`
        },
        {
            id: 'htl-3',
            name: `Radisson Blu Hotel & Resort ${cleanCity}`,
            city: cleanCity,
            rating: 4.7,
            reviewsCount: 680,
            pricePerNight: 3599,
            currency: 'INR',
            stars: 4,
            tag: 'Top Rated Value',
            amenities: ['Free WiFi', 'Rooftop Sunset Lounge', 'Airport Shuttle', 'King Bed', 'AC'],
            address: `Central Promenade, ${cleanCity}`
        },
        {
            id: 'htl-4',
            name: `Lemon Tree Premier ${cleanCity}`,
            city: cleanCity,
            rating: 4.6,
            reviewsCount: 480,
            pricePerNight: 2799,
            currency: 'INR',
            stars: 4,
            tag: 'Modern Comfort',
            amenities: ['Citrus Cafe', 'Soundproof Rooms', 'Free Buffet Breakfast', 'Gym'],
            address: `Main Boulevard, ${cleanCity}`
        }
    ];
}

function getFallbackCabs(pickup = 'Airport', drop = 'City Center') {
    return [
        { id: 'cab-mini', category: 'Economy Go', vehicle: 'Maruti WagonR / Swift', icon: 'fa-taxi', badgeColor: '#34335a', capacity: '4 Seats (Small Bag)', eta: '3-5 mins away', perKm: 14, estimatedFare: 449, tag: 'Most Affordable' },
        { id: 'cab-sedan', category: 'Comfort Sedan', vehicle: 'Maruti Dzire / Honda Amaze', icon: 'fa-car-side', badgeColor: '#34335a', capacity: '4 Seats (2 Large Bags)', eta: '4 mins away', perKm: 18, estimatedFare: 689, tag: 'Top Comfort' },
        { id: 'cab-suv', category: 'Prime SUV', vehicle: 'Toyota Innova Crysta / Ertiga', icon: 'fa-van-shuttle', badgeColor: '#302e5c', capacity: '6-7 Seats (4 Bags)', eta: '7 mins away', perKm: 24, estimatedFare: 1199, tag: 'Group & Luggage' },
        { id: 'cab-luxury', category: 'Executive Luxury', vehicle: 'Mercedes-Benz C-Class / Audi A4', icon: 'fa-crown', badgeColor: '#34335a', capacity: '4 Seats (VIP Chauffeur)', eta: '12 mins away', perKm: 45, estimatedFare: 2899, tag: 'VIP Experience' }
    ];
}

function getFallbackFlights(from = 'DEL', to = 'BOM') {
    const origin = (from || 'DEL').toUpperCase();
    const destination = (to || 'BOM').toUpperCase();
    return [
        { id: 'flt-1', airline: 'IndiGo Airlines', flightNumber: '6E-2041', origin, destination, departureTime: '06:15 AM', arrivalTime: '08:30 AM', duration: '2h 15m (Non-stop)', price: 4299, stops: 'Direct', baggage: '15kg Check-in + 7kg Cabin', tag: 'Fastest Non-stop' },
        { id: 'flt-2', airline: 'Air India', flightNumber: 'AI-805', origin, destination, departureTime: '09:40 AM', arrivalTime: '11:55 AM', duration: '2h 15m (Non-stop)', price: 5199, stops: 'Direct', baggage: '20kg Check-in + Free Hot Meals', tag: 'Complimentary Meals' },
        { id: 'flt-3', airline: 'Vistara (Tata & SIA)', flightNumber: 'UK-955', origin, destination, departureTime: '02:30 PM', arrivalTime: '04:45 PM', duration: '2h 15m (Non-stop)', price: 5899, stops: 'Direct', baggage: 'Premium Economy Available', tag: 'Top Rated Airline' },
        { id: 'flt-4', airline: 'Akasa Air', flightNumber: 'QP-1304', origin, destination, departureTime: '08:10 PM', arrivalTime: '10:25 PM', duration: '2h 15m (Non-stop)', price: 3899, stops: 'Direct', baggage: '15kg Check-in included', tag: 'Night Saver Fare' }
    ];
}

function getFallbackBuses(from = 'Delhi', to = 'Manali') {
    return [
        { id: 'bus-1', operator: 'Zingbus Electric & Multi-Axle', busType: 'AC Volvo 9600 Multi-Axle Semi-Sleeper (2+2)', departureTime: '07:30 PM', arrivalTime: '07:30 AM (Next Day)', duration: '12h 00m', price: 1199, rating: 4.8, seatsAvailable: 9, tag: 'Electric Smooth Ride' },
        { id: 'bus-2', operator: 'IntrCity SmartBus Premium', busType: 'AC Sleeper (2+1) with Private Cabins & WiFi', departureTime: '08:15 PM', arrivalTime: '08:00 AM (Next Day)', duration: '11h 45m', price: 1499, rating: 4.9, seatsAvailable: 5, tag: 'Top Rated Sleeper' },
        { id: 'bus-3', operator: 'VRL Travels Executive', busType: 'BharatBenz AC Sleeper (2+1) Air Suspension', departureTime: '09:00 PM', arrivalTime: '09:30 AM (Next Day)', duration: '12h 30m', price: 1099, rating: 4.7, seatsAvailable: 14, tag: 'Comfort & Punctual' },
        { id: 'bus-4', operator: 'Himsuta HRTC Scania Luxury', busType: 'Govt. Certified Scania Executive AC', departureTime: '09:45 PM', arrivalTime: '10:15 AM (Next Day)', duration: '12h 30m', price: 1290, rating: 4.8, seatsAvailable: 7, tag: 'Govt. Safe Choice' }
    ];
}

// 1. Fetch Hotels (Estimated Catalog + Direct Live Partner Links)
window.fetchHotelResults = async function () {
    const listEl = document.getElementById('hotels-results-list');
    if (!listEl) return;
    const city = (document.getElementById('hotel-city-input')?.value.trim()) || 'Manali';
    const checkin = (document.getElementById('hotel-checkin-input')?.value) || tnFutureIsoDate(2);
    const checkout = (document.getElementById('hotel-checkout-input')?.value) || tnFutureIsoDate(4);
    const guests = Math.max(1, parseInt(document.getElementById('hotel-guests-input')?.value || '2', 10));
    const nights = tnCalcNights(checkin, checkout);
    const bookingComUrl = `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(city)}&checkin=${encodeURIComponent(checkin)}&checkout=${encodeURIComponent(checkout)}&group_adults=${guests}`;
    const mmtUrl = `https://www.makemytrip.com/hotels/hotel-listing/?city=${encodeURIComponent(city)}&checkin=${encodeURIComponent(checkin)}&checkout=${encodeURIComponent(checkout)}&roomStayQualifier=${guests}e0e`;

    let hotels = [];
    try {
        const res = await fetch(`/api/bookings/hotels?city=${encodeURIComponent(city)}`);
        if (res.ok) {
            const data = await res.json();
            if (data.hotels && data.hotels.length > 0) hotels = data.hotels;
        }
    } catch (e) { }
    if (!hotels || hotels.length === 0) hotels = getFallbackHotels(city);

    let html = `
    <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(48, 46, 92, 0.04); border:1px solid rgba(48, 46, 92, 0.08); border-radius:12px; padding:0.65rem 0.9rem; margin-bottom:1rem; flex-wrap:wrap; gap:8px;">
        <span style="font-size:0.78rem; color:#56557b;"><i class="fa-solid fa-circle-info" style="color:#5b7ec2; margin-right:4px;"></i> Estimated fares for <strong>${nights} night${nights > 1 ? 's' : ''}</strong>, ${guests} guest${guests > 1 ? 's' : ''}. Open partner links for live inventory.</span>
        <div style="display:flex; gap:6px;">
            <a href="${bookingComUrl}" target="_blank" rel="noopener" style="background:rgba(48, 46, 92, 0.15); border:1px solid rgba(48, 46, 92, 0.3); color:#5b7ec2; padding:3px 8px; border-radius:6px; font-size:0.75rem; text-decoration:none; font-weight:600;">Booking.com <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
            <a href="${mmtUrl}" target="_blank" rel="noopener" style="background:rgba(141, 185, 240, 0.15); border:1px solid rgba(141, 185, 240, 0.3); color:#e89a7e; padding:3px 8px; border-radius:6px; font-size:0.75rem; text-decoration:none; font-weight:600;">MakeMyTrip <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
        </div>
    </div>
    `;

    hotels.forEach(h => {
        const amenitiesPills = (h.amenities || []).slice(0, 3).map(a => `<span style="background:rgba(48, 46, 92, 0.06); padding:2px 8px; border-radius:6px; font-size:0.72rem; color:#5b7ec2;">✓ ${a}</span>`).join('');
        const totalStay = Number(h.pricePerNight) * nights;
        const payload = JSON.stringify({
            type: 'hotel',
            title: h.name || 'Hotel',
            subtitle: `${checkin} → ${checkout} (${nights}N · ${guests} guests)`,
            price: totalStay,
            destination: city,
            origin: '',
            travel_date: checkin,
            return_date: checkout,
            passengers: guests,
            details: `${h.address || city} · ₹${Number(h.pricePerNight).toLocaleString()}/night`,
            partner_url: `https://www.booking.com/searchresults.html?ss=${encodeURIComponent((h.name || '') + ' ' + city)}&checkin=${encodeURIComponent(checkin)}&checkout=${encodeURIComponent(checkout)}&group_adults=${guests}`
        }).replace(/"/g, '&quot;');
        html += `
        <div class="booking-item-card">
            <div class="booking-item-top">
                <div>
                    <div style="font-weight:700; color:#242346; font-size:1rem;">${h.name}</div>
                    <div style="font-size:0.78rem; color:#56557b; margin:2px 0;">${h.address}</div>
                    <div style="display:flex; gap:6px; align-items:center; margin-top:4px;">
                        <span style="background:#5b7ec2; color:#ffffff; padding:1px 6px; border-radius:4px; font-size:0.75rem; font-weight:700;">★ ${h.rating}</span>
                        <span style="font-size:0.75rem; color:#56557b;">${checkin} → ${checkout}</span>
                    </div>
                </div>
                <span style="background:rgba(229, 207, 164, 0.15); border:1px solid rgba(229, 207, 164, 0.3); color:#34335a; padding:2px 8px; border-radius:12px; font-size:0.72rem; font-weight:700;">
                    ${h.tag}
                </span>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">${amenitiesPills}</div>
            <div class="booking-item-bottom">
                <div>
                    <span class="booking-price">₹${totalStay.toLocaleString()}</span>
                    <span style="font-size:0.75rem; color:#56557b;"> est. for ${nights}N (₹${Number(h.pricePerNight).toLocaleString()}/n)</span>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <a href="https://www.booking.com/searchresults.html?ss=${encodeURIComponent((h.name || '') + ' ' + city)}&checkin=${encodeURIComponent(checkin)}&checkout=${encodeURIComponent(checkout)}&group_adults=${guests}" target="_blank" rel="noopener" style="background:rgba(48, 46, 92, 0.16); border:1px solid rgba(48, 46, 92, 0.35); color:#34335a; padding:0.45rem 0.7rem; border-radius:8px; font-size:0.78rem; text-decoration:none; font-weight:600; display:inline-flex; align-items:center; gap:4px;">Live Rate <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
                    <button class="book-now-btn" onclick="openPaymentGatewayModal(${payload})">
                        <i class="fa-solid fa-ticket" style="margin-right:4px;"></i> Continue
                    </button>
                </div>
            </div>
        </div>
        `;
    });
    listEl.innerHTML = html;
};

// 2. Fetch Cabs (Estimated Rates + Direct Partner Links)
window.fetchCabResults = async function () {
    const listEl = document.getElementById('cabs-results-list');
    if (!listEl) return;
    const pickup = (document.getElementById('cab-pickup-input')?.value.trim()) || 'Delhi Airport T3';
    const drop = (document.getElementById('cab-drop-input')?.value.trim()) || 'Connaught Place';
    const dt = (document.getElementById('cab-datetime-input')?.value) || tnFutureIsoDateTime(1, 9);
    const passengers = Math.max(1, parseInt(document.getElementById('cab-passengers-input')?.value || '2', 10));
    const prettyDt = dt.replace('T', ' ');
    const uberUrl = `https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[formatted_address]=${encodeURIComponent(drop)}`;

    let cabs = [];
    try {
        const res = await fetch(`/api/bookings/cabs?pickup=${encodeURIComponent(pickup)}&drop=${encodeURIComponent(drop)}`);
        if (res.ok) {
            const data = await res.json();
            if (data.cabs && data.cabs.length > 0) cabs = data.cabs;
        }
    } catch (e) { }
    if (!cabs || cabs.length === 0) cabs = getFallbackCabs(pickup, drop);

    let html = `
    <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(48, 46, 92, 0.04); border:1px solid rgba(48, 46, 92, 0.08); border-radius:12px; padding:0.65rem 0.9rem; margin-bottom:1rem; flex-wrap:wrap; gap:8px;">
        <span style="font-size:0.78rem; color:#56557b;"><i class="fa-solid fa-circle-info" style="color:#5b7ec2; margin-right:4px;"></i> Estimated fares for ${passengers} pax · ${prettyDt}. Check Uber/Ola for live dispatch.</span>
        <div style="display:flex; gap:6px;">
            <a href="${uberUrl}" target="_blank" rel="noopener" style="background:rgba(48, 46, 92, 0.1); border:1px solid rgba(48, 46, 92, 0.2); color:#242346; padding:3px 8px; border-radius:6px; font-size:0.75rem; text-decoration:none; font-weight:600;">Uber <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
            <a href="https://www.olacabs.com" target="_blank" rel="noopener" style="background:rgba(229, 207, 164, 0.15); border:1px solid rgba(229, 207, 164, 0.3); color:#34335a; padding:3px 8px; border-radius:6px; font-size:0.75rem; text-decoration:none; font-weight:600;">Ola <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
        </div>
    </div>
    `;

    cabs.forEach(c => {
        const cat = c.category || c.type || 'Cab';
        const veh = c.vehicle || c.model || 'AC Sedan';
        const fare = c.estimatedFare || c.price || 999;
        const cap = c.capacity || `${c.seats || 4} Seats • AC`;
        const bColor = c.badgeColor || '#5b7ec2';
        const iconCls = c.icon || 'fa-taxi';
        const tag = c.tag || 'Estimate';
        const perKm = c.perKm || 16;
        const payload = JSON.stringify({
            type: 'cab',
            title: `${cat} (${veh})`,
            subtitle: `${pickup} → ${drop} (${prettyDt})`,
            price: fare,
            destination: drop,
            origin: pickup,
            travel_date: prettyDt,
            passengers,
            details: `${cap} · ${passengers} passenger${passengers > 1 ? 's' : ''}`,
            partner_url: uberUrl
        }).replace(/"/g, '&quot;');
        html += `
        <div class="booking-item-card">
            <div class="booking-item-top">
                <div style="display:flex; gap:12px; align-items:center;">
                    <div style="width:42px; height:42px; border-radius:12px; background:rgba(48, 46, 92, 0.06); display:flex; align-items:center; justify-content:center; font-size:1.4rem; color:${bColor};">
                        <i class="fa-solid ${iconCls}"></i>
                    </div>
                    <div>
                        <div style="font-weight:700; color:#242346; font-size:1rem;">${cat} • <span style="font-size:0.85rem; color:#56557b; font-weight:normal;">${veh}</span></div>
                        <div style="font-size:0.75rem; color:#56557b;">${cap} • Pickup: ${prettyDt}</div>
                    </div>
                </div>
                <span style="background:${bColor}22; border:1px solid ${bColor}55; color:${bColor}; padding:2px 8px; border-radius:12px; font-size:0.72rem; font-weight:700;">${tag}</span>
            </div>
            <div class="booking-item-bottom">
                <div>
                    <span class="booking-price">₹${Number(fare).toLocaleString()}</span>
                    <span style="font-size:0.75rem; color:#56557b;"> est. (₹${perKm}/km)</span>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <a href="${uberUrl}" target="_blank" rel="noopener" style="background:rgba(48, 46, 92, 0.08); border:1px solid rgba(48, 46, 92, 0.2); color:#34335a; padding:0.45rem 0.7rem; border-radius:8px; font-size:0.78rem; text-decoration:none; font-weight:600; display:inline-flex; align-items:center; gap:4px;">Live Uber <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
                    <button class="book-now-btn" onclick="openPaymentGatewayModal(${payload})">
                        <i class="fa-solid fa-ticket" style="margin-right:4px;"></i> Continue
                    </button>
                </div>
            </div>
        </div>
        `;
    });
    listEl.innerHTML = html;
};

// 3. Fetch Flights (Estimated Tariffs + Direct Google Flights / Skyscanner Links)
window.fetchFlightResults = async function () {
    const listEl = document.getElementById('flights-results-list');
    if (!listEl) return;
    const from = (document.getElementById('flight-from-input')?.value.trim()) || 'DEL';
    const to = (document.getElementById('flight-to-input')?.value.trim()) || 'BOM';
    const departDate = (document.getElementById('flight-depart-input')?.value) || tnFutureIsoDate(3);
    const returnDate = (document.getElementById('flight-return-input')?.value) || '';
    const pax = Math.max(1, parseInt(document.getElementById('flight-pax-input')?.value || '1', 10));
    const gFlightsQuery = `Flights from ${from} to ${to} on ${departDate}${returnDate ? ' returning ' + returnDate : ''}`;
    const gFlightsUrl = `https://www.google.com/travel/flights?q=${encodeURIComponent(gFlightsQuery)}`;

    let flights = [];
    try {
        const res = await fetch(`/api/bookings/flights?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
        if (res.ok) {
            const data = await res.json();
            if (data.flights && data.flights.length > 0) flights = data.flights;
        }
    } catch (e) { }
    if (!flights || flights.length === 0) flights = getFallbackFlights(from, to);

    let html = `
    <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(48, 46, 92, 0.04); border:1px solid rgba(48, 46, 92, 0.08); border-radius:12px; padding:0.65rem 0.9rem; margin-bottom:1rem; flex-wrap:wrap; gap:8px;">
        <span style="font-size:0.78rem; color:#56557b;"><i class="fa-solid fa-circle-info" style="color:#5b7ec2; margin-right:4px;"></i> Estimated fares for ${departDate}${returnDate ? ' → ' + returnDate : ''} · ${pax} pax. Verify live PNR fares on partners.</span>
        <div style="display:flex; gap:6px;">
            <a href="${gFlightsUrl}" target="_blank" rel="noopener" style="background:rgba(48, 46, 92, 0.15); border:1px solid rgba(48, 46, 92, 0.3); color:#5b7ec2; padding:3px 8px; border-radius:6px; font-size:0.75rem; text-decoration:none; font-weight:600;">Google Flights <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
            <a href="https://www.skyscanner.co.in" target="_blank" rel="noopener" style="background:rgba(48, 46, 92, 0.1); border:1px solid rgba(48, 46, 92, 0.2); color:#242346; padding:3px 8px; border-radius:6px; font-size:0.75rem; text-decoration:none; font-weight:600;">Skyscanner <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
        </div>
    </div>
    `;

    flights.forEach(f => {
        const baggage = f.baggage || '15kg Check-in + 7kg Cabin';
        const tag = f.tag || f.badge || 'Estimate';
        const totalFare = Number(f.price) * pax * (returnDate ? 2 : 1);
        const payload = JSON.stringify({
            type: 'flight',
            title: `${f.airline} ${f.flightNumber}`,
            subtitle: `${from} → ${to} (${departDate}${returnDate ? ' / Ret ' + returnDate : ''} · ${pax} pax)`,
            price: totalFare,
            destination: to,
            origin: from,
            travel_date: departDate,
            return_date: returnDate,
            passengers: pax,
            details: `${f.departureTime} - ${f.arrivalTime} · ${f.duration} · ${baggage}`,
            partner_url: gFlightsUrl
        }).replace(/"/g, '&quot;');
        html += `
        <div class="booking-item-card">
            <div class="booking-item-top">
                <div>
                    <div style="font-weight:700; color:#242346; font-size:1rem; display:flex; align-items:center; gap:8px;">
                        <i class="fa-solid fa-plane" style="color:#5b7ec2"></i> ${f.airline} • <span style="font-size:0.8rem; color:#56557b;">${f.flightNumber}</span>
                    </div>
                    <div style="font-size:0.85rem; color:#5b7ec2; margin-top:4px; font-weight:600;">
                        ${f.departureTime} (${f.origin}) ➔ ${f.arrivalTime} (${f.destination})
                    </div>
                    <div style="font-size:0.75rem; color:#56557b;">${departDate}${returnDate ? ' → ' + returnDate : ''} · ${f.duration} · ${baggage}</div>
                </div>
                <span style="background:rgba(48, 46, 92, 0.15); border:1px solid rgba(48, 46, 92, 0.3); color:#5b7ec2; padding:2px 8px; border-radius:12px; font-size:0.72rem; font-weight:700;">${tag}</span>
            </div>
            <div class="booking-item-bottom">
                <div>
                    <span class="booking-price">₹${totalFare.toLocaleString()}</span>
                    <span style="font-size:0.75rem; color:#56557b;"> est. (${pax} pax${returnDate ? ' round-trip' : ''})</span>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <a href="${gFlightsUrl}" target="_blank" rel="noopener" style="background:rgba(48, 46, 92, 0.14); border:1px solid rgba(48, 46, 92, 0.35); color:#34335a; padding:0.45rem 0.7rem; border-radius:8px; font-size:0.78rem; text-decoration:none; font-weight:600; display:inline-flex; align-items:center; gap:4px;">Live Fare <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
                    <button class="book-now-btn" onclick="openPaymentGatewayModal(${payload})">
                        <i class="fa-solid fa-ticket" style="margin-right:4px;"></i> Continue
                    </button>
                </div>
            </div>
        </div>
        `;
    });
    listEl.innerHTML = html;
};

// 4. Fetch Buses (Estimated Rates + Direct RedBus / AbhiBus Links)
window.fetchBusResults = async function () {
    const listEl = document.getElementById('buses-results-list');
    if (!listEl) return;
    const from = (document.getElementById('bus-from-input')?.value.trim()) || 'Delhi';
    const to = (document.getElementById('bus-to-input')?.value.trim()) || 'Manali';
    const travelDate = (document.getElementById('bus-date-input')?.value) || tnFutureIsoDate(2);
    const seats = Math.max(1, parseInt(document.getElementById('bus-seats-input')?.value || '1', 10));
    const redbusUrl = `https://www.redbus.in/bus-tickets/${encodeURIComponent(from.toLowerCase())}-to-${encodeURIComponent(to.toLowerCase())}?onward=${encodeURIComponent(travelDate)}`;

    let buses = [];
    try {
        const res = await fetch(`/api/bookings/buses?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
        if (res.ok) {
            const data = await res.json();
            if (data.buses && data.buses.length > 0) buses = data.buses;
        }
    } catch (e) { }
    if (!buses || buses.length === 0) buses = getFallbackBuses(from, to);

    let html = `
    <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(48, 46, 92, 0.04); border:1px solid rgba(48, 46, 92, 0.08); border-radius:12px; padding:0.65rem 0.9rem; margin-bottom:1rem; flex-wrap:wrap; gap:8px;">
        <span style="font-size:0.78rem; color:#56557b;"><i class="fa-solid fa-circle-info" style="color:#302e5c; margin-right:4px;"></i> Estimated bus fares for ${travelDate} · ${seats} seat${seats > 1 ? 's' : ''}. Open RedBus/AbhiBus for live seat map.</span>
        <div style="display:flex; gap:6px;">
            <a href="${redbusUrl}" target="_blank" rel="noopener" style="background:rgba(141, 185, 240, 0.15); border:1px solid rgba(141, 185, 240, 0.3); color:#e89a7e; padding:3px 8px; border-radius:6px; font-size:0.75rem; text-decoration:none; font-weight:600;">RedBus <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
            <a href="https://www.abhibus.com" target="_blank" rel="noopener" style="background:rgba(141, 185, 240, 0.15); border:1px solid rgba(141, 185, 240, 0.3); color:var(--primary); padding:3px 8px; border-radius:6px; font-size:0.75rem; text-decoration:none; font-weight:600;">AbhiBus <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
        </div>
    </div>
    `;

    buses.forEach(b => {
        const bType = b.busType || b.type || 'AC Sleeper';
        const dep = b.departureTime || b.departure || '08:30 PM';
        const arr = b.arrivalTime || b.arrival || '07:30 AM';
        const bTag = b.tag || 'Estimate';
        const totalFare = Number(b.price) * seats;
        const payload = JSON.stringify({
            type: 'bus',
            title: b.operator || 'Bus Operator',
            subtitle: `${from} → ${to} (${travelDate} · ${dep})`,
            price: totalFare,
            destination: to,
            origin: from,
            travel_date: travelDate,
            passengers: seats,
            details: `${bType} · ${b.duration} · ${seats} seat${seats > 1 ? 's' : ''}`,
            partner_url: redbusUrl
        }).replace(/"/g, '&quot;');
        html += `
        <div class="booking-item-card">
            <div class="booking-item-top">
                <div>
                    <div style="font-weight:700; color:#242346; font-size:1rem; display:flex; align-items:center; gap:8px;">
                        <i class="fa-solid fa-bus" style="color:var(--primary)"></i> ${b.operator}
                    </div>
                    <div style="font-size:0.78rem; color:#56557b; margin:2px 0;">${bType}</div>
                    <div style="font-size:0.85rem; color:#5b7ec2; font-weight:600;">
                        ${dep} (${from}) ➔ ${arr} (${to})
                    </div>
                    <div style="font-size:0.75rem; color:#56557b;">${travelDate} · ${b.duration} · ${seats} seat${seats > 1 ? 's' : ''}</div>
                </div>
                <span style="background:rgba(141, 185, 240, 0.15); border:1px solid rgba(141, 185, 240, 0.3); color:var(--primary); padding:2px 8px; border-radius:12px; font-size:0.72rem; font-weight:700;">${bTag}</span>
            </div>
            <div class="booking-item-bottom">
                <div>
                    <span class="booking-price">₹${totalFare.toLocaleString()}</span>
                    <span style="font-size:0.75rem; color:#56557b;"> est. (${seats} seat${seats > 1 ? 's' : ''})</span>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <a href="${redbusUrl}" target="_blank" rel="noopener" style="background:rgba(141, 185, 240, 0.14); border:1px solid rgba(141, 185, 240, 0.35); color:#34335a; padding:0.45rem 0.7rem; border-radius:8px; font-size:0.78rem; text-decoration:none; font-weight:600; display:inline-flex; align-items:center; gap:4px;">RedBus <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i></a>
                    <button class="book-now-btn" onclick="openPaymentGatewayModal(${payload})">
                        <i class="fa-solid fa-ticket" style="margin-right:4px;"></i> Continue
                    </button>
                </div>
            </div>
        </div>
        `;
    });
    listEl.innerHTML = html;
};

// ========================================================
// 5. INTERACTIVE CHECKOUT & PAYMENT GATEWAY MODAL
// ========================================================
let _currentCheckoutItem = null;
let _currentCouponDiscount = 0;
let _selectedPaymentTab = 'upi';
let _tnPaymentConfig = { razorpay_enabled: false, key_id: '' };

async function fetchPaymentConfig() {
    try {
        const res = await fetch('/api/payments/config');
        if (res.ok) {
            const d = await res.json();
            _tnPaymentConfig = { razorpay_enabled: Boolean(d.razorpay_enabled && d.key_id), key_id: String(d.key_id || '') };
        }
    } catch (e) {
        _tnPaymentConfig = { razorpay_enabled: false, key_id: '' };
    }
    return _tnPaymentConfig;
}

function loadRazorpaySdk() {
    return new Promise((resolve) => {
        if (typeof window.Razorpay === 'function') return resolve(true);
        const existing = document.querySelector('script[src*="checkout.razorpay.com"]');
        if (existing) {
            setTimeout(() => resolve(typeof window.Razorpay === 'function'), 1500);
            return;
        }
        const sc = document.createElement('script');
        sc.src = 'https://checkout.razorpay.com/v1/checkout.js';
        sc.onload = () => resolve(typeof window.Razorpay === 'function');
        sc.onerror = () => resolve(false);
        document.head.appendChild(sc);
    });
}

window.openPaymentGatewayModal = async function (item) {
    if (!item) return;
    _currentCheckoutItem = item;
    _currentCouponDiscount = 0;
    _selectedPaymentTab = 'razorpay';

    let modal = document.getElementById('payment-gateway-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'payment-gateway-modal';
        modal.className = 'payment-modal-overlay';
        modal.style.zIndex = '10008';
        document.body.appendChild(modal);
    }

    renderPaymentGatewayModalContent();
    modal.style.display = 'flex';
    await fetchPaymentConfig();
    renderPaymentGatewayModalContent();
};

window.closePaymentGatewayModal = function () {
    const modal = document.getElementById('payment-gateway-modal');
    if (modal) modal.style.display = 'none';
};

window.switchPaymentMethodTab = function (method) {
    _selectedPaymentTab = method;
    const tabs = document.querySelectorAll('.payment-tab-btn');
    tabs.forEach(t => t.classList.remove('active'));
    if (event && event.currentTarget) event.currentTarget.classList.add('active');

    ['pay-content-upi', 'pay-content-card', 'pay-content-netbanking', 'pay-content-wallet'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    const target = document.getElementById(`pay-content-${method}`);
    if (target) target.style.display = 'block';
};

window.applyPaymentCoupon = function (code) {
    const input = document.getElementById('payment-coupon-input');
    const couponCode = (code || (input ? input.value : '')).trim().toUpperCase();
    if (!couponCode) return;

    const baseFare = Number(_currentCheckoutItem.price || 0);

    if (couponCode === 'TRIPNEXT500') {
        _currentCouponDiscount = Math.min(500, Math.round(baseFare * 0.4));
        showAppToast('Coupon TRIPNEXT500 Applied: ₹500 Discount!', 'success');
    } else if (couponCode === 'FIRST10') {
        _currentCouponDiscount = Math.round(baseFare * 0.10);
        showAppToast('Coupon FIRST10 Applied: 10% Discount!', 'success');
    } else if (couponCode === 'AIRFLY25') {
        _currentCouponDiscount = 250;
        showAppToast('Coupon AIRFLY25 Applied: ₹250 Discount!', 'success');
    } else {
        showAppToast('Invalid coupon code. Try TRIPNEXT500', 'warning');
        return;
    }

    if (input) input.value = couponCode;
    updatePaymentFareSummary();
};

function updatePaymentFareSummary() {
    if (!_currentCheckoutItem) return;
    const baseFare = Number(_currentCheckoutItem.price || 0);
    const taxes = Math.round(baseFare * 0.05);
    const netTotal = Math.max(0, baseFare + taxes - _currentCouponDiscount);

    const discountRow = document.getElementById('checkout-discount-row');
    const discountVal = document.getElementById('checkout-discount-val');
    const netVal = document.getElementById('checkout-net-total');
    const payBtnText = document.getElementById('pay-now-btn-text');

    if (discountRow && discountVal) {
        if (_currentCouponDiscount > 0) {
            discountRow.style.display = 'flex';
            discountVal.textContent = `-₹${_currentCouponDiscount.toLocaleString()}`;
        } else {
            discountRow.style.display = 'none';
        }
    }
    if (netVal) netVal.textContent = `₹${netTotal.toLocaleString()}`;
    if (payBtnText) payBtnText.textContent = `Pay ₹${netTotal.toLocaleString()} Securely`;
}

function renderPaymentGatewayModalContent() {
    const modal = document.getElementById('payment-gateway-modal');
    if (!modal || !_currentCheckoutItem) return;

    const item = _currentCheckoutItem;
    const baseFare = Number(item.price || 0);
    const taxes = Math.round(baseFare * 0.05);
    const netTotal = Math.max(0, baseFare + taxes);
    const livePay = Boolean(_tnPaymentConfig && _tnPaymentConfig.razorpay_enabled && _tnPaymentConfig.key_id);

    let user = { name: '', email: '', phone: '' };
    try {
        const raw = localStorage.getItem('user');
        if (raw) user = Object.assign(user, JSON.parse(raw));
    } catch (e) { }
    const escCheckout = window.tnEscapeHtml || (s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const typeEmoji = item.type === 'hotel' ? '🏨' : item.type === 'cab' ? '🚕' : item.type === 'flight' ? '✈️' : '🚌';

    modal.innerHTML = `
    <div class="payment-gateway-dialog" style="max-width:680px;">
        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(48, 46, 92, 0.1); padding-bottom:0.8rem;">
            <div style="display:flex; align-items:center; gap:10px;">
                <div style="background:rgba(48, 46, 92, 0.15); border:1px solid rgba(48, 46, 92, 0.3); color:#34335a; width:36px; height:36px; border-radius:10px; display:flex; align-items:center; justify-content:center; font-size:1.1rem;">
                    <i class="fa-solid ${livePay ? 'fa-shield-halved' : 'fa-file-invoice'}"></i>
                </div>
                <div>
                    <h3 style="margin:0; font-size:1.12rem; color:#242346;">${livePay ? 'Razorpay Live Checkout' : 'Booking Request &amp; Partner Check'}</h3>
                    <div style="font-size:0.75rem; color:#56557b;">${escCheckout(item.type.toUpperCase())} · ${escCheckout(item.travel_date || 'Select date')}${item.return_date ? ' → ' + escCheckout(item.return_date) : ''}</div>
                </div>
            </div>
            <button onclick="closePaymentGatewayModal()" style="background:none; border:none; color:#56557b; font-size:1.4rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>

        <div class="payment-grid-layout" style="margin-top:0.9rem;">
            <div style="background:rgba(233, 232, 248, 0.35); border:1px solid rgba(48, 46, 92, 0.08); border-radius:16px; padding:1.1rem; display:flex; flex-direction:column; gap:0.85rem;">
                <div>
                    <span style="background:rgba(141, 185, 240, 0.18); border:1px solid rgba(141, 185, 240, 0.35); color:var(--primary); font-size:0.7rem; font-weight:700; padding:2px 8px; border-radius:6px; text-transform:uppercase;">
                        ${escCheckout(item.type)}
                    </span>
                    <h4 style="margin:6px 0 3px 0; font-size:1.1rem; color:#242346;">${typeEmoji} ${escCheckout(item.title)}</h4>
                    <p style="margin:0; font-size:0.82rem; color:#56557b;">${escCheckout(item.subtitle || item.details || '')}</p>
                    ${item.origin || item.destination ? `<p style="margin:4px 0 0; font-size:0.78rem; color:#34335a;"><strong>Route:</strong> ${escCheckout(item.origin || 'City')} → ${escCheckout(item.destination || '')}</p>` : ''}
                    ${item.passengers ? `<p style="margin:2px 0 0; font-size:0.78rem; color:#34335a;"><strong>Travelers:</strong> ${escCheckout(item.passengers)}</p>` : ''}
                </div>
                <div class="ticket-tear-line"></div>
                <div style="display:flex; flex-direction:column; gap:7px; font-size:0.84rem;">
                    <div style="display:flex; justify-content:space-between; color:#56557b;">
                        <span>Estimated Base Fare</span>
                        <span style="font-weight:600;">₹${baseFare.toLocaleString()}</span>
                    </div>
                    <div style="display:flex; justify-content:space-between; color:#56557b;">
                        <span>Est. Taxes / Fees (5%)</span>
                        <span style="font-weight:600;">₹${taxes.toLocaleString()}</span>
                    </div>
                    <div class="ticket-tear-line"></div>
                    <div style="display:flex; justify-content:space-between; align-items:center; color:#242346; font-size:1.05rem; font-weight:800;">
                        <span>Estimated Total</span>
                        <span id="checkout-net-total" style="color:#34335a; font-size:1.22rem;">₹${netTotal.toLocaleString()}</span>
                    </div>
                </div>
                ${item.partner_url ? `
                <a href="${escCheckout(item.partner_url)}" target="_blank" rel="noopener" style="text-align:center; background:rgba(91, 126, 194, 0.14); border:1px solid rgba(91, 126, 194, 0.35); color:#34335a; padding:0.65rem 0.9rem; border-radius:10px; font-size:0.82rem; font-weight:700; text-decoration:none; display:inline-flex; align-items:center; justify-content:center; gap:6px;">
                    Compare Live Partner Fare <i class="fa-solid fa-arrow-up-right-from-square"></i>
                </a>` : ''}
            </div>

            <div>
                <div style="margin-bottom:0.9rem;">
                    <div style="font-size:0.84rem; color:#242346; font-weight:700; margin-bottom:8px;">
                        <i class="fa-solid fa-user-check" style="color:#5b7ec2; margin-right:4px;"></i> Passenger / Guest Details
                    </div>
                    <div style="display:grid; grid-template-columns:1fr; gap:8px;">
                        <input type="text" id="checkout-guest-name" value="${escCheckout(user.name || '')}" placeholder="Full Name" style="background:rgba(233, 232, 248, 0.35); border:1px solid rgba(48, 46, 92, 0.16); color:#242346; padding:0.65rem 0.8rem; border-radius:10px; font-size:0.86rem; outline:none;">
                        <input type="tel" id="checkout-guest-phone" value="${escCheckout(user.phone || '')}" placeholder="Mobile Number (e.g. +91...)" style="background:rgba(233, 232, 248, 0.35); border:1px solid rgba(48, 46, 92, 0.16); color:#242346; padding:0.65rem 0.8rem; border-radius:10px; font-size:0.86rem; outline:none;">
                        <input type="email" id="checkout-guest-email" value="${escCheckout(user.email || '')}" placeholder="Email for voucher copy" style="background:rgba(233, 232, 248, 0.35); border:1px solid rgba(48, 46, 92, 0.16); color:#242346; padding:0.65rem 0.8rem; border-radius:10px; font-size:0.86rem; outline:none;">
                    </div>
                </div>

                ${livePay ? `
                <div class="tn-pay-live-badge">
                    <i class="fa-solid fa-circle-check"></i> Live Razorpay Checkout Active — UPI, Cards &amp; NetBanking supported.
                </div>` : `
                <div class="tn-pay-notice">
                    <strong><i class="fa-solid fa-triangle-exclamation"></i> Live Payment Gateway Not Configured Yet</strong>
                    No money is deducted here. Real UPI/Card payments require <code>RAZORPAY_KEY_ID</code> &amp; <code>RAZORPAY_KEY_SECRET</code> (after business KYC) on Render, and live PNR ticketing requires partner APIs. You can compare live fares on partners or save this booking request with a shareable PDF summary.
                </div>`}

                <div id="payment-processing-banner" style="display:none; background:rgba(48, 46, 92, 0.1); border:1px solid rgba(48, 46, 92, 0.25); border-radius:12px; padding:0.75rem; margin:0.8rem 0; text-align:center; font-size:0.84rem; color:#34335a;">
                    <i class="fa-solid fa-spinner fa-spin" style="margin-right:6px;"></i>
                    <span id="payment-processing-text">Processing...</span>
                </div>

                <div style="margin-top:1rem; display:flex; flex-direction:column; gap:8px;">
                    <button type="button" id="execute-pay-btn" onclick="processPaymentTransaction()" class="btn-primary" style="width:100%; padding:0.88rem; border-radius:12px; font-weight:700; font-size:0.96rem; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px;">
                        <i class="fa-solid ${livePay ? 'fa-shield-halved' : 'fa-bookmark'}"></i>
                        <span id="pay-now-btn-text">${livePay ? 'Pay ₹' + netTotal.toLocaleString() + ' via Razorpay' : 'Save Booking Request (Payment Pending)'}</span>
                    </button>
                </div>
            </div>
        </div>
    </div>
    `;
}

async function finalizeAndSaveBookingRecord(item, guestName, guestPhone, finalAmount, status, paymentMethod, paymentId, orderId) {
    const token = localStorage.getItem('token');
    const typePrefix = item.type === 'flight' ? 'FLT' : item.type === 'hotel' ? 'HTL' : item.type === 'cab' ? 'CAB' : 'BUS';
    const txnId = paymentId || `REQ-TN-${Date.now().toString().slice(-8)}`;
    const fallbackRef = `TN-${typePrefix}-${Math.floor(100000 + Math.random() * 900000)}`;

    let confirmedRecord = {
        booking_ref: fallbackRef,
        txn_id: txnId,
        payment_id: paymentId || '',
        order_id: orderId || '',
        type: item.type,
        title: item.title,
        subtitle: item.subtitle || item.details || '',
        details: item.details || '',
        origin: item.origin || '',
        destination: item.destination || '',
        price: finalAmount,
        currency: 'INR',
        payment_method: paymentMethod,
        guest_name: guestName,
        guest_phone: guestPhone,
        travel_date: item.travel_date || new Date().toISOString().split('T')[0],
        return_date: item.return_date || '',
        passengers: item.passengers || 1,
        partner_url: item.partner_url || '',
        status
    };

    try {
        const res = await fetch('/api/bookings/create', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            },
            body: JSON.stringify(confirmedRecord)
        });
        if (res.ok) {
            const data = await res.json();
            if (data.booking_ref) confirmedRecord = Object.assign(confirmedRecord, data, { status, payment_id: paymentId || '', payment_method: paymentMethod });
        }
    } catch (e) { }

    try {
        const local = window.tnGetUserStorage ? window.tnGetUserStorage('myBookings', []) : [];
        local.unshift(Object.assign({ id: confirmedRecord.id || Date.now(), item_name: item.title, date: confirmedRecord.travel_date }, confirmedRecord));
        if (window.tnSetUserStorage) window.tnSetUserStorage('myBookings', local);
    } catch (e) { }

    dispatchRealNotification({
        type: 'booking',
        title: paymentId ? `Booking Paid: ${item.title}` : `Booking Request Saved: ${item.title}`,
        message: `Ref: ${confirmedRecord.booking_ref} · ${confirmedRecord.travel_date} · ${status}`,
        actionText: 'View Voucher',
        actionType: 'ticket',
        payload: confirmedRecord
    });

    closePaymentGatewayModal();
    showDigitalVoucher(confirmedRecord);
    if (typeof renderActiveBookings === 'function') renderActiveBookings();
}

window.processPaymentTransaction = async function () {
    if (!_currentCheckoutItem) return;
    const item = _currentCheckoutItem;
    const guestName = (document.getElementById('checkout-guest-name')?.value.trim()) || 'Traveler';
    const guestPhone = (document.getElementById('checkout-guest-phone')?.value.trim()) || '';
    const guestEmail = (document.getElementById('checkout-guest-email')?.value.trim()) || '';
    const baseFare = Number(item.price || 0);
    const taxes = Math.round(baseFare * 0.05);
    const finalAmount = Math.max(0, baseFare + taxes);

    const banner = document.getElementById('payment-processing-banner');
    const statusText = document.getElementById('payment-processing-text');
    const payBtn = document.getElementById('execute-pay-btn');
    if (banner) banner.style.display = 'block';
    if (payBtn) payBtn.disabled = true;

    if (!_tnPaymentConfig || !_tnPaymentConfig.razorpay_enabled || !_tnPaymentConfig.key_id) {
        if (statusText) statusText.textContent = 'Saving booking request with Payment Pending...';
        await finalizeAndSaveBookingRecord(item, guestName, guestPhone, finalAmount, 'Request Saved (Payment Pending)', 'Partner / Pending', '', '');
        return;
    }

    try {
        if (statusText) statusText.textContent = 'Creating Razorpay order...';
        const sdkOk = await loadRazorpaySdk();
        if (!sdkOk) throw new Error('Could not load Razorpay checkout SDK.');

        const token = localStorage.getItem('token');
        const orderRes = await fetch('/api/payments/razorpay/order', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
            body: JSON.stringify({ amount_inr: finalAmount, notes: { type: item.type, title: item.title } })
        });
        const order = await orderRes.json().catch(() => ({}));
        if (!orderRes.ok || !order.order_id) throw new Error(order.error || 'Could not create payment order.');

        if (banner) banner.style.display = 'none';
        if (payBtn) payBtn.disabled = false;

        const rzp = new window.Razorpay({
            key: order.key_id || _tnPaymentConfig.key_id,
            amount: order.amount,
            currency: order.currency || 'INR',
            name: 'TripoNext',
            description: `${item.title} (${item.travel_date || ''})`,
            order_id: order.order_id,
            prefill: { name: guestName, email: guestEmail, contact: guestPhone },
            theme: { color: '#302e5c' },
            handler: async function (resp) {
                if (banner) banner.style.display = 'block';
                if (statusText) statusText.textContent = 'Verifying payment signature...';
                const vRes = await fetch('/api/payments/razorpay/verify', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
                    body: JSON.stringify(resp)
                });
                const vData = await vRes.json().catch(() => ({}));
                if (!vRes.ok || !vData.verified) {
                    if (window.showAppToast) showAppToast('Payment verification failed. Contact support with ID: ' + resp.razorpay_payment_id, 'error');
                    return;
                }
                await finalizeAndSaveBookingRecord(item, guestName, guestPhone, finalAmount, 'Confirmed (Paid)', 'Razorpay (Live)', vData.payment_id, vData.order_id);
            }
        });
        rzp.open();
    } catch (e) {
        if (banner) banner.style.display = 'none';
        if (payBtn) payBtn.disabled = false;
        if (window.showAppToast) showAppToast(e.message || 'Payment checkout failed.', 'error');
    }
};

// ========================================================
// 6. BOOKING VOUCHER MODAL (PDF DOWNLOAD + SHARE)
// ========================================================
window._lastShownVoucher = null;

window.showDigitalVoucher = function (b) {
    if (!b) return;
    window._lastShownVoucher = b;
    let ticketModal = document.getElementById('ticket-voucher-modal');
    if (!ticketModal) {
        ticketModal = document.createElement('div');
        ticketModal.id = 'ticket-voucher-modal';
        ticketModal.className = 'payment-modal-overlay';
        ticketModal.style.zIndex = '10010';
        document.body.appendChild(ticketModal);
    }
    const escV = window.tnEscapeHtml || (s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const typeEmoji = b.type === 'hotel' ? '🏨' : b.type === 'cab' ? '🚕' : b.type === 'flight' ? '✈️' : '🚌';
    const typeLabel = b.type ? b.type.toUpperCase() : 'BOOKING';
    const pnr = b.booking_ref || b.ref || ('TN-' + Math.floor(100000 + Math.random() * 900000));
    const txn = b.payment_id || b.txn_id || 'PENDING';
    const priceFormatted = Number(b.price || 0).toLocaleString();
    const isPaid = Boolean(b.payment_id || String(b.status || '').toLowerCase().includes('paid'));

    ticketModal.innerHTML = `
    <div class="payment-gateway-dialog" style="max-width: 520px; text-align: center; padding: 1.6rem;">
        <button onclick="document.getElementById('ticket-voucher-modal').style.display='none'" style="position: absolute; right: 18px; top: 18px; background: none; border: none; color: #56557b; font-size: 1.4rem; cursor: pointer;">
            <i class="fa-solid fa-xmark"></i>
        </button>

        <div style="width: 54px; height: 54px; border-radius: 50%; background: ${isPaid ? 'rgba(16, 185, 129, 0.16)' : 'rgba(245, 158, 11, 0.16)'}; border: 2px solid ${isPaid ? '#10b981' : '#d97706'}; color: ${isPaid ? '#059669' : '#d97706'}; display: inline-flex; align-items: center; justify-content: center; font-size: 1.5rem; margin-bottom: 0.65rem;">
            <i class="fa-solid ${isPaid ? 'fa-check' : 'fa-bookmark'}"></i>
        </div>
        <h3 style="margin: 0; font-size: 1.3rem; color: #242346;">${isPaid ? 'Booking Voucher (Paid)' : 'Saved Booking Summary'}</h3>
        <p style="margin: 4px 0 1rem 0; color: ${isPaid ? '#059669' : '#b45309'}; font-size: 0.85rem; font-weight: 700;">
            ${isPaid ? 'Paid via Razorpay' : 'Payment Pending — Complete on Partner or Configure Razorpay'}
        </p>

        <div id="printable-e-ticket" style="background: #ffffff; border: 1px solid rgba(48, 46, 92, 0.16); border-radius: 16px; padding: 1.25rem; text-align: left; margin-bottom: 1rem; color:#242346;">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px dashed rgba(48, 46, 92, 0.22); padding-bottom: 0.7rem; margin-bottom: 0.85rem;">
                <div>
                    <span style="font-size: 0.7rem; text-transform: uppercase; letter-spacing: 1px; color: #302e5c; font-weight: 800;">TRIPONEXT</span>
                    <div style="font-size: 0.82rem; color: #5b7ec2; font-weight: 700;">${escV(typeLabel)} ${isPaid ? 'VOUCHER' : 'REQUEST'}</div>
                </div>
                <div style="text-align: right;">
                    <div style="font-size: 0.68rem; color: #56557b;">REFERENCE</div>
                    <span class="pnr-copy-chip" onclick="navigator.clipboard.writeText('${escV(pnr)}'); showAppToast('Copied: ${escV(pnr)}', 'info');">
                        ${escV(pnr)} <i class="fa-regular fa-copy" style="font-size: 0.7rem;"></i>
                    </span>
                </div>
            </div>

            <div style="margin-bottom: 0.85rem;">
                <div style="font-size: 1.08rem; font-weight: 700; color: #242346;">${typeEmoji} ${escV(b.title || b.item_name)}</div>
                <div style="font-size: 0.82rem; color: #56557b; margin-top: 3px;">${escV(b.subtitle || b.details || '')}</div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; background: #f4f6fc; padding: 0.8rem; border-radius: 12px; margin-bottom: 0.85rem; font-size: 0.8rem;">
                <div>
                    <span style="color: #56557b; display: block; font-size: 0.68rem;">GUEST / PASSENGER</span>
                    <strong style="color: #242346;">${escV(b.guest_name || 'Traveler')}</strong>
                </div>
                <div>
                    <span style="color: #56557b; display: block; font-size: 0.68rem;">DATE</span>
                    <strong style="color: #242346;">${escV(b.travel_date || b.date || 'Upcoming')}${b.return_date ? ' → ' + escV(b.return_date) : ''}</strong>
                </div>
                <div>
                    <span style="color: #56557b; display: block; font-size: 0.68rem;">${isPaid ? 'AMOUNT PAID' : 'EST. TOTAL'}</span>
                    <strong style="color: #34335a; font-size: 0.95rem;">₹${priceFormatted}</strong>
                </div>
                <div>
                    <span style="color: #56557b; display: block; font-size: 0.68rem;">STATUS</span>
                    <strong style="color: ${isPaid ? '#059669' : '#b45309'};">${escV(b.status || 'Pending')}</strong>
                </div>
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 0.55rem; border-top: 1px dashed rgba(48, 46, 92, 0.2);">
                <div>
                    <span style="font-size: 0.68rem; color: #56557b; display: block;">PAYMENT REF</span>
                    <span style="font-family: monospace; font-size: 0.75rem; color: #34335a;">${escV(txn)}</span>
                </div>
                <div style="font-size:0.72rem; color:#56557b;">triponext-backend.onrender.com</div>
            </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px;">
            <button type="button" onclick="exportBookingVoucherPDF()" class="btn-small" style="background: rgba(48, 46, 92, 0.1); color: #242346; border: 1px solid rgba(48, 46, 92, 0.22); padding: 0.65rem; border-radius: 10px; cursor: pointer; font-weight:700; display:flex; align-items:center; justify-content:center; gap:6px;">
                <i class="fa-solid fa-file-pdf"></i> Download PDF
            </button>
            <button type="button" onclick="shareBookingDetails(window._lastShownVoucher)" class="btn-small" style="background: #16a34a; color: #ffffff; border: none; padding: 0.65rem; border-radius: 10px; cursor: pointer; font-weight:700; display:flex; align-items:center; justify-content:center; gap:6px;">
                <i class="fa-solid fa-share-nodes"></i> Share Details
            </button>
        </div>
        <button onclick="document.getElementById('ticket-voucher-modal').style.display='none'; if(typeof closeBookingsHub === 'function') closeBookingsHub(); if(document.getElementById('active-bookings-section')) document.getElementById('active-bookings-section').scrollIntoView({behavior:'smooth'});" class="btn-small btn-primary" style="width:100%; padding: 0.65rem; border-radius: 10px; cursor: pointer;">
            Done
        </button>
    </div>
    `;

    ticketModal.style.display = 'flex';
};

window.showDigitalVoucherById = function (ref) {
    const local = window.tnGetUserStorage ? window.tnGetUserStorage('myBookings', []) : [];
    const match = local.find(b => b.booking_ref === ref);
    if (match) {
        showDigitalVoucher(match);
    } else {
        fetch('/api/bookings/my-bookings')
            .then(r => r.json())
            .then(list => {
                const b = (list || []).find(x => x.booking_ref === ref);
                if (b) showDigitalVoucher(b);
                else showAppToast('Booking voucher loaded.', 'info');
            })
            .catch(() => showAppToast('Could not load voucher.', 'error'));
    }
};

window.cancelBookingAction = async function (id, ref, title, price) {
    if (!confirm(`Are you sure you want to cancel booking for "${title}" (PNR: ${ref})?\n\n100% refund of ₹${Number(price).toLocaleString()} will be credited back to your original payment method.`)) {
        return;
    }

    try {
        await fetch(`/api/bookings/${id}`, { method: 'DELETE' });
    } catch (e) { }

    // Update user-isolated storage
    try {
        const local = window.tnGetUserStorage ? window.tnGetUserStorage('myBookings', []) : [];
        const updated = local.filter(b => b.booking_ref !== ref && b.id != id);
        if (window.tnSetUserStorage) window.tnSetUserStorage('myBookings', updated);
    } catch (e) { }

    // Dispatch real notification
    dispatchRealNotification({
        type: 'cancel',
        title: `❌ Booking Cancelled: ${title}`,
        message: `PNR: ${ref} has been cancelled. Full refund of ₹${Number(price).toLocaleString()} initiated.`,
        actionText: 'Book Alternative',
        actionType: 'bookings_hub'
    });

    showAppToast(`Booking ${ref} cancelled. Refund initiated!`, 'info');
    renderActiveBookings();
};

// ========================================================
// 7. DEDICATED ACTIVE BOOKINGS & TICKETS RENDERER
// ========================================================
window.renderActiveBookings = async function (targetContainerId) {
    const mainList = targetContainerId ? document.getElementById(targetContainerId) : document.getElementById('active-bookings-list');
    const myTripsContainer = document.getElementById('bookings-container');
    const countBadge = document.getElementById('bookings-count-badge');

    let serverBookings = [];
    const token = localStorage.getItem('token');
    try {
        const res = await fetch('/api/bookings/my-bookings', {
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        if (res.ok) serverBookings = await res.json();
    } catch (e) { }

    const localBookings = window.tnGetUserStorage ? window.tnGetUserStorage('myBookings', []) : [];
    const combined = [...(Array.isArray(serverBookings) ? serverBookings : [])];
    localBookings.forEach(lb => {
        if (!combined.some(cb => cb.booking_ref === lb.booking_ref)) {
            combined.unshift(lb);
        }
    });

    const activeBookings = combined.filter(b => b.status !== 'Cancelled');

    if (countBadge) countBadge.textContent = activeBookings.length;

    const renderToContainer = (container) => {
        if (!container) return;
        if (activeBookings.length === 0) {
            if (container.id === 'active-bookings-list') {
                const sec = document.getElementById('active-bookings-section');
                if (sec) sec.style.display = 'none';
                return;
            }
            container.innerHTML = `
            <div style="text-align: center; padding: 2.5rem 1.5rem; background: rgba(233, 232, 248, 0.4); border: 2px dashed rgba(48, 46, 92, 0.1); border-radius: 16px; grid-column: 1 / -1;">
                <div style="font-size: 2.2rem; margin-bottom: 0.5rem; color: #a88e66;"><i class="fa-solid fa-ticket"></i></div>
                <h4 style="margin: 0; color: #242346; font-size: 1.1rem;">No Active Bookings Yet</h4>
                <p style="margin: 4px 0 1.2rem 0; color: #56557b; font-size: 0.85rem;">Book verified hotel suites, flight passes, cabs or buses with instant PNR tickets!</p>
                <div style="display: flex; justify-content: center; gap: 8px; flex-wrap: wrap;">
                    <button onclick="openBookingsHub('hotels')" class="btn-small btn-primary" style="padding: 0.5rem 1rem; border-radius: 8px;"><i class="fa-solid fa-hotel"></i> Book Hotel</button>
                    <button onclick="openBookingsHub('flights')" class="btn-small" style="background:#302e5c; color:#242346; border:none; padding:0.5rem 1rem; border-radius:8px; cursor:pointer;"><i class="fa-solid fa-plane"></i> Book Flight</button>
                    <button onclick="openBookingsHub('cabs')" class="btn-small" style="background:#302e5c; color:#242346; border:none; padding:0.5rem 1rem; border-radius:8px; cursor:pointer;"><i class="fa-solid fa-taxi"></i> Book Cab</button>
                    <button onclick="openBookingsHub('buses')" class="btn-small" style="background:#302e5c; color:#242346; border:none; padding:0.5rem 1rem; border-radius:8px; cursor:pointer;"><i class="fa-solid fa-bus"></i> Book Bus</button>
                </div>
            </div>
            `;
            return;
        }

        if (container.id === 'active-bookings-list') {
            const sec = document.getElementById('active-bookings-section');
            if (sec) sec.style.display = 'block';
        }

        let html = '';
        activeBookings.forEach(b => {
            const icon = b.type === 'flight' ? 'fa-plane-departure' : b.type === 'hotel' ? 'fa-hotel' : b.type === 'cab' ? 'fa-taxi' : 'fa-bus';
            const typeColor = b.type === 'flight' ? '#5b7ec2' : b.type === 'hotel' ? '#5b7ec2' : b.type === 'cab' ? '#34335a' : '#df8a6c';
            const typeEmoji = b.type === 'flight' ? '✈️' : b.type === 'hotel' ? '🏨' : b.type === 'cab' ? '🚕' : '🚌';
            const priceFormatted = Number(b.price || 0).toLocaleString();

            html += `
            <div class="active-booking-card">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span class="booking-badge-tag" style="background: ${typeColor}22; color: ${typeColor}; border: 1px solid ${typeColor}55;">
                        <i class="fa-solid ${icon}"></i> ${b.type ? b.type.toUpperCase() : 'TRANSIT'}
                    </span>
                    <span class="pnr-copy-chip" onclick="navigator.clipboard.writeText('${b.booking_ref}'); showAppToast('PNR Copied: ${b.booking_ref}', 'info');" title="Click to copy PNR">
                        PNR: ${b.booking_ref} <i class="fa-regular fa-copy" style="font-size:0.7rem;"></i>
                    </span>
                </div>

                <div>
                    <h3 style="margin: 0; color: #242346; font-size: 1.05rem; display: flex; align-items: center; gap: 6px;">
                        ${typeEmoji} ${b.title || b.item_name}
                    </h3>
                    <div style="font-size: 0.8rem; color: #56557b; margin-top: 3px;">
                        ${b.subtitle || b.details || 'Confirmed Booking'}
                    </div>
                </div>

                <div class="ticket-tear-line"></div>

                <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.8rem; color: #5b7ec2;">
                    <div>
                        <i class="fa-regular fa-calendar" style="color: var(--primary); margin-right: 4px;"></i> 
                        ${b.travel_date || b.date || 'Upcoming'}
                    </div>
                    <div style="color: #34335a; font-weight: 700; font-size: 1rem;">
                        ₹${priceFormatted}
                    </div>
                </div>

                <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.72rem; color: #56557b;">
                    <span><i class="fa-solid ${b.payment_id ? 'fa-circle-check' : 'fa-clock'}" style="color: ${b.payment_id ? '#059669' : '#d97706'};"></i> ${b.payment_id ? 'Paid via Razorpay' : 'Payment Pending'}</span>
                    <span>${b.status || 'Saved'}</span>
                </div>

                <div style="display: flex; gap: 8px; margin-top: 0.4rem;">
                    <button onclick="showDigitalVoucherById('${b.booking_ref}')" class="btn-small btn-primary" style="flex: 1; padding: 0.45rem 0.8rem; border-radius: 8px; font-size: 0.8rem; display: flex; align-items: center; justify-content: center; gap: 6px;">
                        <i class="fa-solid fa-qrcode"></i> View E-Ticket
                    </button>
                    <button onclick="cancelBookingAction('${b.id}', '${b.booking_ref}', '${(b.title || b.item_name || 'Booking').replace(/'/g, "\\'")}', ${b.price})" class="btn-small" style="background: rgba(141, 185, 240, 0.12); border: 1px solid rgba(141, 185, 240, 0.25); color: #e89a7e; padding: 0.45rem 0.8rem; border-radius: 8px; font-size: 0.8rem; cursor: pointer;">
                        Cancel
                    </button>
                </div>
            </div>
            `;
        });
        container.innerHTML = html;
    };

    if (mainList) renderToContainer(mainList);
    if (myTripsContainer) renderToContainer(myTripsContainer);
};

// ========================================================
// 8. REAL DYNAMIC ACTION NOTIFICATION DISPATCHER
// ========================================================
window.dispatchRealNotification = function (notif) {
    if (!notif || !notif.title) return;
    const notifs = getStoredNotifications();
    const id = 'notif-' + Date.now();
    const iconMap = {
        booking: { icon: 'fa-ticket', color: '#34335a', tag: 'Booking Confirmed' },
        plan: { icon: 'fa-wand-magic-sparkles', color: '#3e3c72', tag: 'Trip Planned' },
        magic_plan: { icon: 'fa-compass', color: '#34335a', tag: 'AI Magic Itinerary' },
        save_trip: { icon: 'fa-bookmark', color: '#302e5c', tag: 'Saved Trip' },
        surprise: { icon: 'fa-dice', color: '#34335a', tag: 'Surprise Unlocked' },
        cancel: { icon: 'fa-ban', color: '#302e5c', tag: 'Cancelled' }
    };
    const meta = iconMap[notif.type] || { icon: 'fa-bell', color: 'var(--primary)', tag: 'Update' };
    const newNotif = {
        id,
        icon: notif.icon || meta.icon,
        iconColor: notif.iconColor || meta.color,
        tag: notif.tag || meta.tag,
        badgeColor: notif.badgeColor || meta.color,
        title: notif.title,
        message: notif.message || '',
        time: 'Just now',
        actionText: notif.actionText || 'View Details',
        actionType: notif.actionType || notif.type,
        payload: notif.payload || null,
        is_read: false
    };

    notifs.unshift(newNotif);
    saveStoredNotifications(notifs);

    if (typeof loadNotifications === 'function') {
        loadNotifications();
    }

    // Audio chime via Web Audio API (gentle pleasant 2-tone chime)
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
            const ctx = new AudioCtx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
            osc.frequency.exponentialRampToValueAtTime(880.00, ctx.currentTime + 0.12); // A5
            gain.gain.setValueAtTime(0.1, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.4);
        }
    } catch (e) { }

    // Active Toast
    if (typeof showAppToast === 'function') {
        showAppToast(notif.title, 'success');
    }
};

function triggerCrazyMode() {
    const canvas = document.createElement('div');
    canvas.style.position = 'fixed';
    canvas.style.top = '0'; canvas.style.left = '0'; canvas.style.width = '100%'; canvas.style.height = '100%';
    canvas.style.pointerEvents = 'none'; canvas.style.zIndex = '9998';
    canvas.style.overflow = 'hidden';
    document.body.appendChild(canvas);

    const colors = ['var(--primary)', '#5b7ec2', '#df8a6c', '#e28c6f', '#302e5c'];
    for (let i = 0; i < 80; i++) {
        const p = document.createElement('div');
        p.style.position = 'absolute';
        p.style.width = '12px'; p.style.height = '12px';
        p.style.background = colors[Math.floor(Math.random() * colors.length)];
        p.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
        p.style.left = Math.random() * 100 + 'vw';
        p.style.top = '-20px';
        p.style.opacity = Math.random() * 0.8 + 0.2;
        p.style.transform = `rotate(${Math.random() * 360}deg)`;
        p.style.transition = 'top ' + (Math.random() * 2 + 1.5) + 's cubic-bezier(0.25, 0.46, 0.45, 0.94), transform ' + (Math.random() * 2 + 1.5) + 's linear';
        canvas.appendChild(p);

        setTimeout(() => {
            p.style.top = '110vh';
            p.style.transform = `rotate(${Math.random() * 720}deg)`;
        }, 100);
    }
    setTimeout(() => canvas.remove(), 4000);
}




// ==========================================
// NEW FEATURES: Voice Search, PDF, WhatsApp
// ==========================================

// 1. Smart Natural English + Hinglish Voice-to-Trip Parser
// Parses:
// - "Delhi se Manali jana hai 4 din ke liye budget 15000"
// - "Mumbai se Goa 5 din 20 hazar 3 log"
// - "from Mumbai to Goa for 5 days budget 25 thousand for 2 people"
// - "Ladakh 6 days under 30k"
function parseVoiceCommand(transcript) {
    const rawText = String(transcript || '').trim();
    if (!rawText) return { fromCity: null, toCity: null, numDays: null, budget: null, travelers: null };
    let text = rawText.toLowerCase().replace(/[₹,]/g, ' ').replace(/\s+/g, ' ').trim();

    let fromCity = null, toCity = null, numDays = null, budget = null, travelers = null;

    const wordNums = {
        'ek': 1, 'one': 1, 'do': 2, 'two': 2, 'teen': 3, 'three': 3,
        'char': 4, 'chaar': 4, 'four': 4, 'paanch': 5, 'panch': 5, 'five': 5,
        'chhe': 6, 'che': 6, 'six': 6, 'saat': 7, 'seven': 7, 'aath': 8, 'eight': 8,
        'nau': 9, 'nine': 9, 'das': 10, 'ten': 10, 'gyarah': 11, 'eleven': 11,
        'barah': 12, 'twelve': 12, 'pandrah': 15, 'fifteen': 15, 'bees': 20, 'twenty': 20
    };
    const toNum = (tok) => {
        if (!tok) return null;
        const n = parseFloat(tok);
        if (!isNaN(n)) return n;
        return wordNums[tok.toLowerCase()] || null;
    };
    const cleanCity = (str) => {
        if (!str) return null;
        const cleaned = str
            .replace(/\b(mein|me|ka|ki|ke|ko|jana|jaana|ghoomne|ghumne|chale|chalna|hai|h|hu|hoon|plan|trip|tour|travel|make|a|my|for|budget|under|with|in|to|from|se|kaafi|lagbhag|around|approx|rs|inr|rupees?|rupay|rupaye|days?|din|dino|night|nights|raat)\b/gi, ' ')
            .replace(/\d+(\.\d+)?\s*(k|lakh|lac|hazaar|hazar|thousand)?/gi, ' ')
            .replace(/[^a-z\s]/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!cleaned || cleaned.length < 2) return null;
        return cleaned.split(' ').slice(0, 3).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    };

    // --- 1. Extract Budget (handles 15000, 15k, 20 hazar/hazaar/thousand, 1.5 lakh) ---
    let budgetMatch = text.match(/(?:budget|under|approx|around|kharch|kharcha|rs\.?|inr)\s*(?:of|is|ka|mein|me|around|approx)?\s*(\d+(?:\.\d+)?)\s*(lakh|lac|hazaar|hazar|thousand|k)?\b/);
    if (!budgetMatch) {
        budgetMatch = text.match(/\b(\d+(?:\.\d+)?)\s*(lakh|lac|hazaar|hazar|thousand|k)\b/);
    }
    if (!budgetMatch) {
        budgetMatch = text.match(/\b(\d{4,7})\s*(?:rupees?|rupaye?|rupay|rs|inr)?\b/);
    }
    if (budgetMatch) {
        let amt = parseFloat(budgetMatch[1]);
        const unit = (budgetMatch[2] || '').toLowerCase();
        if (unit === 'lakh' || unit === 'lac') amt *= 100000;
        else if (unit === 'hazaar' || unit === 'hazar' || unit === 'thousand' || unit === 'k') amt *= 1000;
        if (amt >= 500 && amt <= 50000000) budget = Math.round(amt);
    }

    // --- 2. Extract Days (English + Hinglish: "4 din ke liye", "for 5 days", "paanch din") ---
    const daysMatch = text.match(/\b(\d+|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|che|six|saat|seven|aath|eight|nau|nine|das|ten|pandrah|fifteen)\s*(?:days?|din|dino)(?:\s+ke\s+liye)?\b/);
    if (daysMatch) {
        const parsed = toNum(daysMatch[1]);
        if (parsed && parsed >= 1 && parsed <= 30) numDays = Math.round(parsed);
    }

    // --- 3. Extract Travelers (English + Hinglish: "2 log", "3 friends", "couple", "solo") ---
    if (/\bsolo\b|\bakele\b|\bakela\b/.test(text)) travelers = 1;
    else if (/\bcouple\b/.test(text)) travelers = 2;
    else {
        const travMatch = text.match(/\b(\d+|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight)\s*(?:log|logo|logon|bande|dost|friends?|people|person|persons|travelers?|travellers?|pax|adults?|members?)\b/);
        if (travMatch) {
            const p = toNum(travMatch[1]);
            if (p && p >= 1 && p <= 30) travelers = Math.round(p);
        }
    }

    // --- 4. Extract Origin & Destination ---
    // Pattern A: Hinglish "<ORIGIN> se <DEST> jana/jaana/..."
    let seMatch = text.match(/^(?:mujhe|humko|hume|main|mai|i want to go|plan|trip)?\s*([a-z\s]{2,28}?)\s+se\s+([a-z\s]{2,32}?)(?:\s+(?:jana|jaana|ghoomne|ghumne|chale|chalna|for|ke\s+liye|budget|under|with|\d)|\s*$)/);
    if (seMatch) {
        fromCity = cleanCity(seMatch[1]);
        toCity = cleanCity(seMatch[2]);
    }
    // Pattern B: English "from <ORIGIN> to <DEST>"
    if (!toCity) {
        const enMatch = text.match(/\bfrom\s+([a-z\s]{2,28}?)\s+to\s+([a-z\s]{2,32}?)(?:\s+(?:for|with|budget|under|in|on|\d)|\s*$)/);
        if (enMatch) {
            fromCity = cleanCity(enMatch[1]);
            toCity = cleanCity(enMatch[2]);
        }
    }
    // Pattern C: "to <DEST>" or "<DEST> jana hai"
    if (!toCity) {
        const toOnly = text.match(/\bto\s+([a-z\s]{2,32}?)(?:\s+(?:for|with|budget|under|in|on|\d)|\s*$)/);
        if (toOnly) toCity = cleanCity(toOnly[1]);
    }
    if (!toCity) {
        const janaOnly = text.match(/([a-z\s]{2,30}?)\s+(?:jana|jaana|ghoomne|ghumne)\b/);
        if (janaOnly) toCity = cleanCity(janaOnly[1]);
    }
    // Pattern D: Fallback clean leftover city
    if (!toCity) {
        toCity = cleanCity(text);
    }

    return { fromCity, toCity, numDays, budget, travelers };
}
window.parseVoiceCommand = parseVoiceCommand;

window.applyVoiceQuery = function (queryText, autoPlan = true) {
    if (!queryText || !queryText.trim()) return;
    const { fromCity, toCity, numDays, budget, travelers } = parseVoiceCommand(queryText);

    const originInput = document.getElementById('origin-input');
    const destInput = document.getElementById('destination-input');
    const datesEl = document.getElementById('dates-input');
    const budgetEl = document.getElementById('budget-input');
    const peopleEl = document.getElementById('people-input');

    if (fromCity && originInput) {
        originInput.value = fromCity;
        if (window.tnSetUserStorage) window.tnSetUserStorage('triponext_user_origin', fromCity);
    }
    if (toCity && destInput) destInput.value = toCity;
    if (fromCity && document.getElementById('calc-origin')) document.getElementById('calc-origin').value = fromCity;
    if (toCity && document.getElementById('calc-dest')) document.getElementById('calc-dest').value = toCity;

    if (numDays && numDays > 0) {
        window._selectedNumDays = numDays;
        if (document.getElementById('calc-days')) document.getElementById('calc-days').value = numDays;
        if (datesEl) {
            const start = new Date(Date.now() + 2 * 86400000);
            const end = new Date(start.getTime() + (numDays - 1) * 86400000);
            const opt = { month: 'short', day: 'numeric' };
            datesEl.value = `${start.toLocaleDateString('en-US', opt)} - ${end.toLocaleDateString('en-US', opt)} (${numDays} Days)`;
        }
    }

    if (budget && budgetEl) {
        const perPersonBudget = (travelers && travelers > 1) ? Math.round(budget / travelers) : budget;
        budgetEl.value = perPersonBudget;
    }
    if (travelers && peopleEl) peopleEl.value = travelers;

    const modal = document.getElementById('sub-feature-modal');
    if (modal) modal.style.display = 'none';

    const summary = [
        fromCity ? `From: ${fromCity}` : '',
        toCity ? `To: ${toCity}` : '',
        numDays ? `${numDays} days` : '',
        budget ? `₹${budget.toLocaleString('en-IN')}` : '',
        travelers ? `${travelers} traveler${travelers > 1 ? 's' : ''}` : ''
    ].filter(Boolean).join(' · ');

    if (window.showAppToast && summary) window.showAppToast(`Voice Trip: ${summary}`, 'success');

    if (autoPlan && toCity && typeof planTrip === 'function') {
        setTimeout(() => planTrip(), 260);
    }
};

let _tnVoiceLang = 'en-IN';
let _tnVoiceRec = null;

window.setVoiceAssistantLang = function (lang) {
    _tnVoiceLang = lang;
    document.querySelectorAll('.tn-voice-lang-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.lang === lang);
    });
};

window.updateVoicePreviewChips = function (val) {
    const box = document.getElementById('tn-voice-chips');
    if (!box) return;
    const p = parseVoiceCommand(val);
    const chips = [
        p.fromCity ? `<span class="tn-voice-chip"><i class="fa-solid fa-plane-departure"></i> From: <strong>${window.tnEscapeHtml ? window.tnEscapeHtml(p.fromCity) : p.fromCity}</strong></span>` : '',
        p.toCity ? `<span class="tn-voice-chip"><i class="fa-solid fa-location-dot"></i> To: <strong>${window.tnEscapeHtml ? window.tnEscapeHtml(p.toCity) : p.toCity}</strong></span>` : '',
        p.numDays ? `<span class="tn-voice-chip"><i class="fa-regular fa-calendar"></i> <strong>${p.numDays} Days</strong></span>` : '',
        p.budget ? `<span class="tn-voice-chip"><i class="fa-solid fa-wallet"></i> <strong>₹${p.budget.toLocaleString('en-IN')}</strong></span>` : '',
        p.travelers ? `<span class="tn-voice-chip"><i class="fa-solid fa-users"></i> <strong>${p.travelers} ${p.travelers > 1 ? 'People' : 'Person'}</strong></span>` : ''
    ].filter(Boolean);
    box.innerHTML = chips.length ? chips.join('') : '<span class="tn-voice-chip muted">Speak or type: "Delhi se Manali 4 din budget 15000"</span>';
};

window.startVoiceListeningInModal = function () {
    const micBtn = document.getElementById('tn-voice-mic-btn');
    const statusEl = document.getElementById('tn-voice-status');
    const inputEl = document.getElementById('voice-custom-query');
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
        if (statusEl) statusEl.textContent = 'Voice mic unavailable on this device/browser — type your trip below & tap Plan!';
        if (inputEl) inputEl.focus();
        return;
    }

    try {
        if (_tnVoiceRec) {
            try { _tnVoiceRec.stop(); } catch (e) { }
        }
        const rec = new SpeechRecognition();
        _tnVoiceRec = rec;
        rec.lang = _tnVoiceLang;
        rec.interimResults = true;
        rec.continuous = false;
        rec.maxAlternatives = 1;

        if (micBtn) micBtn.classList.add('listening');
        if (statusEl) statusEl.textContent = _tnVoiceLang === 'hi-IN' ? 'Sun raha hoon... boliye (e.g. "Delhi se Manali 4 din 15000")' : 'Listening... speak naturally!';

        let latestTranscript = '';
        rec.onresult = (e) => {
            let txt = '';
            for (let i = 0; i < e.results.length; i++) {
                txt += e.results[i][0].transcript;
            }
            latestTranscript = txt.trim();
            if (inputEl) inputEl.value = latestTranscript;
            window.updateVoicePreviewChips(latestTranscript);
        };
        rec.onerror = (ev) => {
            if (micBtn) micBtn.classList.remove('listening');
            if (statusEl) {
                statusEl.textContent = ev.error === 'not-allowed'
                    ? 'Microphone permission denied. Allow mic permission in Android/browser settings, or type below!'
                    : 'Could not hear clearly. Tap mic to retry or type your trip below.';
            }
        };
        rec.onend = () => {
            if (micBtn) micBtn.classList.remove('listening');
            if (latestTranscript) {
                const parsed = parseVoiceCommand(latestTranscript);
                if (parsed.toCity) {
                    if (statusEl) statusEl.textContent = 'Got it! Planning your trip automatically...';
                    setTimeout(() => {
                        if (document.getElementById('sub-feature-modal')?.style.display === 'flex') {
                            window.applyVoiceQuery(latestTranscript, true);
                        }
                    }, 950);
                } else if (statusEl) {
                    statusEl.textContent = 'Add a destination and tap Plan My Trip!';
                }
            }
        };
        rec.start();
    } catch (e) {
        if (micBtn) micBtn.classList.remove('listening');
        if (statusEl) statusEl.textContent = 'Mic error — please type your trip below.';
    }
};

window.openVoiceAssistantModal = function (autoStart = true) {
    let subModal = document.getElementById('sub-feature-modal');
    if (!subModal) {
        subModal = document.createElement('div');
        subModal.id = 'sub-feature-modal';
        subModal.className = 'modal-overlay';
        document.body.appendChild(subModal);
    }
    subModal.innerHTML = `
    <div class="modal-content tn-voice-dialog" style="max-width:500px; border-radius:20px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.8rem;">
            <h3 style="margin:0; font-size:1.15rem; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-microphone-lines" style="color:var(--primary)"></i> Smart Voice Trip Planner
            </h3>
            <button type="button" onclick="if(_tnVoiceRec){try{_tnVoiceRec.stop();}catch(e){}} document.getElementById('sub-feature-modal').style.display='none'" style="background:none; border:none; color:var(--text-muted); font-size:1.3rem; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>

        <div class="tn-voice-lang-row">
            <button type="button" class="tn-voice-lang-btn ${_tnVoiceLang === 'en-IN' ? 'active' : ''}" data-lang="en-IN" onclick="setVoiceAssistantLang('en-IN')">English / Hinglish</button>
            <button type="button" class="tn-voice-lang-btn ${_tnVoiceLang === 'hi-IN' ? 'active' : ''}" data-lang="hi-IN" onclick="setVoiceAssistantLang('hi-IN')">हिन्दी (Hindi)</button>
        </div>

        <div class="tn-voice-mic-center">
            <button type="button" id="tn-voice-mic-btn" class="tn-voice-mic-btn" onclick="startVoiceListeningInModal()" aria-label="Start voice input">
                <i class="fa-solid fa-microphone"></i>
            </button>
            <div id="tn-voice-status" class="tn-voice-status">Tap mic &amp; say where, how many days &amp; budget!</div>
        </div>

        <div id="tn-voice-chips" class="tn-voice-chips">
            <span class="tn-voice-chip muted">Speak or type: "Delhi se Manali 4 din budget 15000"</span>
        </div>

        <div style="display:flex; gap:0.5rem; margin-top:0.85rem;">
            <input type="text" id="voice-custom-query" placeholder="e.g. Delhi se Manali 4 din ke liye budget 15000" class="glass-select" style="flex:1;" oninput="updateVoicePreviewChips(this.value)" onkeypress="if(event.key==='Enter') applyVoiceQuery(this.value, true)">
            <button type="button" onclick="applyVoiceQuery(document.getElementById('voice-custom-query').value, true)" class="btn tn-voice-plan-btn">
                Plan Trip
            </button>
        </div>

        <div class="tn-voice-examples">
            <button type="button" onclick="document.getElementById('voice-custom-query').value=this.dataset.cmd; updateVoicePreviewChips(this.dataset.cmd); applyVoiceQuery(this.dataset.cmd, true);" data-cmd="Delhi se Manali jana hai 4 din ke liye budget 15000">Delhi → Manali · 4 din · ₹15k</button>
            <button type="button" onclick="document.getElementById('voice-custom-query').value=this.dataset.cmd; updateVoicePreviewChips(this.dataset.cmd); applyVoiceQuery(this.dataset.cmd, true);" data-cmd="From Mumbai to Goa for 3 days budget 20000 for 2 people">Mumbai → Goa · 3 days · ₹20k</button>
        </div>
    </div>
    `;
    subModal.style.display = 'flex';
    if (autoStart) setTimeout(() => window.startVoiceListeningInModal(), 220);
};

let _tnDirectVoiceRec = null;
let _tnDirectVoiceActive = false;

function removeDirectVoicePill() {
    const pill = document.getElementById('tn-direct-voice-pill');
    if (pill) pill.remove();
}

function showDirectVoicePill(text) {
    let pill = document.getElementById('tn-direct-voice-pill');
    if (!pill) {
        pill = document.createElement('div');
        pill.id = 'tn-direct-voice-pill';
        pill.className = 'tn-direct-voice-pill';
        pill.innerHTML = `<span class="tn-direct-voice-dot"></span><span class="tn-direct-voice-text" id="tn-direct-voice-text"></span><button type="button" class="tn-direct-voice-stop" id="tn-direct-voice-stop-btn" aria-label="Stop listening"><i class="fa-solid fa-xmark"></i></button>`;
        document.body.appendChild(pill);
        const stopBtn = document.getElementById('tn-direct-voice-stop-btn');
        if (stopBtn) stopBtn.onclick = () => window.stopDirectVoiceTrip();
    }
    const textEl = document.getElementById('tn-direct-voice-text');
    if (textEl) textEl.textContent = text;
}

window.stopDirectVoiceTrip = function () {
    _tnDirectVoiceActive = false;
    const voiceBtn = document.getElementById('voice-search-btn');
    if (voiceBtn) voiceBtn.classList.remove('listening');
    if (_tnDirectVoiceRec) {
        try { _tnDirectVoiceRec.stop(); } catch (e) { }
        _tnDirectVoiceRec = null;
    }
    removeDirectVoicePill();
};

window.__onTripoNextVoiceResult = function (transcript) {
    window.stopDirectVoiceTrip();
    const text = String(transcript || '').trim();
    if (!text) return;
    if (typeof window.applyVoiceQuery === 'function') {
        window.applyVoiceQuery(text, true);
    }
};

window.__onTripoNextVoiceError = function (msg) {
    window.stopDirectVoiceTrip();
    if (msg && window.showAppToast) showAppToast(msg, 'error');
};

window.startDirectVoiceTrip = function () {
    // 1. Inside Capacitor Android APK: use 100% NATIVE Android Speech Recognizer (never fails in WebView!)
    if (window.TripoNextNative && typeof window.TripoNextNative.startNativeVoiceInput === 'function') {
        const voiceBtn = document.getElementById('voice-search-btn');
        if (voiceBtn) voiceBtn.classList.add('listening');
        showDirectVoicePill('Opening microphone...');
        try {
            window.TripoNextNative.startNativeVoiceInput(_tnVoiceLang || 'en-IN');
        } catch (e) {
            window.stopDirectVoiceTrip();
            if (window.showAppToast) showAppToast('Could not start microphone.', 'error');
        }
        return;
    }

    if (_tnDirectVoiceActive) {
        window.stopDirectVoiceTrip();
        return;
    }
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
        if (window.showAppToast) showAppToast('Voice input is not supported on this device browser.', 'error');
        return;
    }
    const voiceBtn = document.getElementById('voice-search-btn');
    try {
        const rec = new SpeechRec();
        _tnDirectVoiceRec = rec;
        _tnDirectVoiceActive = true;
        rec.lang = _tnVoiceLang || 'en-IN';
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        let finalTranscript = '';

        if (voiceBtn) voiceBtn.classList.add('listening');
        showDirectVoicePill('Listening... speak your trip');

        rec.onresult = (event) => {
            let interim = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const seg = event.results[i][0].transcript || '';
                if (event.results[i].isFinal) finalTranscript += ' ' + seg;
                else interim += seg;
            }
            const display = (finalTranscript + ' ' + interim).trim();
            if (display) showDirectVoicePill(display);
        };
        rec.onerror = (ev) => {
            const msg = ev && ev.error === 'not-allowed' ? 'Microphone permission denied. Allow mic in App Settings.' : 'Could not hear clearly. Tap mic to try again.';
            if (window.showAppToast) showAppToast(msg, 'error');
            window.stopDirectVoiceTrip();
        };
        rec.onend = () => {
            const captured = finalTranscript.trim();
            window.stopDirectVoiceTrip();
            if (captured) {
                window.applyVoiceQuery(captured, true);
            }
        };
        rec.start();
    } catch (e) {
        window.stopDirectVoiceTrip();
        if (window.showAppToast) showAppToast('Could not start microphone.', 'error');
    }
};

document.addEventListener('DOMContentLoaded', () => {
    const voiceBtn = document.getElementById('voice-search-btn');
    if (voiceBtn) {
        voiceBtn.addEventListener('click', () => {
            window.startDirectVoiceTrip();
        });
    }
});

// Helper: Build Dedicated Linear Route & Expedition Blueprint HTML (Distinct from Day-by-Day schedule)
function renderLinearRoutePDFHTML(plan) {
    const destName = plan.destination || "Trip Destination";
    const numDays = plan.days || 3;
    const dateStr = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    const weatherText = plan.weatherData ? `${plan.weatherData.temperature}°C • ${plan.weatherData.condition || 'Pleasant & Clear'}` : "24°C • Fair & Pleasant";
    const feelsLikeText = (plan.weatherData && plan.weatherData.feelsLike) ? `${plan.weatherData.feelsLike}°C` : "25°C";
    const windText = (plan.weatherData && plan.weatherData.windspeed) ? `${plan.weatherData.windspeed} km/h` : "12 km/h";
    const humidityText = (plan.weatherData && plan.weatherData.humidity) ? `${plan.weatherData.humidity}%` : "55%";
    const budgetVal = typeof plan.budget === 'number' ? `₹${plan.budget.toLocaleString('en-IN')}` : (plan.budget || '₹15,000');

    // Transport & Distance
    let distanceText = document.getElementById('trip-distance') ? document.getElementById('trip-distance').innerText : "";
    let distanceNum = parseInt(distanceText);
    let transportRec = "🚗 Recommended: Express Highway / Cab Drive";
    if (!isNaN(distanceNum)) {
        if (distanceNum < 200) transportRec = "🚗 Short Distance: Cab / Private Car (" + distanceText + ")";
        else if (distanceNum < 800) transportRec = "🚆 Medium Distance: Express Rail / Intercity Bus (" + distanceText + ")";
        else transportRec = "✈️ Long Distance: Direct Flight Connection (" + distanceText + ")";
    }

    // Milestones / Linear Waypoints
    const attractions = (typeof famousAttractions !== 'undefined' && famousAttractions.length > 0) ? famousAttractions : [
        { name: `${destName} Central Heritage Corridor`, img: '' },
        { name: `${destName} Panoramic Viewpoint & Fort`, img: '' },
        { name: `${destName} Royal Palace & Gardens`, img: '' },
        { name: `${destName} Traditional Craft Bazaar`, img: '' }
    ];
    const restaurants = (typeof famousRestaurants !== 'undefined' && famousRestaurants.length > 0) ? famousRestaurants : [
        { name: `${destName} Heritage Dhaba & Cafe`, img: '' },
        { name: `Royal Treat Restaurant & Spice Lounge`, img: '' }
    ];

    const packing = (plan.packingList && plan.packingList.length > 0) ? plan.packingList : [
        "Government ID Card / Passport & Travel Confirmations",
        "Universal Fast Power Bank & Charging Cables",
        "Comfortable Walking / Running Footwear",
        "Emergency First-Aid, Prescription Medicines & ORS",
        "Climate-Adaptive Clothing & Travel Layers"
    ];

    const insiderTips = (plan.insiderTips && plan.insiderTips.length > 0) ? plan.insiderTips : [
        `Pre-download offline Google Maps for ${destName} route corridor before departure.`,
        "Keep small cash denominations ready for highway tolls, state entry, and local transit.",
        "Target early departure at 06:00 AM to avoid peak highway and city congestion.",
        "Reserve key monument and attraction entry passes online to bypass physical counter queues."
    ];

    return `
        <div id="linear-route-pdf-root" style="width: 660px; max-width: 660px; margin: 0 auto; padding: 0; background: #ffffff; color: #242346; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; box-sizing: border-box; overflow: hidden;">
            <style>
                * { box-sizing: border-box !important; margin: 0; padding: 0; word-break: break-word; }
                body { background: #ffffff !important; }
            </style>

            <!-- Linear Route Blueprint Cover Header -->
            <div style="background: linear-gradient(135deg, #8db9f0 0%, #dce4f6 40%, #3e3c72 100%); border-radius: 12px; padding: 18px 20px; color: #ffffff; margin-bottom: 14px; box-shadow: 0 4px 15px rgba(233, 232, 248, 0.15);">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px;">
                    <div>
                        <div style="display: inline-flex; align-items: center; gap: 5px; background: rgba(48, 46, 92, 0.25); border: 1px solid rgba(48, 46, 92, 0.5); padding: 3px 10px; border-radius: 16px; font-size: 9px; font-weight: 800; letter-spacing: 1.2px; text-transform: uppercase; color: #5b7ec2; margin-bottom: 6px;">
                            🧭 TRIPONEXT LINEAR ROUTE & EXPEDITION BLUEPRINT
                        </div>
                        <div style="font-size: 26px; font-weight: 900; letter-spacing: -0.5px; line-height: 1.1; color: #ffffff;">
                            ${destName.toUpperCase()} ROUTE BLUEPRINT
                        </div>
                        <div style="font-size: 11px; color: #242346; margin-top: 4px; font-weight: 500;">
                            Corridor Route Plan &bull; ${numDays} Days &bull; Generated ${dateStr}
                        </div>
                    </div>
                    <div style="background: rgba(255, 255, 255, 0.12); border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 10px; padding: 6px 14px; text-align: center;">
                        <div style="font-size: 18px;">🛣️</div>
                        <div style="font-size: 8px; font-weight: 800; color: #ffffff; margin-top: 2px; letter-spacing: 0.6px;">LINEAR PLAN</div>
                    </div>
                </div>

                <!-- 4-Stat Corridor Strip -->
                <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; background: rgba(233, 232, 248, 0.25); padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.15);">
                    <div style="text-align: center;">
                        <div style="font-size: 8px; color: #56557b; text-transform: uppercase; font-weight: 700;">Expedition Mode</div>
                        <div style="font-size: 11px; font-weight: 800; color: #ffffff; margin-top: 2px;">${numDays} Days / ${destName}</div>
                    </div>
                    <div style="text-align: center; border-left: 1px solid rgba(255, 255, 255, 0.15);">
                        <div style="font-size: 8px; color: #56557b; text-transform: uppercase; font-weight: 700;">Allocated Budget</div>
                        <div style="font-size: 11px; font-weight: 800; color: #5b7ec2; margin-top: 2px;">${budgetVal}</div>
                    </div>
                    <div style="text-align: center; border-left: 1px solid rgba(255, 255, 255, 0.15);">
                        <div style="font-size: 8px; color: #56557b; text-transform: uppercase; font-weight: 700;">Weather Advisory</div>
                        <div style="font-size: 11px; font-weight: 800; color: #ffffff; margin-top: 2px;">${weatherText.split('•')[0].trim()}</div>
                    </div>
                    <div style="text-align: center; border-left: 1px solid rgba(255, 255, 255, 0.15);">
                        <div style="font-size: 8px; color: #56557b; text-transform: uppercase; font-weight: 700;">Transit Logistics</div>
                        <div style="font-size: 11px; font-weight: 800; color: #5b7ec2; margin-top: 2px;">${distanceText ? distanceText : 'Verified Route'}</div>
                    </div>
                </div>
            </div>

            <!-- Recommended Route & Transit Banner -->
            <div style="background: #f7f0e2; border: 1px solid #34335a; border-left: 4px solid #3e3c72; border-radius: 8px; padding: 10px 14px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <div style="font-size: 9px; font-weight: 800; text-transform: uppercase; color: #3e3c72; letter-spacing: 0.6px;">Primary Transit Corridor & Recommendation</div>
                    <div style="font-size: 12px; font-weight: 800; color: #dce4f6; margin-top: 2px;">${transportRec}</div>
                </div>
                <div style="font-size: 10px; color: #3e3c72; font-weight: 700; background: #242346; padding: 4px 10px; border-radius: 20px;">
                    Express Route Corridor
                </div>
            </div>

            <!-- Linear Route Timeline (CORRIDOR MILESTONES) -->
            <div style="margin-bottom: 14px;">
                <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.8px; color: #242346; margin-bottom: 10px; display: flex; align-items: center; gap: 6px;">
                    🛣️ Linear Route Milestones & Waypoint Sequence
                </div>

                <!-- Waypoint 01: Departure -->
                <div style="background: #ffffff; border: 1px solid #ede2cc; border-radius: 9px; padding: 10px 14px; margin-bottom: 8px; display: flex; gap: 12px; align-items: flex-start; page-break-inside: avoid !important;">
                    <div style="background: #3e3c72; color: #ffffff; width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 11px; flex-shrink: 0; box-shadow: 0 2px 6px rgba(48, 46, 92, 0.3);">
                        01
                    </div>
                    <div style="flex: 1;">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <div style="font-size: 12px; font-weight: 800; color: #242346;">Departure & Route Initiation</div>
                            <span style="font-size: 9px; font-weight: 700; background: #ede2cc; color: #3e3c72; padding: 2px 8px; border-radius: 10px;">TRANSIT START</span>
                        </div>
                        <div style="font-size: 11px; color: #3e3c72; margin-top: 3px;">
                            Embark along the prime transit corridor towards ${destName}. Ensure vehicle fluids and tire pressures are inspected or check in at the departure terminal 90 minutes ahead.
                        </div>
                        <div style="font-size: 10px; color: #624533; margin-top: 4px; display: flex; gap: 12px;">
                            <span>⏱️ Early Morning Start Recommended</span>
                            <span>⛽ Highway Rest Stops Available</span>
                        </div>
                    </div>
                </div>

                <!-- Waypoint 02: Arrival & Base Setup -->
                <div style="background: #ffffff; border: 1px solid #ede2cc; border-radius: 9px; padding: 10px 14px; margin-bottom: 8px; display: flex; gap: 12px; align-items: flex-start; page-break-inside: avoid !important;">
                    <div style="background: #302e5c; color: #ffffff; width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 11px; flex-shrink: 0; box-shadow: 0 2px 6px rgba(48, 46, 92, 0.3);">
                        02
                    </div>
                    <div style="flex: 1;">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <div style="font-size: 12px; font-weight: 800; color: #242346;">Arrival at ${destName} & Base Camp Setup</div>
                            <span style="font-size: 9px; font-weight: 700; background: #242346; color: #3e3c72; padding: 2px 8px; border-radius: 10px;">CHECK-IN & HUB</span>
                        </div>
                        <div style="font-size: 11px; color: #3e3c72; margin-top: 3px;">
                            Check into accommodations, unpack essential gear, and calibrate local SIM/network connectivity. Confirm transport options for regional explorations.
                        </div>
                        <div style="font-size: 10px; color: #624533; margin-top: 4px;">
                            <span>📍 Central Location &bull; Check-in Window: 12:00 PM - 02:00 PM</span>
                        </div>
                    </div>
                </div>

                <!-- Waypoint 03: Primary Sightseeing Milestones -->
                <div style="background: #ffffff; border: 1px solid #ede2cc; border-radius: 9px; padding: 10px 14px; margin-bottom: 8px; display: flex; gap: 12px; align-items: flex-start; page-break-inside: avoid !important;">
                    <div style="background: #302e5c; color: #ffffff; width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 11px; flex-shrink: 0; box-shadow: 0 2px 6px rgba(48, 46, 92, 0.3);">
                        03
                    </div>
                    <div style="flex: 1;">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <div style="font-size: 12px; font-weight: 800; color: #242346;">Primary Attraction Corridors & Landmarks</div>
                            <span style="font-size: 9px; font-weight: 700; background: #ede2cc; color: #302e5c; padding: 2px 8px; border-radius: 10px;">HIGHLIGHTS</span>
                        </div>
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 6px;">
                            ${attractions.slice(0, 4).map((att, idx) => `
                                <div style="background: #f7f0e2; border: 1px solid #ede2cc; border-radius: 6px; padding: 6px 8px;">
                                    <div style="font-size: 10px; font-weight: 800; color: #242346;">📍 ${att.name || 'Key Landmark'}</div>
                                    <div style="font-size: 9px; color: #624533; margin-top: 2px;">Waymark #${idx + 1} &bull; Sightseeing Corridor</div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>

                <!-- Waypoint 04: Culinary Route & Dining -->
                <div style="background: #ffffff; border: 1px solid #ede2cc; border-radius: 9px; padding: 10px 14px; margin-bottom: 8px; display: flex; gap: 12px; align-items: flex-start; page-break-inside: avoid !important;">
                    <div style="background: #3e3c72; color: #ffffff; width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 11px; flex-shrink: 0; box-shadow: 0 2px 6px rgba(48, 46, 92, 0.3);">
                        04
                    </div>
                    <div style="flex: 1;">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <div style="font-size: 12px; font-weight: 800; color: #242346;">Regional Gastronomy & Dining Waypoints</div>
                            <span style="font-size: 9px; font-weight: 700; background: #ede2cc; color: #3e3c72; padding: 2px 8px; border-radius: 10px;">CULINARY STOPS</span>
                        </div>
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 6px;">
                            ${restaurants.slice(0, 2).map((rst) => `
                                <div style="background: #f7f0e2; border: 1px solid #ede2cc; border-radius: 6px; padding: 6px 8px;">
                                    <div style="font-size: 10px; font-weight: 800; color: #242346;">🥘 ${rst.name || 'Local Specialty Restaurant'}</div>
                                    <div style="font-size: 9px; color: #624533; margin-top: 2px;">Authentic flavors & regional recipes</div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>

                <!-- Waypoint 05: Journey Wrap-up & Return -->
                <div style="background: #ffffff; border: 1px solid #ede2cc; border-radius: 9px; padding: 10px 14px; margin-bottom: 8px; display: flex; gap: 12px; align-items: flex-start; page-break-inside: avoid !important;">
                    <div style="background: #302e5c; color: #ffffff; width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 11px; flex-shrink: 0; box-shadow: 0 2px 6px rgba(48, 46, 92, 0.3);">
                        05
                    </div>
                    <div style="flex: 1;">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <div style="font-size: 12px; font-weight: 800; color: #242346;">Expedition Conclusion & Return Transit Leg</div>
                            <span style="font-size: 9px; font-weight: 700; background: #f7f0e2; color: #302e5c; padding: 2px 8px; border-radius: 10px;">RETURN LEG</span>
                        </div>
                        <div style="font-size: 11px; color: #3e3c72; margin-top: 3px;">
                            Souvenir shopping in local craft bazaars, hotel checkout settlement, and embarkation on return journey back to home base.
                        </div>
                    </div>
                </div>
            </div>

            <!-- Financial Allocation & Weather Summary 2-Column Row -->
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; page-break-inside: avoid !important;">
                <!-- Financial Matrix -->
                <div style="background: #f7f0e2; border: 1px solid #ede2cc; border-radius: 10px; padding: 10px 12px;">
                    <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #242346; margin-bottom: 6px;">
                        📊 Budget Allocation Blueprint
                    </div>
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
                        <div style="background: #ffffff; border: 1px solid #ede2cc; padding: 6px; border-radius: 6px; text-align: center;">
                            <div style="font-size: 9px; color: #624533;">🏨 Lodging (40%)</div>
                            <div style="font-size: 10px; font-weight: 800; color: #242346; margin-top: 2px;">${plan.budgetBreakdown?.stay || '40%'}</div>
                        </div>
                        <div style="background: #ffffff; border: 1px solid #ede2cc; padding: 6px; border-radius: 6px; text-align: center;">
                            <div style="font-size: 9px; color: #624533;">🥘 Meals (25%)</div>
                            <div style="font-size: 10px; font-weight: 800; color: #242346; margin-top: 2px;">${plan.budgetBreakdown?.food || '25%'}</div>
                        </div>
                        <div style="background: #ffffff; border: 1px solid #ede2cc; padding: 6px; border-radius: 6px; text-align: center;">
                            <div style="font-size: 9px; color: #624533;">🎟️ Entry (20%)</div>
                            <div style="font-size: 10px; font-weight: 800; color: #242346; margin-top: 2px;">${plan.budgetBreakdown?.activities || '20%'}</div>
                        </div>
                        <div style="background: #ffffff; border: 1px solid #ede2cc; padding: 6px; border-radius: 6px; text-align: center;">
                            <div style="font-size: 9px; color: #624533;">🚕 Transit (15%)</div>
                            <div style="font-size: 10px; font-weight: 800; color: #242346; margin-top: 2px;">${plan.budgetBreakdown?.transport || '15%'}</div>
                        </div>
                    </div>
                </div>

                <!-- Live Weather Summary -->
                <div style="background: #f7f0e2; border: 1px solid #ede2cc; border-radius: 10px; padding: 10px 12px;">
                    <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #242346; margin-bottom: 6px;">
                        🌤️ Destination Climate & Attire Guide
                    </div>
                    <div style="font-size: 11px; color: #3e3c72; line-height: 1.45;">
                        <div><strong>Condition:</strong> ${weatherText}</div>
                        <div><strong>Feels Like:</strong> ${feelsLikeText} &bull; <strong>Humidity:</strong> ${humidityText}</div>
                        <div><strong>Wind:</strong> ${windText}</div>
                        <div style="font-size: 9px; color: #302e5c; margin-top: 4px; font-weight: 600;">
                            Tip: Dress in breathable, climate-adaptive layers suitable for all-day navigation.
                        </div>
                    </div>
                </div>
            </div>

            <!-- Packing Checklist & Roadside Tips Row -->
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; page-break-inside: avoid !important;">
                <!-- Packing -->
                <div style="background: #f7f0e2; border: 1px solid #ede2cc; border-radius: 10px; padding: 10px 12px;">
                    <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #3e3c72; margin-bottom: 6px;">
                        🎒 Route Packing Checklist
                    </div>
                    <ul style="list-style: none; padding: 0; margin: 0; font-size: 9.5px; color: #3e3c72; display: flex; flex-direction: column; gap: 3px;">
                        ${packing.map(item => `<li>✅ ${item}</li>`).join('')}
                    </ul>
                </div>

                <!-- Route Hacks -->
                <div style="background: #f7f0e2; border: 1px solid #34335a; border-radius: 10px; padding: 10px 12px;">
                    <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #3e3c72; margin-bottom: 6px;">
                        💡 Corridor & Navigation Hacks
                    </div>
                    <ul style="list-style: none; padding: 0; margin: 0; font-size: 9.5px; color: #3e3c72; display: flex; flex-direction: column; gap: 3px;">
                        ${insiderTips.map(tip => `<li>🔹 ${tip}</li>`).join('')}
                    </ul>
                </div>
            </div>

            <!-- Emergency Helpline Banner -->
            <div style="background: #f7f0e2; border: 1px solid #e89a7e; border-radius: 8px; padding: 8px 12px; margin-bottom: 12px; page-break-inside: avoid !important; display: flex; justify-content: space-between; align-items: center; font-size: 10px;">
                <div>
                    <strong style="color: #302e5c;">🚨 24/7 Universal Emergency & Highway SOS:</strong>
                    <span style="color: #3e3c72; margin-left: 6px;">Police & Fire: 112 &bull; Tourist Helpline: 1363 &bull; Medical: 108 &bull; Highway: 1033</span>
                </div>
                <div style="color: #302e5c; font-weight: 700;">TripoNext SOS Ready</div>
            </div>

            <!-- Official Footer -->
            <div style="padding-top: 8px; border-top: 1px solid #ede2cc; display: flex; justify-content: space-between; align-items: center; font-size: 9px; color: #56557b; font-weight: 600;">
                <div>TripoNext Linear Route Technologies &bull; www.triponext.com</div>
                <div>Blueprint ID: RT-${Date.now().toString().slice(-6)} &bull; Official Traveler Route Blueprint</div>
            </div>
        </div>
    `;
}

// Helper: Build Luxury Executive Travel Dossier HTML (Zero Side Clipping, 660px A4 Width)
function renderExecutiveDossierHTML(plan) {
    const destName = plan.destination || "Trip Destination";
    const numDays = plan.days || 3;
    const dateStr = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    const weatherText = plan.weatherData ? `${plan.weatherData.temperature}°C • ${plan.weatherData.condition || 'Pleasant & Clear'}` : "24°C • Fair & Pleasant";
    const timezoneText = (plan.weatherData && (plan.weatherData.timezone || plan.weatherData.tz))
        ? (plan.weatherData.timezone || plan.weatherData.tz)
        : "Local Time";
    const budgetVal = typeof plan.budget === 'number' ? `₹${plan.budget.toLocaleString('en-IN')}` : (plan.budget || '₹15,000');

    // Build Day Cards
    let daysHTML = "";
    const dailyPlan = (plan.dailyPlan && plan.dailyPlan.length > 0) ? plan.dailyPlan : [
        {
            day: 1,
            theme: "Arrival, Historic Quarter & Local Flavors",
            morning: { time: "09:30 AM", act: `${destName} Heritage Walk & City Square`, loc: destName, tip: "Arrive early for best photography and relaxed pace." },
            afternoon: { time: "01:30 PM", act: "Artisanal Food Crawl & Authentic Regional Lunch", loc: destName, tip: "Sample authentic regional delicacies and sweets." },
            evening: { time: "06:30 PM", act: "Panoramic Sunset Viewpoint & Twilight Dinner", loc: destName, tip: "Golden hour viewpoint over the illuminated city." }
        },
        {
            day: 2,
            theme: "Iconic Landmarks, Cultural Highlights & Panorama",
            morning: { time: "09:00 AM", act: "Grand Cultural Exploration & Monument Tour", loc: destName, tip: "Hire an official audio guide for rich historical context." },
            afternoon: { time: "02:00 PM", act: "Local Artisan Workshops & Traditional Boutique Shopping", loc: destName, tip: "Pick up hand-crafted souvenirs directly from artisans." },
            evening: { time: "07:00 PM", act: "Cultural Folk Music & Candlelight Courtyard Dining", loc: destName, tip: "Advance reservations recommended for evening dining." }
        },
        {
            day: 3,
            theme: "Scenic Nature, Souvenirs & Twilight Farewell",
            morning: { time: "09:30 AM", act: "Scenic Nature Promenade & Photography Walk", loc: destName, tip: "Calm morning ambiance before daytime crowds arrive." },
            afternoon: { time: "01:30 PM", act: "Farewell Regional Lunch & Craft Souvenir Shopping", loc: destName, tip: "Stock up on authentic local spices and specialties." },
            evening: { time: "06:00 PM", act: "Sunset Rooftop Lounge & Farewell Toast", loc: destName, tip: "Unwind with scenic illuminated nighttime skyline." }
        }
    ];

    dailyPlan.forEach(d => {
        daysHTML += `
            <div style="background: #ffffff; border: 1px solid #ede2cc; border-radius: 10px; margin-bottom: 14px; overflow: hidden; page-break-inside: avoid !important; break-inside: avoid !important; box-shadow: 0 2px 6px rgba(233, 232, 248, 0.03);">
                <!-- Day Banner -->
                <div style="background: linear-gradient(90deg, #8db9f0 0%, #dce4f6 100%); padding: 8px 14px; display: flex; justify-content: space-between; align-items: center;">
                    <div style="font-weight: 800; font-size: 12px; color: #ffffff; letter-spacing: 0.5px;">
                        <span style="background: #df8a6c; color: #ffffff; padding: 2px 7px; border-radius: 4px; font-size: 10px; margin-right: 6px;">DAY ${d.day}</span>
                        ${(d.theme || 'EXPLORATION & SIGHTSEEING').toUpperCase()}
                    </div>
                    <div style="font-size: 10px; color: #56557b; font-weight: 600;">Verified Route</div>
                </div>

                <!-- Schedule Segments -->
                <div style="padding: 12px 14px; display: flex; flex-direction: column; gap: 8px;">
                    <!-- Morning -->
                    <div style="display: flex; gap: 10px; align-items: flex-start; padding-bottom: 8px; border-bottom: 1px dashed #ede2cc;">
                        <div style="background: #242346; color: #3e3c72; padding: 3px 6px; border-radius: 5px; font-size: 10px; font-weight: 700; min-width: 76px; text-align: center; flex-shrink: 0;">
                            🌅 ${d.morning?.time || 'Morning'}
                        </div>
                        <div style="flex: 1; min-width: 0;">
                            <div style="font-size: 12px; font-weight: 700; color: #242346; margin-bottom: 2px;">${d.morning?.act || d.morning?.activity || 'Morning Sightseeing'}</div>
                            <div style="font-size: 10px; color: #483124; display: flex; flex-wrap: wrap; gap: 8px;">
                                ${d.morning?.loc ? `<span>📍 ${d.morning.loc}</span>` : ''}
                                ${d.morning?.tip ? `<span style="color: #302e5c;">💡 ${d.morning.tip}</span>` : ''}
                            </div>
                        </div>
                    </div>

                    <!-- Afternoon -->
                    <div style="display: flex; gap: 10px; align-items: flex-start; padding-bottom: 8px; border-bottom: 1px dashed #ede2cc;">
                        <div style="background: #ede2cc; color: #302e5c; padding: 3px 6px; border-radius: 5px; font-size: 10px; font-weight: 700; min-width: 76px; text-align: center; flex-shrink: 0;">
                            ☀️ ${d.afternoon?.time || 'Afternoon'}
                        </div>
                        <div style="flex: 1; min-width: 0;">
                            <div style="font-size: 12px; font-weight: 700; color: #242346; margin-bottom: 2px;">${d.afternoon?.act || d.afternoon?.activity || 'Afternoon Cultural Discovery'}</div>
                            <div style="font-size: 10px; color: #483124; display: flex; flex-wrap: wrap; gap: 8px;">
                                ${d.afternoon?.loc ? `<span>📍 ${d.afternoon.loc}</span>` : ''}
                                ${d.afternoon?.tip ? `<span style="color: #302e5c;">💡 ${d.afternoon.tip}</span>` : ''}
                            </div>
                        </div>
                    </div>

                    <!-- Evening -->
                    <div style="display: flex; gap: 10px; align-items: flex-start;">
                        <div style="background: #f7f0e2; color: #302e5c; padding: 3px 6px; border-radius: 5px; font-size: 10px; font-weight: 700; min-width: 76px; text-align: center; flex-shrink: 0;">
                            🌙 ${d.evening?.time || 'Evening'}
                        </div>
                        <div style="flex: 1; min-width: 0;">
                            <div style="font-size: 12px; font-weight: 700; color: #242346; margin-bottom: 2px;">${d.evening?.act || d.evening?.activity || 'Twilight Dinner & Sunset'}</div>
                            <div style="font-size: 10px; color: #483124; display: flex; flex-wrap: wrap; gap: 8px;">
                                ${d.evening?.loc ? `<span>📍 ${d.evening.loc}</span>` : ''}
                                ${d.evening?.tip ? `<span style="color: #302e5c;">💡 ${d.evening.tip}</span>` : ''}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    });

    const packing = (plan.packingList && plan.packingList.length > 0) ? plan.packingList : [
        "Comfortable broken-in walking shoes",
        "Universal power bank & high-speed cables",
        "Weather-appropriate clothing & light layers",
        "Government Photo ID & booking confirmations"
    ];

    const tips = (plan.insiderTips && plan.insiderTips.length > 0) ? plan.insiderTips : [
        `Download offline navigation maps for ${destName} before departure.`,
        "Keep small denominations of local currency for local transit & street food.",
        "Arrive at major landmarks early in the morning to beat tourist lines."
    ];

    return `
        <div id="executive-pdf-root" style="width: 660px; max-width: 660px; margin: 0 auto; padding: 0; background: #ffffff; color: #242346; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; box-sizing: border-box; overflow: hidden;">
            <style>
                * { box-sizing: border-box !important; margin: 0; padding: 0; word-break: break-word; }
                body { background: #ffffff !important; }
            </style>

            <!-- Luxury Cover Header -->
            <div style="background: linear-gradient(135deg, #8db9f0 0%, #3e3c72 50%, #302e5c 100%); border-radius: 12px; padding: 18px 20px; color: #ffffff; margin-bottom: 14px; box-shadow: 0 4px 15px rgba(233, 232, 248, 0.12);">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px;">
                    <div>
                        <div style="display: inline-block; background: rgba(255, 255, 255, 0.15); border: 1px solid rgba(255, 255, 255, 0.25); padding: 3px 8px; border-radius: 16px; font-size: 9px; font-weight: 700; letter-spacing: 1.2px; text-transform: uppercase; color: #e89a7e; margin-bottom: 5px;">
                            ✈️ TRIPONEXT OFFICIAL TRAVEL DOSSIER
                        </div>
                        <div style="font-size: 26px; font-weight: 900; letter-spacing: -0.5px; line-height: 1.1; color: #ffffff;">
                            ${destName.toUpperCase()}
                        </div>
                        <div style="font-size: 11px; color: #ede2cc; margin-top: 3px; font-weight: 500;">
                            ${plan.vibe ? `${plan.vibe} &bull; ` : ''}Created ${dateStr} &bull; Verified Master Plan
                        </div>
                    </div>
                    <div style="background: rgba(255, 255, 255, 0.12); border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 10px; padding: 6px 12px; text-align: center;">
                        <div style="font-size: 18px;">🛡️</div>
                        <div style="font-size: 9px; font-weight: 800; color: #ffffff; margin-top: 2px; letter-spacing: 0.5px;">VERIFIED</div>
                    </div>
                </div>

                <!-- 4-Stat Strip inside header -->
                <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; background: rgba(233, 232, 248, 0.22); padding: 7px 10px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.1);">
                    <div style="text-align: center;">
                        <div style="font-size: 8px; color: #242346; text-transform: uppercase; font-weight: 600;">Duration</div>
                        <div style="font-size: 12px; font-weight: 800; color: #ffffff;">${numDays} Days</div>
                    </div>
                    <div style="text-align: center; border-left: 1px solid rgba(255, 255, 255, 0.15);">
                        <div style="font-size: 8px; color: #242346; text-transform: uppercase; font-weight: 600;">Est. Budget</div>
                        <div style="font-size: 12px; font-weight: 800; color: #ffffff;">${budgetVal}</div>
                    </div>
                    <div style="text-align: center; border-left: 1px solid rgba(255, 255, 255, 0.15);">
                        <div style="font-size: 8px; color: #242346; text-transform: uppercase; font-weight: 600;">Weather</div>
                        <div style="font-size: 12px; font-weight: 800; color: #ffffff;">${weatherText.split('•')[0].trim()}</div>
                    </div>
                    <div style="text-align: center; border-left: 1px solid rgba(255, 255, 255, 0.15);">
                        <div style="font-size: 8px; color: #242346; text-transform: uppercase; font-weight: 600;">Timezone</div>
                        <div style="font-size: 12px; font-weight: 800; color: #ffffff;">${timezoneText.split('/')[1] || timezoneText}</div>
                    </div>
                </div>
            </div>

            <!-- Financial Allocation Breakdown -->
            <div style="background: #f7f0e2; border: 1px solid #ede2cc; border-radius: 10px; padding: 10px 14px; margin-bottom: 14px; page-break-inside: avoid !important;">
                <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #483124; margin-bottom: 6px;">
                    📊 Estimated Financial & Budget Breakdown
                </div>
                <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px;">
                    <div style="background: #ffffff; border: 1px solid #ede2cc; border-top: 3px solid #302e5c; border-radius: 6px; padding: 6px; text-align: center;">
                        <div style="font-size: 9px; color: #624533;">🏨 Stay / Hotel</div>
                        <div style="font-size: 11px; font-weight: 800; color: #242346; margin-top: 2px;">${plan.budgetBreakdown?.stay || '40%'}</div>
                    </div>
                    <div style="background: #ffffff; border: 1px solid #ede2cc; border-top: 3px solid #302e5c; border-radius: 6px; padding: 6px; text-align: center;">
                        <div style="font-size: 9px; color: #624533;">🥘 Dining</div>
                        <div style="font-size: 11px; font-weight: 800; color: #242346; margin-top: 2px;">${plan.budgetBreakdown?.food || '25%'}</div>
                    </div>
                    <div style="background: #ffffff; border: 1px solid #ede2cc; border-top: 3px solid #df8a6c; border-radius: 6px; padding: 6px; text-align: center;">
                        <div style="font-size: 9px; color: #624533;">🎟️ Activities</div>
                        <div style="font-size: 11px; font-weight: 800; color: #242346; margin-top: 2px;">${plan.budgetBreakdown?.activities || '20%'}</div>
                    </div>
                    <div style="background: #ffffff; border: 1px solid #ede2cc; border-top: 3px solid #5b7ec2; border-radius: 6px; padding: 6px; text-align: center;">
                        <div style="font-size: 9px; color: #624533;">🚕 Transit</div>
                        <div style="font-size: 11px; font-weight: 800; color: #242346; margin-top: 2px;">${plan.budgetBreakdown?.transport || '15%'}</div>
                    </div>
                </div>
            </div>

            <!-- Day-by-Day Master Schedule -->
            <div style="margin-bottom: 14px;">
                <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.8px; color: #242346; margin-bottom: 8px; display: flex; align-items: center; gap: 6px;">
                    📅 Day-by-Day Curated Schedule
                </div>
                ${daysHTML}
            </div>

            <!-- Packing & Tips 2-Column Row -->
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; page-break-inside: avoid !important;">
                <!-- Packing Checklist -->
                <div style="background: #f7f0e2; border: 1px solid #ede2cc; border-radius: 10px; padding: 10px 12px;">
                    <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #3e3c72; margin-bottom: 6px;">
                        🎒 Essential Packing Checklist
                    </div>
                    <ul style="list-style: none; padding: 0; margin: 0; font-size: 10px; color: #3e3c72; display: flex; flex-direction: column; gap: 3px;">
                        ${packing.map(item => `<li>✅ ${item}</li>`).join('')}
                    </ul>
                </div>

                <!-- Local Insider Hacks -->
                <div style="background: #f7f0e2; border: 1px solid #242346; border-radius: 10px; padding: 10px 12px;">
                    <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #3e3c72; margin-bottom: 6px;">
                        💡 Local Insider Hacks
                    </div>
                    <ul style="list-style: none; padding: 0; margin: 0; font-size: 10px; color: #3e3c72; display: flex; flex-direction: column; gap: 3px;">
                        ${tips.map(tip => `<li>🔹 ${tip}</li>`).join('')}
                    </ul>
                </div>
            </div>

            <!-- Emergency Helpline Callout -->
            <div style="background: #f7f0e2; border: 1px solid #e89a7e; border-radius: 8px; padding: 8px 12px; margin-bottom: 14px; page-break-inside: avoid !important; display: flex; justify-content: space-between; align-items: center; font-size: 10px;">
                <div>
                    <strong style="color: #302e5c;">🚨 24/7 Emergency & Tourist Helpline:</strong>
                    <span style="color: #3e3c72; margin-left: 6px;">Universal: 112 &bull; Tourist Helpline: 1363 &bull; Medical: 108</span>
                </div>
                <div style="color: #302e5c; font-weight: 700;">TripoNext SOS Ready</div>
            </div>

            <!-- Official Footer -->
            <div style="padding-top: 8px; border-top: 1px solid #ede2cc; display: flex; justify-content: space-between; align-items: center; font-size: 9px; color: #56557b; font-weight: 600;">
                <div>TripoNext Travel Technologies &bull; www.triponext.com</div>
                <div>Doc ID: TN-${Date.now().toString().slice(-6)} &bull; Official Traveler Dossier</div>
            </div>
        </div>
    `;
}

// 2. Master Luxury PDF Exporter — Perfectly Aligned, No Side Clipping, Agency-Grade
window.exportItineraryPDF = async function (explicitSource) {
    const magicModal = document.getElementById('magic-itinerary-modal');
    const isMagicOpen = magicModal && (magicModal.style.display === 'flex' || magicModal.style.display === 'block');
    const mainResultEl = document.getElementById('ai-result');

    let planToExport = null;
    let mode = 'main';

    if (explicitSource === 'magic' || isMagicOpen) {
        mode = 'magic';
        planToExport = (typeof _currentActivePlan !== 'undefined' && _currentActivePlan) ? _currentActivePlan : null;
    } else if (window._currentMainPlan) {
        mode = 'main';
        planToExport = window._currentMainPlan;
    } else if (typeof _currentActivePlan !== 'undefined' && _currentActivePlan) {
        mode = 'magic';
        planToExport = _currentActivePlan;
    }

    // Synthesize plan if not already cached
    if (!planToExport) {
        const destInputVal = (document.getElementById('destination-input') || {}).value || ((document.getElementById('magic-input-dest') || {}).value) || 'Trip Destination';
        let daysVal = 3;
        try {
            daysVal = window._selectedNumDays || parseInt((document.getElementById('calc-days') || {}).value) || 3;
        } catch (e) { }

        const budgetVal = (document.getElementById('budget-input') || {}).value || '15000';
        const currVal = (document.getElementById('currency-selector') || {}).value || 'INR';

        planToExport = {
            destination: destInputVal,
            days: daysVal,
            budget: `${currVal === 'INR' ? '₹' : currVal + ' '}${budgetVal}`,
            currency: currVal,
            vibe: "Curated AI Travel Experience",
            summary: `A personalized ${daysVal}-day itinerary for exploring ${destInputVal}.`,
            budgetBreakdown: { stay: "40%", food: "25%", activities: "20%", transport: "15%" },
            dailyPlan: []
        };
    }

    const destName = planToExport.destination || 'Trip';

    // Find and update button state
    let dlBtn = null;
    if (mode === 'magic') {
        dlBtn = document.querySelector('#magic-modal-footer button[onclick*="exportItineraryPDF"]') || document.querySelector('#magic-modal-footer button');
    } else {
        dlBtn = document.querySelector('#itinerary-action-btns button[onclick*="exportItineraryPDF"]') || document.querySelector('[onclick="exportItineraryPDF()"]');
    }
    const origBtnHTML = dlBtn ? dlBtn.innerHTML : '';
    if (dlBtn) {
        dlBtn.innerHTML = mode === 'main'
            ? '<i class="fa-solid fa-spinner fa-spin"></i> Generating Route Blueprint...'
            : '<i class="fa-solid fa-spinner fa-spin"></i> Generating Dossier...';
        dlBtn.disabled = true;
    }

    let container = null;

    async function ensureHtml2PdfLoaded() {
        if (typeof html2pdf !== 'undefined') return true;
        return new Promise((resolve) => {
            const existing = document.querySelector('script[src*="html2pdf"]');
            if (existing) {
                setTimeout(() => resolve(typeof html2pdf !== 'undefined'), 1500);
                return;
            }
            const sc = document.createElement('script');
            sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
            const timer = setTimeout(() => resolve(typeof html2pdf !== 'undefined'), 6000);
            sc.onload = () => { clearTimeout(timer); resolve(typeof html2pdf !== 'undefined'); };
            sc.onerror = () => { clearTimeout(timer); resolve(false); };
            document.head.appendChild(sc);
        });
    }

    try {
        const hasLib = await ensureHtml2PdfLoaded();
        const isLinear = (mode === 'main');
        const pdfContentHTML = isLinear ? renderLinearRoutePDFHTML(planToExport) : renderExecutiveDossierHTML(planToExport);

        // Off-screen left container (avoid z-index:-9999 which causes blank renders in Chromium/WebView)
        container = document.createElement('div');
        container.id = 'pdf-render-scratch-container';
        container.style.cssText = 'position:fixed;top:0;left:-10000px;width:660px;z-index:99999;pointer-events:none;background:#ffffff;color:#242346;overflow:visible;opacity:1;';
        container.innerHTML = pdfContentHTML;
        document.body.appendChild(container);

        await new Promise(r => setTimeout(r, 120));

        if (!hasLib || typeof html2pdf === 'undefined') {
            window.print();
            if (container && container.parentNode) container.parentNode.removeChild(container);
            return;
        }

        const cleanFilename = isLinear
            ? `${destName.replace(/[^a-zA-Z0-9]/g, '_')}_TripoNext_Route_Blueprint.pdf`
            : `${destName.replace(/[^a-zA-Z0-9]/g, '_')}_TripoNext_Executive_Dossier.pdf`;

        const opt = {
            margin: [10, 10, 10, 10],
            filename: cleanFilename,
            image: { type: 'jpeg', quality: 0.96 },
            html2canvas: {
                scale: 2,
                useCORS: true,
                allowTaint: false,
                backgroundColor: '#ffffff',
                windowWidth: 700,
                scrollX: 0,
                scrollY: 0
            },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
            pagebreak: { mode: ['avoid-all', 'css', 'legacy'] }
        };

        const targetEl = container.firstElementChild || container;
        if (window.TripoNextNative && typeof window.TripoNextNative.savePdfBase64 === 'function') {
            const dataUri = await html2pdf().set(opt).from(targetEl).outputPdf('datauristring');
            const ok = window.TripoNextNative.savePdfBase64(dataUri, cleanFilename);
            if (!ok) throw new Error('Android could not save PDF to Downloads.');
        } else {
            const pdfBlob = await html2pdf().set(opt).from(targetEl).outputPdf('blob');
            const url = URL.createObjectURL(pdfBlob);
            const a = document.createElement('a');
            a.href = url;
            a.download = cleanFilename;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2500);
        }

        const t = document.createElement('div');
        t.style.cssText = 'position:fixed;bottom:84px;right:16px;left:16px;max-width:420px;margin-left:auto;background:#141519;border:1px solid rgba(141,185,240,0.45);color:#F4F4F6;padding:0.9rem 1.2rem;border-radius:14px;font-size:0.88rem;z-index:999999;box-shadow:0 8px 30px rgba(0,0,0,0.35);font-weight:700;display:flex;align-items:center;gap:10px;';
        const docLabel = isLinear ? 'Route Blueprint saved to Downloads' : 'Day-by-Day Dossier saved to Downloads';
        t.innerHTML = `<i class="fa-solid fa-file-pdf" style="color:#8db9f0; font-size:1.25rem;"></i> <div><div>${cleanFilename}</div><div style="font-size:0.74rem; color:#B4B8C2; font-weight:normal;">${docLabel}</div></div>`;
        document.body.appendChild(t);
        setTimeout(() => { if (t.parentNode) t.parentNode.removeChild(t); }, 4500);

    } catch (err) {
        console.error("PDF Export error:", err);
        alert("Failed to export PDF: " + (err.message || err));
    } finally {
        if (dlBtn) {
            dlBtn.innerHTML = origBtnHTML;
            dlBtn.disabled = false;
        }
        if (container && container.parentNode) {
            container.parentNode.removeChild(container);
        }
    }
};

// 3. Share Planned Trip on WhatsApp (Clickable Deep-Link + Android App Download Link)
window.shareOnWhatsApp = function (dest, days) {
    const cleanDest = String(dest || document.getElementById('destination-input')?.value || '').trim();
    const numDays = parseInt(days || window._selectedNumDays || 3, 10) || 3;
    const origin = (document.getElementById('origin-input')?.value || (window.tnGetUserStorage && window.tnGetUserStorage('triponext_user_origin', '')) || '').trim();
    const budget = (document.getElementById('budget-input')?.value || '').trim();
    const travelers = (document.getElementById('people-input')?.value || '').trim();

    const params = new URLSearchParams();
    if (cleanDest) params.set('dest', cleanDest);
    if (origin) params.set('origin', origin);
    params.set('days', String(numDays));
    if (budget) params.set('budget', budget);
    if (travelers) params.set('travelers', travelers);
    params.set('auto', '1');

    const tripLink = `https://triponext-backend.onrender.com/index.html?${params.toString()}`;
    const apkLink = 'https://github.com/kavichauhan2007-sketch/TripoNext/releases/latest/download/TripoNext-latest.apk';
    const routeText = origin ? `${origin} → ${cleanDest}` : cleanDest;

    const text = [
        `Check out my ${numDays}-day trip plan on TripoNext: ${routeText}`,
        ``,
        `Open this exact trip plan:`,
        tripLink,
        ``,
        `Don't have the TripoNext app yet? Download Android APK:`,
        apkLink
    ].join('\n');

    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener');
};

// ========================================================
// 8. NOTIFICATION CENTER SYSTEM
// ========================================================
window.toggleNotifications = function (e) {
    if (e) e.stopPropagation();
    const dropdown = document.getElementById('notif-dropdown');
    if (dropdown) {
        dropdown.classList.toggle('show');
    }
};

document.addEventListener('click', (e) => {
    const dropdown = document.getElementById('notif-dropdown');
    const bellBtn = document.querySelector('.notif-bell-btn');
    if (dropdown && dropdown.classList.contains('show')) {
        if (!dropdown.contains(e.target) && (!bellBtn || !bellBtn.contains(e.target))) {
            dropdown.classList.remove('show');
        }
    }
});

const REAL_DEFAULT_NOTIFICATIONS = [];

function getStoredNotifications() {
    try {
        if (window.tnGetUserStorage) {
            const list = window.tnGetUserStorage('triponext_real_notifications', null);
            if (Array.isArray(list)) return list;
        }
    } catch (e) { }
    return REAL_DEFAULT_NOTIFICATIONS;
}

function saveStoredNotifications(notifs) {
    try {
        if (window.tnSetUserStorage) window.tnSetUserStorage('triponext_real_notifications', notifs);
    } catch (e) { }
}

window.handleNotificationClick = function (id, actionType) {
    const notifs = getStoredNotifications();
    const item = notifs.find(n => n.id === id);
    if (item) {
        item.is_read = true;
        saveStoredNotifications(notifs);
        loadNotifications();
    }
    const dropdown = document.getElementById('notif-dropdown');
    if (dropdown) dropdown.classList.remove('show');

    if (actionType === 'ticket') {
        if (item && item.payload && typeof showDigitalVoucher === 'function') {
            showDigitalVoucher(item.payload);
        } else {
            const local = window.tnGetUserStorage ? window.tnGetUserStorage('myBookings', []) : [];
            if (local.length > 0 && typeof showDigitalVoucher === 'function') {
                showDigitalVoucher(local[0]);
            } else if (typeof openBookingsHub === 'function') {
                openBookingsHub('my-bookings');
            }
        }
    } else if (actionType === 'flight') {
        if (typeof openBookingsHub === 'function') openBookingsHub('flights');
    } else if (actionType === 'hotel') {
        if (typeof openBookingsHub === 'function') openBookingsHub('hotels');
    } else if (actionType === 'cab') {
        if (typeof openBookingsHub === 'function') openBookingsHub('cabs');
    } else if (actionType === 'bus') {
        if (typeof openBookingsHub === 'function') openBookingsHub('buses');
    } else if (actionType === 'booking' || actionType === 'bookings_hub') {
        if (typeof openBookingsHub === 'function') openBookingsHub('my-bookings');
    } else if (actionType === 'plan') {
        const it = document.getElementById('itinerary-result');
        if (it) it.scrollIntoView({ behavior: 'smooth' });
        else window.location.href = 'index.html#itinerary-result';
    } else if (actionType === 'magic_plan') {
        if (typeof openMagicPlanner === 'function') openMagicPlanner();
    } else if (actionType === 'saved_trips' || actionType === 'save_trip') {
        window.location.href = 'mytrips.html';
    } else if (actionType === 'surprise') {
        window.location.href = 'explore.html';
    } else if (actionType === 'buddy') {
        window.location.href = 'buddies.html';
    } else if (actionType === 'packing') {
        const p = document.getElementById('packing-list');
        if (p) p.scrollIntoView({ behavior: 'smooth' });
    } else if (actionType === 'weather') {
        const w = document.getElementById('weather-widget');
        if (w) w.scrollIntoView({ behavior: 'smooth' });
    } else if (actionType === 'rewards') {
        if (typeof openReferEarnModal === 'function') openReferEarnModal();
    }
};

window.loadNotifications = async function () {
    const countBadge = document.getElementById('notif-count');
    const listEl = document.getElementById('notif-list');
    if (!listEl) return;

    const escN = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    let serverNotifs = [];
    try {
        const token = localStorage.getItem('token');
        if (token) {
            const res = await fetch('/api/notifications', {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (res.ok) {
                const raw = await res.json();
                serverNotifs = (Array.isArray(raw) ? raw : []).map(n => ({
                    id: `srv-${n.id}`,
                    icon: n.type === 'buddy' || n.type === 'buddy_message' ? 'fa-user-group' : 'fa-bell',
                    iconColor: '#302e5c',
                    tag: n.type === 'buddy_message' ? 'New Message' : (n.type === 'buddy' ? 'Buddy Request' : 'Alert'),
                    badgeColor: '#302e5c',
                    title: n.title || 'TripoNext Alert',
                    message: n.message || '',
                    time: n.created_at ? new Date(n.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Now',
                    actionText: n.actionType === 'buddy' ? 'Open Chats' : 'View',
                    actionType: n.actionType || 'buddy',
                    is_read: Boolean(n.is_read)
                }));
            }
        }
    } catch (e) { }

    let localNotifs = getStoredNotifications();
    // Filter out any old dummy default IDs cached on upgraded phones
    const legacyDummyIds = new Set(['notif-1', 'notif-2', 'notif-3', 'notif-4', 'notif-5', 'notif-6', 'notif-privacy-welcome']);
    localNotifs = localNotifs.filter(n => !legacyDummyIds.has(n.id));
    const displayNotifs = [...serverNotifs, ...localNotifs];

    const unreadCount = displayNotifs.filter(n => !n.is_read).length;
    if (countBadge) {
        countBadge.textContent = unreadCount;
        countBadge.style.display = unreadCount > 0 ? 'flex' : 'none';
    }

    if (displayNotifs.length === 0) {
        listEl.innerHTML = `<div style="padding:1.4rem 1rem; text-align:center; color:var(--text-muted); font-size:0.84rem;">No notifications — you're all caught up.</div>`;
        return;
    }

    listEl.innerHTML = displayNotifs.map(n => `
        <div class="notif-item ${n.is_read ? '' : 'unread'}" onclick="handleNotificationClick('${escN(n.id)}', '${escN(n.actionType)}')">
            <div class="notif-item-top">
                <div class="notif-item-title">
                    <i class="fa-solid ${escN(n.icon)}" style="color:${escN(n.iconColor)}; font-size:0.95rem;"></i>
                    <span>${escN(n.title)}</span>
                </div>
                <span class="notif-item-time">${escN(n.time)}</span>
            </div>
            <div class="notif-item-desc">${escN(n.message)}</div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px;">
                <span class="notif-item-badge" style="background:${escN(n.badgeColor)}22; color:${escN(n.badgeColor)}; border:1px solid ${escN(n.badgeColor)}44;">
                    ${escN(n.tag)}
                </span>
                <span style="font-size:0.75rem; color:var(--primary); font-weight:600; display:inline-flex; align-items:center; gap:4px;">
                    ${escN(n.actionText)} <i class="fa-solid fa-arrow-right" style="font-size:0.65rem;"></i>
                </span>
            </div>
        </div>
    `).join('');
};

window.markAllNotificationsRead = async function () {
    saveStoredNotifications([]);
    try {
        const token = localStorage.getItem('token');
        await fetch('/api/notifications/read-all', {
            method: 'POST',
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
    } catch (e) { }
    loadNotifications();
    if (window.showAppToast) showAppToast('All notifications cleared.', 'info');
};

// ========================================================
// 9. OFFLINE MODE DETECTION & STATUS BANNER
// ========================================================
window.setupOfflineDetection = function () {
    let banner = document.getElementById('offline-banner');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'offline-banner';
        banner.className = 'offline-banner';
        banner.innerHTML = '<i class="fa-solid fa-wifi-slash"></i> <span>Offline Mode: Using cached itineraries & plans</span>';
        document.body.appendChild(banner);
    }

    function updateOnlineStatus() {
        if (!navigator.onLine) {
            banner.classList.add('active');
            banner.innerHTML = '<i class="fa-solid fa-wifi-slash"></i> <span>Offline Mode: Using cached itineraries & plans</span>';
        } else {
            if (banner.classList.contains('active')) {
                banner.innerHTML = '<i class="fa-solid fa-check-circle" style="color:#5b7ec2"></i> <span>Back Online! Changes synchronized.</span>';
                setTimeout(() => { banner.classList.remove('active'); }, 3000);
            }
        }
    }

    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    if (!navigator.onLine) {
        banner.classList.add('active');
    }
};

// ========================================================
// 10. FLOATING TRAVEL TOOLBOX (Currency + Audio Phrases + SOS)
// ========================================================
const TOOLBOX_EXCHANGE_RATES = {
    INR: 1,
    USD: 0.012,
    EUR: 0.011,
    GBP: 0.0095,
    JPY: 1.85,
    AED: 0.044,
    THB: 0.42,
    AUD: 0.018,
    CAD: 0.016
};

const TRAVEL_PHRASES = [
    { text: "Hello / Greetings", hi: "नमस्ते (Namaste)", es: "¡Hola! (OH-lah)", fr: "Bonjour (bon-ZHOOR)", ja: "こんにちは (Konnichiwa)", de: "Hallo (HAH-loh)", it: "Ciao (CHOW)" },
    { text: "Where is the hospital?", hi: "अस्पताल कहाँ है?", es: "¿Dónde está el hospital?", fr: "Où est l'hôpital?", ja: "病院はどこですか？", de: "Wo ist das Krankenhaus?", it: "Dov'è l'ospedale?" },
    { text: "How much is this?", hi: "यह कितने का है?", es: "¿Cuánto cuesta esto?", fr: "Combien ça coûte?", ja: "これはいくらですか？", de: "Wie viel kostet das?", it: "Quanto costa questo?" },
    { text: "Please help me!", hi: "कृपया मेरी मदद करें!", es: "¡Por favor, ayúdame!", fr: "Aidez-moi s'il vous plaît!", ja: "助けてください！", de: "Bitte helfen Sie mir!", it: "Per favore aiutami!" },
    { text: "Where is the police station?", hi: "पुलिस स्टेशन कहाँ है?", es: "¿Dónde está la policía?", fr: "Où est le commissariat?", ja: "警察署はどこですか？", de: "Wo ist die Polizeiwache?", it: "Dov'è la stazione di polizia?" },
    { text: "Thank you so much!", hi: "बहुत-बहुत धन्यवाद!", es: "¡Muchas gracias!", fr: "Merci beaucoup!", ja: "どうもありがとうございます！", de: "Vielen Dank!", it: "Grazie mille!" }
];

window.injectFloatingToolbox = function () {
    const currentPath = window.location.pathname;
    const isHome = currentPath.endsWith('index.html') || currentPath === '/' || currentPath.endsWith('/') || currentPath.endsWith('/index');
    if (!isHome) {
        const existingBtn = document.getElementById('floating-toolbox-btn');
        if (existingBtn) existingBtn.style.setProperty('display', 'none', 'important');
        return;
    }

    if (document.getElementById('floating-toolbox-btn')) return;

    // Floating Button
    const btn = document.createElement('button');
    btn.id = 'floating-toolbox-btn';
    btn.className = 'floating-toolbox-btn';
    btn.title = 'Travel Toolbox & AI Assistant';
    btn.innerHTML = '<i class="fa-solid fa-toolbox"></i>';
    btn.onclick = () => {
        if (typeof toggleToolbox === 'function') toggleToolbox();
        else if (window.toggleToolbox) window.toggleToolbox();
    };
    document.body.appendChild(btn);

    // Modal
    const modal = document.createElement('div');
    modal.id = 'toolbox-modal';
    modal.className = 'toolbox-modal';
    modal.innerHTML = `
        <div class="toolbox-header">
            <h4 style="margin:0; color:#242346; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-toolbox" style="color:var(--primary)"></i> Travel Toolbox
            </h4>
            <button onclick="toggleToolbox()" style="background:none; border:none; color:#56557b; font-size:1.1rem; cursor:pointer;" title="Close"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="toolbox-tabs">
            <button class="toolbox-tab-btn active" id="tb-tab-ai" onclick="switchToolboxTab('ai', this)"><i class="fa-solid fa-compass"></i> Assistant</button>
            <button class="toolbox-tab-btn" id="tb-tab-currency" onclick="switchToolboxTab('currency', this)"><i class="fa-solid fa-coins"></i> Currency</button>
            <button class="toolbox-tab-btn" id="tb-tab-phrases" onclick="switchToolboxTab('phrases', this)"><i class="fa-solid fa-language"></i> Phrases</button>
            <button class="toolbox-tab-btn" id="tb-tab-sos" onclick="switchToolboxTab('sos', this)"><i class="fa-solid fa-triangle-exclamation"></i> SOS</button>
        </div>
        <div class="toolbox-body" id="toolbox-body">
            <!-- Injected by tab -->
        </div>
    `;
    document.body.appendChild(modal);

    renderAiTab();
};

window.toggleToolbox = function () {
    const m = document.getElementById('toolbox-modal');
    if (m) {
        m.classList.toggle('show');
        if (m.classList.contains('show')) {
            const activeTab = document.querySelector('.toolbox-tab-btn.active');
            if (!activeTab || activeTab.id === 'tb-tab-ai') {
                setTimeout(() => {
                    const input = document.getElementById('tb-ai-input');
                    if (input) input.focus();
                }, 150);
            }
        }
    }
};

window.switchToolboxTab = function (tabName, btn) {
    document.querySelectorAll('.toolbox-tab-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');

    if (tabName === 'ai') renderAiTab();
    else if (tabName === 'currency') renderCurrencyTab();
    else if (tabName === 'phrases') renderPhrasesTab();
    else if (tabName === 'sos') renderSOSTab();
};

let _toolboxAiMessages = [];

function renderAiTab() {
    const body = document.getElementById('toolbox-body');
    if (!body) return;

    body.innerHTML = `
        <div class="tb-ai-container">
            <div class="tb-ai-msg-list" id="tb-ai-messages"></div>
            <form id="tb-ai-form" onsubmit="handleToolboxAiSubmit(event)" class="tb-ai-input-bar">
                <input type="text" id="tb-ai-input" placeholder="Ask about secret places, packing, budget..." autocomplete="off">
                <button type="submit" id="tb-ai-send-btn" title="Send Question"><i class="fa-solid fa-paper-plane"></i></button>
            </form>
        </div>
    `;

    renderToolboxAiMessages();
}

function renderToolboxAiMessages() {
    const list = document.getElementById('tb-ai-messages');
    if (!list) return;

    if (_toolboxAiMessages.length === 0) {
        list.innerHTML = `
            <div class="tb-ai-welcome">
                <div class="tb-ai-welcome-badge"><i class="fa-solid fa-compass"></i> TripoNext Assistant</div>
                <h5>Hi! Ask anything about your trip.</h5>
                <p>Routes, packing tips, food, budgets, or places to visit.</p>
                <div class="tb-ai-chips">
                    <button type="button" onclick="sendQuickAiPrompt('Plan a 3-day budget trip to Goa')">3 days in Goa</button>
                    <button type="button" onclick="sendQuickAiPrompt('What to pack for Manali in winter?')">Manali packing tips</button>
                    <button type="button" onclick="sendQuickAiPrompt('Best local places in Jaipur')">Places in Jaipur</button>
                    <button type="button" onclick="sendQuickAiPrompt('How does TripoNext budget calculator work?')">Budget help</button>
                </div>
            </div>
        `;
        return;
    }

    list.innerHTML = _toolboxAiMessages.map(m => {
        return `<div class="tb-ai-msg ${m.role}">${m.html}</div>`;
    }).join('');

    list.scrollTop = list.scrollHeight;
}

window.clearToolboxAiChat = function () {
    _toolboxAiMessages = [];
    renderToolboxAiMessages();
};

window.handleToolboxAiSubmit = async function (e) {
    if (e && e.preventDefault) e.preventDefault();
    const input = document.getElementById('tb-ai-input');
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;

    _toolboxAiMessages.push({
        role: 'user',
        html: escapeToolboxHtml(text)
    });
    input.value = '';
    renderToolboxAiMessages();

    const list = document.getElementById('tb-ai-messages');
    const thinkingEl = document.createElement('div');
    thinkingEl.className = 'tb-ai-msg bot';
    thinkingEl.id = 'tb-ai-thinking';
    thinkingEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin" style="margin-right:6px; color:#302e5c;"></i> TripoNext AI is thinking...';
    if (list) {
        list.appendChild(thinkingEl);
        list.scrollTop = list.scrollHeight;
    }

    try {
        const origin = document.getElementById('origin-input')?.value?.trim() || '';
        const dest = document.getElementById('destination-input')?.value || '';
        const history = _toolboxAiMessages.slice(-6).map(m => ({
            role: m.role === 'user' ? 'user' : 'assistant',
            text: String(m.html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
        }));
        const res = await fetch('/api/ai-chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: text, currentTrip: dest, origin, history })
        });
        const data = await res.json();

        let replyHtml = "Ask me about destinations, routes, packing, or budgets.";
        if (data && data.reply) {
            let formatted = data.reply
                .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
                .replace(/\*(.*?)\*/g, '<em>$1</em>')
                .replace(/• (.*?)(?=(\n|$))/g, '<li>$1</li>');
            if (formatted.includes('<li>')) {
                formatted = formatted.replace(/(<li>[\s\S]*?<\/li>)/g, '<ul>$1</ul>');
            }
            formatted = formatted.replace(/\n\n/g, '<br><br>').replace(/\n/g, '<br>');
            replyHtml = formatted;
        }

        _toolboxAiMessages.push({
            role: 'bot',
            html: replyHtml
        });
    } catch (err) {
        _toolboxAiMessages.push({
            role: 'bot',
            html: "💡 **Travel Assistant Tip:** Check out our Currency converter and Audio phrases right in this toolbox! Network connection will reconnect shortly."
        });
    }

    renderToolboxAiMessages();
};

function escapeToolboxHtml(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ========================================================
// ACTIVE MODAL & PANEL VISIBILITY MONITOR
// Auto-hides bottom dock and floating buttons when modals open,
// and ensures bottom dock is never displayed on other pages
// ========================================================
window.updateModalActiveState = function () {
    const isMobile = window.innerWidth <= 868 || document.body.classList.contains('phone-mode-active');
    const isHome = window.location.pathname.endsWith('index.html') || window.location.pathname === '/' || window.location.pathname.endsWith('/') || window.location.pathname.endsWith('/index');
    const nav = document.getElementById('mobile-bottom-nav');
    const toolbox = document.getElementById('floating-toolbox-btn');
    if (!isHome && !isMobile) {
        if (nav) nav.style.setProperty('display', 'none', 'important');
        if (toolbox) toolbox.style.setProperty('display', 'none', 'important');
    }
};

if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
        const nav = document.getElementById('mobile-bottom-nav');
        if (!nav) return;
        if (window.location.pathname.includes('explore') || (document.body && document.body.classList.contains('explore-bg'))) {
            nav.style.setProperty('display', 'none', 'important');
            return;
        }
        const isMobile = window.innerWidth <= 868 || document.body.classList.contains('phone-mode-active');
        const isHome = window.location.pathname.endsWith('index.html') || window.location.pathname === '/' || window.location.pathname.endsWith('/') || window.location.pathname.endsWith('/index');
        if (!isHome && !isMobile) {
            nav.style.display = 'none';
            return;
        }
        nav.style.display = 'flex';
    });
}

function renderCurrencyTab() {
    const body = document.getElementById('toolbox-body');
    if (!body) return;
    body.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:0.8rem;">
            <label style="font-size:0.8rem; color:#56557b; margin-bottom:-4px;">Convert Amount</label>
            <div style="display:flex; gap:0.5rem;">
                <input type="number" id="tb-amount" value="1000" min="1" oninput="runToolboxConversion()" style="flex:1; padding:0.6rem; border-radius:8px; background:rgba(233, 232, 248, 0.4); border:1px solid rgba(48, 46, 92, 0.15); color:#242346; outline:none;">
                <select id="tb-from" onchange="runToolboxConversion()" style="padding:0.6rem; border-radius:8px; background:#dce4f6; border:1px solid rgba(48, 46, 92, 0.15); color:#242346; outline:none;">
                    <option value="INR">₹ INR</option>
                    <option value="USD">$ USD</option>
                    <option value="EUR">€ EUR</option>
                    <option value="GBP">£ GBP</option>
                    <option value="AED">AED</option>
                    <option value="THB">฿ THB</option>
                    <option value="JPY">¥ JPY</option>
                </select>
            </div>
            <div style="text-align:center; color:#56557b; font-size:0.9rem;">
                <i class="fa-solid fa-arrow-down"></i>
            </div>
            <div style="display:flex; gap:0.5rem;">
                <input type="text" id="tb-result" readonly style="flex:1; padding:0.6rem; border-radius:8px; background:rgba(48, 46, 92, 0.06); border:1px solid rgba(48, 46, 92, 0.1); color:#34335a; font-weight:700; outline:none;">
                <select id="tb-to" onchange="runToolboxConversion()" style="padding:0.6rem; border-radius:8px; background:#dce4f6; border:1px solid rgba(48, 46, 92, 0.15); color:#242346; outline:none;">
                    <option value="USD">$ USD</option>
                    <option value="INR">₹ INR</option>
                    <option value="EUR">€ EUR</option>
                    <option value="GBP">£ GBP</option>
                    <option value="AED">AED</option>
                    <option value="THB">฿ THB</option>
                    <option value="JPY">¥ JPY</option>
                </select>
            </div>
            <div id="tb-rate-hint" style="font-size:0.75rem; color:#56557b; text-align:center; margin-top:4px;">Live conversion calculator</div>
        </div>
    `;
    runToolboxConversion();
}

window.runToolboxConversion = function () {
    const amt = parseFloat(document.getElementById('tb-amount')?.value) || 0;
    const from = document.getElementById('tb-from')?.value || 'INR';
    const to = document.getElementById('tb-to')?.value || 'USD';
    const resultEl = document.getElementById('tb-result');
    const hintEl = document.getElementById('tb-rate-hint');

    const inINR = amt / (TOOLBOX_EXCHANGE_RATES[from] || 1);
    const finalVal = inINR * (TOOLBOX_EXCHANGE_RATES[to] || 1);

    if (resultEl) resultEl.value = `${to} ${finalVal.toFixed(2)}`;
    if (hintEl) {
        const singleRate = (1 / (TOOLBOX_EXCHANGE_RATES[from] || 1)) * (TOOLBOX_EXCHANGE_RATES[to] || 1);
        hintEl.textContent = `1 ${from} ≈ ${singleRate.toFixed(4)} ${to}`;
    }
};

function renderPhrasesTab() {
    const body = document.getElementById('toolbox-body');
    if (!body) return;
    body.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:0.6rem;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                <span style="font-size:0.8rem; color:#56557b;">Select Language:</span>
                <select id="phrase-lang" onchange="renderPhraseList()" style="padding:0.3rem 0.6rem; border-radius:6px; background:#dce4f6; border:1px solid rgba(48, 46, 92, 0.2); color:#242346; font-size:0.8rem; outline:none;">
                    <option value="es">🇪🇸 Spanish</option>
                    <option value="fr">🇫🇷 French</option>
                    <option value="ja">🇯🇵 Japanese</option>
                    <option value="hi">🇮🇳 Hindi</option>
                    <option value="de">🇩🇪 German</option>
                    <option value="it">🇮🇹 Italian</option>
                </select>
            </div>
            <div id="phrase-cards-container" style="display:flex; flex-direction:column; gap:0.5rem; max-height:280px; overflow-y:auto;"></div>
        </div>
    `;
    renderPhraseList();
}

window.renderPhraseList = function () {
    const lang = document.getElementById('phrase-lang')?.value || 'es';
    const container = document.getElementById('phrase-cards-container');
    if (!container) return;

    container.innerHTML = TRAVEL_PHRASES.map(p => {
        const trans = p[lang] || p.es;
        return `
            <div style="background:rgba(48, 46, 92, 0.04); border:1px solid rgba(48, 46, 92, 0.08); border-radius:8px; padding:0.6rem 0.8rem; display:flex; justify-content:space-between; align-items:center;">
                <div>
                    <div style="font-size:0.75rem; color:#56557b;">${p.text}</div>
                    <div style="font-size:0.88rem; font-weight:600; color:#242346; margin-top:2px;">${trans}</div>
                </div>
                <button onclick="speakPhrase('${trans.replace(/'/g, "\\'")}', '${lang}')" style="background:rgba(141, 185, 240, 0.15); border:1px solid rgba(141, 185, 240, 0.3); color:var(--primary); width:32px; height:32px; border-radius:50%; cursor:pointer; display:flex; align-items:center; justify-content:center;" title="Listen Pronunciation">
                    <i class="fa-solid fa-volume-high"></i>
                </button>
            </div>
        `;
    }).join('');
};

window.speakPhrase = function (text, lang) {
    if (!('speechSynthesis' in window)) {
        alert('Voice synthesis not supported in this browser.');
        return;
    }
    const cleanText = text.split('(')[0].trim();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    const langCodes = { es: 'es-ES', fr: 'fr-FR', ja: 'ja-JP', hi: 'hi-IN', de: 'de-DE', it: 'it-IT' };
    utterance.lang = langCodes[lang] || 'en-US';
    window.speechSynthesis.speak(utterance);
};

function renderSOSTab() {
    const body = document.getElementById('toolbox-body');
    if (!body) return;
    body.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:0.6rem;">
            <p style="font-size:0.8rem; color:#5b7ec2; margin-bottom:4px;">Direct emergency speed-dial services:</p>
            <a href="tel:112" style="background:rgba(141, 185, 240, 0.15); border:1px solid rgba(141, 185, 240, 0.35); border-radius:10px; padding:0.75rem 1rem; display:flex; justify-content:space-between; align-items:center; color:#e89a7e; text-decoration:none;">
                <div>
                    <strong style="display:block; font-size:0.95rem;"><i class="fa-solid fa-shield-halved"></i> Universal Emergency / Police</strong>
                    <span style="font-size:0.75rem; color:#34335a;">Dial 112 (India, EU, Global)</span>
                </div>
                <i class="fa-solid fa-phone"></i>
            </a>
            <a href="tel:102" style="background:rgba(48, 46, 92, 0.15); border:1px solid rgba(48, 46, 92, 0.35); border-radius:10px; padding:0.75rem 1rem; display:flex; justify-content:space-between; align-items:center; color:#5b7ec2; text-decoration:none;">
                <div>
                    <strong style="display:block; font-size:0.95rem;"><i class="fa-solid fa-truck-medical"></i> Ambulance Service</strong>
                    <span style="font-size:0.75rem; color:#34335a;">Dial 102 / 108</span>
                </div>
                <i class="fa-solid fa-phone"></i>
            </a>
            <a href="tel:1363" style="background:rgba(229, 207, 164, 0.15); border:1px solid rgba(229, 207, 164, 0.35); border-radius:10px; padding:0.75rem 1rem; display:flex; justify-content:space-between; align-items:center; color:#34335a; text-decoration:none;">
                <div>
                    <strong style="display:block; font-size:0.95rem;"><i class="fa-solid fa-circle-info"></i> Tourist Helpline (24/7)</strong>
                    <span style="font-size:0.75rem; color:#34335a;">Dial 1363 (Multi-lingual)</span>
                </div>
                <i class="fa-solid fa-phone"></i>
            </a>
            <button onclick="shareEmergencyLocation()" style="margin-top:4px; background:linear-gradient(135deg, #e28c6f 0%, #3e3c72 100%); color:#242346; border:none; padding:0.75rem; border-radius:10px; font-weight:600; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px;">
                <i class="fa-solid fa-location-crosshairs"></i> Share My Live GPS with Emergency Contact
            </button>
        </div>
    `;
}

window.shareEmergencyLocation = function () {
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(pos => {
            const lat = pos.coords.latitude;
            const lon = pos.coords.longitude;
            const mapLink = `https://maps.google.com/?q=${lat},${lon}`;
            const msg = `EMERGENCY ALERT: I am using TripoNext SOS. My current location is: ${mapLink}`;
            window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
        }, err => {
            alert('Unable to access location. Please check browser GPS permissions.');
        });
    } else {
        alert('Geolocation is not supported by your browser.');
    }
};

// ========================================================
// 11. AI MAGIC ITINERARY MODAL (Interactive & Mobile-Ready)
// ========================================================

// Client-side authentic destination database (Zero failure guarantee)
const CLIENT_CURATED_TRIPS = {
    "goa": {
        vibe: "Tropical Beaches & Portuguese Heritage",
        summary: "A sun-soaked coastal adventure of golden shores, secret cliff viewpoints, iconic beach shacks, and vibrant Latin Quarter heritage walks.",
        days: [
            { day: 1, theme: "North Goa Coast, Sunset Cliffs & Seafood Feast", morning: { time: "09:00 AM", act: "Aguada Fort & Portuguese Lighthouse Walk", loc: "Candolim Coast", tip: "Rent a scooty early near Candolim (₹350/day) for easy coastal hopping." }, afternoon: { time: "01:30 PM", act: "Authentic Goan Fish Curry Thali & Kingfish Rawa Fry", loc: "Ritz Classic or Martin's Corner", tip: "Pair with chilled kokum sol kadhi for a refreshing local palate cleanser." }, evening: { time: "06:00 PM", act: "Sunset Cocktails at Thalassa Cliffside Lounge & Anjuna Market", loc: "Vagator Cliff Edge", tip: "Reach 30 mins before 6 PM for golden rays sinking into the Arabian Sea." } },
            { day: 2, theme: "Latin Quarter Heritage & Old Goa History", morning: { time: "08:30 AM", act: "UNESCO Basilica of Bom Jesus & Se Cathedral", loc: "Old Goa (Velha Goa)", tip: "Marvel at 400-year-old gilded baroque altars and marble relics." }, afternoon: { time: "01:00 PM", act: "Colorful Heritage Photography Walk in Fontainhas", loc: "Panjim Latin Quarter", tip: "Snap pastel yellow and indigo havelis; sample fresh bebinca at Viva Panjim." }, evening: { time: "06:30 PM", act: "Mandovi River Sunset Cruise with Live Konkani Music", loc: "Panjim Jetty Promenade", tip: "Enjoy traditional Goan folk performances against the sunset breeze." } },
            { day: 3, theme: "South Goa Serenity & Crescent Bay Kayaking", morning: { time: "08:00 AM", act: "Cabo de Rama Fort Secret Ocean Drop-off", loc: "Cabo de Rama, Canacona", tip: "Uncrowded dramatic ocean drop-off; bring drinking water." }, afternoon: { time: "01:30 PM", act: "Palolem Crescent Bay Kayaking & Beach Shack Lunch", loc: "Palolem Beach & Dropadi", tip: "Rent a double kayak for ₹300/hour to paddle out to quiet rocky islets." }, evening: { time: "06:30 PM", act: "Agonda Beach Stargazing Dinner & Bonfire", loc: "Agonda Beachfront", tip: "Peaceful turtle-nesting sanctuary; zero noise pollution, pure ocean sounds." } }
        ]
    },
    "manali": {
        vibe: "Snowy Alpine & Bohemian Mountain Charm",
        summary: "A thrilling Himalayan journey featuring ancient deodar pine forests, gushing river rapids, cozy bohemian cafés, and high-altitude mountain passes.",
        days: [
            { day: 1, theme: "Old Manali Bohemian Vibes & Pine Forests", morning: { time: "09:00 AM", act: "Hidimba Devi Temple & Ancient Pine Forest Walk", loc: "Dhungri Van Vihar", tip: "Built in 1553 with tiered wooden pagodas; friendly rabbits in the woods." }, afternoon: { time: "01:30 PM", act: "Wood-fired Pizza & Hot Ginger Lemon Honey Tea by River Rapids", loc: "Café 1947, Old Manali", tip: "Sit on the riverside wooden deck overlooking gushing clear stream waters." }, evening: { time: "06:00 PM", act: "Mall Road Stroll, Hot Steamed Momos & Woolen Shawl Shopping", loc: "The Mall, Manali", tip: "Buy certified Kullu handwoven shawls and dried Himalayan apricots." } },
            { day: 2, theme: "Atal Tunnel Engineering Marvel & Sissu Snow Valley", morning: { time: "08:00 AM", act: "Drive through the 9.02 km Atal Tunnel into Lahaul", loc: "Atal Tunnel Highway", tip: "Landscape dramatically transforms from lush green to snowy high-altitude peaks." }, afternoon: { time: "01:00 PM", act: "Hike to Frozen Sissu Waterfall & Riverside Maggi", loc: "Sissu, Lahaul Valley", tip: "Zip-lining over the glacial river is available here for ₹500 - ₹800." }, evening: { time: "06:00 PM", act: "Solang Valley Snow Point Fun & ATV Quad Riding", loc: "Solang Valley", tip: "Experience mountain quad rides and paragliding launch viewpoints." } },
            { day: 3, theme: "Jogini Waterfall Trek & Natural Sulphur Springs", morning: { time: "08:30 AM", act: "Apple Orchard Hike to Jogini Waterfall", loc: "Vashisht Village Trail", tip: "The top cascade offers mist spray and panoramic Beas valley views." }, afternoon: { time: "01:30 PM", act: "Natural Sulphur Hot Spring Bath & Hot Himachali Siddu", loc: "Vashisht Temple Baths", tip: "Natural warm mineral water relieves muscle fatigue from mountain walks." }, evening: { time: "06:30 PM", act: "Live Acoustic Night & Fresh Cinnamon Cookies", loc: "Dylan's Toasted & Roasted", tip: "Legendary cozy backpacker haven with famous warm chocolate cookies." } }
        ]
    },
    "jaipur": {
        vibe: "Royal Heritage & Vibrant Rajasthani Splendor",
        summary: "A grand royal expedition across the Pink City with majestic hilltop forts, vibrant artisan bazaars, regal palaces, and legendary Rajasthani delicacies.",
        days: [
            { day: 1, theme: "Pink City Landmarks & Street Gastronomy", morning: { time: "08:30 AM", act: "Sunrise Photography from Wind View Café facing Hawa Mahal", loc: "Badi Chaupar, Old Jaipur", tip: "Early morning sunlight illuminates the 953 honeycomb casements." }, afternoon: { time: "01:00 PM", act: "City Palace Courtyards, Peacock Gate & Jantar Mantar", loc: "City Palace Complex", tip: "Intricate colored glass and peacock feather motifs make incredible portraits." }, evening: { time: "06:00 PM", act: "Legendary Pyaaz Kachori & Thick Makhaniya Lassi Feast", loc: "Rawat Mishthan Bhandar", tip: "Crispy piping-hot onion kachori served with sweet tamarind chutney." } },
            { day: 2, theme: "Amer Fort Grandeur & Nahargarh Sunset Ridge", morning: { time: "08:30 AM", act: "Amer Fort Exploration & Sheesh Mahal (Mirror Palace)", loc: "Amer Fort Hilltop", tip: "A single candle light reflects across thousands of convex Belgian mirrors." }, afternoon: { time: "01:30 PM", act: "Panna Meena Ka Kund Stepwell & Royal Rajasthani Lunch", loc: "Amer Heritage Quarter", tip: "Symmetrical geometric steps make for world-famous photography." }, evening: { time: "05:30 PM", act: "Nahargarh Fort Sunset Ledge overlooking Glowing Pink City", loc: "Nahargarh Fort Ridge", tip: "Watch the entire pink city light up like golden embers beneath you." } },
            { day: 3, theme: "Albert Hall Museum & Rooftop Chai at Tapri", morning: { time: "09:30 AM", act: "Albert Hall Museum & Royal Weaponry Collection", loc: "Ram Niwas Garden", tip: "Feed the friendly pigeons in the grand open museum plaza." }, afternoon: { time: "01:30 PM", act: "Bapu Bazaar Blue Pottery & Bandhani Saree Shopping", loc: "Old City Bazaars", tip: "Politely bargain with shopkeepers; check for authentic block-prints." }, evening: { time: "06:30 PM", act: "Rooftop Chai & Hand-cut Nachos at Tapri Central", loc: "Tapri Central, C-Scheme", tip: "Trendy rooftop overlooking Central Park with artisanal chai in cutting glasses." } }
        ]
    },
    "paris": {
        vibe: "Haussmann Elegance & Romantic Boulevards",
        summary: "A timeless journey through romantic Parisian boulevards, world-class art collections, hidden hilltop bistros, and golden hour river views.",
        days: [
            { day: 1, theme: "Eiffel Tower Golden Hour & Seine River Cruise", morning: { time: "08:30 AM", act: "Sunrise Photography from Place du Trocadéro", loc: "Trocadéro Esplanade", tip: "Beat tourist crowds before 9 AM for unobstructed Eiffel Tower views." }, afternoon: { time: "01:30 PM", act: "Scenic 1-Hour Seine River Boat Cruise", loc: "Pont de l'Alma / Bateaux-Mouches", tip: "Glides past Notre-Dame, Musée d'Orsay, and historic stone bridges." }, evening: { time: "06:30 PM", act: "Montmartre Cobblestone Walk & Steak-Frites Dinner", loc: "Sacré-Cœur & Le Relais de l'Entrecôte", tip: "Watch street musicians on the steps of Sacré-Cœur with city views." } },
            { day: 2, theme: "World Art, Tuileries Gardens & Arc de Triomphe", morning: { time: "09:00 AM", act: "The Louvre Museum Treasures", loc: "Cour Napoléon Glass Pyramid", tip: "Enter via the underground Carrousel shopping mall entrance to skip outdoor queues." }, afternoon: { time: "01:30 PM", act: "Stroll through Jardin des Tuileries & Angelina Hot Chocolate", loc: "Rue de Rivoli", tip: "Order the famous thick African hot chocolate and Mont-Blanc pastry." }, evening: { time: "06:00 PM", act: "Arc de Triomphe Rooftop Golden Hour & Champs-Élysées Walk", loc: "Place Charles de Gaulle", tip: "Climb the 284 steps for 12 radiating grand avenue sunset views." } },
            { day: 3, theme: "Latin Quarter, Vintage Books & Wine by the Seine", morning: { time: "09:30 AM", act: "Shakespeare and Company Historic Bookstore", loc: "Latin Quarter / Rue de la Bûcherie", tip: "Browse ceiling-high antique books in the legendary 1920s literary haven." }, afternoon: { time: "01:30 PM", act: "Artisanal Falafel in Le Marais Trendy Quarter", loc: "L'As du Fallafel, Rue des Rosiers", tip: "Warm pita packed with fried eggplant, tahini, and crispy chickpeas." }, evening: { time: "07:00 PM", act: "Sunset Baguette & Cheese Picnic along Pont des Arts", loc: "Seine Riverbank", tip: "Every hour on the hour after dark, the Eiffel Tower sparkles for 5 magical minutes." } }
        ]
    }
};

let _currentActivePlan = null;

window.openMagicPlanner = function (destination, days, budget, currency = "INR") {
    let initialDest = destination || document.getElementById('destination-input')?.value || "";
    let initialDays = days || window._selectedNumDays || 3;
    let initialBudget = budget || document.getElementById('budget-input')?.value || 15000;

    let modal = document.getElementById('magic-itinerary-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'magic-itinerary-modal';
        modal.className = 'modal-overlay';
        modal.style.cssText = "position: fixed; inset: 0; background: rgba(233, 232, 248, 0.8); backdrop-filter: blur(10px); z-index: 100000; display: flex; align-items: center; justify-content: center; padding: 12px;";
        modal.innerHTML = `
            <div class="modal-card" style="max-width: 760px; width: 100%; max-height: 90vh; display: flex; flex-direction: column; background: rgba(233, 232, 248, 0.98); border: 1px solid rgba(48, 46, 92, 0.18); border-radius: 20px; box-shadow: 0 25px 60px rgba(233, 232, 248, 0.8); overflow: hidden; padding: 0;">
                
                <!-- Modal Top Header -->
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 1.2rem 1.4rem; background: rgba(48, 46, 92, 0.04); border-bottom: 1px solid rgba(48, 46, 92, 0.1);">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <div style="background: linear-gradient(135deg, #302e5c, #302e5c); width: 38px; height: 38px; border-radius: 10px; display: flex; align-items: center; justify-content: center; color: #242346;">
                            <i class="fa-solid fa-wand-magic-sparkles"></i>
                        </div>
                        <div>
                            <h2 style="margin: 0; color: #242346; font-size: 1.25rem; font-family: 'Outfit', sans-serif;">TripoNext AI Day-by-Day Planner</h2>
                            <span style="color: #56557b; font-size: 0.78rem;">Smart, authentic morning-to-night travel itineraries</span>
                        </div>
                    </div>
                    <button onclick="closeMagicPlanner()" style="background: none; border: none; color: #56557b; font-size: 1.3rem; cursor: pointer; padding: 4px 8px;"><i class="fa-solid fa-xmark"></i></button>
                </div>

                <!-- Scrollable Body Content -->
                <div id="magic-modal-scroll" style="flex: 1; overflow-y: auto; padding: 1.2rem 1.4rem;">
                    
                    <!-- Trip Config Input Form Bar -->
                    <div style="background: rgba(48, 46, 92, 0.03); border: 1px solid rgba(48, 46, 92, 0.08); border-radius: 14px; padding: 1rem; margin-bottom: 1.2rem;">
                        <div class="magic-input-grid" style="display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 0.75rem; margin-bottom: 0.75rem;">
                            <div>
                                <label style="font-size: 0.75rem; color: #56557b; display: block; margin-bottom: 4px; font-weight: 600;">Destination</label>
                                <input type="text" id="magic-input-dest" placeholder="e.g. Goa, Manali, Paris, Jaipur" class="glass-select" style="width: 100%; padding: 0.65rem 0.8rem; border-radius: 8px; font-size: 0.9rem;">
                            </div>
                            <div>
                                <label style="font-size: 0.75rem; color: #56557b; display: block; margin-bottom: 4px; font-weight: 600;">Days (1-7)</label>
                                <select id="magic-input-days" class="glass-select" style="width: 100%; padding: 0.65rem 0.8rem; border-radius: 8px; font-size: 0.9rem;">
                                    <option value="1">1 Day</option>
                                    <option value="2">2 Days</option>
                                    <option value="3" selected>3 Days</option>
                                    <option value="4">4 Days</option>
                                    <option value="5">5 Days</option>
                                    <option value="6">6 Days</option>
                                    <option value="7">7 Days</option>
                                </select>
                            </div>
                            <div>
                                <label style="font-size: 0.75rem; color: #56557b; display: block; margin-bottom: 4px; font-weight: 600;">Currency</label>
                                <select id="magic-input-curr" class="glass-select" style="width: 100%; padding: 0.65rem 0.8rem; border-radius: 8px; font-size: 0.9rem;">
                                    <option value="INR">₹ INR</option>
                                    <option value="USD">$ USD</option>
                                    <option value="EUR">€ EUR</option>
                                    <option value="GBP">£ GBP</option>
                                </select>
                            </div>
                        </div>

                        <!-- Quick Popular Destination Chips -->
                        <div style="margin-bottom: 0.9rem;">
                            <span style="font-size: 0.72rem; color: #a88e66; margin-right: 6px; font-weight: 600;">Quick Pick:</span>
                            <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-top: 4px;">
                                <button type="button" onclick="selectMagicChip('Goa')" style="background: rgba(48, 46, 92, 0.06); border: 1px solid rgba(48, 46, 92, 0.12); color: #34335a; border-radius: 20px; padding: 3px 10px; font-size: 0.75rem; cursor: pointer;">🏖️ Goa</button>
                                <button type="button" onclick="selectMagicChip('Manali')" style="background: rgba(48, 46, 92, 0.06); border: 1px solid rgba(48, 46, 92, 0.12); color: #34335a; border-radius: 20px; padding: 3px 10px; font-size: 0.75rem; cursor: pointer;">❄️ Manali</button>
                                <button type="button" onclick="selectMagicChip('Jaipur')" style="background: rgba(48, 46, 92, 0.06); border: 1px solid rgba(48, 46, 92, 0.12); color: #34335a; border-radius: 20px; padding: 3px 10px; font-size: 0.75rem; cursor: pointer;">🏰 Jaipur</button>
                                <button type="button" onclick="selectMagicChip('Paris')" style="background: rgba(48, 46, 92, 0.06); border: 1px solid rgba(48, 46, 92, 0.12); color: #34335a; border-radius: 20px; padding: 3px 10px; font-size: 0.75rem; cursor: pointer;">🗼 Paris</button>
                                <button type="button" onclick="selectMagicChip('Tokyo')" style="background: rgba(48, 46, 92, 0.06); border: 1px solid rgba(48, 46, 92, 0.12); color: #34335a; border-radius: 20px; padding: 3px 10px; font-size: 0.75rem; cursor: pointer;">⛩️ Tokyo</button>
                                <button type="button" onclick="selectMagicChip('Bali')" style="background: rgba(48, 46, 92, 0.06); border: 1px solid rgba(48, 46, 92, 0.12); color: #34335a; border-radius: 20px; padding: 3px 10px; font-size: 0.75rem; cursor: pointer;">🌴 Bali</button>
                                <button type="button" onclick="selectMagicChip('Dubai')" style="background: rgba(48, 46, 92, 0.06); border: 1px solid rgba(48, 46, 92, 0.12); color: #34335a; border-radius: 20px; padding: 3px 10px; font-size: 0.75rem; cursor: pointer;">🏜️ Dubai</button>
                            </div>
                        </div>

                        <!-- Submit Button -->
                        <button type="button" id="magic-submit-btn" onclick="executeMagicPlannerGeneration()" class="btn-primary" style="width: 100%; padding: 0.75rem; font-weight: 700; border-radius: 10px; display: flex; align-items: center; justify-content: center; gap: 8px; cursor: pointer;">
                            <i class="fa-solid fa-wand-magic-sparkles"></i> Generate Authentic Day-by-Day Plan
                        </button>
                    </div>

                    <!-- Output Container -->
                    <div id="magic-plan-output">
                        <div style="text-align: center; padding: 2.5rem 1rem; color: #56557b;">
                            <i class="fa-solid fa-compass fa-2x" style="color: var(--primary); margin-bottom: 0.75rem;"></i>
                            <p style="margin: 0; font-size: 0.95rem;">Enter your destination above and hit generate to see a realistic morning-to-night itinerary!</p>
                        </div>
                    </div>
                </div>

                <!-- Modal Sticky Footer Actions -->
                <div id="magic-modal-footer" style="display: none; padding: 1rem 1.4rem; background: rgba(233, 232, 248, 0.5); border-top: 1px solid rgba(48, 46, 92, 0.1); justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.6rem;">
                    <button type="button" onclick="exportItineraryPDF('magic')" class="btn-small" style="background: rgba(48, 46, 92, 0.1); color: #242346; border: 1px solid rgba(48, 46, 92, 0.2); border-radius: 8px; padding: 0.55rem 1rem; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                        <i class="fa-solid fa-file-pdf" style="color: #e28c6f;"></i> Export PDF
                    </button>
                    <div style="display: flex; gap: 0.6rem;">
                        <button type="button" onclick="closeMagicPlanner()" class="btn-small" style="background: transparent; border: 1px solid rgba(48, 46, 92, 0.15); color: #5b7ec2; border-radius: 8px; padding: 0.55rem 1rem; cursor: pointer;">Close</button>
                        <button type="button" id="save-magic-trip-btn" class="btn-small btn-primary" style="border-radius: 8px; padding: 0.55rem 1.3rem; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                            <i class="fa-solid fa-bookmark"></i> Save to My Trips
                        </button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    modal.style.display = 'flex';

    // Prefill inputs
    const destInput = document.getElementById('magic-input-dest');
    const daysSelect = document.getElementById('magic-input-days');
    const currSelect = document.getElementById('magic-input-curr');

    if (destInput && initialDest) destInput.value = initialDest;
    if (daysSelect && initialDays) daysSelect.value = Math.min(Math.max(initialDays, 1), 7);
    if (currSelect && currency) currSelect.value = currency;

    // If destination was explicitly provided, auto-generate immediately!
    if (initialDest && initialDest.trim()) {
        executeMagicPlannerGeneration();
    }
};

window.closeMagicPlanner = function () {
    const modal = document.getElementById('magic-itinerary-modal');
    if (modal) modal.style.display = 'none';
};

window.selectMagicChip = function (name) {
    const input = document.getElementById('magic-input-dest');
    if (input) input.value = name;
    executeMagicPlannerGeneration();
};

window.executeMagicPlannerGeneration = async function () {
    const destInput = document.getElementById('magic-input-dest');
    const destination = (destInput && destInput.value.trim()) ? destInput.value.trim() : "Goa";
    const daysSelect = document.getElementById('magic-input-days');
    const numDays = parseInt(daysSelect ? daysSelect.value : 3) || 3;
    const currSelect = document.getElementById('magic-input-curr');
    const currency = currSelect ? currSelect.value : "INR";
    const budget = currency === "INR" ? 15000 : 800;

    const output = document.getElementById('magic-plan-output');
    const submitBtn = document.getElementById('magic-submit-btn');
    const footer = document.getElementById('magic-modal-footer');

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Generating Itinerary...';
    }
    if (footer) footer.style.display = 'none';

    output.innerHTML = `
        <div style="text-align: center; padding: 3rem 1rem;">
            <i class="fa-solid fa-compass fa-spin fa-3x" style="color: var(--primary);"></i>
            <p style="color: #34335a; margin-top: 1rem; font-weight: 500;">TripoNext AI is curating your ${numDays}-day journey in ${destination}...</p>
            <p style="color: #56557b; font-size: 0.8rem;">Gathering genuine landmarks, authentic eateries & scenic viewpoints...</p>
        </div>
    `;

    let planData = null;

    try {
        const ctl = new AbortController();
        const tid = setTimeout(() => ctl.abort(), 22000);
        const savedOrigin = (document.getElementById('origin-input')?.value.trim()) || (window.tnGetUserStorage && window.tnGetUserStorage('triponext_user_origin', '')) || '';
        const res = await fetch('/api/ai-itinerary', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ origin: savedOrigin, destination, days: numDays, budget, currency }),
            signal: ctl.signal
        });
        clearTimeout(tid);
        if (res.ok) {
            planData = await res.json();
        }
    } catch (e) {
        console.warn('Backend unavailable or slow, using client-side curated engine:', e);
    }

    // Client fallback if network failed, timed out, or server offline
    if (!planData || !Array.isArray(planData.dailyPlan) || planData.dailyPlan.length === 0) {
        planData = generateClientCuratedPlan(destination, numDays, budget, currency);
    }

    _currentActivePlan = planData;
    try {
        renderMagicPlanUI(planData);
    } catch (renderErr) {
        console.error('Error rendering magic plan UI:', renderErr);
        output.innerHTML = `<div style="padding:1.5rem; color:#e89a7e;">Could not display itinerary: ${renderErr.message}</div>`;
    }

    // Dispatch real notification for AI Magic Plan
    if (typeof dispatchRealNotification === 'function') {
        try {
            dispatchRealNotification({
                type: 'magic_plan',
                title: `Day-by-Day Plan Ready: ${destination}`,
                message: `Your ${numDays}-day plan with activities and budget is ready.`,
                actionText: 'View Plan',
                actionType: 'magic_plan'
            });
        } catch (e) { }
    }

    if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> Regenerate Itinerary';
    }
    if (footer) footer.style.display = 'flex';

    // Hook Save button
    const saveBtn = document.getElementById('save-magic-trip-btn');
    if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<i class="fa-solid fa-bookmark"></i> Save to My Trips';
        saveBtn.onclick = async () => {
            saveBtn.disabled = true;
            saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';
            await saveMagicTripToMyTrips(planData);
            saveBtn.innerHTML = '<i class="fa-solid fa-check"></i> Saved to My Trips!';
            setTimeout(() => {
                closeMagicPlanner();
                window.location.href = 'mytrips.html';
            }, 900);
        };
    }
};

function renderMagicPlanUI(plan) {
    const output = document.getElementById('magic-plan-output');
    if (!output) return;

    let html = `
        <div id="printable-itinerary">
            <!-- Vibe & Summary Header Card -->
            <div style="background: rgba(141, 185, 240, 0.1); border: 1px solid rgba(141, 185, 240, 0.3); border-radius: 12px; padding: 1rem; margin-bottom: 1.2rem;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.4rem;">
                    <span style="font-size: 0.75rem; text-transform: uppercase; letter-spacing: 1px; color: var(--primary); font-weight: 700;">${plan.destination} Itinerary</span>
                    <span style="background: var(--primary); color: #242346; padding: 2px 10px; border-radius: 20px; font-size: 0.75rem; font-weight: 600;">${plan.vibe || 'Curated Tour'}</span>
                </div>
                <p style="margin: 0; color: #242346; font-size: 0.95rem; line-height: 1.45;">${plan.summary}</p>
            </div>

            <!-- Budget Breakdown Pills -->
            <div style="margin-bottom: 1.2rem;">
                <div style="font-size: 0.85rem; color: #5b7ec2; font-weight: 600; margin-bottom: 0.5rem;"><i class="fa-solid fa-wallet" style="color: #5b7ec2; margin-right: 6px;"></i> Estimated Budget Allocation</div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 0.5rem;">
                    <div style="background: rgba(48, 46, 92, 0.03); border: 1px solid rgba(48, 46, 92, 0.08); padding: 0.6rem; border-radius: 8px; text-align: center;">
                        <div style="font-size: 0.72rem; color: #56557b;">🏨 Stay / Hotel</div>
                        <div style="font-weight: 700; color: #242346; font-size: 0.95rem;">${plan.budgetBreakdown?.stay || '40%'}</div>
                    </div>
                    <div style="background: rgba(48, 46, 92, 0.03); border: 1px solid rgba(48, 46, 92, 0.08); padding: 0.6rem; border-radius: 8px; text-align: center;">
                        <div style="font-size: 0.72rem; color: #56557b;">🥘 Food & Dining</div>
                        <div style="font-weight: 700; color: #242346; font-size: 0.95rem;">${plan.budgetBreakdown?.food || '25%'}</div>
                    </div>
                    <div style="background: rgba(48, 46, 92, 0.03); border: 1px solid rgba(48, 46, 92, 0.08); padding: 0.6rem; border-radius: 8px; text-align: center;">
                        <div style="font-size: 0.72rem; color: #56557b;">🎟️ Activities / Passes</div>
                        <div style="font-weight: 700; color: #242346; font-size: 0.95rem;">${plan.budgetBreakdown?.activities || '20%'}</div>
                    </div>
                    <div style="background: rgba(48, 46, 92, 0.03); border: 1px solid rgba(48, 46, 92, 0.08); padding: 0.6rem; border-radius: 8px; text-align: center;">
                        <div style="font-size: 0.72rem; color: #56557b;">🚕 Local Transit</div>
                        <div style="font-weight: 700; color: #242346; font-size: 0.95rem;">${plan.budgetBreakdown?.transport || '15%'}</div>
                    </div>
                </div>
            </div>

            <!-- Daily Schedule Cards -->
            <div style="font-size: 0.85rem; color: #5b7ec2; font-weight: 600; margin-bottom: 0.75rem;"><i class="fa-solid fa-calendar-days" style="color: #5b7ec2; margin-right: 6px;"></i> Day-by-Day Detailed Schedule</div>
            <div style="display: flex; flex-direction: column; gap: 0.9rem;">
    `;

    (plan.dailyPlan || []).forEach(d => {
        html += `
            <div style="background: rgba(233, 232, 248, 0.7); border: 1px solid rgba(48, 46, 92, 0.1); border-radius: 12px; padding: 1rem;">
                <div style="border-bottom: 1px solid rgba(48, 46, 92, 0.08); padding-bottom: 0.4rem; margin-bottom: 0.7rem; font-weight: 700; color: var(--primary); font-size: 0.95rem;">
                    Day ${d.day}: ${d.theme}
                </div>
                <div style="display: flex; flex-direction: column; gap: 0.65rem;">
                    <div style="display: flex; gap: 8px; align-items: flex-start;">
                        <span style="background: rgba(229, 207, 164, 0.2); color: #34335a; padding: 2px 6px; border-radius: 4px; font-size: 0.72rem; font-weight: 700; min-width: 72px; text-align: center;">🌅 Morning</span>
                        <div>
                            <strong style="color: #242346; font-size: 0.88rem;">${d.morning?.act || d.morning?.activity || 'Morning Discovery'}</strong>
                            <div style="color: #56557b; font-size: 0.8rem; margin-top: 2px;">📍 ${d.morning?.loc || d.morning?.location || ''} • 💡 ${d.morning?.tip || ''}</div>
                        </div>
                    </div>
                    <div style="display: flex; gap: 8px; align-items: flex-start;">
                        <span style="background: rgba(48, 46, 92, 0.2); color: #5b7ec2; padding: 2px 6px; border-radius: 4px; font-size: 0.72rem; font-weight: 700; min-width: 72px; text-align: center;">☀️ Afternoon</span>
                        <div>
                            <strong style="color: #242346; font-size: 0.88rem;">${d.afternoon?.act || d.afternoon?.activity || 'Afternoon Food & Culture'}</strong>
                            <div style="color: #56557b; font-size: 0.8rem; margin-top: 2px;">📍 ${d.afternoon?.loc || d.afternoon?.location || ''} • 💡 ${d.afternoon?.tip || ''}</div>
                        </div>
                    </div>
                    <div style="display: flex; gap: 8px; align-items: flex-start;">
                        <span style="background: rgba(229, 207, 164, 0.2); color: #34335a; padding: 2px 6px; border-radius: 4px; font-size: 0.72rem; font-weight: 700; min-width: 72px; text-align: center;">🌙 Evening</span>
                        <div>
                            <strong style="color: #242346; font-size: 0.88rem;">${d.evening?.act || d.evening?.activity || 'Sunset & Night Dining'}</strong>
                            <div style="color: #56557b; font-size: 0.8rem; margin-top: 2px;">📍 ${d.evening?.loc || d.evening?.location || ''} • 💡 ${d.evening?.tip || ''}</div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    });

    if (plan.packingList && plan.packingList.length > 0) {
        html += `
            <div style="margin-top: 1rem;">
                <div style="font-size: 0.85rem; color: #5b7ec2; font-weight: 600; margin-bottom: 0.4rem;"><i class="fa-solid fa-suitcase" style="color: #34335a; margin-right: 6px;"></i> Smart Packing Checklist</div>
                <div style="display: flex; flex-wrap: wrap; gap: 0.4rem;">
                    ${plan.packingList.map(item => `<span style="background: rgba(48, 46, 92, 0.05); border: 1px solid rgba(48, 46, 92, 0.08); border-radius: 6px; padding: 3px 8px; font-size: 0.78rem; color: #34335a;"><i class="fa-solid fa-check" style="color: #34335a; margin-right: 4px;"></i> ${item}</span>`).join('')}
                </div>
            </div>
        `;
    }

    if (plan.insiderTips && plan.insiderTips.length > 0) {
        html += `
            <div style="margin-top: 1rem; background: rgba(48, 46, 92, 0.07); border: 1px solid rgba(48, 46, 92, 0.2); border-radius: 10px; padding: 0.8rem;">
                <div style="font-size: 0.82rem; color: #5b7ec2; font-weight: 700; margin-bottom: 0.3rem;"><i class="fa-solid fa-lightbulb"></i> Local Insider Hacks</div>
                <ul style="margin: 0; padding-left: 1.2rem; font-size: 0.8rem; color: #56557b; line-height: 1.4;">
                    ${plan.insiderTips.map(t => `<li style="margin-bottom: 3px;">${t}</li>`).join('')}
                </ul>
            </div>
        `;
    }

    html += `</div></div>`;
    output.innerHTML = html;
}

function generateClientCuratedPlan(destination, numDays, budget, currency) {
    const key = destination.toLowerCase().trim();
    for (const [destKey, data] of Object.entries(CLIENT_CURATED_TRIPS)) {
        if (key.includes(destKey) || destKey.includes(key)) {
            const bVal = parseFloat(budget) || 15000;
            return {
                destination: destination.charAt(0).toUpperCase() + destination.slice(1),
                days: numDays,
                summary: data.summary,
                vibe: data.vibe,
                budgetBreakdown: {
                    stay: `${currency} ${Math.round(bVal * 0.40).toLocaleString()}`,
                    food: `${currency} ${Math.round(bVal * 0.25).toLocaleString()}`,
                    activities: `${currency} ${Math.round(bVal * 0.20).toLocaleString()}`,
                    transport: `${currency} ${Math.round(bVal * 0.15).toLocaleString()}`
                },
                packingList: [
                    "Comfortable all-day walking sneakers",
                    "Universal travel adapter & power bank",
                    "Light rain jacket / layer for evening breezes",
                    "Reusable water bottle & personal essentials kit"
                ],
                insiderTips: [
                    `Download offline maps of ${destination} before leaving your hotel.`,
                    "Start morning activities before 9:00 AM to beat tourist crowds.",
                    "Ask local café owners for their favorite neighborhood food spots instead of tourist traps."
                ],
                dailyPlan: data.days.slice(0, numDays)
            };
        }
    }

    // Universal fallback
    const bVal = parseFloat(budget) || 12000;
    const cleanDest = destination.trim();
    const fallbackDays = [];
    for (let d = 1; d <= numDays; d++) {
        fallbackDays.push({
            day: d,
            theme: d === 1 ? "Old Quarter Heritage, Scenic Viewpoint & Regional Flavors" : d === 2 ? "Cultural Deep-Dive, Iconic Monuments & Artisan Bazaars" : "Nature Escapes, Local Cafés & Twilight Atmosphere",
            morning: { time: "09:00 AM", act: `Historic Heritage Trail & Architecture Walk in ${cleanDest}`, loc: `${cleanDest} Old Town`, tip: "Arrive early before 9 AM for peaceful morning photography." },
            afternoon: { time: "01:30 PM", act: `Signature Regional Gastronomy & Bistro Crawl`, loc: `Traditional Market in ${cleanDest}`, tip: "Sample the famous local specialty dish accompanied by artisanal tea." },
            evening: { time: "06:30 PM", act: `Sunset Terrace Viewpoint & Evening Night Market Walk`, loc: `${cleanDest} Panoramic Overlook`, tip: "Catch golden hour rays over the city skyline." }
        });
    }

    return {
        destination: cleanDest,
        days: numDays,
        summary: `A personalized ${numDays}-day journey across ${cleanDest} designed for memorable sights, authentic regional eats, and unmissable photo viewpoints.`,
        vibe: "Balanced Cultural Exploration",
        budgetBreakdown: {
            stay: `${currency} ${Math.round(bVal * 0.40).toLocaleString()}`,
            food: `${currency} ${Math.round(bVal * 0.25).toLocaleString()}`,
            activities: `${currency} ${Math.round(bVal * 0.20).toLocaleString()}`,
            transport: `${currency} ${Math.round(bVal * 0.15).toLocaleString()}`
        },
        packingList: [
            "Comfortable broken-in walking shoes",
            "Universal travel adapter & high-capacity power bank",
            "Breathable layers & light windbreaker",
            "Reusable insulated water bottle"
        ],
        insiderTips: [
            `Download offline navigation maps of ${cleanDest} on your phone before departing.`,
            "Always keep a small amount of local physical currency for small transit.",
            "Ask local café baristas for their favorite neighborhood eats."
        ],
        dailyPlan: fallbackDays
    };
}

// Magic Planner export PDF helper (delegates to unified master exporter)
window.exportMagicPlanPDF = function () {
    return window.exportItineraryPDF('magic');
};

async function saveMagicTripToMyTrips(plan) {
    const token = localStorage.getItem('token');
    const originVal = plan.origin || document.getElementById('origin-input')?.value?.trim() || '';
    const tripPayload = {
        origin: originVal,
        destination: plan.destination,
        dates: `${plan.days} Days Itinerary`,
        budget: 15000,
        itinerary: plan
    };

    let savedToBackend = false;
    if (token) {
        try {
            const res = await fetch('/api/trips', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify(tripPayload)
            });
            if (res.ok) savedToBackend = true;
        } catch (e) {
            console.warn('Backend save failed, using local storage.');
        }
    }

    if (!savedToBackend) {
        const localTrips = window.tnGetUserStorage ? window.tnGetUserStorage('localTrips', []) : [];
        localTrips.unshift({
            id: 'magic-' + Date.now(),
            origin: originVal,
            destination: plan.destination,
            dates: `${plan.days} Days Itinerary`,
            budget: 15000,
            itinerary: plan
        });
        if (window.tnSetUserStorage) window.tnSetUserStorage('localTrips', localTrips);
    }

    // Dispatch real notification
    if (typeof dispatchRealNotification === 'function') {
        dispatchRealNotification({
            type: 'save_trip',
            title: `Trip Saved: ${plan.destination}`,
            message: `Your ${plan.days || 3}-day itinerary for ${plan.destination} is saved in My Trips.`,
            actionText: 'View in My Trips',
            actionType: 'saved_trips'
        });
    }
}

// =========================================================================
// v3.1.0 — LIVE GPS ORIGIN, INTERACTIVE MAP PICKER & QUICK POST FOR BUDDIES
// =========================================================================
window.detectOriginFromGps = function (onSuccess) {
    const originInput = document.getElementById('origin-input');
    const gpsBtn = document.getElementById('origin-gps-btn');
    if (!navigator.geolocation) {
        if (window.showAppToast) window.showAppToast('Location is not available on this device.', 'error');
        return;
    }
    const prevHtml = gpsBtn ? gpsBtn.innerHTML : '';
    if (gpsBtn) {
        gpsBtn.disabled = true;
        gpsBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    }
    navigator.geolocation.getCurrentPosition(
        async (pos) => {
            const lat = pos.coords.latitude;
            const lon = pos.coords.longitude;
            let cityLabel = `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
            try {
                const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}`);
                if (res.ok) {
                    const data = await res.json();
                    const p = data && data.features && data.features[0] && data.features[0].properties;
                    if (p) {
                        cityLabel = p.city || p.district || p.town || p.county || p.name || p.state || cityLabel;
                    }
                }
            } catch (e) { }

            if (originInput) originInput.value = cityLabel;
            if (window.tnSetUserStorage) window.tnSetUserStorage('triponext_user_origin', cityLabel);
            if (gpsBtn) {
                gpsBtn.disabled = false;
                gpsBtn.innerHTML = prevHtml;
            }
            if (window.showAppToast) window.showAppToast(`Starting city set to ${cityLabel}`, 'success');
            if (typeof onSuccess === 'function') onSuccess(cityLabel, lat, lon);
        },
        () => {
            if (gpsBtn) {
                gpsBtn.disabled = false;
                gpsBtn.innerHTML = prevHtml;
            }
            if (window.showAppToast) window.showAppToast('Could not read GPS. Pick your city on the map instead.', 'error');
        },
        { enableHighAccuracy: true, timeout: 10000 }
    );
};

window.openOriginPromptBeforePlan = function () {
    let overlay = document.getElementById('tn-origin-prompt-modal');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'tn-origin-prompt-modal';
        overlay.className = 'payment-modal-overlay';
        overlay.style.zIndex = '10075';
        document.body.appendChild(overlay);
    }
    const dest = (document.getElementById('destination-input')?.value || 'your trip').trim();
    const escP = window.tnEscapeHtml || (s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    overlay.innerHTML = `
        <div class="tn-origin-prompt-dialog" role="dialog" aria-label="Choose starting location">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.65rem;">
                <h3 style="margin:0; font-size:1.08rem; display:flex; align-items:center; gap:8px;">
                    <i class="fa-solid fa-route" style="color:var(--primary);"></i> Where are you starting from?
                </h3>
                <button type="button" onclick="document.getElementById('tn-origin-prompt-modal').style.display='none'" style="background:none; border:none; color:var(--text-muted); font-size:1.25rem; cursor:pointer;"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <p style="margin:0 0 1rem 0; font-size:0.84rem; color:var(--text-muted);">
                Set your starting city for <strong>${escP(dest)}</strong> to calculate real route distance and travel tips.
            </p>
            <button type="button" class="tn-origin-prompt-btn primary" onclick="document.getElementById('tn-origin-prompt-modal').style.display='none'; detectOriginFromGps(() => planTrip(true));">
                <i class="fa-solid fa-location-crosshairs"></i> Use My Live GPS Location
            </button>
            <button type="button" class="tn-origin-prompt-btn" onclick="document.getElementById('tn-origin-prompt-modal').style.display='none'; openOriginMapPickerModal(() => planTrip(true));">
                <i class="fa-solid fa-map-location-dot" style="color:var(--primary);"></i> Pick Starting City on Map
            </button>
            <button type="button" class="tn-origin-prompt-btn" onclick="document.getElementById('tn-origin-prompt-modal').style.display='none'; planTrip(true);" style="margin-bottom:0;">
                <i class="fa-solid fa-forward"></i> Skip (Plan destination only)
            </button>
        </div>
    `;
    overlay.style.display = 'flex';
};

let _tnOriginPickerMap = null;
let _tnOriginPickerMarker = null;
let _tnOriginPickerSelected = { label: 'New Delhi', lat: 28.6139, lon: 77.2090 };
let _tnOriginPickerCallback = null;

window.openOriginMapPickerModal = function (onConfirm) {
    _tnOriginPickerCallback = typeof onConfirm === 'function' ? onConfirm : null;
    if (typeof L === 'undefined') {
        if (window.showAppToast) window.showAppToast('Map library not loaded on this page.', 'error');
        return;
    }
    let overlay = document.getElementById('origin-map-picker-modal');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'origin-map-picker-modal';
        overlay.className = 'payment-modal-overlay';
        overlay.style.zIndex = '10085';
        document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
        <div class="tn-origin-prompt-dialog" style="max-width:480px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <h3 style="margin:0; font-size:1.05rem; display:flex; align-items:center; gap:8px;">
                    <i class="fa-solid fa-map-pin" style="color:var(--primary);"></i> Pick Starting City on Map
                </h3>
                <button type="button" onclick="document.getElementById('origin-map-picker-modal').style.display='none'" style="background:none; border:none; color:var(--text-muted); font-size:1.25rem; cursor:pointer;"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <p style="margin:4px 0 0 0; font-size:0.78rem; color:var(--text-muted);">Tap anywhere on the map or drag the pin.</p>
            <div id="tn-origin-map-canvas"></div>
            <div id="tn-origin-map-label" style="font-size:0.86rem; font-weight:700; margin-bottom:0.75rem; min-height:20px;">Selected: New Delhi</div>
            <div style="display:flex; gap:8px;">
                <button type="button" class="tn-origin-prompt-btn" style="flex:1; margin:0; justify-content:center;" onclick="useGpsInsideMapPicker()">
                    <i class="fa-solid fa-location-crosshairs"></i> My GPS
                </button>
                <button type="button" class="tn-origin-prompt-btn primary" style="flex:1.4; margin:0; justify-content:center;" onclick="confirmOriginFromMap()">
                    Confirm City
                </button>
            </div>
        </div>
    `;
    overlay.style.display = 'flex';

    setTimeout(() => {
        const startLat = _tnOriginPickerSelected.lat;
        const startLon = _tnOriginPickerSelected.lon;
        if (_tnOriginPickerMap) {
            _tnOriginPickerMap.remove();
            _tnOriginPickerMap = null;
        }
        _tnOriginPickerMap = L.map('tn-origin-map-canvas').setView([startLat, startLon], 5);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OSM' }).addTo(_tnOriginPickerMap);
        _tnOriginPickerMarker = L.marker([startLat, startLon], { draggable: true }).addTo(_tnOriginPickerMap);

        const updateFromCoords = async (lat, lon) => {
            const lbl = document.getElementById('tn-origin-map-label');
            if (lbl) lbl.textContent = 'Finding city...';
            let label = `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
            try {
                const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}`);
                if (res.ok) {
                    const data = await res.json();
                    const p = data && data.features && data.features[0] && data.features[0].properties;
                    if (p) label = p.city || p.district || p.town || p.county || p.name || p.state || label;
                }
            } catch (e) { }
            _tnOriginPickerSelected = { label, lat, lon };
            if (lbl) lbl.textContent = `Selected: ${label}`;
        };

        _tnOriginPickerMap.on('click', (e) => {
            _tnOriginPickerMarker.setLatLng(e.latlng);
            updateFromCoords(e.latlng.lat, e.latlng.lng);
        });
        _tnOriginPickerMarker.on('dragend', () => {
            const p = _tnOriginPickerMarker.getLatLng();
            updateFromCoords(p.lat, p.lng);
        });
        _tnOriginPickerMap.invalidateSize();
    }, 120);
};

window.useGpsInsideMapPicker = function () {
    window.detectOriginFromGps((label, lat, lon) => {
        _tnOriginPickerSelected = { label, lat, lon };
        if (_tnOriginPickerMap && _tnOriginPickerMarker) {
            _tnOriginPickerMap.setView([lat, lon], 11);
            _tnOriginPickerMarker.setLatLng([lat, lon]);
        }
        const lbl = document.getElementById('tn-origin-map-label');
        if (lbl) lbl.textContent = `Selected: ${label}`;
    });
};

window.confirmOriginFromMap = function () {
    const originInput = document.getElementById('origin-input');
    if (originInput) originInput.value = _tnOriginPickerSelected.label;
    if (window.tnSetUserStorage) window.tnSetUserStorage('triponext_user_origin', _tnOriginPickerSelected.label);
    const overlay = document.getElementById('origin-map-picker-modal');
    if (overlay) overlay.style.display = 'none';
    if (window.showAppToast) window.showAppToast(`Starting city set to ${_tnOriginPickerSelected.label}`, 'success');
    const cb = _tnOriginPickerCallback;
    _tnOriginPickerCallback = null;
    if (cb) cb(_tnOriginPickerSelected.label);
};

window.openQuickPostBuddyModal = function (prefill = null) {
    const originVal = prefill ? (prefill.origin || '') : (document.getElementById('origin-input')?.value?.trim() || '');
    const destVal = prefill ? (prefill.destination || '') : (document.getElementById('destination-input')?.value?.trim() || '');
    const datesVal = prefill ? (prefill.dates || '') : (document.getElementById('dates-input')?.value?.trim() || 'Flexible Dates');
    const budgetRaw = prefill ? (prefill.budget || '') : (document.getElementById('budget-input')?.value ? `₹${Number(document.getElementById('budget-input').value).toLocaleString('en-IN')}` : 'Flexible Budget');
    const escQ = window.tnEscapeHtml || (s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

    let overlay = document.getElementById('tn-quick-buddy-modal');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'tn-quick-buddy-modal';
        overlay.className = 'payment-modal-overlay';
        overlay.style.zIndex = '10085';
        document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
        <div class="tn-quick-buddy-dialog" role="dialog" aria-label="Post trip for buddies">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.7rem;">
                <h3 style="margin:0; font-size:1.1rem; display:flex; align-items:center; gap:8px;">
                    <i class="fa-solid fa-user-group" style="color:var(--primary);"></i> Post Trip for Buddies
                </h3>
                <button type="button" onclick="document.getElementById('tn-quick-buddy-modal').style.display='none'" style="background:none; border:none; color:var(--text-muted); font-size:1.25rem; cursor:pointer;"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <p style="margin:0 0 0.9rem 0; font-size:0.82rem; color:var(--text-muted);">
                Visible to all logged-in TripoNext users. Your email and phone stay private.
            </p>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:8px;">
                <input type="text" id="qb-origin" value="${escQ(originVal)}" placeholder="From city" class="glass-select" style="width:100%; padding:0.65rem; border-radius:8px;">
                <input type="text" id="qb-dest" value="${escQ(destVal)}" placeholder="Destination" class="glass-select" style="width:100%; padding:0.65rem; border-radius:8px;">
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:8px;">
                <input type="text" id="qb-dates" value="${escQ(datesVal)}" placeholder="Dates" class="glass-select" style="width:100%; padding:0.65rem; border-radius:8px;">
                <input type="number" id="qb-seats" value="2" min="1" max="20" placeholder="Open seats" class="glass-select" style="width:100%; padding:0.65rem; border-radius:8px;">
            </div>
            <input type="text" id="qb-budget" value="${escQ(budgetRaw)}" placeholder="Budget per person" class="glass-select" style="width:100%; padding:0.65rem; border-radius:8px; margin-bottom:8px;">
            <textarea id="qb-desc" rows="2" placeholder="Note for co-travelers (pickup city, pace, splitting fuel/stay)..." class="glass-select" style="width:100%; padding:0.65rem; border-radius:8px; resize:vertical; margin-bottom:0.9rem;"></textarea>
            <div style="display:flex; gap:8px;">
                <button type="button" class="tn-origin-prompt-btn" style="flex:1; margin:0; justify-content:center;" onclick="document.getElementById('tn-quick-buddy-modal').style.display='none'">Cancel</button>
                <button type="button" id="qb-submit-btn" class="tn-origin-prompt-btn primary" style="flex:1.4; margin:0; justify-content:center;" onclick="submitQuickPostBuddy()">Publish Live</button>
            </div>
        </div>
    `;
    overlay.style.display = 'flex';
};

window.submitQuickPostBuddy = async function () {
    const origin = (document.getElementById('qb-origin')?.value || '').trim();
    const destination = (document.getElementById('qb-dest')?.value || '').trim();
    const dates = (document.getElementById('qb-dates')?.value || 'Flexible Dates').trim();
    const seats = parseInt(document.getElementById('qb-seats')?.value || '2', 10) || 2;
    const budget = (document.getElementById('qb-budget')?.value || 'Flexible Budget').trim();
    const description = (document.getElementById('qb-desc')?.value || '').trim();
    if (!destination) {
        alert('Please enter a destination.');
        return;
    }
    const token = localStorage.getItem('token');
    if (!token) {
        window.location.href = 'login.html';
        return;
    }
    const btn = document.getElementById('qb-submit-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Publishing...'; }
    try {
        const res = await fetch('/api/buddy-trips', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ origin, destination, dates, seats, budget, inclusions: [], description })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not publish trip.');
        document.getElementById('tn-quick-buddy-modal').style.display = 'none';
        if (window.showAppToast) window.showAppToast('Trip posted live on Buddies!', 'success');
    } catch (e) {
        alert(e.message || 'Publish failed.');
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Publish Live'; }
    }
};

// =========================================================================
// v3.2.0 — CONTENT REPORTING & ADMIN MODERATION PANEL (SERVER-ENFORCED)
// =========================================================================
window.reportCommunityContent = async function (targetType, targetId, label = '') {
    const token = localStorage.getItem('token');
    if (!token) {
        if (window.showAppToast) window.showAppToast('Please login to report content.', 'error');
        return;
    }
    const reason = prompt(`Report "${label || targetType}" for moderation.\nReason (spam, fake info, abusive):`, 'Spam or inappropriate content');
    if (reason === null) return;
    try {
        const res = await fetch('/api/reports', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ target_type: targetType, target_id: String(targetId), reason: reason.trim() })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not submit report.');
        if (window.showAppToast) {
            window.showAppToast(data.already_reported ? 'Already reported for review.' : 'Report sent to admin review.', 'info');
        }
    } catch (e) {
        if (window.showAppToast) window.showAppToast(e.message || 'Report failed.', 'error');
    }
};

let _tnAdminOverviewCache = null;
let _tnAdminActiveTab = 'reports';

window.openAdminModerationModal = async function (tab = 'reports') {
    if (window.hideDestinationAutocomplete) window.hideDestinationAutocomplete();
    _tnAdminActiveTab = tab;
    let overlay = document.getElementById('tn-admin-modal');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'tn-admin-modal';
        overlay.className = 'payment-modal-overlay';
        overlay.style.zIndex = '10095';
        document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
        <div class="tn-admin-dialog" role="dialog" aria-label="Admin Moderation Panel">
            <div class="tn-admin-head">
                <div>
                    <h3><i class="fa-solid fa-user-shield"></i> Admin Moderation</h3>
                    <p>Public content only · private DMs &amp; passwords stay hidden</p>
                </div>
                <button type="button" onclick="document.getElementById('tn-admin-modal').style.display='none'" style="background:none; border:none; color:var(--text-muted); font-size:1.3rem; cursor:pointer;"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div id="tn-admin-body" style="padding:1rem; text-align:center; color:var(--text-muted);">
                <i class="fa-solid fa-spinner fa-spin fa-lg"></i> Loading moderation overview...
            </div>
        </div>
    `;
    overlay.style.display = 'flex';

    try {
        const token = localStorage.getItem('token');
        const res = await fetch('/api/admin/overview', {
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Access denied.');
        _tnAdminOverviewCache = data;
        renderAdminModerationBody();
    } catch (e) {
        const body = document.getElementById('tn-admin-body');
        if (body) body.innerHTML = `<div style="padding:1.5rem; color:#dc2626; font-weight:600;">${(window.tnEscapeHtml || String)(e.message || 'Forbidden')}</div>`;
    }
};

window.switchAdminTab = function (tab) {
    _tnAdminActiveTab = tab;
    renderAdminModerationBody();
};

function renderAdminModerationBody() {
    const body = document.getElementById('tn-admin-body');
    const data = _tnAdminOverviewCache;
    if (!body || !data) return;
    const escA = window.tnEscapeHtml || (s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const st = data.stats || {};
    const mfaWarn = !data.mfa_enabled
        ? `<div class="tn-admin-mfa-warn"><i class="fa-solid fa-triangle-exclamation"></i> Enable 2FA (Authenticator App) in Profile to protect your admin account.</div>`
        : `<div class="tn-admin-mfa-ok"><i class="fa-solid fa-circle-check"></i> 2FA Active on your admin account.</div>`;

    let tabContent = '';
    if (_tnAdminActiveTab === 'reports') {
        const reps = data.reports || [];
        tabContent = reps.length === 0
            ? `<div class="tn-admin-empty">No open reports. Community is clean.</div>`
            : reps.map(r => {
                const pv = r.preview || null;
                const pvHtml = pv ? `
                    <div class="tn-report-preview">
                        ${pv.thumb ? `<img class="tn-report-thumb" src="${escA(pv.thumb)}" alt="Reported preview" onerror="this.style.display='none'">` : ''}
                        <div class="tn-report-preview-body">
                            <div class="tn-report-preview-title">${escA(pv.title || 'Reported item')}</div>
                            ${pv.subtitle ? `<div class="tn-report-preview-sub">${escA(pv.subtitle)}</div>` : ''}
                            <div class="tn-report-preview-sub">Posted by ${escA(pv.author_name || 'Traveler')}</div>
                        </div>
                    </div>` : '';
                return `
                <div class="tn-admin-item" style="flex-direction:column; align-items:stretch;">
                    <div class="tn-admin-item-meta">
                        <span class="tn-admin-type-pill">${escA(r.target_type)}</span>
                        <strong>${escA(r.reason)}</strong>
                        <small>Reported by ${escA(r.reporter_name)} · ${r.created_at ? escA(new Date(r.created_at).toLocaleString()) : ''}</small>
                        ${pvHtml}
                    </div>
                    <div class="tn-admin-item-btns" style="margin-top:8px; justify-content:flex-end;">
                        <button type="button" class="tn-admin-btn-del" onclick="adminDeleteTarget('${escA(r.target_type)}', '${escA(r.target_id)}', '${escA(r.id)}')">Delete</button>
                        <button type="button" class="tn-admin-btn-muted" onclick="adminDismissReport('${escA(r.id)}')">Dismiss</button>
                    </div>
                </div>`;
            }).join('');
    } else if (_tnAdminActiveTab === 'content') {
        const rows = [
            ...(data.buddy_trips || []).map(x => ({ ...x, type: 'buddy_trip', label: 'Trip' })),
            ...(data.photos || []).map(x => ({ ...x, type: 'photo', label: 'Moment' })),
            ...(data.gems || []).map(x => ({ ...x, type: 'gem', label: 'Place' })),
            ...(data.posts || []).map(x => ({ ...x, type: 'post', label: 'Post' }))
        ];
        tabContent = rows.length === 0
            ? `<div class="tn-admin-empty">No public content uploaded yet.</div>`
            : rows.map(x => `
                <div class="tn-admin-item">
                    <div class="tn-admin-item-meta">
                        <span class="tn-admin-type-pill">${escA(x.label)}</span>
                        <strong>${escA(x.title)}</strong>
                        <small>${escA(x.author_name)}${x.subtitle ? ' · ' + escA(x.subtitle) : ''}</small>
                    </div>
                    <button type="button" class="tn-admin-btn-del" onclick="adminDeleteTarget('${escA(x.type)}', '${escA(x.id)}', '')">Delete</button>
                </div>
            `).join('');
    } else if (_tnAdminActiveTab === 'users') {
        tabContent = (data.users || []).map(u => `
            <div class="tn-admin-item">
                <div class="tn-admin-item-meta">
                    <strong>${escA(u.name)} ${u.is_admin ? '<span class="tn-admin-badge">Admin</span>' : ''} ${u.is_suspended ? '<span class="tn-admin-sus-badge">Suspended</span>' : ''}</strong>
                    <small>${escA(u.masked_email)} · ${u.mfa_enabled ? '2FA On' : '2FA Off'}</small>
                </div>
                ${u.is_admin ? '' : `<button type="button" class="${u.is_suspended ? 'tn-admin-btn-muted' : 'tn-admin-btn-del'}" onclick="adminToggleSuspend('${escA(u.id)}', ${!u.is_suspended})">${u.is_suspended ? 'Restore' : 'Suspend'}</button>`}
            </div>
        `).join('');
    } else {
        const logs = data.audit_logs || [];
        tabContent = logs.length === 0
            ? `<div class="tn-admin-empty">No admin moderation actions recorded yet.</div>`
            : logs.map(l => `
                <div class="tn-admin-item">
                    <div class="tn-admin-item-meta">
                        <span class="tn-admin-type-pill">${escA(l.action)}</span>
                        <strong>${escA(l.summary)}</strong>
                        <small>${escA(l.admin_name)} · ${l.created_at ? escA(new Date(l.created_at).toLocaleString()) : ''}</small>
                    </div>
                </div>
            `).join('');
    }

    body.innerHTML = `
        ${mfaWarn}
        <div class="tn-admin-stats">
            <div><span>${st.users || 0}</span><small>Users</small></div>
            <div><span>${st.buddy_trips || 0}</span><small>Trips</small></div>
            <div><span>${st.photos || 0}</span><small>Moments</small></div>
            <div><span>${st.gems || 0}</span><small>Places</small></div>
            <div><span>${st.posts || 0}</span><small>Posts</small></div>
            <div><span>${st.open_reports || 0}</span><small>Reports</small></div>
        </div>
        <div class="tn-admin-tabs">
            <button type="button" class="${_tnAdminActiveTab === 'reports' ? 'active' : ''}" onclick="switchAdminTab('reports')">Reports (${st.open_reports || 0})</button>
            <button type="button" class="${_tnAdminActiveTab === 'content' ? 'active' : ''}" onclick="switchAdminTab('content')">Content</button>
            <button type="button" class="${_tnAdminActiveTab === 'users' ? 'active' : ''}" onclick="switchAdminTab('users')">Users</button>
            <button type="button" class="${_tnAdminActiveTab === 'audit' ? 'active' : ''}" onclick="switchAdminTab('audit')">Audit</button>
        </div>
        <div class="tn-admin-list">${tabContent}</div>
    `;
}

window.adminDeleteTarget = async function (targetType, targetId, reportId) {
    if (!confirm(`Permanently delete this ${targetType}? This will be logged in the Admin Audit Log.`)) return;
    const map = {
        buddy_trip: `/api/buddy-trips/${encodeURIComponent(targetId)}`,
        photo: `/api/photos/${encodeURIComponent(targetId)}`,
        gem: `/api/hidden-gems/${encodeURIComponent(targetId)}`,
        post: `/api/posts/${encodeURIComponent(targetId)}`
    };
    const url = map[targetType];
    if (!url) return;
    const token = localStorage.getItem('token');
    try {
        const res = await fetch(url, { method: 'DELETE', headers: token ? { 'Authorization': `Bearer ${token}` } : {} });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || 'Delete failed.');
        if (reportId) {
            await fetch(`/api/admin/reports/${encodeURIComponent(reportId)}/dismiss`, {
                method: 'POST',
                headers: token ? { 'Authorization': `Bearer ${token}` } : {}
            }).catch(() => { });
        }
        if (window.showAppToast) window.showAppToast('Item deleted & logged.', 'success');
        openAdminModerationModal(_tnAdminActiveTab);
    } catch (e) {
        alert(e.message || 'Delete failed.');
    }
};

window.adminDismissReport = async function (reportId) {
    const token = localStorage.getItem('token');
    try {
        const res = await fetch(`/api/admin/reports/${encodeURIComponent(reportId)}/dismiss`, {
            method: 'POST',
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        if (!res.ok) throw new Error('Dismiss failed.');
        openAdminModerationModal('reports');
    } catch (e) {
        alert(e.message || 'Failed to dismiss report.');
    }
};

window.adminToggleSuspend = async function (userId, suspended) {
    if (!confirm(suspended ? 'Suspend this user account from logging in and posting?' : 'Restore this user account?')) return;
    const token = localStorage.getItem('token');
    try {
        const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/suspend`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            },
            body: JSON.stringify({ suspended })
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || 'Update failed.');
        if (window.showAppToast) window.showAppToast(suspended ? 'User suspended.' : 'User restored.', 'success');
        openAdminModerationModal('users');
    } catch (e) {
        alert(e.message || 'Action failed.');
    }
};

// ========================================================
// v3.4.0 — BOOKING VOUCHER PDF EXPORT, BOOKING SHARE & SHARE TRIPONEXT
// ========================================================
window.exportBookingVoucherPDF = async function () {
    const voucherEl = document.getElementById('printable-e-ticket');
    const b = window._lastShownVoucher;
    if (!voucherEl || !b) {
        if (window.showAppToast) showAppToast('No booking voucher open to export.', 'error');
        return;
    }
    const cleanFilename = `TripoNext_${String(b.booking_ref || 'Booking').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

    async function ensurePdfLib() {
        if (typeof html2pdf !== 'undefined') return true;
        return new Promise((resolve) => {
            const sc = document.createElement('script');
            sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
            const timer = setTimeout(() => resolve(typeof html2pdf !== 'undefined'), 6000);
            sc.onload = () => { clearTimeout(timer); resolve(typeof html2pdf !== 'undefined'); };
            sc.onerror = () => { clearTimeout(timer); resolve(false); };
            document.head.appendChild(sc);
        });
    }

    try {
        const okLib = await ensurePdfLib();
        if (!okLib || typeof html2pdf === 'undefined') {
            window.print();
            return;
        }
        const cloneWrap = document.createElement('div');
        cloneWrap.style.cssText = 'position:fixed;top:0;left:-10000px;width:520px;padding:24px;background:#ffffff;color:#242346;z-index:999999;';
        cloneWrap.innerHTML = voucherEl.outerHTML;
        document.body.appendChild(cloneWrap);
        await new Promise(r => setTimeout(r, 80));

        const opt = {
            margin: [10, 10, 10, 10],
            filename: cleanFilename,
            image: { type: 'jpeg', quality: 0.96 },
            html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        };

        if (window.TripoNextNative && typeof window.TripoNextNative.savePdfBase64 === 'function') {
            const dataUri = await html2pdf().set(opt).from(cloneWrap).outputPdf('datauristring');
            const saved = window.TripoNextNative.savePdfBase64(dataUri, cleanFilename);
            cloneWrap.remove();
            if (!saved) throw new Error('Could not save PDF to Downloads.');
        } else {
            const blob = await html2pdf().set(opt).from(cloneWrap).outputPdf('blob');
            cloneWrap.remove();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = cleanFilename;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2500);
        }
        if (window.showAppToast) showAppToast(`Saved ${cleanFilename}`, 'success');
    } catch (e) {
        if (window.showAppToast) showAppToast('PDF export failed: ' + (e.message || e), 'error');
    }
};

window.shareBookingDetails = async function (b) {
    if (!b) return;
    const text = [
        `TripoNext ${String(b.type || 'Booking').toUpperCase()} Summary`,
        `Item: ${b.title || b.item_name || ''}`,
        b.subtitle ? `Details: ${b.subtitle}` : '',
        b.origin || b.destination ? `Route: ${b.origin || '-'} -> ${b.destination || '-'}` : '',
        `Date: ${b.travel_date || b.date || 'Upcoming'}${b.return_date ? ' to ' + b.return_date : ''}`,
        `Guest: ${b.guest_name || 'Traveler'}`,
        `Amount: ₹${Number(b.price || 0).toLocaleString('en-IN')}`,
        `Status: ${b.status || 'Pending'}`,
        `Ref: ${b.booking_ref || ''}`
    ].filter(Boolean).join('\n');

    if (navigator.share) {
        try {
            await navigator.share({ title: `TripoNext ${b.type || 'Booking'}`, text });
            return;
        } catch (e) {
            if (e && e.name === 'AbortError') return;
        }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
};

function getTripoNextSharePayload() {
    const apkUrl = 'https://github.com/kavichauhan2007-sketch/TripoNext/releases/latest/download/TripoNext-latest.apk';
    const webUrl = 'https://triponext-backend.onrender.com';
    const message = `Try TripoNext — plan trips with smart itineraries, connect with travel buddies, track shared expenses, and organize stays & transport in one place.\n\nAndroid App: ${apkUrl}\nWeb App: ${webUrl}`;
    return { apkUrl, webUrl, message };
}

window.copyShareTripoNextText = async function () {
    const { message } = getTripoNextSharePayload();
    try {
        await navigator.clipboard.writeText(message);
        if (window.showAppToast) showAppToast('Share message & link copied!', 'success');
    } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = message;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        if (window.showAppToast) showAppToast('Share message & link copied!', 'success');
    }
};

window.nativeShareTripoNext = async function () {
    const { message, webUrl } = getTripoNextSharePayload();
    if (navigator.share) {
        try {
            await navigator.share({ title: 'TripoNext — Plan Smarter, Travel Together', text: message, url: webUrl });
            return;
        } catch (e) {
            if (e && e.name === 'AbortError') return;
        }
    }
    window.copyShareTripoNextText();
};

window.shareTripoNextApp = function () {
    if (window.hideDestinationAutocomplete) window.hideDestinationAutocomplete();
    const { message } = getTripoNextSharePayload();
    const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    let modal = document.getElementById('tn-share-app-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'tn-share-app-modal';
        modal.className = 'modal-overlay';
        modal.style.zIndex = '10095';
        modal.onclick = (ev) => { if (ev.target === modal) modal.style.display = 'none'; };
        document.body.appendChild(modal);
    }
    modal.innerHTML = `
        <div class="tn-share-app-dialog">
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <h3 style="margin:0; font-size:1.15rem; display:flex; align-items:center; gap:8px;">
                    <i class="fa-solid fa-share-nodes" style="color:#16a34a;"></i> Share TripoNext
                </h3>
                <button type="button" onclick="document.getElementById('tn-share-app-modal').style.display='none'" style="background:none; border:none; color:var(--text-muted); font-size:1.25rem; cursor:pointer;">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
            <p style="margin:0.45rem 0 0; font-size:0.84rem; color:var(--text-muted);">
                Invite friends to plan trips, split expenses, and travel together on TripoNext.
            </p>
            <div class="tn-share-preview-card">
                <div style="font-weight:700; margin-bottom:4px;">TripoNext — Plan Smarter, Travel Together</div>
                <div>Smart itineraries, live travel buddies, shared expenses &amp; booking organizer in one clean app.</div>
                <div style="margin-top:6px; font-size:0.76rem; opacity:0.8;">Includes Android APK download &amp; Web App links.</div>
            </div>
            <div class="tn-share-actions">
                <a class="tn-share-btn whatsapp" href="${waUrl}" target="_blank" rel="noopener">
                    <i class="fa-brands fa-whatsapp" style="font-size:1.05rem;"></i> Share on WhatsApp
                </a>
                <button type="button" class="tn-share-btn native" onclick="nativeShareTripoNext()">
                    <i class="fa-solid fa-arrow-up-from-bracket"></i> More Apps
                </button>
                <button type="button" class="tn-share-btn copy" onclick="copyShareTripoNextText()">
                    <i class="fa-regular fa-copy"></i> Copy Link
                </button>
            </div>
        </div>
    `;
    modal.style.display = 'flex';
};

// ========================================================
// v3.6.0 — ZEPTO/BLINKIT-STYLE LOCATION PROMPT RIGHT AFTER LOGIN
// ========================================================
window.saveLoginLocationCity = function (city) {
    const clean = String(city || '').trim();
    if (!clean) return;
    if (window.tnSetUserStorage) window.tnSetUserStorage('triponext_user_origin', clean);
    const oEl = document.getElementById('origin-input');
    if (oEl) oEl.value = clean;
    const cEl = document.getElementById('calc-origin');
    if (cEl) cEl.value = clean;
    sessionStorage.setItem('tn_login_loc_prompted', '1');
    const modal = document.getElementById('tn-login-loc-modal');
    if (modal) modal.style.display = 'none';
    if (window.showAppToast) showAppToast(`Location set to ${clean}`, 'success');
    if (typeof window.openNotificationPromptModal === 'function' && !isTripoNextNotifEnabled() && localStorage.getItem('tn_notif_prompt_done') !== '1') {
        setTimeout(() => window.openNotificationPromptModal(), 350);
    }
};

window.skipLoginLocationPrompt = function () {
    sessionStorage.setItem('tn_login_loc_prompted', '1');
    const modal = document.getElementById('tn-login-loc-modal');
    if (modal) modal.style.display = 'none';
    if (typeof window.openNotificationPromptModal === 'function' && !isTripoNextNotifEnabled() && localStorage.getItem('tn_notif_prompt_done') !== '1') {
        setTimeout(() => window.openNotificationPromptModal(), 350);
    }
};

window.detectLoginLocationGps = function () {
    const btn = document.getElementById('tn-loc-detect-btn');
    const orig = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Detecting location...';
    }
    if (!navigator.geolocation) {
        if (btn) { btn.disabled = false; btn.innerHTML = orig; }
        if (window.showAppToast) showAppToast('Location unavailable — search your city below.', 'error');
        return;
    }
    navigator.geolocation.getCurrentPosition(async (pos) => {
        try {
            const r = await fetch(`https://photon.komoot.io/reverse?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`);
            const d = await r.json();
            const p = d && d.features && d.features[0] && d.features[0].properties;
            const city = (p && (p.city || p.town || p.county || p.state || p.name)) || 'My Location';
            window.saveLoginLocationCity(city);
        } catch (e) {
            if (window.showAppToast) showAppToast('Could not identify city — type it below.', 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = orig; }
        }
    }, () => {
        if (btn) { btn.disabled = false; btn.innerHTML = orig; }
        if (window.showAppToast) showAppToast('Location permission denied. Type your city manually.', 'error');
    }, { enableHighAccuracy: true, timeout: 10000 });
};

window.openLoginLocationPrompt = function () {
    let modal = document.getElementById('tn-login-loc-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'tn-login-loc-modal';
        modal.className = 'modal-overlay';
        modal.style.zIndex = '10092';
        document.body.appendChild(modal);
    }
    modal.innerHTML = `
        <div class="tn-loc-sheet-dialog" role="dialog" aria-label="Set your location">
            <div class="tn-loc-sheet-icon"><i class="fa-solid fa-location-dot"></i></div>
            <h3 style="margin:0 0 4px; font-size:1.22rem;">Set Your Starting Location</h3>
            <p style="margin:0 0 1rem; font-size:0.84rem; color:var(--text-muted); line-height:1.45;">
                Get accurate distances, real trip budgets, and nearby suggestions from your city.
            </p>
            <button type="button" id="tn-loc-detect-btn" class="tn-loc-primary-btn" onclick="detectLoginLocationGps()">
                <i class="fa-solid fa-location-crosshairs"></i> Use Current Location
            </button>
            <div class="tn-loc-divider"><span>or enter manually</span></div>
            <div style="display:flex; gap:6px;">
                <input type="text" id="tn-loc-manual-input" placeholder="e.g. Delhi, Mumbai, Jaipur..." class="tn-prof-input" style="flex:1;" onkeypress="if(event.key==='Enter') saveLoginLocationCity(this.value)">
                <button type="button" class="tn-prof-pill-btn tn-prof-pill-primary" onclick="saveLoginLocationCity(document.getElementById('tn-loc-manual-input').value)">Set</button>
            </div>
            <div class="tn-loc-privacy-note">
                <i class="fa-solid fa-shield-halved"></i> Only your city name is saved privately to your account. Exact GPS is never shared.
            </div>
            <button type="button" class="tn-loc-skip-btn" onclick="skipLoginLocationPrompt()">Skip for now</button>
        </div>
    `;
    modal.style.display = 'flex';
};

document.addEventListener('DOMContentLoaded', () => {
    const isHome = /\/(index\.html)?$/i.test(window.location.pathname || '/');
    if (!isHome) return;
    const token = localStorage.getItem('token');
    if (!token) return;
    const savedOrigin = window.tnGetUserStorage ? window.tnGetUserStorage('triponext_user_origin', '') : '';
    const prompted = sessionStorage.getItem('tn_login_loc_prompted');
    if (!savedOrigin && !prompted) {
        setTimeout(() => {
            if (!document.querySelector('.modal-overlay[style*="display: flex"], #settings-hub-modal[style*="display: flex"]')) {
                window.openLoginLocationPrompt();
            }
        }, 550);
    }
});

// ========================================================
// v3.7.0 — REAL ANDROID & WEB NOTIFICATION PERMISSION + LIVE ALERTS
// ========================================================
function isTripoNextNotifEnabled() {
    try {
        if (window.TripoNextNative && typeof window.TripoNextNative.areNotificationsEnabled === 'function') {
            return Boolean(window.TripoNextNative.areNotificationsEnabled());
        }
        if (typeof Notification !== 'undefined') {
            return Notification.permission === 'granted';
        }
    } catch (e) {}
    return false;
}

function updateProfileNotifStatusUi() {
    const el = document.getElementById('tn-prof-notif-status');
    if (!el) return;
    const on = isTripoNextNotifEnabled();
    el.textContent = on ? 'On' : 'Off';
    el.classList.toggle('notif-on', on);
    el.classList.toggle('notif-off', !on);
}

window.triggerSystemNotification = function (title, body, uniqueKey) {
    try {
        const nid = Math.abs(String(uniqueKey || Date.now()).split('').reduce((h, c) => ((h << 5) - h + c.charCodeAt(0)) | 0, 0)) % 999999;
        if (window.TripoNextNative && typeof window.TripoNextNative.showLocalNotification === 'function') {
            return Boolean(window.TripoNextNative.showLocalNotification(String(title || 'TripoNext'), String(body || ''), nid));
        }
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(String(title || 'TripoNext'), { body: String(body || ''), icon: '/icons/icon-192.png' });
            return true;
        }
    } catch (e) {}
    return false;
};

window.__onTripoNextNotifPermission = function (granted) {
    localStorage.setItem('tn_notif_prompt_done', '1');
    const modal = document.getElementById('tn-notif-prompt-modal');
    if (modal) modal.style.display = 'none';
    updateProfileNotifStatusUi();
    if (granted) {
        if (window.showAppToast) showAppToast('Notifications turned on!', 'success');
        window.triggerSystemNotification('TripoNext Notifications On', 'You will now receive buddy messages, trip requests & booking alerts here.', 'welcome-notif-on');
    } else {
        if (window.showAppToast) showAppToast('Notifications disabled. Turn them on anytime in Profile or App Settings.', 'info');
    }
};

window.enableTripoNextNotifications = async function (fromSettings) {
    if (window.TripoNextNative && typeof window.TripoNextNative.requestNotificationPermission === 'function') {
        if (fromSettings && isTripoNextNotifEnabled()) {
            window.triggerSystemNotification('TripoNext Alerts Active', 'Your notifications are already turned on!', 'test-' + Date.now());
            if (window.showAppToast) showAppToast('Notifications are already On! Sent a test alert.', 'success');
            return;
        }
        window.TripoNextNative.requestNotificationPermission();
        return;
    }
    if (typeof Notification !== 'undefined') {
        if (Notification.permission === 'granted') {
            localStorage.setItem('tn_notif_prompt_done', '1');
            updateProfileNotifStatusUi();
            if (fromSettings) {
                window.triggerSystemNotification('TripoNext Alerts Active', 'Your notifications are already turned on!', 'test-' + Date.now());
                if (window.showAppToast) showAppToast('Notifications are already On! Sent a test alert.', 'success');
            }
            return;
        }
        try {
            const res = await Notification.requestPermission();
            window.__onTripoNextNotifPermission(res === 'granted');
        } catch (e) {
            window.__onTripoNextNotifPermission(false);
        }
    } else if (window.showAppToast) {
        showAppToast('Notifications are not supported in this browser.', 'info');
    }
};

window.dismissNotificationPrompt = function () {
    localStorage.setItem('tn_notif_prompt_done', '1');
    const modal = document.getElementById('tn-notif-prompt-modal');
    if (modal) modal.style.display = 'none';
};

window.openNotificationPromptModal = function () {
    if (isTripoNextNotifEnabled()) return;
    let modal = document.getElementById('tn-notif-prompt-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'tn-notif-prompt-modal';
        modal.className = 'modal-overlay';
        modal.style.zIndex = '10093';
        document.body.appendChild(modal);
    }
    modal.innerHTML = `
        <div class="tn-loc-sheet-dialog" role="dialog" aria-label="Turn on notifications">
            <div class="tn-loc-sheet-icon notif"><i class="fa-solid fa-bell"></i></div>
            <h3 style="margin:0 0 6px; font-size:1.22rem;">Turn On Notifications</h3>
            <p style="margin:0 0 1.15rem; font-size:0.84rem; color:var(--text-muted); line-height:1.48;">
                Stay updated on new buddy messages, trip join requests, booking updates, and important alerts — never miss anything.
            </p>
            <button type="button" class="tn-loc-primary-btn" onclick="enableTripoNextNotifications(false)">
                <i class="fa-solid fa-bell"></i> Turn On Notifications
            </button>
            <button type="button" class="tn-loc-skip-btn" onclick="dismissNotificationPrompt()" style="margin-top:0.75rem;">Not Now</button>
        </div>
    `;
    modal.style.display = 'flex';
};

// Live background poller for new server notifications while app is open
let _tnNotifPollerStarted = false;
async function pollNewServerNotifications() {
    const token = localStorage.getItem('token');
    if (!token || !navigator.onLine) return;
    try {
        const res = await fetch('/api/notifications', { headers: { 'Authorization': `Bearer ${token}` } });
        if (!res.ok) return;
        const list = await res.json();
        if (!Array.isArray(list)) return;
        const seen = window.tnGetUserStorage ? window.tnGetUserStorage('tn_seen_srv_notifs', null) : null;
        const unread = list.filter(n => !n.is_read);
        if (!Array.isArray(seen)) {
            // Seed existing notifications silently on first run (no spam!)
            if (window.tnSetUserStorage) window.tnSetUserStorage('tn_seen_srv_notifs', list.map(n => String(n.id)));
            return;
        }
        const seenSet = new Set(seen.map(String));
        let added = false;
        for (const n of unread) {
            const sid = String(n.id);
            if (!seenSet.has(sid)) {
                seenSet.add(sid);
                added = true;
                if (isTripoNextNotifEnabled()) {
                    window.triggerSystemNotification(n.title || 'TripoNext Alert', n.message || '', sid);
                }
            }
        }
        if (added) {
            if (window.tnSetUserStorage) window.tnSetUserStorage('tn_seen_srv_notifs', Array.from(seenSet).slice(-100));
            if (typeof loadNotifications === 'function') loadNotifications();
        }
    } catch (e) {}
}

document.addEventListener('DOMContentLoaded', () => {
    const token = localStorage.getItem('token');
    if (!token) return;
    if (!_tnNotifPollerStarted) {
        _tnNotifPollerStarted = true;
        setTimeout(pollNewServerNotifications, 3500);
        setInterval(pollNewServerNotifications, 25000);
    }

    const isHome = /\/(index\.html)?$/i.test(window.location.pathname || '/');
    if (!isHome) return;
    if (isTripoNextNotifEnabled() || localStorage.getItem('tn_notif_prompt_done') === '1') return;

    // Show notification prompt cleanly after location prompt is not blocking (or 2.4s later)
    setTimeout(() => {
        const anyModal = document.querySelector('#tn-login-loc-modal[style*="display: flex"], #settings-hub-modal[style*="display: flex"], .modal-overlay[style*="display: flex"]');
        if (!anyModal && !isTripoNextNotifEnabled() && localStorage.getItem('tn_notif_prompt_done') !== '1') {
            window.openNotificationPromptModal();
        }
    }, 2400);
});
