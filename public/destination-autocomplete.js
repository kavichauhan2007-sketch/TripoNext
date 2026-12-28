// TripoNext Smart Destination Autocomplete Dropdown
// - Instant curated suggestions from 1+ letter typed (India + Global)
// - Live OpenStreetMap Photon global city lookup on 2+ letters (debounced + offline-safe)
// - Portal-mounted with fixed positioning so overflow:hidden cards never clip it
(function () {
    const CURATED_DESTINATIONS = [
        // India — Mountains & Adventure
        { name: 'Manali', sub: 'Himachal Pradesh, India', tag: 'Hills', icon: '🏔️' },
        { name: 'Shimla', sub: 'Himachal Pradesh, India', tag: 'Hills', icon: '🌲' },
        { name: 'Spiti Valley', sub: 'Himachal Pradesh, India', tag: 'Adventure', icon: '⛰️' },
        { name: 'Kasol', sub: 'Parvati Valley, Himachal', tag: 'Backpacking', icon: '🏕️' },
        { name: 'Dharamshala', sub: 'Himachal Pradesh, India', tag: 'Mountains', icon: '🏔️' },
        { name: 'McLeod Ganj', sub: 'Himachal Pradesh, India', tag: 'Culture', icon: '🛕' },
        { name: 'Dalhousie', sub: 'Himachal Pradesh, India', tag: 'Quiet Hills', icon: '🌲' },
        { name: 'Bir Billing', sub: 'Himachal Pradesh, India', tag: 'Paragliding', icon: '🪂' },
        { name: 'Leh Ladakh', sub: 'Ladakh, India', tag: 'Roadtrip', icon: '🏍️' },
        { name: 'Srinagar', sub: 'Jammu & Kashmir, India', tag: 'Lakes', icon: '🛶' },
        { name: 'Gulmarg', sub: 'Jammu & Kashmir, India', tag: 'Snow', icon: '⛷️' },
        { name: 'Pahalgam', sub: 'Jammu & Kashmir, India', tag: 'Valley', icon: '🌲' },
        { name: 'Sonamarg', sub: 'Jammu & Kashmir, India', tag: 'Glacier', icon: '❄️' },
        { name: 'Mussoorie', sub: 'Uttarakhand, India', tag: 'Weekend', icon: '🌫️' },
        { name: 'Nainital', sub: 'Uttarakhand, India', tag: 'Lake Town', icon: '⛵' },
        { name: 'Rishikesh', sub: 'Uttarakhand, India', tag: 'Adventure', icon: '🚣' },
        { name: 'Haridwar', sub: 'Uttarakhand, India', tag: 'Spiritual', icon: '🪔' },
        { name: 'Auli', sub: 'Uttarakhand, India', tag: 'Skiing', icon: '⛷️' },
        { name: 'Jim Corbett', sub: 'Uttarakhand, India', tag: 'Safari', icon: '🐅' },
        { name: 'Chopta', sub: 'Uttarakhand, India', tag: 'Trek', icon: '🥾' },
        { name: 'Kedarnath', sub: 'Uttarakhand, India', tag: 'Pilgrimage', icon: '🕉️' },
        { name: 'Badrinath', sub: 'Uttarakhand, India', tag: 'Pilgrimage', icon: '🕉️' },
        { name: 'Darjeeling', sub: 'West Bengal, India', tag: 'Tea Hills', icon: '🍵' },
        { name: 'Gangtok', sub: 'Sikkim, India', tag: 'Himalayas', icon: '🏔️' },
        { name: 'Shillong', sub: 'Meghalaya, India', tag: 'Waterfalls', icon: '🌧️' },
        { name: 'Cherrapunji', sub: 'Meghalaya, India', tag: 'Nature', icon: '🌿' },
        { name: 'Tawang', sub: 'Arunachal Pradesh, India', tag: 'Monastery', icon: '🛕' },
        { name: 'Kaziranga', sub: 'Assam, India', tag: 'Wildlife', icon: '🦏' },
        // India — Beaches & South
        { name: 'Goa', sub: 'India · North & South', tag: 'Beaches', icon: '🏖️' },
        { name: 'Gokarna', sub: 'Karnataka, India', tag: 'Beach Trek', icon: '🌊' },
        { name: 'Andaman Islands', sub: 'Port Blair & Havelock', tag: 'Islands', icon: '🏝️' },
        { name: 'Lakshadweep', sub: 'Arabian Sea, India', tag: 'Lagoon', icon: '🐠' },
        { name: 'Kochi', sub: 'Kerala, India', tag: 'Heritage', icon: '⛵' },
        { name: 'Munnar', sub: 'Kerala, India', tag: 'Tea Estates', icon: '🍃' },
        { name: 'Alleppey', sub: 'Kerala, India', tag: 'Backwaters', icon: '🛶' },
        { name: 'Wayanad', sub: 'Kerala, India', tag: 'Forests', icon: '🌿' },
        { name: 'Varkala', sub: 'Kerala, India', tag: 'Cliff Beach', icon: '🌅' },
        { name: 'Kovalam', sub: 'Kerala, India', tag: 'Beach', icon: '🏖️' },
        { name: 'Ooty', sub: 'Tamil Nadu, India', tag: 'Nilgiris', icon: '🚂' },
        { name: 'Kodaikanal', sub: 'Tamil Nadu, India', tag: 'Mist Hills', icon: '🌫️' },
        { name: 'Coorg', sub: 'Karnataka, India', tag: 'Coffee Hills', icon: '☕' },
        { name: 'Chikmagalur', sub: 'Karnataka, India', tag: 'Nature', icon: '🌄' },
        { name: 'Mysore', sub: 'Karnataka, India', tag: 'Royal', icon: '🏰' },
        { name: 'Hampi', sub: 'Karnataka, India', tag: 'Ruins', icon: '🏛️' },
        { name: 'Pondicherry', sub: 'Puducherry, India', tag: 'French Town', icon: '🥐' },
        { name: 'Madurai', sub: 'Tamil Nadu, India', tag: 'Temples', icon: '🛕' },
        { name: 'Rameswaram', sub: 'Tamil Nadu, India', tag: 'Coastal', icon: '🌉' },
        { name: 'Kanyakumari', sub: 'Tamil Nadu, India', tag: 'Sunset', icon: '🌅' },
        { name: 'Tirupati', sub: 'Andhra Pradesh, India', tag: 'Pilgrimage', icon: '🙏' },
        // India — Royal, Heritage & West/North
        { name: 'Jaipur', sub: 'Rajasthan, India', tag: 'Pink City', icon: '🏰' },
        { name: 'Udaipur', sub: 'Rajasthan, India', tag: 'Lakes', icon: '👑' },
        { name: 'Jaisalmer', sub: 'Rajasthan, India', tag: 'Desert', icon: '🐪' },
        { name: 'Jodhpur', sub: 'Rajasthan, India', tag: 'Blue City', icon: '🏯' },
        { name: 'Pushkar', sub: 'Rajasthan, India', tag: 'Culture', icon: '🪔' },
        { name: 'Mount Abu', sub: 'Rajasthan, India', tag: 'Hill Station', icon: '⛰️' },
        { name: 'Ranthambore', sub: 'Rajasthan, India', tag: 'Safari', icon: '🐅' },
        { name: 'Agra', sub: 'Uttar Pradesh, India', tag: 'Taj Mahal', icon: '🕌' },
        { name: 'Mathura', sub: 'Uttar Pradesh, India', tag: 'Spiritual', icon: '🪔' },
        { name: 'Vrindavan', sub: 'Uttar Pradesh, India', tag: 'Spiritual', icon: '🌸' },
        { name: 'Varanasi', sub: 'Uttar Pradesh, India', tag: 'Ghats', icon: '🪔' },
        { name: 'Ayodhya', sub: 'Uttar Pradesh, India', tag: 'Pilgrimage', icon: '🛕' },
        { name: 'Amritsar', sub: 'Punjab, India', tag: 'Golden Temple', icon: '✨' },
        { name: 'Khajuraho', sub: 'Madhya Pradesh, India', tag: 'Heritage', icon: '🏛️' },
        { name: 'Pachmarhi', sub: 'Madhya Pradesh, India', tag: 'Hills', icon: '🌳' },
        { name: 'Lonavala', sub: 'Maharashtra, India', tag: 'Monsoon', icon: '🌧️' },
        { name: 'Mahabaleshwar', sub: 'Maharashtra, India', tag: 'Hills', icon: '🍓' },
        { name: 'Alibaug', sub: 'Maharashtra, India', tag: 'Beach', icon: '⛴️' },
        { name: 'Shirdi', sub: 'Maharashtra, India', tag: 'Pilgrimage', icon: '🙏' },
        { name: 'Puri', sub: 'Odisha, India', tag: 'Beach & Temple', icon: '🛕' },
        { name: 'Konark', sub: 'Odisha, India', tag: 'Sun Temple', icon: '☀️' },
        { name: 'Rann of Kutch', sub: 'Gujarat, India', tag: 'White Desert', icon: '🌕' },
        // India — Major Cities / Origins
        { name: 'New Delhi', sub: 'Delhi NCR, India', tag: 'Capital', icon: '🏛️' },
        { name: 'Mumbai', sub: 'Maharashtra, India', tag: 'Metro', icon: '🌆' },
        { name: 'Bengaluru', sub: 'Karnataka, India', tag: 'Tech City', icon: '🌳' },
        { name: 'Hyderabad', sub: 'Telangana, India', tag: 'Pearls', icon: '🕌' },
        { name: 'Chennai', sub: 'Tamil Nadu, India', tag: 'Coastal', icon: '🌴' },
        { name: 'Kolkata', sub: 'West Bengal, India', tag: 'Culture', icon: '🌉' },
        { name: 'Pune', sub: 'Maharashtra, India', tag: 'City', icon: '🏙️' },
        { name: 'Ahmedabad', sub: 'Gujarat, India', tag: 'Heritage', icon: '🏛️' },
        { name: 'Chandigarh', sub: 'Punjab / Haryana, India', tag: 'Planned City', icon: '🌿' },
        { name: 'Lucknow', sub: 'Uttar Pradesh, India', tag: 'Nawabi', icon: '🍲' },
        { name: 'Dehradun', sub: 'Uttarakhand, India', tag: 'Valley', icon: '🌲' },
        { name: 'Indore', sub: 'Madhya Pradesh, India', tag: 'Food', icon: '🍽️' },
        { name: 'Bhopal', sub: 'Madhya Pradesh, India', tag: 'Lakes', icon: '🌊' },
        { name: 'Surat', sub: 'Gujarat, India', tag: 'City', icon: '💎' },
        { name: 'Guwahati', sub: 'Assam, India', tag: 'Gateway', icon: '🌄' },
        // International
        { name: 'Paris', sub: 'France', tag: 'Romance', icon: '🗼' },
        { name: 'London', sub: 'United Kingdom', tag: 'Iconic', icon: '🎡' },
        { name: 'Dubai', sub: 'United Arab Emirates', tag: 'Luxury', icon: '🏙️' },
        { name: 'Abu Dhabi', sub: 'United Arab Emirates', tag: 'Culture', icon: '🕌' },
        { name: 'Maldives', sub: 'Indian Ocean', tag: 'Overwater', icon: '🏝️' },
        { name: 'Bali', sub: 'Indonesia', tag: 'Tropical', icon: '🌺' },
        { name: 'Bangkok', sub: 'Thailand', tag: 'Vibrant', icon: '🛕' },
        { name: 'Phuket', sub: 'Thailand', tag: 'Islands', icon: '🏖️' },
        { name: 'Krabi', sub: 'Thailand', tag: 'Limestone', icon: '🚤' },
        { name: 'Singapore', sub: 'Southeast Asia', tag: 'Skyline', icon: '🌃' },
        { name: 'Kuala Lumpur', sub: 'Malaysia', tag: 'Modern', icon: '🏙️' },
        { name: 'Langkawi', sub: 'Malaysia', tag: 'Beach', icon: '🏝️' },
        { name: 'Tokyo', sub: 'Japan', tag: 'Neon & Zen', icon: '🗼' },
        { name: 'Kyoto', sub: 'Japan', tag: 'Temples', icon: '⛩️' },
        { name: 'Osaka', sub: 'Japan', tag: 'Street Food', icon: '🍜' },
        { name: 'Seoul', sub: 'South Korea', tag: 'Culture', icon: '🌸' },
        { name: 'Hanoi', sub: 'Vietnam', tag: 'Old Quarter', icon: '🏮' },
        { name: 'Da Nang', sub: 'Vietnam', tag: 'Coast', icon: '🌉' },
        { name: 'Colombo', sub: 'Sri Lanka', tag: 'Ocean', icon: '🌴' },
        { name: 'Kathmandu', sub: 'Nepal', tag: 'Himalayas', icon: '🏔️' },
        { name: 'Pokhara', sub: 'Nepal', tag: 'Lakeside', icon: '⛰️' },
        { name: 'Paro', sub: 'Bhutan', tag: 'Monastery', icon: '🛕' },
        { name: 'Rome', sub: 'Italy', tag: 'History', icon: '🏛️' },
        { name: 'Venice', sub: 'Italy', tag: 'Canals', icon: '🛶' },
        { name: 'Milan', sub: 'Italy', tag: 'Fashion', icon: '🛍️' },
        { name: 'Zurich', sub: 'Switzerland', tag: 'Alpine', icon: '🏔️' },
        { name: 'Interlaken', sub: 'Switzerland', tag: 'Alps', icon: '🚡' },
        { name: 'Amsterdam', sub: 'Netherlands', tag: 'Canals', icon: '🚲' },
        { name: 'Barcelona', sub: 'Spain', tag: 'Coastal', icon: '🏖️' },
        { name: 'Madrid', sub: 'Spain', tag: 'Art', icon: '🎨' },
        { name: 'Lisbon', sub: 'Portugal', tag: 'Trams', icon: '🚋' },
        { name: 'Prague', sub: 'Czechia', tag: 'Fairytale', icon: '🏰' },
        { name: 'Vienna', sub: 'Austria', tag: 'Classic', icon: '🎻' },
        { name: 'Santorini', sub: 'Greece', tag: 'Sunsets', icon: '🌅' },
        { name: 'Athens', sub: 'Greece', tag: 'Ancient', icon: '🏛️' },
        { name: 'Istanbul', sub: 'Turkey', tag: 'Bosphorus', icon: '🕌' },
        { name: 'Cappadocia', sub: 'Turkey', tag: 'Balloons', icon: '🎈' },
        { name: 'Doha', sub: 'Qatar', tag: 'Modern', icon: '🌆' },
        { name: 'Mauritius', sub: 'Indian Ocean', tag: 'Paradise', icon: '🏝️' },
        { name: 'Seychelles', sub: 'Indian Ocean', tag: 'Luxury', icon: '🐚' },
        { name: 'New York', sub: 'United States', tag: 'Skyline', icon: '🗽' },
        { name: 'Los Angeles', sub: 'United States', tag: 'Coast', icon: '🌴' },
        { name: 'Las Vegas', sub: 'United States', tag: 'Nightlife', icon: '🎰' },
        { name: 'San Francisco', sub: 'United States', tag: 'Bay', icon: '🌉' },
        { name: 'Miami', sub: 'United States', tag: 'Beaches', icon: '🌊' },
        { name: 'Toronto', sub: 'Canada', tag: 'City', icon: '🍁' },
        { name: 'Sydney', sub: 'Australia', tag: 'Harbour', icon: '⛵' },
        { name: 'Melbourne', sub: 'Australia', tag: 'Cafés', icon: '☕' },
        { name: 'Queenstown', sub: 'New Zealand', tag: 'Adventure', icon: '🏔️' },
        { name: 'Cairo', sub: 'Egypt', tag: 'Pyramids', icon: '🏜️' },
        { name: 'Cape Town', sub: 'South Africa', tag: 'Coastal', icon: '⛰️' },
        { name: 'Marrakech', sub: 'Morocco', tag: 'Souks', icon: '🕌' }
    ];

    const TARGET_IDS = [
        'origin-input',
        'destination-input',
        'plan-modal-dest',
        'plan-modal-origin',
        'post-origin',
        'post-dest',
        'qb-origin',
        'qb-dest',
        'buddy-search-input',
        'edit-dest'
    ];

    let dropdownEl = null;
    let activeInput = null;
    let activeItems = [];
    let activeIndex = -1;
    let debounceTimer = null;
    let liveAbort = null;
    let querySeq = 0;
    let suppressInputEl = null;
    let suppressFocusEl = null;
    let lastSelectedMap = new WeakMap();
    const liveCache = new Map();

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function ensureDropdown() {
        if (!dropdownEl) {
            dropdownEl = document.createElement('div');
            dropdownEl.id = 'tn-dest-autocomplete';
            dropdownEl.className = 'tn-ac-dropdown';
            dropdownEl.setAttribute('role', 'listbox');
            dropdownEl.style.display = 'none';
            document.body.appendChild(dropdownEl);
        }
        return dropdownEl;
    }

    function positionDropdown() {
        if (!dropdownEl || !activeInput || dropdownEl.style.display === 'none') return;
        const rect = activeInput.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        // Try matching parent pill/group width on mobile & desktop for a crisp edge
        const anchor = activeInput.closest('.input-group, .ed-search-field, .field-wrap') || activeInput;
        const aRect = anchor.getBoundingClientRect();
        const desiredW = Math.min(Math.max(aRect.width, 250), vw - 24);
        let left = aRect.left;
        if (left + desiredW > vw - 12) left = Math.max(12, vw - desiredW - 12);

        dropdownEl.style.width = `${Math.round(desiredW)}px`;
        dropdownEl.style.left = `${Math.round(left)}px`;

        const spaceBelow = vh - aRect.bottom - 14;
        const barAnchor = activeInput.closest('.search-bar, .ed-search-bar');
        const useBar = barAnchor && barAnchor.getBoundingClientRect().height < 96;
        const topRef = useBar ? barAnchor.getBoundingClientRect() : aRect;
        if (spaceBelow < 180 && rect.top > 240) {
            dropdownEl.style.top = 'auto';
            dropdownEl.style.bottom = `${Math.round(vh - topRef.top + 8)}px`;
            dropdownEl.style.maxHeight = `${Math.min(280, Math.round(topRef.top - 20))}px`;
        } else {
            dropdownEl.style.bottom = 'auto';
            dropdownEl.style.top = `${Math.round(topRef.bottom + 8)}px`;
            dropdownEl.style.maxHeight = `${Math.min(300, Math.max(165, Math.round(vh - topRef.bottom - 18)))}px`;
        }
    }

    function hideDropdown() {
        if (dropdownEl) dropdownEl.style.display = 'none';
        activeIndex = -1;
        activeItems = [];
    }
    window.hideDestinationAutocomplete = hideDropdown;

    function highlightMatch(text, query) {
        if (!query) return esc(text);
        const idx = text.toLowerCase().indexOf(query.toLowerCase());
        if (idx === -1) return esc(text);
        return esc(text.slice(0, idx))
            + `<mark class="tn-ac-mark">${esc(text.slice(idx, idx + query.length))}</mark>`
            + esc(text.slice(idx + query.length));
    }

    function getCuratedMatches(query) {
        const q = query.trim().toLowerCase();
        if (!q) {
            // Popular starter picks when user taps empty destination field
            const popularNames = ['Manali', 'Goa', 'Jaipur', 'Udaipur', 'Leh Ladakh', 'Rishikesh', 'Bali', 'Dubai', 'Paris', 'Tokyo'];
            return popularNames
                .map(n => CURATED_DESTINATIONS.find(d => d.name === n))
                .filter(Boolean);
        }
        const prefix = [];
        const wordStart = [];
        const contains = [];
        for (const d of CURATED_DESTINATIONS) {
            const nameL = d.name.toLowerCase();
            const subL = (d.sub || '').toLowerCase();
            const tagL = (d.tag || '').toLowerCase();
            if (nameL.startsWith(q)) prefix.push(d);
            else if (nameL.split(/\s+/).some(w => w.startsWith(q)) || subL.startsWith(q)) wordStart.push(d);
            else if (nameL.includes(q) || subL.includes(q) || tagL.includes(q)) contains.push(d);
        }
        return [...prefix, ...wordStart, ...contains].slice(0, 7);
    }

    function renderItems(items, query, loadingLive) {
        const el = ensureDropdown();
        activeItems = items;
        activeIndex = -1;

        if (!items.length && !loadingLive) {
            el.innerHTML = `<div class="tn-ac-empty">No matching destinations found — you can still type any city!</div>`;
            el.style.display = 'block';
            positionDropdown();
            return;
        }

        const headerLabel = query.trim() ? 'Suggested Destinations' : 'Popular Destinations';
        let html = `<div class="tn-ac-header">${esc(headerLabel)}${loadingLive ? ' <span class="tn-ac-live"><i class="fa-solid fa-spinner fa-spin"></i> Searching worldwide...</span>' : ''}</div>`;
        html += items.map((item, idx) => `
            <button type="button" class="tn-ac-item" data-ac-idx="${idx}" role="option">
                <span class="tn-ac-icon">${esc(item.icon || '📍')}</span>
                <span class="tn-ac-text">
                    <span class="tn-ac-name">${highlightMatch(item.name, query.trim())}</span>
                    <span class="tn-ac-sub">${esc(item.sub || '')}</span>
                </span>
                ${item.tag ? `<span class="tn-ac-tag">${esc(item.tag)}</span>` : ''}
            </button>
        `).join('');

        el.innerHTML = html;
        el.style.display = 'block';
        positionDropdown();

        el.querySelectorAll('.tn-ac-item').forEach(btn => {
            btn.addEventListener('pointerdown', (e) => {
                e.preventDefault(); // Prevent input blur before selection
                const idx = parseInt(btn.getAttribute('data-ac-idx'), 10);
                selectItem(idx);
            });
        });
    }

    function selectItem(idx) {
        if (!activeInput || !activeItems[idx]) return;
        const chosen = activeItems[idx];
        const target = activeInput;
        querySeq += 1;
        clearTimeout(debounceTimer);
        if (liveAbort) {
            try { liveAbort.abort(); } catch (e) {}
            liveAbort = null;
        }
        suppressInputEl = target;
        suppressFocusEl = target;
        lastSelectedMap.set(target, chosen.name.trim().toLowerCase());
        target.value = chosen.name;
        hideDropdown();
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
        // Clear focus guard shortly after click finishes
        setTimeout(() => {
            if (suppressInputEl === target) suppressInputEl = null;
            if (suppressFocusEl === target) suppressFocusEl = null;
        }, 350);
    }

    function updateActiveHighlight() {
        if (!dropdownEl) return;
        dropdownEl.querySelectorAll('.tn-ac-item').forEach((btn, idx) => {
            btn.classList.toggle('active', idx === activeIndex);
            if (idx === activeIndex) btn.scrollIntoView({ block: 'nearest' });
        });
    }

    async function fetchLivePlaces(query, baseItems, reqSeq) {
        const q = query.trim();
        if (q.length < 2 || !navigator.onLine) return;

        const cacheKey = q.toLowerCase();
        if (liveCache.has(cacheKey)) {
            if (reqSeq !== querySeq) return;
            const merged = mergeUnique(baseItems, liveCache.get(cacheKey)).slice(0, 8);
            if (activeInput && activeInput.value.trim().toLowerCase() === cacheKey && lastSelectedMap.get(activeInput) !== cacheKey) {
                renderItems(merged, q, false);
            }
            return;
        }

        if (liveAbort) liveAbort.abort();
        liveAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;

        try {
            const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lang=en`;
            const res = await fetch(url, liveAbort ? { signal: liveAbort.signal } : undefined);
            if (!res.ok || reqSeq !== querySeq) return;
            const data = await res.json();
            if (reqSeq !== querySeq) return;
            const liveItems = (data.features || []).map(f => {
                const p = f.properties || {};
                const name = p.city || p.name || '';
                const subParts = [p.state, p.country].filter(Boolean);
                return name ? {
                    name,
                    sub: subParts.join(', ') || 'Destination',
                    tag: p.osm_value === 'city' ? 'City' : (p.countrycode ? p.countrycode.toUpperCase() : 'Place'),
                    icon: '📍'
                } : null;
            }).filter(Boolean);
            liveCache.set(cacheKey, liveItems);
            if (activeInput && activeInput.value.trim().toLowerCase() === cacheKey && lastSelectedMap.get(activeInput) !== cacheKey) {
                renderItems(mergeUnique(baseItems, liveItems).slice(0, 8), q, false);
            }
        } catch (e) {
            if (reqSeq === querySeq && activeInput && activeInput.value.trim().toLowerCase() === cacheKey && lastSelectedMap.get(activeInput) !== cacheKey) {
                renderItems(baseItems, q, false);
            }
        }
    }

    function mergeUnique(primary, secondary) {
        const seen = new Set(primary.map(x => x.name.toLowerCase()));
        const out = [...primary];
        for (const item of secondary) {
            const key = item.name.toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                out.push(item);
            }
        }
        return out;
    }

    function handleQuery(input, source = 'input') {
        if (source === 'input' && suppressInputEl === input) {
            suppressInputEl = null;
            return;
        }
        if (source === 'focus' && suppressFocusEl === input) {
            suppressFocusEl = null;
            return;
        }
        const q = input.value || '';
        const ql = q.trim().toLowerCase();
        // If input matches the exact value user just selected, keep dropdown closed!
        if (ql && lastSelectedMap.get(input) === ql) {
            hideDropdown();
            return;
        }
        if (lastSelectedMap.has(input) && lastSelectedMap.get(input) !== ql) {
            lastSelectedMap.delete(input);
        }
        activeInput = input;
        const mySeq = ++querySeq;
        const localMatches = getCuratedMatches(q);
        const shouldFetchLive = q.trim().length >= 2 && navigator.onLine && localMatches.length < 7;
        renderItems(localMatches, q, shouldFetchLive);

        clearTimeout(debounceTimer);
        if (shouldFetchLive) {
            debounceTimer = setTimeout(() => fetchLivePlaces(q, localMatches, mySeq), 260);
        }
    }

    function bindInput(input) {
        if (!input || input.dataset.tnAcBound === '1') return;
        input.dataset.tnAcBound = '1';
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('aria-autocomplete', 'list');

        input.addEventListener('focus', () => handleQuery(input, 'focus'));
        input.addEventListener('input', () => handleQuery(input, 'input'));
        input.addEventListener('keydown', (e) => {
            if (!dropdownEl || dropdownEl.style.display === 'none' || !activeItems.length) return;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                activeIndex = (activeIndex + 1) % activeItems.length;
                updateActiveHighlight();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                activeIndex = (activeIndex - 1 + activeItems.length) % activeItems.length;
                updateActiveHighlight();
            } else if (e.key === 'Enter' && activeIndex >= 0) {
                e.preventDefault();
                selectItem(activeIndex);
            } else if (e.key === 'Escape') {
                hideDropdown();
            }
        });
        input.addEventListener('blur', () => {
            setTimeout(() => {
                if (document.activeElement !== activeInput) hideDropdown();
            }, 140);
        });
    }

    function scanAndBind() {
        TARGET_IDS.forEach(id => {
            const el = document.getElementById(id);
            if (el) bindInput(el);
        });
    }

    window.attachDestinationAutocomplete = bindInput;

    document.addEventListener('DOMContentLoaded', () => {
        scanAndBind();
        window.addEventListener('resize', positionDropdown, { passive: true });
        window.addEventListener('scroll', positionDropdown, { passive: true, capture: true });
        document.addEventListener('pointerdown', (e) => {
            if (!dropdownEl || dropdownEl.style.display === 'none') return;
            if (e.target === activeInput || dropdownEl.contains(e.target)) return;
            hideDropdown();
        });
        // Watch for dynamically injected modals
        const obs = new MutationObserver(() => scanAndBind());
        obs.observe(document.body, { childList: true, subtree: true });
    });
})();
