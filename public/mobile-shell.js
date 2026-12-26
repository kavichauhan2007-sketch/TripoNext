// TripoNext Mobile Shell Enhancer (strictly active <= 868px)
// Injects clean UNCROPPED showcase frames on Home & Login and applies crisp
// mobile labels without touching Desktop (>= 869px) markup or behavior.
(function () {
    const MQ = window.matchMedia('(max-width: 868px)');

    const HOME_MODE_LABELS = {
        'tab-mode-planner': ['Smart Planner', 'Plan'],
        'tab-mode-hotels': ['Stays', 'Stays'],
        'tab-mode-flights': ['Flights', 'Flights'],
        'tab-mode-cabs': ['Cabs & Buses', 'Cabs'],
        'tab-mode-buddies': ['Travel Buddies', 'Buddies']
    };

    const SMART_CHIP_LABELS = {
        'openMagicPlanner()': ['Day-by-Day Plan', 'AI Plan'],
        'triggerSurpriseTrip()': ['Surprise Me', 'Surprise'],
        "openToolboxWithTab('ai')": ['Concierge AI', 'Concierge'],
        'openOffersModal()': ['Curated Offers', 'Offers']
    };

    function setLabelText(el, nextText) {
        if (!el) return;
        const nodes = Array.from(el.childNodes);
        const textNode = nodes.find(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0);
        if (textNode) {
            textNode.textContent = ' ' + nextText;
        }
    }

    function applyMobileShell() {
        const isMob = MQ.matches;

        // 1. Shorten Home 5-tile mode labels on phones
        Object.entries(HOME_MODE_LABELS).forEach(([id, [desk, mob]]) => {
            const el = document.getElementById(id);
            if (!el) return;
            const span = el.querySelector('span');
            if (span) span.textContent = isMob ? mob : desk;
        });

        // 2. Shorten Home 4-tile quick action labels on phones
        document.querySelectorAll('.hero-smart-chips button').forEach(btn => {
            const oc = btn.getAttribute('onclick') || '';
            const pair = SMART_CHIP_LABELS[oc];
            if (pair) setLabelText(btn, isMob ? pair[1] : pair[0]);
        });

        // 3. Inject UNCROPPED 16:9 twilight pavilion showcase frame inside Home hero
        if (document.body && document.body.classList.contains('home-page')) {
            const heroContent = document.querySelector('.hero-content');
            if (heroContent && !heroContent.querySelector('.tn-hero-showcase-frame')) {
                const frame = document.createElement('div');
                frame.className = 'tn-hero-showcase-frame';
                frame.innerHTML = '<img src="assets/hero-twilight-pavilion.jpg" alt="TripoNext twilight glass pavilion sanctuary">';
                heroContent.appendChild(frame);
            }
        }

        // 4. Shorten MyTrips labels on phones
        const bookBtn = document.querySelector('body.mytrips-bg button[onclick*="openBookingsHub"]');
        if (bookBtn) setLabelText(bookBtn, isMob ? 'Book' : 'Book Hotel / Flight');
        const newTripBtn = document.querySelector('body.mytrips-bg .mytrips-header-bar button[onclick*="index.html"]');
        if (newTripBtn) setLabelText(newTripBtn, isMob ? 'New' : 'Plan New Trip');
        const tripsTab = document.getElementById('tab-btn-trips');
        if (tripsTab) setLabelText(tripsTab, isMob ? 'Trips' : 'Planned Itineraries');
        const bookingsTab = document.getElementById('tab-btn-bookings');
        if (bookingsTab) setLabelText(bookingsTab, isMob ? 'Bookings' : 'Confirmed Bookings');

        // 5. Shorten Buddies header & CTA on phones
        const buddiesH1 = document.querySelector('body.buddies-bg .explore-hero-card h1');
        if (buddiesH1) buddiesH1.textContent = isMob ? 'Travel Buddies' : 'Find Travel Buddies';
        const buddiesBtn = document.querySelector('body.buddies-bg .explore-hero-card .create-trip-btn');
        if (buddiesBtn) setLabelText(buddiesBtn, isMob ? 'Post Trip' : 'Post a Trip');

        // 6. Shorten Moments header & Share CTA on phones
        const momentsH2 = document.querySelector('body.community-bg .photo-album-header h2');
        if (momentsH2) setLabelText(momentsH2, isMob ? 'Moments' : 'Shared Trip Moments & Photo Wall');
        const shareBtn = document.querySelector('body.community-bg .photo-album-header button');
        if (shareBtn) setLabelText(shareBtn, isMob ? 'Share' : 'Share Trip Moment');

        // 7. Shorten Explore "+ Add Secret Spot" on phones
        const addGemBtn = document.querySelector('body.explore-bg .sidebar-add-gem-btn');
        if (addGemBtn) setLabelText(addGemBtn, isMob ? 'Spot' : 'Add Secret Spot');

        // 8. Inject UNCROPPED scenic frame above Login card
        if (document.body && document.body.classList.contains('login-bg')) {
            const container = document.querySelector('.auth-container');
            const wrapper = document.querySelector('.auth-wrapper');
            if (container && !container.querySelector('.tn-login-scenic-frame')) {
                const frame = document.createElement('div');
                frame.className = 'tn-login-scenic-frame';
                frame.innerHTML = '<img src="assets/hero-twilight-pavilion.jpg" alt="TripoNext scenic sanctuary"><div class="tn-login-scenic-caption"><i class="fa-solid fa-plane-departure" style="color:#E29474;"></i> TripoNext · Private Concierge</div>';
                container.insertBefore(frame, wrapper || container.firstChild);
            }
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyMobileShell);
    } else {
        applyMobileShell();
    }
    MQ.addEventListener ? MQ.addEventListener('change', applyMobileShell) : MQ.addListener(applyMobileShell);
})();
