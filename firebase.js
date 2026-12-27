// TripoNext Firebase Cloud Firestore Database Service
// Replaces SQLite with production Firebase Cloud Firestore

const admin = require('firebase-admin');
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let firestoreInstance = null;
let isLiveFirestore = false;

// In-memory fallback cache with JSON disk persistence when serviceAccountKey is pending
const LOCAL_DB_FILE = path.resolve(__dirname, 'local-db.json');
const _localFallbackStore = {
    users: new Map(),
    trips: new Map(),
    bookings: new Map(),
    notifications: new Map(),
    posts: new Map(),
    hidden_gems: new Map(),
    buddy_messages: new Map(),
    trip_photos: new Map(),
    trip_expenses: new Map(),
    feedback_reviews: new Map(),
    support_tickets: new Map(),
    mfa_challenges: new Map(),
    mfa_recovery_codes: new Map(),
    mfa_audit_logs: new Map(),
    mfa_pending_enrollments: new Map(),
    mfa_email_otps: new Map()
};

function loadLocalFallbackFromDisk() {
    try {
        if (!fs.existsSync(LOCAL_DB_FILE)) return;
        const raw = JSON.parse(fs.readFileSync(LOCAL_DB_FILE, 'utf8'));
        if (raw && typeof raw === 'object') {
            for (const [col, entries] of Object.entries(raw)) {
                if (!_localFallbackStore[col]) _localFallbackStore[col] = new Map();
                if (Array.isArray(entries)) {
                    for (const [id, val] of entries) {
                        _localFallbackStore[col].set(String(id), val);
                    }
                }
            }
            console.log('[DB] Loaded persisted local-db.json data.');
        }
    } catch (e) {
        console.warn('[DB] Could not load local-db.json:', e.message);
    }
}

function saveLocalFallbackToDisk() {
    try {
        const snapshot = {};
        for (const [col, map] of Object.entries(_localFallbackStore)) {
            snapshot[col] = Array.from(map.entries());
        }
        fs.writeFileSync(LOCAL_DB_FILE, JSON.stringify(snapshot), 'utf8');
    } catch (e) {
        // Ignore on read-only serverless filesystems
    }
}

loadLocalFallbackFromDisk();

let _idCounter = 1000;

function generateId() {
    return crypto.randomUUID();
}

/**
 * Initialize Firebase Admin with Firestore
 */
function initFirebase() {
    const existingApps = getApps();
    if (existingApps.length > 0) {
        firestoreInstance = getFirestore(existingApps[0]);
        return firestoreInstance;
    }

    const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH
        ? path.resolve(process.env.FIREBASE_SERVICE_ACCOUNT_PATH)
        : path.resolve(__dirname, 'serviceAccountKey.json');

    if (fs.existsSync(keyPath)) {
        try {
            const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
            const app = initializeApp({
                credential: cert(serviceAccount)
            });
            firestoreInstance = getFirestore(app);
            try { firestoreInstance.settings({ ignoreUndefinedProperties: true }); } catch (e) {}
            isLiveFirestore = true;
            console.log(`[Firebase] Successfully connected to Cloud Firestore (Project: ${serviceAccount.project_id || 'active'}) via serviceAccountKey.json.`);
            return firestoreInstance;
        } catch (e) {
            console.error('[Firebase] Error reading serviceAccountKey.json:', e.message);
        }
    }

    if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
        try {
            const cleanProjectId = String(process.env.FIREBASE_PROJECT_ID).trim().replace(/^["']|["'],?$/g, '');
            const cleanClientEmail = String(process.env.FIREBASE_CLIENT_EMAIL).trim().replace(/^["']|["'],?$/g, '');
            const privateKey = String(process.env.FIREBASE_PRIVATE_KEY)
                .trim()
                .replace(/^["']|["'],?$/g, '')
                .replace(/\\n/g, '\n');
            const app = initializeApp({
                credential: cert({
                    projectId: cleanProjectId,
                    clientEmail: cleanClientEmail,
                    privateKey: privateKey
                })
            });
            firestoreInstance = getFirestore(app);
            try { firestoreInstance.settings({ ignoreUndefinedProperties: true }); } catch (e) {}
            isLiveFirestore = true;
            console.log(`[Firebase] Successfully connected to Cloud Firestore (Project: ${cleanProjectId}) via environment variables.`);
            return firestoreInstance;
        } catch (e) {
            console.error('[Firebase] Error initializing Firebase with env vars:', e.message);
        }
    }

    // Default configuration mode with clear logging
    try {
        const projectId = process.env.FIREBASE_PROJECT_ID || 'triponext-travel-app';
        const app = initializeApp({ projectId });
        firestoreInstance = getFirestore(app);
        console.log(`[Firebase] Initialized with Project ID: ${projectId}.`);
        console.log(`[Firebase] To connect your live cloud database, place serviceAccountKey.json in the project root.`);
        return firestoreInstance;
    } catch (e) {
        console.warn('[Firebase] Fallback mode active:', e.message);
    }
}

initFirebase();

/**
 * Generic Firestore collection accessor & repository methods
 */
const dbService = {
    admin,
    getFirestore: () => firestoreInstance,
    isLive: () => isLiveFirestore,

    /**
     * Get document by ID
     */
    async get(collectionName, id) {
        const stringId = String(id);
        if (isLiveFirestore && firestoreInstance) {
            try {
                const doc = await firestoreInstance.collection(collectionName).doc(stringId).get();
                if (doc.exists) {
                    return { id: doc.id, ...doc.data() };
                }
                return null;
            } catch (e) {
                console.warn(`[Firestore get ${collectionName}] error:`, e.message);
            }
        }
        const collection = _localFallbackStore[collectionName];
        if (collection && collection.has(stringId)) {
            return { id: stringId, ...collection.get(stringId) };
        }
        return null;
    },

    /**
     * Query documents with simple filters
     * @param {string} collectionName
     * @param {Array<{ field: string, op: string, value: any }>} conditions
     * @param {{ orderBy?: string, orderDir?: 'asc'|'desc', limit?: number }} options
     */
    async find(collectionName, conditions = [], options = {}) {
        if (isLiveFirestore && firestoreInstance) {
            try {
                let query = firestoreInstance.collection(collectionName);
                for (const cond of conditions) {
                    query = query.where(cond.field, cond.op, cond.value);
                }
                // Avoid Firestore composite-index failures (9 FAILED_PRECONDITION):
                // only push orderBy/limit to Firestore when there are NO where filters.
                const hasConditions = Array.isArray(conditions) && conditions.length > 0;
                if (!hasConditions && options.orderBy) {
                    query = query.orderBy(options.orderBy, options.orderDir || 'asc');
                }
                if (!hasConditions && options.limit) {
                    query = query.limit(options.limit);
                }
                const snapshot = await query.get();
                let docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                if (hasConditions && options.orderBy) {
                    const field = options.orderBy;
                    const dir = options.orderDir === 'desc' ? -1 : 1;
                    docs.sort((a, b) => {
                        const av = a[field] ?? '';
                        const bv = b[field] ?? '';
                        if (av < bv) return -1 * dir;
                        if (av > bv) return 1 * dir;
                        return 0;
                    });
                }
                if (hasConditions && options.limit && options.limit > 0) {
                    docs = docs.slice(0, options.limit);
                }
                return docs;
            } catch (e) {
                console.warn(`[Firestore find ${collectionName}] error:`, e.message);
            }
        }

        // Local fallback querying
        const collection = _localFallbackStore[collectionName] || new Map();
        let results = [];
        for (const [id, data] of collection.entries()) {
            let matches = true;
            for (const cond of conditions) {
                const val = data[cond.field];
                if (cond.op === '==') {
                    if (val != cond.value) matches = false;
                } else if (cond.op === '!=') {
                    if (val == cond.value) matches = false;
                } else if (cond.op === '>') {
                    if (!(val > cond.value)) matches = false;
                } else if (cond.op === '>=') {
                    if (!(val >= cond.value)) matches = false;
                } else if (cond.op === '<') {
                    if (!(val < cond.value)) matches = false;
                } else if (cond.op === '<=') {
                    if (!(val <= cond.value)) matches = false;
                }
                if (!matches) break;
            }
            if (matches) {
                results.push({ id, ...data });
            }
        }

        if (options.orderBy) {
            const field = options.orderBy;
            const dir = options.orderDir === 'desc' ? -1 : 1;
            results.sort((a, b) => {
                if (a[field] < b[field]) return -1 * dir;
                if (a[field] > b[field]) return 1 * dir;
                return 0;
            });
        }

        if (options.limit && options.limit > 0) {
            results = results.slice(0, options.limit);
        }

        return results;
    },

    /**
     * Find a single document matching conditions
     */
    async findOne(collectionName, conditions = []) {
        const results = await this.find(collectionName, conditions, { limit: 1 });
        return results.length > 0 ? results[0] : null;
    },

    /**
     * Insert a new document with an auto-generated or custom ID
     */
    async insert(collectionName, data, customId = null) {
        const id = customId ? String(customId) : generateId();
        const record = {
            ...data,
            created_at: data.created_at || new Date().toISOString()
        };

        if (isLiveFirestore && firestoreInstance) {
            try {
                await firestoreInstance.collection(collectionName).doc(id).set(record);
                return { id, ...record };
            } catch (e) {
                console.warn(`[Firestore insert ${collectionName}] error:`, e.message);
            }
        }

        if (!_localFallbackStore[collectionName]) {
            _localFallbackStore[collectionName] = new Map();
        }
        _localFallbackStore[collectionName].set(id, record);
        saveLocalFallbackToDisk();
        return { id, ...record };
    },

    /**
     * Update an existing document by ID
     */
    async update(collectionName, id, updateData) {
        const stringId = String(id);
        const updates = {
            ...updateData,
            updated_at: new Date().toISOString()
        };

        if (isLiveFirestore && firestoreInstance) {
            try {
                await firestoreInstance.collection(collectionName).doc(stringId).update(updates);
                const updated = await this.get(collectionName, stringId);
                return updated;
            } catch (e) {
                console.warn(`[Firestore update ${collectionName}] error:`, e.message);
            }
        }

        const collection = _localFallbackStore[collectionName];
        if (collection && collection.has(stringId)) {
            const existing = collection.get(stringId);
            const merged = { ...existing, ...updates };
            collection.set(stringId, merged);
            saveLocalFallbackToDisk();
            return { id: stringId, ...merged };
        }
        return null;
    },

    /**
     * Delete document by ID
     */
    async delete(collectionName, id) {
        const stringId = String(id);
        if (isLiveFirestore && firestoreInstance) {
            try {
                await firestoreInstance.collection(collectionName).doc(stringId).delete();
                return true;
            } catch (e) {
                console.warn(`[Firestore delete ${collectionName}] error:`, e.message);
            }
        }

        const collection = _localFallbackStore[collectionName];
        if (collection) {
            const deleted = collection.delete(stringId);
            if (deleted) saveLocalFallbackToDisk();
            return deleted;
        }
        return false;
    },

    /**
     * Count documents matching conditions
     */
    async count(collectionName, conditions = []) {
        const items = await this.find(collectionName, conditions);
        return items.length;
    }
};

/**
 * Seed initial sample datasets into Firestore if empty
 */
async function seedInitialFirestoreData() {
    try {
        // v3.1.0: ZERO dummy data seeding — Hidden Gems, Moments, Buddy Trips, Messages,
        // and Notifications are 100% real user-generated data shared live across users.
        // Surgical one-time cleanup removes ONLY exact legacy seeded dummy rows if present.
        const legacyGemSignatures = [
            { name: 'Nahargarh Sunset Secret Point', by: 'TripoNext AI Guide' },
            { name: 'Arashiyama Secret Bamboo Alley & Teahouse', by: 'Kyoto Local Explorer' },
            { name: 'Montmartre Hidden Vineyards & Artists Alley', by: 'Parisian Insider' },
            { name: 'Iao Needle Secret Stream Trail', by: 'Aloha Hiker' }
        ];
        const existingGems = await dbService.find('hidden_gems', [], { limit: 200 });
        for (const g of existingGems) {
            if (legacyGemSignatures.some(sig => g.name === sig.name && g.submitted_by === sig.by)) {
                await dbService.delete('hidden_gems', g.id);
            }
        }

        const legacyPhotoCaptions = new Set([
            'Pink City sunset from the secret fort ridge. Unmatched vibes!',
            'Early morning serenity in Arashiyama bamboo path before crowds arrived 🎋',
            'Croissant & coffee near Montmartre secret vineyard alley ☕✨'
        ]);
        const existingPhotos = await dbService.find('trip_photos', [], { limit: 200 });
        for (const p of existingPhotos) {
            if (legacyPhotoCaptions.has(String(p.caption || '').trim())) {
                await dbService.delete('trip_photos', p.id);
            }
        }

        const legacyMsgTexts = new Set([
            "Hey! Super excited for the Manali road trip. We're planning to stop by Solang Valley and Sissu waterfall.",
            "Hi buddy! Kudle beach hostel is booked. Don't forget your trekking shoes for the beach trail!"
        ]);
        const existingMsgs = await dbService.find('buddy_messages', [], { limit: 200 });
        for (const m of existingMsgs) {
            if (m.receiver_name === 'You' && legacyMsgTexts.has(String(m.message || '').trim())) {
                await dbService.delete('buddy_messages', m.id);
            }
        }

        const legacyNotifTitles = new Set([
            'Buddy Request Accepted 🎉',
            'Weather Update ☀️',
            'Expense Splitter Active 💸'
        ]);
        const existingNotifs = await dbService.find('notifications', [], { limit: 200 });
        for (const n of existingNotifs) {
            if (!n.user_id && legacyNotifTitles.has(String(n.title || '').trim())) {
                await dbService.delete('notifications', n.id);
            }
        }

        // Seed demo 2FA account
        const existingDemo = await dbService.findOne('users', [{ field: 'email', op: '==', value: 'demo2fa@triponext.com' }]);
        if (!existingDemo) {
            const bcrypt = require('bcryptjs');
            const mfaService = require('./mfaService');
            const hashedPassword = await bcrypt.hash('Password123!', 10);
            const secret = mfaService.generateTotpSecret();
            const encryptedSecret = mfaService.encryptSecret(secret);
            const demoUser = await dbService.insert('users', {
                name: 'TripoNext 2FA Demo',
                email: 'demo2fa@triponext.com',
                password: hashedPassword,
                mfa_enabled: '1',
                mfa_secret_encrypted: encryptedSecret,
                mfa_enrolled_at: new Date().toISOString(),
                mfa_last_totp_step: 0
            }, '12');

            const { plainCodes, hashedCodes } = mfaService.generateRecoveryCodes(8);
            for (const item of hashedCodes) {
                await dbService.insert('mfa_recovery_codes', {
                    user_id: String(demoUser.id),
                    code_hash: item.code_hash,
                    salt: item.salt,
                    used: 0
                });
            }
            console.log('[Firebase Firestore] Seeded demo2fa@triponext.com account with 2FA enabled.');
        }
    } catch (e) {
        console.warn('[Firebase Firestore] Seeding notice:', e.message);
    }
}

// Run initial seeding in background
setTimeout(seedInitialFirestoreData, 500);

module.exports = dbService;

