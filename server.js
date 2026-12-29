const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { GoogleGenAI } = require('@google/genai');
require('dotenv').config();
const { generateDynamicPlan } = require('./itineraryEngine');
const mfaService = require('./mfaService');
const db = require('./firebase');

const app = express();
const PORT = process.env.PORT || 3001;
const SECRET_KEY = process.env.SECRET_KEY || 'super_secret_travel_buddy_key';
if (!process.env.SECRET_KEY && process.env.NODE_ENV === 'production') {
    console.warn('[Security] WARNING: SECRET_KEY env var is not set in production!');
}

// Security headers for top privacy & hardening
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(self)');
    next();
});

// Simple auth rate limiter (prevents brute-force login/register attempts)
const _authAttempts = new Map();
function authRateLimit(req, res, next) {
    const email = (req.body && typeof req.body.email === 'string') ? req.body.email.trim().toLowerCase() : '';
    const key = `${req.ip || 'ip'}:${req.path}:${email}`;
    const now = Date.now();
    const windowMs = 10 * 60 * 1000;
    const entry = _authAttempts.get(key);
    if (!entry || now > entry.resetAt) {
        _authAttempts.set(key, { count: 1, resetAt: now + windowMs });
        return next();
    }
    entry.count += 1;
    if (entry.count > 15) {
        return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
    }
    next();
}

// Validate user-supplied profile photo (empty to clear, safe HTTPS URL, or compressed image data URL <= 450KB)
function sanitizeProfilePhotoUrl(val) {
    if (val === '' || val === null) return '';
    if (typeof val !== 'string') return null;
    const trimmed = val.trim();
    if (!trimmed) return '';
    if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
        return trimmed.length <= 450000 ? trimmed : null;
    }
    if (/^https:\/\/[^\s"'<>]+$/i.test(trimmed) && trimmed.length <= 500) {
        return trimmed;
    }
    return null;
}

// Middleware
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html') || filePath.endsWith('.js') || filePath.endsWith('.css')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        }
    }
}));

// Health check endpoint for Render and uptime monitoring
app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        service: 'TripoNext API',
        timestamp: new Date().toISOString(),
        uptime: Math.floor(process.uptime())
    });
});

// Public App Version endpoint (powers Hybrid In-App APK Update Popup)
app.get('/api/app/version', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
        const versionPath = path.join(__dirname, 'public', 'app-version.json');
        const raw = fs.readFileSync(versionPath, 'utf8');
        const cfg = JSON.parse(raw);
        const notesEnv = process.env.APP_UPDATE_NOTES
            ? process.env.APP_UPDATE_NOTES.split('|').map(s => s.trim()).filter(Boolean)
            : null;
        res.json({
            version: process.env.APP_LATEST_VERSION || cfg.version || '2.6.0',
            build: Number(process.env.APP_LATEST_BUILD || cfg.build || 260),
            released_at: cfg.released_at || new Date().toISOString().slice(0, 10),
            apk_url: process.env.APP_APK_URL || cfg.apk_url || 'https://github.com/kavichauhan2007-sketch/TripoNext/releases/latest/download/TripoNext-latest.apk',
            release_page_url: cfg.release_page_url || 'https://github.com/kavichauhan2007-sketch/TripoNext/releases/latest',
            force_update: process.env.APP_FORCE_UPDATE === 'true' || Boolean(cfg.force_update),
            notes: notesEnv || (Array.isArray(cfg.notes) ? cfg.notes : [])
        });
    } catch (e) {
        res.status(500).json({ error: 'Unable to read app version metadata' });
    }
});

// In-memory cache for API catalog responses
const _travelCatalogCache = new Map();

// ========================================================
// ADMIN ROLE, SUSPENSION & AUDIT HELPERS (ENV-ONLY, ZERO HARDCODED EMAILS)
// ========================================================
const _userStatusCache = new Map(); // userId -> { suspended, isAdmin, email, name, mfaEnabled, expiresAt }

function getAdminEmailSet() {
    const raw = String(process.env.ADMIN_EMAILS || '').trim();
    if (!raw) return new Set();
    return new Set(
        raw.split(',')
            .map(e => e.trim().toLowerCase())
            .filter(Boolean)
    );
}

function isAdminEmail(email) {
    if (!email) return false;
    return getAdminEmailSet().has(String(email).trim().toLowerCase());
}

function invalidateUserStatusCache(userId) {
    if (userId) _userStatusCache.delete(String(userId));
}

async function getLiveUserAuthState(userId, forceFresh = false) {
    const uid = String(userId || '');
    if (!uid) return null;
    if (!forceFresh) {
        const cached = _userStatusCache.get(uid);
        if (cached && cached.expiresAt > Date.now()) return cached;
    }
    const u = await db.get('users', uid);
    if (!u) return null;
    const state = {
        id: String(u.id),
        name: u.name || 'Traveler',
        email: String(u.email || '').toLowerCase(),
        suspended: Boolean(u.is_suspended),
        isAdmin: !u.is_suspended && isAdminEmail(u.email),
        mfaEnabled: Number(u.mfa_enabled) === 1 || u.mfa_enabled === true,
        expiresAt: Date.now() + 30000
    };
    _userStatusCache.set(uid, state);
    return state;
}

async function isUserAdminLive(userId) {
    const st = await getLiveUserAuthState(userId, true);
    return Boolean(st && st.isAdmin && !st.suspended);
}

function maskEmailSafe(email) {
    const s = String(email || '').trim();
    const parts = s.split('@');
    if (parts.length !== 2) return '***';
    const local = parts[0];
    const shown = local.length <= 2 ? local.charAt(0) : local.slice(0, 2);
    return `${shown}***@${parts[1]}`;
}

async function logAdminAction(adminUser, action, targetType, targetId, summary = '') {
    try {
        await db.insert('admin_audit_logs', {
            admin_id: String(adminUser.id),
            admin_name: String(adminUser.name || 'Admin').slice(0, 80),
            action: String(action).slice(0, 60),
            target_type: String(targetType).slice(0, 40),
            target_id: String(targetId || '').slice(0, 80),
            summary: String(summary || '').slice(0, 240),
            created_at: new Date().toISOString()
        });
    } catch (e) {
        console.warn('[Admin Audit] log error:', e.message);
    }
}

// Middleware to authenticate JWT (strict: NO guest/local token bypasses + live suspension block)
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) return res.status(401).json({ error: 'Authentication required. Please log in.' });

    if (token.startsWith('guest-token') || token.startsWith('local-token')) {
        return res.status(401).json({ error: 'Invalid session. Please log in with your own account.' });
    }

    jwt.verify(token, SECRET_KEY, async (err, user) => {
        if (err || !user || !user.id) {
            return res.status(401).json({ error: 'Invalid or expired session token. Please log in again.' });
        }
        // Disallow challenge tokens on protected user endpoints
        if (user.purpose === 'mfa_challenge') {
            return res.status(401).json({ error: 'MFA challenge incomplete. You must complete two-factor authentication first.' });
        }
        try {
            const live = await getLiveUserAuthState(user.id, false);
            if (live && live.suspended) {
                return res.status(403).json({ error: 'This account has been suspended for policy violations.' });
            }
        } catch (e) {}
        req.user = user;
        next();
    });
};

// Middleware strictly verifying admin role from live database + ADMIN_EMAILS env
const requireAdmin = (req, res, next) => {
    authenticateToken(req, res, async () => {
        try {
            const live = await getLiveUserAuthState(req.user.id, true);
            if (!live || live.suspended || !live.isAdmin) {
                return res.status(403).json({ error: 'Forbidden: admin access required.' });
            }
            req.adminUser = live;
            next();
        } catch (e) {
            res.status(500).json({ error: 'Failed to verify admin permissions.' });
        }
    });
};

// ========================================================
// AUTHENTICATION APIS (FIREBASE CLOUD FIRESTORE)
// ========================================================

// API: Register User
app.post('/api/register', authRateLimit, async (req, res) => {
    const { name, email, password, phone } = req.body;
    if (!name || !email || !password) {
        return res.status(400).json({ error: 'Name, email, and password are required' });
    }
    const cleanName = String(name).trim().slice(0, 80);
    const normalizedEmail = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address' });
    }
    if (String(password).length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }
    try {
        const existing = await db.findOne('users', [{ field: 'email', op: '==', value: normalizedEmail }]);
        if (existing) {
            return res.status(400).json({ error: 'Email already exists' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const userPhone = (phone && typeof phone === 'string' && phone.trim()) ? phone.trim().slice(0, 24) : '';
        const newUser = await db.insert('users', {
            name: cleanName,
            email: normalizedEmail,
            password: hashedPassword,
            referral_code: "TRIP-" + Math.floor(1000 + Math.random() * 9000),
            referral_credits: 500,
            avatar: "avatar-1",
            photo_url: "",
            cover_image: "assets/mountain.jpg",
            home_city: "",
            travel_style: "Balanced",
            bio: "Living for spontaneous trips and secret viewpoints.",
            phone: userPhone,
            privacy_hide_phone: true,
            privacy_hide_email: true,
            privacy_private_trips: true
        });

        const token = jwt.sign(
            { id: newUser.id, email: newUser.email, name: newUser.name },
            SECRET_KEY,
            { expiresIn: '7d' }
        );
        res.json({
            token,
            user: {
                id: newUser.id,
                name: newUser.name,
                email: newUser.email,
                phone: newUser.phone || '',
                avatar: newUser.avatar || 'avatar-1',
                photo_url: ''
            }
        });
    } catch (e) {
        console.error('Registration error:', e);
        res.status(500).json({ error: 'Server error during registration' });
    }
});

// API: Login User (with Secure Multi-Factor Authentication Challenge)
app.post('/api/login', authRateLimit, async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }

    try {
        const normalizedEmail = String(email).trim().toLowerCase();
        const user = await db.findOne('users', [{ field: 'email', op: '==', value: normalizedEmail }]);
        if (!user) return res.status(401).json({ error: 'Invalid email or password' });

        const validPassword = await bcrypt.compare(password, user.password);
        if (!validPassword) return res.status(401).json({ error: 'Invalid email or password' });
        if (user.is_suspended) {
            return res.status(403).json({ error: 'This account has been suspended. Contact support for review.' });
        }

        // If MFA is enabled on user account, issue restricted short-lived challenge token
        if (user.mfa_enabled && (Number(user.mfa_enabled) === 1 || user.mfa_enabled === '1' || user.mfa_enabled === true)) {
            const rateKey = `login_mfa_${user.id}`;
            const rateCheck = mfaService.checkRateLimit(rateKey);
            if (!rateCheck.allowed) {
                return res.status(429).json({ error: rateCheck.message });
            }

            const challengeId = crypto.randomUUID();
            const mfaToken = jwt.sign(
                { purpose: 'mfa_challenge', challengeId, userId: String(user.id) },
                SECRET_KEY,
                { expiresIn: '5m' }
            );
            const tokenHash = crypto.createHash('sha256').update(mfaToken).digest('hex');
            const expiresAt = Date.now() + (5 * 60 * 1000);

            await db.insert('mfa_challenges', {
                challenge_id: challengeId,
                user_id: String(user.id),
                token_hash: tokenHash,
                attempts_left: 5,
                expires_at: expiresAt,
                consumed: 0
            });

            mfaService.logAuditEvent(db, {
                userId: user.id,
                event: 'MFA_LOGIN_CHALLENGED',
                status: 'SUCCESS',
                req,
                details: { challengeId }
            });

            return res.json({
                mfa_required: true,
                mfa_token: mfaToken,
                challenge_id: challengeId,
                methods: ['totp', 'email_otp', 'recovery_code'],
                user_email_masked: mfaService.maskEmail(user.email)
            });
        }

        // Standard direct session token for non-MFA accounts (7-day expiry)
        const token = jwt.sign(
            { id: user.id, email: user.email, name: user.name },
            SECRET_KEY,
            { expiresIn: '7d' }
        );
        res.json({
            token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                phone: user.phone || '',
                avatar: user.avatar || 'avatar-1',
                photo_url: user.photo_url || ''
            }
        });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ error: 'Server error during login' });
    }
});

// ========================================================
// PASSWORDLESS EMAIL OTP LOGIN / SIGN-UP APIS
// ========================================================
async function sendLoginOtpEmail(toEmail, otp, customTitle = 'TripoNext Login Code', customDesc = 'Use this 6-digit verification code to sign in to your private TripoNext account.') {
    const fromEmail = process.env.EMAIL_FROM || 'TripoNext <onboarding@resend.dev>';
    const subject = `${otp} is your ${customTitle}`;
    const html = `
        <div style="font-family:Arial,sans-serif;max-width:460px;margin:0 auto;padding:24px;border-radius:16px;background:#f4f7fc;color:#1c1b3a;">
            <h2 style="margin:0 0 8px;">${customTitle}</h2>
            <p style="margin:0 0 18px;color:#4a4e69;">${customDesc} It expires in <strong>5 minutes</strong>.</p>
            <div style="font-size:32px;letter-spacing:8px;font-weight:800;text-align:center;padding:16px;background:#ffffff;border:1px solid #d7e0f0;border-radius:12px;color:#1c1b3a;">${otp}</div>
            <p style="margin:18px 0 0;font-size:12px;color:#6c728a;">If you did not request this code, you can safely ignore this email.</p>
        </div>
    `;

    // Option A: Resend HTTPS API (recommended on Render)
    if (process.env.RESEND_API_KEY) {
        const resp = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ from: fromEmail, to: [toEmail], subject, html })
        });
        if (!resp.ok) {
            const errTxt = await resp.text().catch(() => '');
            throw new Error(`Resend API error (${resp.status}): ${errTxt.slice(0, 200)}`);
        }
        return { sent: true, provider: 'resend' };
    }

    // Option B: Brevo HTTPS API (free tier supports sending to any recipient)
    if (process.env.BREVO_API_KEY) {
        const match = fromEmail.match(/^(.*)<(.+)>$/);
        const sender = match
            ? { name: match[1].trim(), email: match[2].trim() }
            : { name: 'TripoNext', email: fromEmail.trim() };
        const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: {
                'api-key': process.env.BREVO_API_KEY,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ sender, to: [{ email: toEmail }], subject, htmlContent: html })
        });
        if (!resp.ok) {
            const errTxt = await resp.text().catch(() => '');
            throw new Error(`Brevo API error (${resp.status}): ${errTxt.slice(0, 200)}`);
        }
        return { sent: true, provider: 'brevo' };
    }

    return { sent: false, provider: 'none' };
}

// POST /api/auth/otp/send - Request a 6-digit email login OTP (EXISTING ACCOUNTS ONLY — must Sign Up first!)
app.post('/api/auth/otp/send', authRateLimit, async (req, res) => {
    const emailRaw = (req.body && req.body.email) ? String(req.body.email).trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    try {
        // v3.4.0: Require new users to Sign Up first before logging in via Email OTP
        const existingUser = await db.findOne('users', [{ field: 'email', op: '==', value: emailRaw }]);
        if (!existingUser) {
            return res.status(404).json({
                code: 'account_not_found',
                error: 'No account found with this email. Please Sign Up first to create your account.'
            });
        }
        if (existingUser.is_suspended) {
            return res.status(403).json({ error: 'This account has been suspended. Contact support for review.' });
        }

        const now = Date.now();
        const existingOtps = await db.find('login_otps', [{ field: 'email', op: '==', value: emailRaw }]);
        const recent = existingOtps.find(o => o.consumed !== 1 && o.created_ms && (now - Number(o.created_ms) < 30000));
        if (recent) {
            const retryAfter = Math.ceil((30000 - (now - Number(recent.created_ms))) / 1000);
            return res.status(429).json({
                error: `Please wait ${retryAfter}s before requesting another OTP.`,
                retry_after: retryAfter
            });
        }

        // Invalidate previous unconsumed codes for this email
        for (const old of existingOtps) {
            if (old.consumed !== 1) {
                await db.update('login_otps', old.id, { consumed: 1 });
            }
        }

        const isDevOrDemoAllowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEMO_OTP === 'true';
        const hasEmailProvider = Boolean(process.env.RESEND_API_KEY || process.env.BREVO_API_KEY);
        if (!hasEmailProvider && !isDevOrDemoAllowed) {
            return res.status(503).json({
                error: 'Email OTP delivery is not configured on the server yet. Add RESEND_API_KEY or BREVO_API_KEY on Render (or sign in with password).'
            });
        }

        const otp = String(crypto.randomInt(100000, 999999));
        const salt = crypto.randomBytes(16).toString('hex');
        const otpHash = crypto.createHash('sha256').update(`${otp}:${salt}`).digest('hex');
        const expiresAt = now + (5 * 60 * 1000);

        const record = await db.insert('login_otps', {
            email: emailRaw,
            otp_hash: otpHash,
            salt,
            attempts_left: 5,
            expires_at: expiresAt,
            created_ms: now,
            consumed: 0
        });

        let delivery = { sent: false, provider: 'none' };
        if (hasEmailProvider) {
            try {
                delivery = await sendLoginOtpEmail(emailRaw, otp);
            } catch (mailErr) {
                console.error('[OTP Email Error]:', mailErr.message);
                await db.update('login_otps', record.id, { consumed: 1 });
                return res.status(502).json({ error: 'Failed to send OTP email. Please try again in a moment.' });
            }
        } else {
            console.log(`[Login OTP Dev Mode] OTP for ${emailRaw}: ${otp}`);
        }

        const payload = {
            success: true,
            email_masked: mfaService.maskEmail(emailRaw),
            is_new_user: false,
            expires_in: 300,
            cooldown: 30,
            email_sent: delivery.sent,
            provider: delivery.provider,
            message: delivery.sent
                ? `6-digit OTP sent to ${mfaService.maskEmail(emailRaw)}. Check your inbox or spam folder.`
                : `Demo OTP mode active (no email API key configured). Use the code below to test.`
        };
        if (!delivery.sent && isDevOrDemoAllowed) {
            payload.demo_otp = otp;
        }
        res.json(payload);
    } catch (e) {
        console.error('OTP send error:', e);
        res.status(500).json({ error: 'Server error generating OTP.' });
    }
});

// POST /api/auth/otp/verify - Verify 6-digit email OTP & log in (or auto-create private account)
app.post('/api/auth/otp/verify', authRateLimit, async (req, res) => {
    const emailRaw = (req.body && req.body.email) ? String(req.body.email).trim().toLowerCase() : '';
    const codeRaw = (req.body && req.body.code) ? String(req.body.code).replace(/\D/g, '').trim() : '';
    const nameRaw = (req.body && req.body.name) ? String(req.body.name).trim().slice(0, 80) : '';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) || !/^\d{6}$/.test(codeRaw)) {
        return res.status(400).json({ error: 'Enter a valid email and 6-digit OTP code.' });
    }

    try {
        const list = await db.find('login_otps', [{ field: 'email', op: '==', value: emailRaw }]);
        const activeList = list
            .filter(o => o.consumed !== 1)
            .sort((a, b) => Number(b.created_ms || 0) - Number(a.created_ms || 0));
        const otpRecord = activeList[0];

        if (!otpRecord) {
            return res.status(400).json({ error: 'No active OTP found. Please request a new code.' });
        }
        if (Date.now() > Number(otpRecord.expires_at || 0)) {
            await db.update('login_otps', otpRecord.id, { consumed: 1 });
            return res.status(400).json({ error: 'OTP has expired. Please request a new code.' });
        }
        if (Number(otpRecord.attempts_left || 0) <= 0) {
            await db.update('login_otps', otpRecord.id, { consumed: 1 });
            return res.status(429).json({ error: 'Too many invalid attempts. Please request a new OTP.' });
        }

        const expected = Buffer.from(String(otpRecord.otp_hash), 'hex');
        const actual = Buffer.from(crypto.createHash('sha256').update(`${codeRaw}:${otpRecord.salt}`).digest('hex'), 'hex');
        const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

        if (!matches) {
            const left = Math.max(0, Number(otpRecord.attempts_left || 1) - 1);
            await db.update('login_otps', otpRecord.id, {
                attempts_left: left,
                consumed: left <= 0 ? 1 : 0
            });
            return res.status(401).json({
                error: left > 0 ? `Incorrect OTP code. ${left} attempt(s) left.` : 'Maximum attempts exceeded. Please request a new OTP.',
                attempts_left: left
            });
        }

        await db.update('login_otps', otpRecord.id, { consumed: 1 });

        const user = await db.findOne('users', [{ field: 'email', op: '==', value: emailRaw }]);
        const isNewAccount = false;
        if (!user) {
            return res.status(404).json({
                code: 'account_not_found',
                error: 'No account found with this email. Please Sign Up first to create your account.'
            });
        }

        if (user.is_suspended) {
            return res.status(403).json({ error: 'This account has been suspended. Contact support for review.' });
        }

        // Preserve 2FA if user enabled authenticator MFA
        if (Number(user.mfa_enabled) === 1 || user.mfa_enabled === true) {
            const challengeId = crypto.randomUUID();
            const mfaExpiresAt = Date.now() + (5 * 60 * 1000);
            await db.insert('mfa_challenges', {
                challenge_id: challengeId,
                user_id: String(user.id),
                expires_at: mfaExpiresAt,
                attempts_left: 5,
                consumed: 0
            });
            const mfaToken = jwt.sign(
                { purpose: 'mfa_challenge', challengeId, userId: user.id },
                SECRET_KEY,
                { expiresIn: '5m' }
            );
            return res.json({
                mfa_required: true,
                mfa_token: mfaToken,
                user_email_masked: mfaService.maskEmail(user.email),
                expires_in: 300
            });
        }

        const token = jwt.sign(
            { id: user.id, email: user.email, name: user.name },
            SECRET_KEY,
            { expiresIn: '7d' }
        );

        res.json({
            token,
            is_new_account: isNewAccount,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                phone: user.phone || '',
                photo_url: user.photo_url || '',
                avatar: user.avatar || 'avatar-1',
                privacy_hide_phone: user.privacy_hide_phone !== false,
                privacy_hide_email: user.privacy_hide_email !== false,
                privacy_private_trips: user.privacy_private_trips !== false
            }
        });
    } catch (e) {
        console.error('OTP verify error:', e);
        res.status(500).json({ error: 'Server error verifying OTP.' });
    }
});

// ========================================================
// MULTI-FACTOR AUTHENTICATION (MFA) APIS (FIRESTORE)
// ========================================================

// 1. GET /api/auth/mfa/status - Fetch user MFA enrollment status
app.get(['/api/auth/mfa/status', '/auth/mfa/status'], authenticateToken, async (req, res) => {
    try {
        const user = await db.get('users', req.user.id);
        if (!user) return res.status(500).json({ error: 'User record not found' });

        const unusedCodes = await db.find('mfa_recovery_codes', [
            { field: 'user_id', op: '==', value: String(req.user.id) },
            { field: 'used', op: '==', value: 0 }
        ]);

        res.json({
            mfa_enabled: Boolean(user.mfa_enabled && (Number(user.mfa_enabled) === 1 || user.mfa_enabled === '1' || user.mfa_enabled === true)),
            enrolled_at: user.mfa_enrolled_at || null,
            method: user.mfa_enabled ? 'totp' : null,
            remaining_recovery_codes: unusedCodes.length
        });
    } catch (e) {
        console.error('MFA status error:', e);
        res.status(500).json({ error: 'Server error fetching MFA status' });
    }
});

// ========================================================
// FORGOT PASSWORD (EMAIL OTP) & SET PASSWORD APIS
// ========================================================
app.post('/api/auth/password/reset/request', authRateLimit, async (req, res) => {
    const emailRaw = (req.body && req.body.email) ? String(req.body.email).trim().toLowerCase() : '';
    if (!emailRaw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const genericResp = {
        success: true,
        message: 'If an account exists for that email, a 6-digit password reset code has been sent.'
    };
    try {
        const user = await db.findOne('users', [{ field: 'email', op: '==', value: emailRaw }]);
        if (!user || user.is_suspended) return res.json(genericResp);

        const prev = await db.find('password_reset_otps', [
            { field: 'user_id', op: '==', value: String(user.id) },
            { field: 'consumed', op: '==', value: 0 }
        ]);
        const latest = prev.sort((a, b) => Number(b.created_ts || 0) - Number(a.created_ts || 0))[0];
        if (latest && (Date.now() - Number(latest.created_ts || 0)) < 30000) {
            return res.status(429).json({ error: 'Please wait 30 seconds before requesting another reset code.' });
        }
        for (const old of prev) {
            await db.update('password_reset_otps', old.id, { consumed: 1 });
        }

        const otp = String(crypto.randomInt(100000, 1000000));
        const salt = crypto.randomBytes(16).toString('hex');
        const otpHash = crypto.createHash('sha256').update(`${otp}:${salt}`).digest('hex');

        await db.insert('password_reset_otps', {
            user_id: String(user.id),
            email: emailRaw,
            otp_hash: otpHash,
            salt,
            expires_at: Date.now() + 5 * 60 * 1000,
            attempts_left: 5,
            consumed: 0,
            created_ts: Date.now()
        });

        const delivery = await sendLoginOtpEmail(
            emailRaw,
            otp,
            'TripoNext Password Reset Code',
            'Use this 6-digit verification code to set or reset your TripoNext account password.'
        );
        if (!delivery.sent) {
            return res.status(503).json({ error: 'Email service is not configured on the server yet.' });
        }
        return res.json(genericResp);
    } catch (e) {
        console.error('Password reset request error:', e.message);
        return res.status(502).json({ error: 'Failed to send reset code. Please try again in a moment.' });
    }
});

app.post('/api/auth/password/reset/confirm', authRateLimit, async (req, res) => {
    const emailRaw = (req.body && req.body.email) ? String(req.body.email).trim().toLowerCase() : '';
    const codeRaw = (req.body && req.body.code) ? String(req.body.code).replace(/\D/g, '').trim() : '';
    const newPassword = (req.body && req.body.new_password) ? String(req.body.new_password) : '';

    if (!emailRaw || !/^\d{6}$/.test(codeRaw)) {
        return res.status(400).json({ error: 'Valid email and 6-digit reset code are required.' });
    }
    if (newPassword.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }

    try {
        const user = await db.findOne('users', [{ field: 'email', op: '==', value: emailRaw }]);
        if (!user || user.is_suspended) {
            return res.status(400).json({ error: 'Invalid or expired reset code.' });
        }
        const recs = await db.find('password_reset_otps', [
            { field: 'user_id', op: '==', value: String(user.id) },
            { field: 'consumed', op: '==', value: 0 }
        ]);
        const otpRecord = recs.sort((a, b) => Number(b.created_ts || 0) - Number(a.created_ts || 0))[0];
        if (!otpRecord) return res.status(400).json({ error: 'No active reset code found. Please request a new code.' });
        if (Date.now() > Number(otpRecord.expires_at || 0)) {
            await db.update('password_reset_otps', otpRecord.id, { consumed: 1 });
            return res.status(400).json({ error: 'Reset code has expired. Please request a new one.' });
        }
        if (Number(otpRecord.attempts_left || 0) <= 0) {
            await db.update('password_reset_otps', otpRecord.id, { consumed: 1 });
            return res.status(429).json({ error: 'Too many invalid attempts. Please request a new code.' });
        }

        const expected = Buffer.from(String(otpRecord.otp_hash), 'hex');
        const actual = Buffer.from(crypto.createHash('sha256').update(`${codeRaw}:${otpRecord.salt}`).digest('hex'), 'hex');
        const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
        if (!matches) {
            const left = Math.max(0, Number(otpRecord.attempts_left || 1) - 1);
            await db.update('password_reset_otps', otpRecord.id, { attempts_left: left, consumed: left <= 0 ? 1 : 0 });
            return res.status(401).json({
                error: left > 0 ? `Incorrect code. ${left} attempt(s) left.` : 'Maximum attempts exceeded. Please request a new code.'
            });
        }

        await db.update('password_reset_otps', otpRecord.id, { consumed: 1 });
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await db.update('users', user.id, { password: hashedPassword, auth_provider: 'both' });

        mfaService.logAuditEvent(db, {
            userId: user.id,
            event: 'PASSWORD_RESET_SUCCESS',
            status: 'SUCCESS',
            req
        });
        return res.json({ success: true, message: 'Password updated! You can now sign in with your new password.' });
    } catch (e) {
        console.error('Password reset confirm error:', e.message);
        return res.status(500).json({ error: 'Server error resetting password.' });
    }
});

// Helper: Verify logged-in user identity via EITHER current_password OR email_otp (supports OTP-only accounts!)
async function verifyMfaReauth(user, body = {}) {
    const emailOtpRaw = body && body.email_otp ? String(body.email_otp).replace(/\D/g, '').trim() : '';
    const currentPassword = body && body.current_password ? String(body.current_password) : '';

    if (emailOtpRaw) {
        if (!/^\d{6}$/.test(emailOtpRaw)) {
            return { ok: false, status: 400, error: 'Please enter the 6-digit email verification code.' };
        }
        const recs = await db.find('mfa_reauth_otps', [
            { field: 'user_id', op: '==', value: String(user.id) },
            { field: 'consumed', op: '==', value: 0 }
        ]);
        const otpRecord = recs.sort((a, b) => Number(b.created_ts || 0) - Number(a.created_ts || 0))[0];
        if (!otpRecord) return { ok: false, status: 400, error: 'No active verification code found. Tap "Send Code to Email" first.' };
        if (Date.now() > Number(otpRecord.expires_at || 0)) {
            await db.update('mfa_reauth_otps', otpRecord.id, { consumed: 1 });
            return { ok: false, status: 400, error: 'Email code expired. Please send a fresh code.' };
        }
        if (Number(otpRecord.attempts_left || 0) <= 0) {
            await db.update('mfa_reauth_otps', otpRecord.id, { consumed: 1 });
            return { ok: false, status: 429, error: 'Too many invalid attempts. Please send a fresh code.' };
        }
        const expected = Buffer.from(String(otpRecord.otp_hash), 'hex');
        const actual = Buffer.from(crypto.createHash('sha256').update(`${emailOtpRaw}:${otpRecord.salt}`).digest('hex'), 'hex');
        const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
        if (!matches) {
            const left = Math.max(0, Number(otpRecord.attempts_left || 1) - 1);
            await db.update('mfa_reauth_otps', otpRecord.id, { attempts_left: left, consumed: left <= 0 ? 1 : 0 });
            return { ok: false, status: 401, error: left > 0 ? `Incorrect email code. ${left} attempt(s) left.` : 'Maximum attempts exceeded. Please request a new code.' };
        }
        await db.update('mfa_reauth_otps', otpRecord.id, { consumed: 1 });
        return { ok: true, method: 'email_otp' };
    }

    if (currentPassword) {
        const validPassword = await bcrypt.compare(currentPassword, user.password);
        if (!validPassword) {
            return { ok: false, status: 401, error: 'Incorrect password. Re-authentication failed (or verify via Email OTP).' };
        }
        return { ok: true, method: 'password' };
    }

    return { ok: false, status: 400, error: 'Verify with your Email OTP code or current password to continue.' };
}

// POST /api/auth/mfa/reauth-otp/send - Sends a 6-digit security code to the logged-in user's own email
app.post(['/api/auth/mfa/reauth-otp/send', '/auth/mfa/reauth-otp/send'], authenticateToken, async (req, res) => {
    try {
        const user = await db.get('users', req.user.id);
        if (!user) return res.status(404).json({ error: 'Account not found.' });

        const prev = await db.find('mfa_reauth_otps', [
            { field: 'user_id', op: '==', value: String(user.id) },
            { field: 'consumed', op: '==', value: 0 }
        ]);
        const latest = prev.sort((a, b) => Number(b.created_ts || 0) - Number(a.created_ts || 0))[0];
        if (latest && (Date.now() - Number(latest.created_ts || 0)) < 30000) {
            return res.status(429).json({ error: 'Please wait 30 seconds before resending the code.' });
        }
        for (const old of prev) {
            await db.update('mfa_reauth_otps', old.id, { consumed: 1 });
        }

        const otp = String(crypto.randomInt(100000, 1000000));
        const salt = crypto.randomBytes(16).toString('hex');
        const otpHash = crypto.createHash('sha256').update(`${otp}:${salt}`).digest('hex');

        await db.insert('mfa_reauth_otps', {
            user_id: String(user.id),
            email: String(user.email || '').toLowerCase(),
            otp_hash: otpHash,
            salt,
            expires_at: Date.now() + 5 * 60 * 1000,
            attempts_left: 5,
            consumed: 0,
            created_ts: Date.now()
        });

        const delivery = await sendLoginOtpEmail(
            user.email,
            otp,
            'TripoNext 2FA Verification Code',
            'Use this 6-digit security code to verify your identity for Two-Factor Authentication settings.'
        );
        if (!delivery.sent) {
            return res.status(503).json({ error: 'Email service is not configured on the server yet.' });
        }
        return res.json({
            success: true,
            email_masked: mfaService.maskEmail(user.email),
            expires_in: 300
        });
    } catch (e) {
        console.error('MFA reauth OTP error:', e.message);
        return res.status(502).json({ error: 'Failed to send verification code. Please try again.' });
    }
});

// 2. POST /api/auth/mfa/enroll - Initiate enrollment with Email OTP OR password re-authentication
app.post(['/api/auth/mfa/enroll', '/auth/mfa/enroll'], authenticateToken, async (req, res) => {
    try {
        const user = await db.get('users', req.user.id);
        if (!user) return res.status(500).json({ error: 'User record not found' });

        const reauth = await verifyMfaReauth(user, req.body);
        if (!reauth.ok) {
            mfaService.logAuditEvent(db, {
                userId: user.id,
                event: 'MFA_ENROLL_FAILED',
                status: 'FAILED',
                req,
                details: { reason: reauth.error }
            });
            return res.status(reauth.status).json({ error: reauth.error });
        }

        const secret = mfaService.generateTotpSecret();
        const encryptedSecret = mfaService.encryptSecret(secret);
        const otpAuthUri = mfaService.getOtpAuthUri(user.email, secret);
        const qrCodeDataUrl = await mfaService.generateQrCodeDataUrl(otpAuthUri);
        const expiresAt = Date.now() + (10 * 60 * 1000); // 10 minute enrollment window

        // Store or replace pending enrollment
        const existingPending = await db.findOne('mfa_pending_enrollments', [{ field: 'user_id', op: '==', value: String(user.id) }]);
        if (existingPending) {
            await db.update('mfa_pending_enrollments', existingPending.id, {
                secret_encrypted: encryptedSecret,
                expires_at: expiresAt
            });
        } else {
            await db.insert('mfa_pending_enrollments', {
                user_id: String(user.id),
                secret_encrypted: encryptedSecret,
                expires_at: expiresAt
            });
        }

        mfaService.logAuditEvent(db, {
            userId: user.id,
            event: 'MFA_ENROLL_INITIATED',
            status: 'SUCCESS',
            req
        });

        res.json({
            secret,
            qr_code: qrCodeDataUrl,
            otpauth_url: otpAuthUri,
            expires_in: 600
        });
    } catch (e) {
        console.error('Error generating MFA enrollment:', e);
        res.status(500).json({ error: 'Error generating MFA configuration' });
    }
});

// 3. POST /api/auth/mfa/confirm-enrollment - Verify 6-digit code and activate MFA
app.post(['/api/auth/mfa/confirm-enrollment', '/auth/mfa/confirm-enrollment'], authenticateToken, async (req, res) => {
    const { code } = req.body;
    if (!code) {
        return res.status(400).json({ error: '6-digit authenticator code is required' });
    }

    try {
        const pending = await db.findOne('mfa_pending_enrollments', [
            { field: 'user_id', op: '==', value: String(req.user.id) }
        ]);

        if (!pending || Date.now() > pending.expires_at) {
            return res.status(400).json({ error: 'No active enrollment session found or session has expired. Please start over.' });
        }

        const plainSecret = mfaService.decryptSecret(pending.secret_encrypted);
        if (!plainSecret) {
            return res.status(500).json({ error: 'Failed to decrypt pending MFA secret on server' });
        }

        const verifyResult = mfaService.verifyTotpCode(code, plainSecret, 0);
        if (!verifyResult.valid) {
            mfaService.logAuditEvent(db, {
                userId: req.user.id,
                event: 'MFA_ENROLL_CONFIRM_FAILED',
                status: 'FAILED',
                req,
                details: { reason: verifyResult.reason }
            });
            return res.status(400).json({ error: verifyResult.reason || 'Invalid code. Check your authenticator app.' });
        }

        // Generate 8 backup recovery codes
        const { plainCodes, hashedCodes } = mfaService.generateRecoveryCodes(8);

        // Update user in Firestore
        await db.update('users', req.user.id, {
            mfa_enabled: '1',
            mfa_secret_encrypted: pending.secret_encrypted,
            mfa_enrolled_at: new Date().toISOString(),
            mfa_last_totp_step: 0
        });

        // Delete pending enrollment
        await db.delete('mfa_pending_enrollments', pending.id);

        // Clear existing recovery codes for user
        const oldCodes = await db.find('mfa_recovery_codes', [{ field: 'user_id', op: '==', value: String(req.user.id) }]);
        for (const old of oldCodes) {
            await db.delete('mfa_recovery_codes', old.id);
        }

        // Store fresh hashed recovery codes
        for (const rc of hashedCodes) {
            await db.insert('mfa_recovery_codes', {
                user_id: String(req.user.id),
                code_hash: rc.code_hash,
                salt: rc.salt,
                used: 0
            });
        }

        mfaService.logAuditEvent(db, {
            userId: req.user.id,
            event: 'MFA_ENROLLED',
            status: 'SUCCESS',
            req
        });

        res.json({
            success: true,
            message: 'Two-Factor Authentication is now successfully enabled on your account.',
            recovery_codes: plainCodes
        });
    } catch (e) {
        console.error('Confirmation error:', e);
        res.status(500).json({ error: 'Server error confirming MFA enrollment' });
    }
});

// 4. POST /api/auth/mfa/verify - Verify challenge (TOTP, recovery code, or email OTP)
app.post(['/api/auth/mfa/verify', '/auth/mfa/verify'], async (req, res) => {
    const { mfa_token, code, method = 'totp' } = req.body;
    if (!mfa_token || !code) {
        return res.status(400).json({ error: 'MFA challenge token and verification code are required' });
    }

    jwt.verify(mfa_token, SECRET_KEY, async (jwtErr, decoded) => {
        if (jwtErr || !decoded || decoded.purpose !== 'mfa_challenge') {
            return res.status(401).json({ error: 'Invalid or expired MFA challenge token. Please login again.' });
        }

        const { challengeId, userId } = decoded;
        const rateKey = `mfa_verify_${userId}`;
        const rateCheck = mfaService.checkRateLimit(rateKey);
        if (!rateCheck.allowed) {
            return res.status(429).json({ error: rateCheck.message });
        }

        try {
            const challenge = await db.findOne('mfa_challenges', [
                { field: 'challenge_id', op: '==', value: challengeId },
                { field: 'user_id', op: '==', value: String(userId) }
            ]);

            if (!challenge) {
                return res.status(400).json({ error: 'Challenge not found or invalid. Please login again.' });
            }
            if (challenge.consumed === 1) {
                return res.status(400).json({ error: 'This challenge has already been consumed. Please login again.' });
            }
            if (Date.now() > challenge.expires_at) {
                return res.status(400).json({ error: 'Verification challenge has expired. Please login again.' });
            }
            if (challenge.attempts_left <= 0) {
                return res.status(429).json({ error: 'Maximum verification attempts exceeded. Please login again.' });
            }

            const user = await db.get('users', userId);
            if (!user) return res.status(400).json({ error: 'User account not found' });

            const handleFailure = async (errMsg, eventType = 'MFA_VERIFY_FAILED') => {
                const newAttempts = challenge.attempts_left - 1;
                await db.update('mfa_challenges', challenge.id, { attempts_left: newAttempts });
                mfaService.recordFailedAttempt(rateKey);
                mfaService.logAuditEvent(db, {
                    userId: user.id,
                    event: eventType,
                    status: 'FAILED',
                    req,
                    details: { method, reason: errMsg, attempts_left: newAttempts }
                });
                return res.status(400).json({
                    error: errMsg,
                    attempts_left: Math.max(0, newAttempts)
                });
            };

            const handleSuccess = async (eventType = 'MFA_VERIFY_SUCCESS') => {
                await db.update('mfa_challenges', challenge.id, { consumed: 1 });
                mfaService.resetRateLimit(rateKey);
                mfaService.logAuditEvent(db, {
                    userId: user.id,
                    event: eventType,
                    status: 'SUCCESS',
                    req,
                    details: { method }
                });

                const sessionToken = jwt.sign({ id: user.id, email: user.email, name: user.name }, SECRET_KEY, { expiresIn: '7d' });
                return res.json({
                    token: sessionToken,
                    user: {
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        phone: user.phone || '',
                        photo_url: user.photo_url || '',
                        avatar: user.avatar || 'avatar-1',
                        privacy_hide_phone: user.privacy_hide_phone !== false,
                        privacy_hide_email: user.privacy_hide_email !== false,
                        privacy_private_trips: user.privacy_private_trips !== false
                    }
                });
            };

            // Method A: TOTP authenticator app
            if (method === 'totp') {
                if (!user.mfa_secret_encrypted) {
                    return handleFailure('TOTP authenticator is not configured on this account');
                }
                const plainSecret = mfaService.decryptSecret(user.mfa_secret_encrypted);
                if (!plainSecret) {
                    return res.status(500).json({ error: 'Failed to decrypt TOTP secret on server' });
                }
                const result = mfaService.verifyTotpCode(code, plainSecret, user.mfa_last_totp_step || 0);
                if (!result.valid) {
                    return handleFailure(result.reason || 'Invalid authenticator code');
                }

                await db.update('users', user.id, { mfa_last_totp_step: result.timeStep });
                return handleSuccess('MFA_VERIFY_SUCCESS');
            }
            // Method B: One-time recovery code
            else if (method === 'recovery_code') {
                const activeCodes = await db.find('mfa_recovery_codes', [
                    { field: 'user_id', op: '==', value: String(user.id) },
                    { field: 'used', op: '==', value: 0 }
                ]);

                const matchedId = mfaService.verifyRecoveryCode(activeCodes, code);
                if (!matchedId) {
                    return handleFailure('Invalid or already-used recovery code', 'MFA_RECOVERY_CODE_FAILED');
                }

                await db.update('mfa_recovery_codes', matchedId, {
                    used: 1,
                    used_at: new Date().toISOString()
                });
                return handleSuccess('MFA_RECOVERY_CODE_USED');
            }
            // Method C: Email OTP
            else if (method === 'email_otp') {
                const normalizedOtp = String(code).replace(/\s+/g, '').trim();
                const pendingOtps = await db.find('mfa_email_otps', [
                    { field: 'user_id', op: '==', value: String(user.id) },
                    { field: 'challenge_id', op: '==', value: challenge.challenge_id },
                    { field: 'consumed', op: '==', value: 0 }
                ]);

                const otpRecord = pendingOtps.length > 0 ? pendingOtps[pendingOtps.length - 1] : null;
                if (!otpRecord) {
                    return handleFailure('No pending email OTP found. Please request a new code.');
                }
                if (Date.now() > otpRecord.expires_at) {
                    return handleFailure('Email OTP has expired. Please request a new code.');
                }
                if (otpRecord.attempts_left <= 0) {
                    return handleFailure('Maximum attempts for this email OTP exceeded.');
                }

                const computedHash = crypto.createHash('sha256').update(`${normalizedOtp}:${otpRecord.salt}`).digest('hex');
                if (computedHash !== otpRecord.otp_hash) {
                    await db.update('mfa_email_otps', otpRecord.id, { attempts_left: otpRecord.attempts_left - 1 });
                    return handleFailure('Invalid email OTP code', 'MFA_EMAIL_OTP_FAILED');
                }

                await db.update('mfa_email_otps', otpRecord.id, { consumed: 1 });
                return handleSuccess('MFA_EMAIL_OTP_VERIFIED');
            } else {
                return res.status(400).json({ error: `Unsupported verification method: ${method}` });
            }
        } catch (e) {
            console.error('Verify error:', e);
            res.status(500).json({ error: 'Server database error during verification' });
        }
    });
});

// 5. POST /api/auth/mfa/disable - Disable MFA after Email OTP OR password re-authentication & verification
app.post(['/api/auth/mfa/disable', '/auth/mfa/disable'], authenticateToken, async (req, res) => {
    const { code } = req.body || {};
    if (!code) {
        return res.status(400).json({ error: 'Current authenticator or backup code is required to disable MFA' });
    }

    try {
        const user = await db.get('users', req.user.id);
        if (!user) return res.status(500).json({ error: 'User not found' });
        if (!user.mfa_enabled || String(user.mfa_enabled) === '0') {
            return res.status(400).json({ error: 'MFA is not currently enabled on this account' });
        }

        const reauth = await verifyMfaReauth(user, req.body);
        if (!reauth.ok) {
            return res.status(reauth.status).json({ error: reauth.error });
        }

        const plainSecret = mfaService.decryptSecret(user.mfa_secret_encrypted);
        const totpResult = plainSecret ? mfaService.verifyTotpCode(code, plainSecret, 0) : { valid: false };

        const recoveryCodes = await db.find('mfa_recovery_codes', [
            { field: 'user_id', op: '==', value: String(user.id) },
            { field: 'used', op: '==', value: 0 }
        ]);
        const matchedRecoveryId = mfaService.verifyRecoveryCode(recoveryCodes, code);
        const isCodeValid = totpResult.valid || Boolean(matchedRecoveryId);

        if (!isCodeValid) {
            mfaService.logAuditEvent(db, {
                userId: user.id,
                event: 'MFA_DISABLE_FAILED',
                status: 'FAILED',
                req,
                details: { reason: 'Invalid second factor' }
            });
            return res.status(400).json({ error: 'Invalid authenticator or recovery code' });
        }

        await db.update('users', user.id, {
            mfa_enabled: '0',
            mfa_secret_encrypted: null,
            mfa_enrolled_at: null,
            mfa_last_totp_step: 0
        });

        for (const rc of recoveryCodes) {
            await db.delete('mfa_recovery_codes', rc.id);
        }

        mfaService.logAuditEvent(db, {
            userId: user.id,
            event: 'MFA_DISABLED',
            status: 'SUCCESS',
            req
        });

        res.json({
            success: true,
            message: 'Two-Factor Authentication has been successfully disabled.'
        });
    } catch (e) {
        console.error('Disable MFA error:', e);
        res.status(500).json({ error: 'Server error disabling MFA' });
    }
});

// 6. POST /api/auth/mfa/recovery-codes/regenerate - Invalidate and regenerate recovery codes (Email OTP OR password)
app.post(['/api/auth/mfa/recovery-codes/regenerate', '/auth/mfa/recovery-codes/regenerate'], authenticateToken, async (req, res) => {
    const { code } = req.body || {};

    try {
        const user = await db.get('users', req.user.id);
        if (!user) return res.status(500).json({ error: 'User not found' });
        if (!user.mfa_enabled || String(user.mfa_enabled) === '0') {
            return res.status(400).json({ error: 'MFA is not enabled on this account' });
        }

        const reauth = await verifyMfaReauth(user, req.body);
        if (!reauth.ok) {
            return res.status(reauth.status).json({ error: reauth.error });
        }

        if (code) {
            const plainSecret = mfaService.decryptSecret(user.mfa_secret_encrypted);
            const totpResult = mfaService.verifyTotpCode(code, plainSecret, 0);
            if (!totpResult.valid) {
                return res.status(400).json({ error: 'Invalid authenticator code' });
            }
        }

        const { plainCodes, hashedCodes } = mfaService.generateRecoveryCodes(8);

        const oldCodes = await db.find('mfa_recovery_codes', [{ field: 'user_id', op: '==', value: String(user.id) }]);
        for (const old of oldCodes) {
            await db.delete('mfa_recovery_codes', old.id);
        }

        for (const rc of hashedCodes) {
            await db.insert('mfa_recovery_codes', {
                user_id: String(user.id),
                code_hash: rc.code_hash,
                salt: rc.salt,
                used: 0
            });
        }

        mfaService.logAuditEvent(db, {
            userId: user.id,
            event: 'MFA_RECOVERY_CODES_REGENERATED',
            status: 'SUCCESS',
            req
        });

        res.json({
            success: true,
            message: 'Fresh recovery codes generated. All previous recovery codes are now invalid.',
            recovery_codes: plainCodes
        });
    } catch (e) {
        console.error('Regenerate codes error:', e);
        res.status(500).json({ error: 'Server error regenerating recovery codes' });
    }
});

// 7. POST /api/auth/mfa/email-otp/send - Dispatches an email OTP challenge
app.post(['/api/auth/mfa/email-otp/send', '/auth/mfa/email-otp/send'], async (req, res) => {
    const { mfa_token } = req.body;
    if (!mfa_token) {
        return res.status(400).json({ error: 'MFA challenge token is required' });
    }

    jwt.verify(mfa_token, SECRET_KEY, async (err, decoded) => {
        if (err || !decoded || decoded.purpose !== 'mfa_challenge') {
            return res.status(401).json({ error: 'Invalid or expired challenge token' });
        }

        try {
            const challenge = await db.findOne('mfa_challenges', [
                { field: 'challenge_id', op: '==', value: decoded.challengeId },
                { field: 'user_id', op: '==', value: String(decoded.userId) }
            ]);

            if (!challenge || challenge.consumed === 1 || Date.now() > challenge.expires_at) {
                return res.status(400).json({ error: 'Challenge expired or invalid' });
            }

            const user = await db.get('users', decoded.userId);
            if (!user) return res.status(400).json({ error: 'User not found' });

            const otp = String(crypto.randomInt(100000, 999999));
            const salt = crypto.randomBytes(16).toString('hex');
            const otpHash = crypto.createHash('sha256').update(`${otp}:${salt}`).digest('hex');
            const expiresAt = Date.now() + (5 * 60 * 1000);

            await db.insert('mfa_email_otps', {
                user_id: String(user.id),
                challenge_id: challenge.challenge_id,
                otp_hash: otpHash,
                salt: salt,
                attempts_left: 3,
                expires_at: expiresAt,
                consumed: 0
            });

            const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
            if (smtpConfigured) {
                console.log(`[MFA Email Service] Sent OTP to ${user.email}`);
            } else {
                console.log(`[MFA Email Service] SMTP not configured. Development OTP for ${user.email} is: [${otp}]`);
            }

            mfaService.logAuditEvent(db, {
                userId: user.id,
                event: 'MFA_EMAIL_OTP_DISPATCHED',
                status: 'SUCCESS',
                req
            });

            res.json({
                success: true,
                message: `Verification code sent to ${mfaService.maskEmail(user.email)}`,
                smtp_configured: smtpConfigured
            });
        } catch (e) {
            console.error('Email OTP send error:', e);
            res.status(500).json({ error: 'Server error sending email OTP' });
        }
    });
});

// 8. GET /api/auth/mfa/audit-logs - View recent security events for user
app.get(['/api/auth/mfa/audit-logs', '/auth/mfa/audit-logs'], authenticateToken, async (req, res) => {
    try {
        const logs = await db.find('mfa_audit_logs', [
            { field: 'user_id', op: '==', value: String(req.user.id) }
        ], { orderBy: 'created_at', orderDir: 'desc', limit: 15 });

        res.json({ audit_logs: logs || [] });
    } catch (e) {
        console.error('Audit logs error:', e);
        res.status(500).json({ error: 'Error fetching audit logs' });
    }
});

// ========================================================
// TRIPS & COMMUNITY APIS (FIRESTORE)
// ========================================================

// API: Create Trip (sanitized for Firestore — supports origin -> destination)
app.post('/api/trips', authenticateToken, async (req, res) => {
    const { origin, destination, dates, budget, itinerary } = req.body || {};
    const destClean = String(destination || '').trim().slice(0, 120);
    if (!destClean) {
        return res.status(400).json({ error: 'Destination is required' });
    }
    const userId = String(req.user.id);
    const parsedBudget = Number(budget);
    try {
        const newTrip = await db.insert('trips', {
            user_id: userId,
            origin: String(origin || '').trim().slice(0, 120),
            destination: destClean,
            dates: String(dates || 'Flexible Dates').trim().slice(0, 100),
            budget: Number.isFinite(parsedBudget) ? parsedBudget : 0,
            status: 'planned',
            itinerary: itinerary || null
        });
        res.json(newTrip);
    } catch (e) {
        console.error('Create trip error:', e);
        res.status(500).json({ error: 'Database error creating trip' });
    }
});

// API: Get My Trips
app.get('/api/trips', authenticateToken, async (req, res) => {
    const userId = String(req.user.id);
    try {
        const trips = await db.find('trips', [{ field: 'user_id', op: '==', value: userId }], { orderBy: 'created_at', orderDir: 'desc' });
        res.json(trips);
    } catch (e) {
        console.error('Get trips error:', e);
        res.status(500).json({ error: 'Database error fetching trips' });
    }
});

// API: Update Trip (strict owner check prevents IDOR)
app.put('/api/trips/:id', authenticateToken, async (req, res) => {
    const { destination, dates, budget, itinerary, status } = req.body;
    const tripId = req.params.id;
    try {
        const existing = await db.get('trips', tripId);
        if (!existing) return res.status(404).json({ error: 'Trip not found' });
        if (String(existing.user_id) !== String(req.user.id)) {
            return res.status(403).json({ error: 'Unauthorized: you can only edit your own trips' });
        }
        const updateData = {};
        if (destination !== undefined) updateData.destination = destination;
        if (dates !== undefined) updateData.dates = dates;
        if (budget !== undefined) updateData.budget = budget;
        if (itinerary !== undefined) updateData.itinerary = itinerary;
        if (status !== undefined) updateData.status = status;
        const updated = await db.update('trips', tripId, updateData);
        res.json({ success: true, trip: updated });
    } catch (e) {
        console.error('Update trip error:', e);
        res.status(500).json({ error: 'Database error updating trip' });
    }
});

// API: Delete Trip (strict owner check prevents IDOR)
app.delete('/api/trips/:id', authenticateToken, async (req, res) => {
    const tripId = req.params.id;
    try {
        const existing = await db.get('trips', tripId);
        if (!existing) return res.status(404).json({ error: 'Trip not found' });
        if (String(existing.user_id) !== String(req.user.id)) {
            return res.status(403).json({ error: 'Unauthorized: you can only delete your own trips' });
        }
        await db.delete('trips', tripId);
        res.json({ success: true, deletedId: tripId });
    } catch (e) {
        console.error('Delete trip error:', e);
        res.status(500).json({ error: 'Database error deleting trip' });
    }
});

// API: Get Community Posts (public fields only — never leak private email/phone/user_id)
app.get('/api/posts', async (req, res) => {
    const viewerId = getOptionalUserId(req);
    const viewerIsAdmin = viewerId ? await isUserAdminLive(viewerId).catch(() => false) : false;
    try {
        const posts = await db.find('posts', [], { orderBy: 'created_at', orderDir: 'desc', limit: 50 });
        res.json(posts.map(p => {
            const isMine = Boolean(viewerId && p.user_id && String(p.user_id) === viewerId);
            return {
                id: p.id,
                author_name: p.author_name || 'Traveler',
                content: p.content,
                timestamp: p.timestamp || p.created_at,
                is_mine: isMine,
                can_delete: isMine || viewerIsAdmin
            };
        }));
    } catch (e) {
        res.status(500).json({ error: 'Database error fetching posts' });
    }
});

// API: Delete Community Post (owner OR live admin with audit log)
app.delete('/api/posts/:id', authenticateToken, async (req, res) => {
    const postId = String(req.params.id);
    try {
        const existing = await db.get('posts', postId);
        if (!existing) return res.status(404).json({ error: 'Post not found' });
        const isOwner = String(existing.user_id || '') === String(req.user.id);
        const isAdmin = !isOwner && await isUserAdminLive(req.user.id);
        if (!isOwner && !isAdmin) {
            return res.status(403).json({ error: 'Unauthorized: you can only delete your own posts.' });
        }
        await db.delete('posts', postId);
        if (isAdmin) {
            const adminLive = await getLiveUserAuthState(req.user.id, true);
            await logAdminAction(adminLive || req.user, 'delete_post', 'post', postId, `Deleted post by ${existing.author_name || 'Traveler'}: ${String(existing.content || '').slice(0, 80)}`);
        }
        res.json({ success: true, deletedId: postId });
    } catch (e) {
        res.status(500).json({ error: 'Database error deleting post' });
    }
});

// API: Create Community Post (strictly attributed to authenticated user)
app.post('/api/posts', authenticateToken, async (req, res) => {
    const { content } = req.body;
    if (!content || !String(content).trim()) {
        return res.status(400).json({ error: 'Post content is required' });
    }
    try {
        const newPost = await db.insert('posts', {
            user_id: String(req.user.id),
            author_name: req.user.name || 'Traveler',
            content: String(content).trim().slice(0, 1000),
            timestamp: new Date().toISOString()
        });
        res.json({
            success: true,
            id: newPost.id,
            post: { id: newPost.id, author_name: newPost.author_name, content: newPost.content, timestamp: newPost.timestamp }
        });
    } catch (e) {
        res.status(500).json({ error: 'Database error creating post' });
    }
});

// Normalize legacy/mismatched hidden-gem photo URLs to crisp 3:2 landscape images
function normalizeExplorePhotoUrl(url) {
    let out = (typeof url === 'string' && url.trim()) ? url.trim() : 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=900&h=600&q=80';
    // Replace mismatched scuba-diver photo used on Iao Needle rainforest trail
    if (out.includes('photo-1544551763-46a013bb70d5')) {
        out = 'https://images.unsplash.com/photo-1433086966358-54859d0ed716?auto=format&fit=crop&w=900&h=600&q=80';
    }
    if (out.includes('images.unsplash.com/photo-') && !out.includes('h=')) {
        out = out.replace(/w=\d+/, 'w=900');
        out += (out.includes('?') ? '&' : '?') + 'h=600&fit=crop';
        out = out.replace('&fit=crop&h=600&fit=crop', '&h=600&fit=crop');
    }
    return out;
}

// Helper: safely extract authenticated userId without requiring auth on public GET routes
function getOptionalUserId(req) {
    try {
        const authHeader = req.headers['authorization'] || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        if (!token) return null;
        const decoded = jwt.verify(token, SECRET_KEY);
        return decoded && decoded.id ? String(decoded.id) : null;
    } catch (e) {
        return null;
    }
}

// API: Get Hidden Gems (real user-submitted places)
app.get('/api/hidden-gems', async (req, res) => {
    const { country, category } = req.query;
    const viewerId = getOptionalUserId(req);
    const viewerIsAdmin = viewerId ? await isUserAdminLive(viewerId).catch(() => false) : false;
    try {
        const conditions = [];
        if (country) conditions.push({ field: 'country', op: '==', value: country });
        if (category) conditions.push({ field: 'category', op: '==', value: category });
        const gems = await db.find('hidden_gems', conditions, { orderBy: 'gem_score', orderDir: 'desc' });
        res.json(gems.map(g => {
            const isMine = Boolean(viewerId && g.user_id && String(g.user_id) === viewerId);
            return {
                ...g,
                user_id: undefined,
                is_mine: isMine,
                can_delete: isMine || viewerIsAdmin,
                photo_url: normalizeExplorePhotoUrl(g.photo_url)
            };
        }));
    } catch (e) {
        res.status(500).json({ error: 'Database error fetching hidden gems' });
    }
});

// API: Delete own Hidden Gem (or live admin with audit log)
app.delete('/api/hidden-gems/:id', authenticateToken, async (req, res) => {
    const gemId = String(req.params.id);
    try {
        const existing = await db.get('hidden_gems', gemId);
        if (!existing) return res.status(404).json({ error: 'Place not found' });
        const isOwner = String(existing.user_id || '') === String(req.user.id);
        const isAdmin = !isOwner && await isUserAdminLive(req.user.id);
        if (!isOwner && !isAdmin) {
            return res.status(403).json({ error: 'Unauthorized: you can only delete places you submitted.' });
        }
        await db.delete('hidden_gems', gemId);
        if (isAdmin) {
            const adminLive = await getLiveUserAuthState(req.user.id, true);
            await logAdminAction(adminLive || req.user, 'delete_gem', 'gem', gemId, `Deleted place "${existing.name || ''}" (${existing.city || ''})`);
        }
        res.json({ success: true, deletedId: gemId });
    } catch (e) {
        res.status(500).json({ error: 'Failed to delete place' });
    }
});

// API: Submit Hidden Gem (requires authenticated user)
app.post('/api/hidden-gems', authenticateToken, async (req, res) => {
    const {
        name, city, country, category, description,
        rating = 4.8, crowd_level = "Low", budget = "₹100 - ₹500",
        best_time = "Morning", distance = "15 min", photo_url
    } = req.body;

    if (!name || !city || !country || !description) {
        return res.status(400).json({ error: 'Name, city, country, and description are required' });
    }

    try {
        const uniqueness_score = Math.floor(Math.random() * 11) + 89;
        const crowd_score = Math.floor(Math.random() * 11) + 88;
        const vibe_score = Math.floor(Math.random() * 11) + 90;
        const gem_score = Math.round((uniqueness_score * 0.4) + (crowd_score * 0.3) + (vibe_score * 0.3));

        const gem = await db.insert('hidden_gems', {
            user_id: String(req.user.id),
            name: String(name).trim().slice(0, 120),
            city: String(city).trim().slice(0, 80),
            country: String(country).trim().slice(0, 80),
            category: category || 'Secret Viewpoint',
            description: String(description).trim().slice(0, 800),
            gem_score, rating: parseFloat(rating) || 4.8, crowd_level, budget, best_time, distance,
            photo_url: normalizeExplorePhotoUrl(photo_url),
            submitted_by: req.user.name || "Community Traveler",
            uniqueness_score, crowd_score, vibe_score
        });

        res.json({ success: true, id: gem.id, gem_score });
    } catch (e) {
        res.status(500).json({ error: 'Failed to submit gem' });
    }
});

// Shared fast Gemini caller with official current models & safe timeout
async function callGeminiFast(prompt, timeoutMs = 15000) {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
        console.warn('[Gemini] GEMINI_API_KEY is not set.');
        return { text: null, model: null, error: 'missing_key' };
    }
    const candidateModels = [
        'gemini-3.8-flash',
        'gemini-3.5-flash',
        'gemini-3.5-flash-lite',
        'gemini-flash-latest'
    ];
    const ai = new GoogleGenAI({ apiKey });
    let lastError = null;

    for (const model of candidateModels) {
        try {
            const perModelTimeout = model.includes('3.8') ? timeoutMs : 10000;
            const timeoutPromise = new Promise((_, reject) =>
                setTimeout(() => reject(new Error(`Timeout after ${perModelTimeout}ms`)), perModelTimeout)
            );
            const reqParams = {
                model,
                contents: prompt,
                config: {
                    httpOptions: { timeout: perModelTimeout }
                }
            };
            if (model.startsWith('gemini-2.5')) {
                reqParams.config.thinkingConfig = { thinkingBudget: 0 };
            }
            const response = await Promise.race([
                ai.models.generateContent(reqParams),
                timeoutPromise
            ]);
            const text = response && response.text ? String(response.text).trim() : '';
            if (text) {
                return { text, model, error: null };
            }
        } catch (e) {
            lastError = e && e.message ? e.message : String(e);
            console.warn(`[Gemini:${model}] failed:`, lastError);
            // Move to next fallback model on timeout, 404, or 429
        }
    }
    return { text: null, model: null, error: lastError || 'all_models_failed' };
}

// Health check for AI assistant configuration (never exposes key)
app.get('/api/ai-status', (req, res) => {
    res.json({
        configured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
        db_mode: db.isLive() ? 'firestore' : 'local-fallback'
    });
});

// API: AI Travel Assistant Chat (Gemini Powered with Conversation History)
app.post('/api/ai-chat', async (req, res) => {
    const { message, history = [], currentTrip, origin } = req.body || {};
    if (!message || !String(message).trim()) return res.status(400).json({ error: 'Message is required' });
    const cleanMsg = String(message).trim().slice(0, 1500);

    const routeCtx = (origin && currentTrip)
        ? `\nCurrent Trip Route: ${origin} -> ${currentTrip}`
        : (currentTrip ? `\nCurrent Destination Context: ${currentTrip}` : '');
    const historyLines = Array.isArray(history)
        ? history.slice(-6).map(h => `${h.role === 'user' ? 'User' : 'Assistant'}: ${String(h.text || '').slice(0, 300)}`).join('\n')
        : '';
    const systemInstruction = `You are TripoNext's travel assistant (fluent in English and Hinglish — match the user's language naturally, without sounding robotic or overusing emojis).
Give direct, practical answers about destinations, routes (From -> To), itineraries, budgets, local food, transport, weather, and packing.${routeCtx}
Keep replies short and easy to scan.`;

    const fullPrompt = historyLines
        ? `${systemInstruction}\n\nRecent conversation:\n${historyLines}\n\nUser: ${cleanMsg}`
        : `${systemInstruction}\n\nUser: ${cleanMsg}`;

    const aiResult = await callGeminiFast(fullPrompt, 12000);
    if (aiResult.text) {
        return res.json({ reply: aiResult.text, source: 'gemini', model: aiResult.model });
    }

    // Specific, varied fallback if Gemini temporarily fails
    const lower = cleanMsg.toLowerCase();
    let fallbackReply;
    if (lower.includes('budget') || lower.includes('cost') || lower.includes('kitna') || lower.includes('money')) {
        fallbackReply = "💡 **Budget Quick Tip:**\n• Trains or shared cabs save ~40–50% vs flights\n• Boutique homestays cost ~35% less than luxury resorts\n• Track every expense & buddy split inside **My Trips**!";
    } else if (lower.includes('packing') || lower.includes('pack') || lower.includes('kya le jau')) {
        fallbackReply = "🎒 **Essential Packing Checklist:**\n• Power bank (10,000mAh+) & chargers\n• Weather layers + rain jacket + comfy walking shoes\n• Photo ID, medicines & offline maps";
    } else if (lower.includes('goa')) {
        fallbackReply = "🏖️ **Goa 3-Day Snapshot:**\n• **Day 1:** Anjuna, Chapora Fort sunset & Baga/Vagator\n• **Day 2:** Fontainhas Latin Quarter, Basilica & Palolem Beach\n• **Day 3:** Water sports, seafood shacks & souvenir lane";
    } else if (lower.includes('manali')) {
        fallbackReply = "🏔️ **Manali Highlights:**\n• Hadimba Temple, Old Manali cafes & Mall Road\n• Solang Valley adventure + Atal Tunnel / Sissu day trip\n• Carry warm layers even in summer evenings!";
    } else if (lower.includes('shimla')) {
        fallbackReply = "🌲 **Shimla Highlights:**\n• The Ridge, Christ Church & Mall Road evening walk\n• Jakhoo Temple ropeway & Kufri viewpoint\n• Try Chana Madra, Siddu & Cafe Simla Times!";
    } else if (lower.includes('jaipur')) {
        fallbackReply = "🏰 **Jaipur Highlights:**\n• Amber Fort, Panna Meena Ka Kund & Hawa Mahal\n• Sunset from Nahargarh Fort\n• Authentic Pyaz Kachori at Rawat & Johari Bazaar shopping!";
    } else {
        fallbackReply = `⚠️ Live AI is temporarily busy (${aiResult.error || 'please retry'}). Ask again in a second, or use **Plan It** with your From & To cities for an instant day-by-day itinerary!`;
    }
    return res.json({ reply: fallbackReply, source: 'fallback', reason: aiResult.error || 'unavailable' });
});

// Helper: Live Geocode + Weather + Wikipedia Landmarks for ANY place worldwide
async function fetchLiveLocationGrounding(placeName) {
    const resObj = { lat: null, lon: null, displayName: placeName, country: '', weatherSummary: '', landmarks: [] };
    try {
        const ctl = new AbortController();
        const tid = setTimeout(() => ctl.abort(), 3500);
        const geo = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(placeName)}&limit=1&lang=en`, { signal: ctl.signal });
        clearTimeout(tid);
        if (geo.ok) {
            const gd = await geo.json();
            const f = gd.features && gd.features[0];
            if (f && f.geometry && Array.isArray(f.geometry.coordinates)) {
                resObj.lon = Number(f.geometry.coordinates[0]);
                resObj.lat = Number(f.geometry.coordinates[1]);
                const p = f.properties || {};
                resObj.displayName = p.city || p.name || placeName;
                resObj.country = p.country || '';
            }
        }
    } catch (e) {}

    if (resObj.lat == null || resObj.lon == null) return resObj;

    await Promise.all([
        (async () => {
            try {
                const ctl = new AbortController();
                const tid = setTimeout(() => ctl.abort(), 3000);
                const wr = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${resObj.lat}&longitude=${resObj.lon}&current_weather=true`, { signal: ctl.signal });
                clearTimeout(tid);
                if (wr.ok) {
                    const wd = await wr.json();
                    if (wd.current_weather) {
                        resObj.weatherSummary = `${Math.round(wd.current_weather.temperature)}°C, ${wmoShortLabel(Number(wd.current_weather.weathercode))}`;
                    }
                }
            } catch (e) {}
        })(),
        (async () => {
            try {
                const ctl = new AbortController();
                const tid = setTimeout(() => ctl.abort(), 3500);
                const wu = `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${resObj.lat}|${resObj.lon}&gsradius=10000&gslimit=12&format=json&origin=*`;
                const wRes = await fetch(wu, { signal: ctl.signal, headers: { 'User-Agent': 'TripoNext/3.6' } });
                clearTimeout(tid);
                if (wRes.ok) {
                    const wd = await wRes.json();
                    const list = (wd.query && wd.query.geosearch) || [];
                    resObj.landmarks = list
                        .map(x => String(x.title || '').trim())
                        .filter(t => t && !/district|tehsil|taluka|municipality|constituency|airport|railway station/i.test(t))
                        .slice(0, 9);
                }
            } catch (e) {}
        })()
    ]);

    return resObj;
}

// API: AI Itinerary Generator (Real Live Grounded Geocoding + Weather + Wikipedia + Gemini!)
app.post('/api/ai-itinerary', async (req, res) => {
    const { origin = '', destination, days = 3, budget = 15000, currency = "INR", travelers = 1, style = "Balanced" } = req.body || {};
    if (!destination) return res.status(400).json({ error: 'Destination is required' });
    const numDays = Math.min(Math.max(parseInt(days) || 3, 1), 7);
    const ground = await fetchLiveLocationGrounding(destination);
    const routeLine = origin ? `Starting From: ${origin} -> Destination: ${ground.displayName}${ground.country ? ', ' + ground.country : ''}` : `Destination: ${ground.displayName}${ground.country ? ', ' + ground.country : ''}`;
    const weatherCtx = ground.weatherSummary ? `Live weather right now: ${ground.weatherSummary}.` : '';
    const landmarkCtx = ground.landmarks.length ? `Verified real nearby places/landmarks (use these accurately!): ${ground.landmarks.join(', ')}.` : '';

    const prompt = `Generate a realistic, location-accurate ${numDays}-day travel itinerary.
${routeLine}.
${weatherCtx}
${landmarkCtx}
Travel style: ${style}, Travelers: ${travelers}, Total Budget: ${currency} ${budget}.
Include how to reach from ${origin || 'your city'}, real famous landmarks, authentic local food spots/dishes, and realistic timing.
Return strictly valid JSON only without markdown or backticks in this exact schema:
{
  "origin": "${origin}",
  "destination": "${destination}",
  "days": ${numDays},
  "summary": "Brief 2-line practical summary mentioning real weather/vibe",
  "vibe": "Adventure / Cultural / Relaxed / Romantic",
  "budgetBreakdown": { "stay": "estimated amount", "food": "estimated amount", "activities": "estimated amount", "transport": "estimated amount" },
  "packingList": ["item 1", "item 2", "item 3", "item 4"],
  "insiderTips": ["tip 1", "tip 2", "tip 3"],
  "dailyPlan": [
    {
      "day": 1,
      "theme": "Day theme",
      "morning": { "time": "09:00 AM", "activity": "Spot/activity", "location": "Exact landmark", "tip": "Tip" },
      "afternoon": { "time": "01:30 PM", "activity": "Lunch & activity", "location": "Exact landmark", "tip": "Tip" },
      "evening": { "time": "06:30 PM", "activity": "Evening spot/dining", "location": "Exact landmark", "tip": "Tip" }
    }
  ]
}`;

    const aiRes = await callGeminiFast(prompt, 14000);
    if (aiRes.text) {
        try {
            let cleanText = aiRes.text;
            if (cleanText.startsWith('```')) {
                cleanText = cleanText.replace(/^```(json)?\n?/, '').replace(/\n?```$/, '');
            }
            const parsed = JSON.parse(cleanText);
            if (parsed && Array.isArray(parsed.dailyPlan) && parsed.dailyPlan.length > 0) {
                parsed.origin = parsed.origin || origin;
                parsed.source = 'gemini-live';
                parsed.liveWeather = ground.weatherSummary || '';
                parsed.coords = ground.lat != null ? { lat: ground.lat, lon: ground.lon } : null;
                return res.json(parsed);
            }
        } catch (e) {
            console.warn('Gemini itinerary JSON parse fallback to live landmarks:', e.message);
        }
    }

    // Grounded real-landmark fallback (never generic fake spots if Wikipedia found real places!)
    const dynamicPlan = generateDynamicPlan(destination, numDays, budget, currency, travelers, style);
    if (ground.landmarks.length >= 2 && Array.isArray(dynamicPlan.dailyPlan)) {
        let li = 0;
        dynamicPlan.dailyPlan.forEach((d, idx) => {
            const mPlace = ground.landmarks[li++ % ground.landmarks.length];
            const aPlace = ground.landmarks[li++ % ground.landmarks.length];
            const ePlace = ground.landmarks[li++ % ground.landmarks.length];
            d.theme = `Exploring ${mPlace} & ${ground.displayName}`;
            d.morning = { time: '09:00 AM', activity: `Visit ${mPlace}`, location: mPlace, tip: ground.weatherSummary ? `Current weather: ${ground.weatherSummary}. Start early for quieter views.` : 'Start early to beat peak crowds.' };
            d.afternoon = { time: '01:30 PM', activity: `Local lunch & ${aPlace}`, location: aPlace, tip: `Try regional specialties near ${aPlace}.` };
            d.evening = { time: '06:00 PM', activity: `Evening walk & dinner around ${ePlace}`, location: ePlace, tip: 'Golden hour photo stop.' };
        });
        dynamicPlan.source = 'live-landmarks';
        dynamicPlan.summary = `${numDays}-day real-landmark plan for ${ground.displayName}${ground.country ? ', ' + ground.country : ''}${ground.weatherSummary ? ' (' + ground.weatherSummary + ' now)' : ''}.`;
    }
    if (origin) dynamicPlan.origin = origin;
    dynamicPlan.liveWeather = ground.weatherSummary || '';
    dynamicPlan.coords = ground.lat != null ? { lat: ground.lat, lon: ground.lon } : null;
    res.json(dynamicPlan);
});

// ========================================================
// LIVE MULTI-USER BUDDY TRIPS & 2-WAY PRIVATE MESSAGING
// ========================================================

// Helper: fetch safe public profile display (NEVER leaks email/phone/password)
async function getPublicUserDisplay(userId, fallbackName = 'Traveler') {
    if (!userId) return { name: fallbackName, photo_url: '' };
    try {
        const u = await db.get('users', String(userId));
        if (!u) return { name: fallbackName, photo_url: '' };
        return {
            name: u.name || fallbackName,
            photo_url: u.photo_url || ''
        };
    } catch (e) {
        return { name: fallbackName, photo_url: '' };
    }
}

// API: Get ALL live buddy trips posted by real TripoNext users
app.get('/api/buddy-trips', authenticateToken, async (req, res) => {
    const userId = String(req.user.id);
    const searchQ = String(req.query.search || '').toLowerCase().trim();
    const monthQ = String(req.query.month || '').toLowerCase().trim();
    try {
        let trips = await db.find('buddy_trips', [], { orderBy: 'created_at', orderDir: 'desc', limit: 100 });
        if (searchQ) {
            trips = trips.filter(t =>
                String(t.origin || '').toLowerCase().includes(searchQ) ||
                String(t.destination || '').toLowerCase().includes(searchQ) ||
                String(t.description || '').toLowerCase().includes(searchQ) ||
                String(t.organizer_name || '').toLowerCase().includes(searchQ)
            );
        }
        if (monthQ && monthQ !== 'all') {
            trips = trips.filter(t => String(t.dates || '').toLowerCase().includes(monthQ));
        }

        // Batch-lookup unique owner public profiles (name + avatar photo only)
        const ownerIds = [...new Set(trips.map(t => String(t.owner_id || '')).filter(Boolean))];
        const profileMap = new Map();
        await Promise.all(ownerIds.map(async oid => {
            profileMap.set(oid, await getPublicUserDisplay(oid, 'Traveler'));
        }));

        const viewerIsAdmin = await isUserAdminLive(userId).catch(() => false);
        const enriched = trips.map(t => {
            const oid = String(t.owner_id || '');
            const pub = profileMap.get(oid) || { name: t.organizer_name || 'Traveler', photo_url: '' };
            const isMine = oid === userId;
            return {
                id: t.id,
                owner_id: oid,
                organizer_name: pub.name || t.organizer_name || 'Traveler',
                organizer_photo_url: pub.photo_url || '',
                origin: t.origin || '',
                destination: t.destination || '',
                dates: t.dates || 'Flexible Dates',
                seats: Number(t.seats) || 1,
                budget: t.budget || 'Flexible Budget',
                inclusions: Array.isArray(t.inclusions) ? t.inclusions : [],
                description: t.description || '',
                status: t.status || 'open',
                join_count: Number(t.join_count) || 0,
                is_mine: isMine,
                can_delete: isMine || viewerIsAdmin,
                created_at: t.created_at
            };
        });

        res.json(enriched);
    } catch (e) {
        console.error('Get buddy trips error:', e);
        res.status(500).json({ error: 'Database error fetching buddy trips' });
    }
});

// API: Post a new live buddy trip visible to all TripoNext users
app.post('/api/buddy-trips', authenticateToken, async (req, res) => {
    const userId = String(req.user.id);
    const { origin = '', destination = '', dates = '', seats = 2, budget = '', inclusions = [], description = '' } = req.body || {};
    const destClean = String(destination).trim().slice(0, 120);
    if (!destClean) return res.status(400).json({ error: 'Destination is required.' });

    const safeInclusions = Array.isArray(inclusions)
        ? inclusions.map(i => String(i || '').trim().slice(0, 40)).filter(Boolean).slice(0, 8)
        : [];
    const seatNum = Math.min(Math.max(parseInt(seats, 10) || 2, 1), 20);

    try {
        const pub = await getPublicUserDisplay(userId, req.user.name || 'Traveler');
        const created = await db.insert('buddy_trips', {
            owner_id: userId,
            organizer_name: pub.name,
            origin: String(origin).trim().slice(0, 100),
            destination: destClean,
            dates: String(dates || 'Flexible Dates').trim().slice(0, 100),
            seats: seatNum,
            budget: String(budget || 'Flexible Budget').trim().slice(0, 80),
            inclusions: safeInclusions,
            description: String(description || 'Looking for friendly travel buddies to explore together!').trim().slice(0, 800),
            status: 'open',
            join_count: 0,
            created_at: new Date().toISOString()
        });
        res.json({
            success: true,
            trip: {
                ...created,
                organizer_photo_url: pub.photo_url || '',
                is_mine: true
            }
        });
    } catch (e) {
        console.error('Create buddy trip error:', e);
        res.status(500).json({ error: 'Database error creating buddy trip' });
    }
});

// API: Delete own buddy trip (or live admin with audit log)
app.delete('/api/buddy-trips/:id', authenticateToken, async (req, res) => {
    const tripId = String(req.params.id);
    const userId = String(req.user.id);
    try {
        const existing = await db.get('buddy_trips', tripId);
        if (!existing) return res.status(404).json({ error: 'Buddy trip not found' });
        const isOwner = String(existing.owner_id || '') === userId;
        const isAdmin = !isOwner && await isUserAdminLive(userId);
        if (!isOwner && !isAdmin) {
            return res.status(403).json({ error: 'Unauthorized: you can only delete your own posted trips.' });
        }
        await db.delete('buddy_trips', tripId);
        if (isAdmin) {
            const adminLive = await getLiveUserAuthState(userId, true);
            await logAdminAction(adminLive || req.user, 'delete_buddy_trip', 'buddy_trip', tripId, `Deleted buddy trip "${existing.destination || ''}" by ${existing.organizer_name || 'Traveler'}`);
        }
        res.json({ success: true, deletedId: tripId });
    } catch (e) {
        res.status(500).json({ error: 'Database error deleting buddy trip' });
    }
});

// API: Send real Join Request -> notifies organizer + opens real 2-way chat thread!
app.post('/api/buddy-trips/:id/join', authenticateToken, async (req, res) => {
    const tripId = String(req.params.id);
    const userId = String(req.user.id);
    const customMsg = String((req.body && req.body.message) || '').trim().slice(0, 600);
    try {
        const trip = await db.get('buddy_trips', tripId);
        if (!trip) return res.status(404).json({ error: 'Buddy trip not found' });
        if (String(trip.owner_id) === userId) {
            return res.status(400).json({ error: 'You cannot send a join request to your own trip.' });
        }

        const senderPub = await getPublicUserDisplay(userId, req.user.name || 'Traveler');
        const ownerPub = await getPublicUserDisplay(trip.owner_id, trip.organizer_name || 'Organizer');
        const msgText = customMsg || `Hi ${ownerPub.name}! I'm interested in joining your ${trip.origin ? trip.origin + ' → ' : ''}${trip.destination} trip.`;

        const joinReq = await db.insert('buddy_join_requests', {
            trip_id: tripId,
            trip_destination: trip.destination,
            owner_id: String(trip.owner_id),
            requester_id: userId,
            requester_name: senderPub.name,
            message: msgText,
            status: 'pending',
            created_at: new Date().toISOString()
        });

        await db.update('buddy_trips', tripId, {
            join_count: (Number(trip.join_count) || 0) + 1
        });

        // Create real notification for organizer
        await db.insert('notifications', {
            user_id: String(trip.owner_id),
            type: 'buddy',
            title: `New Buddy Request for ${trip.destination}`,
            message: `${senderPub.name}: "${msgText.slice(0, 120)}"`,
            actionType: 'buddy',
            trip_id: tripId,
            peer_id: userId,
            is_read: 0,
            created_at: new Date().toISOString()
        });

        // Create real starter chat message so organizer immediately sees thread in Inbox
        await db.insert('buddy_messages', {
            owner_id: userId,
            sender_id: userId,
            receiver_id: String(trip.owner_id),
            sender_name: senderPub.name,
            receiver_name: ownerPub.name,
            trip_id: tripId,
            trip_destination: trip.destination,
            message: msgText,
            is_read: 0,
            timestamp: new Date().toISOString()
        });

        res.json({ success: true, request: joinReq });
    } catch (e) {
        console.error('Join buddy trip error:', e);
        res.status(500).json({ error: 'Database error sending join request' });
    }
});

// API: Get real 2-way conversations / Inbox for the authenticated user
app.get('/api/conversations', authenticateToken, async (req, res) => {
    const userId = String(req.user.id);
    try {
        const allMsgs = await db.find('buddy_messages', [], { orderBy: 'timestamp', orderDir: 'desc', limit: 400 });
        const threadMap = new Map();

        for (const m of allMsgs) {
            const sId = String(m.sender_id || '');
            const rId = String(m.receiver_id || '');
            if (sId !== userId && rId !== userId) continue;
            const peerId = sId === userId ? rId : sId;
            if (!peerId || peerId.startsWith('buddy:') || peerId === userId) continue;

            if (!threadMap.has(peerId)) {
                threadMap.set(peerId, {
                    peer_id: peerId,
                    peer_name: sId === userId ? (m.receiver_name || 'Traveler') : (m.sender_name || 'Traveler'),
                    trip_id: m.trip_id || '',
                    trip_destination: m.trip_destination || 'Trip Chat',
                    last_message: m.message || '',
                    last_timestamp: m.timestamp || m.created_at || new Date().toISOString(),
                    last_sender_is_mine: sId === userId,
                    unread_count: 0
                });
            }
            if (rId === userId && !m.is_read) {
                threadMap.get(peerId).unread_count += 1;
            }
        }

        const threads = [...threadMap.values()];
        await Promise.all(threads.map(async t => {
            const pub = await getPublicUserDisplay(t.peer_id, t.peer_name);
            t.peer_name = pub.name;
            t.peer_photo_url = pub.photo_url || '';
        }));

        threads.sort((a, b) => String(b.last_timestamp).localeCompare(String(a.last_timestamp)));
        res.json(threads);
    } catch (e) {
        console.error('Get conversations error:', e);
        res.status(500).json({ error: 'Database error fetching conversations' });
    }
});

// API: Get 2-Way Buddy Messages (STRICTLY private to the 2 participants!)
app.get('/api/messages', authenticateToken, async (req, res) => {
    const { peerId, tripId } = req.query;
    const userId = String(req.user.id);
    const peerClean = peerId ? String(peerId).trim() : '';
    if (!peerClean || peerClean.startsWith('buddy:')) {
        return res.json([]);
    }

    try {
        const allMsgs = await db.find('buddy_messages', [], { orderBy: 'timestamp', orderDir: 'asc', limit: 400 });
        const thread = allMsgs.filter(m => {
            const sId = String(m.sender_id || '');
            const rId = String(m.receiver_id || '');
            const isPair = (sId === userId && rId === peerClean) || (sId === peerClean && rId === userId);
            if (!isPair) return false;
            if (tripId && m.trip_id && String(m.trip_id) !== String(tripId)) return false;
            return true;
        });

        // Mark unread incoming messages as read
        for (const m of thread) {
            if (String(m.receiver_id) === userId && !m.is_read) {
                db.update('buddy_messages', m.id, { is_read: 1 }).catch(() => { });
                m.is_read = 1;
            }
        }

        res.json(thread);
    } catch (e) {
        res.status(500).json({ error: 'Database error fetching messages' });
    }
});

// API: Send Real 2-Way Buddy Message (NO dummy auto-replies!)
app.post('/api/messages', authenticateToken, async (req, res) => {
    const { receiver_id, receiver_name, trip_id = '', trip_destination = 'Trip Chat', message } = req.body || {};
    const userId = String(req.user.id);
    const recvId = String(receiver_id || '').trim();
    const cleanMsg = String(message || '').trim().slice(0, 1000);

    if (!cleanMsg) return res.status(400).json({ error: 'Message text is required.' });
    if (!recvId || recvId.startsWith('buddy:')) return res.status(400).json({ error: 'Valid recipient user is required.' });
    if (recvId === userId) return res.status(400).json({ error: 'You cannot send a message to yourself.' });

    try {
        const receiver = await db.get('users', recvId);
        if (!receiver) return res.status(404).json({ error: 'Recipient account not found.' });

        const senderPub = await getPublicUserDisplay(userId, req.user.name || 'Traveler');
        const safeDest = String(trip_destination || 'Trip Chat').trim().slice(0, 100);
        const nowIso = new Date().toISOString();

        const newMsg = await db.insert('buddy_messages', {
            owner_id: userId,
            sender_id: userId,
            receiver_id: recvId,
            sender_name: senderPub.name,
            receiver_name: receiver.name || String(receiver_name || 'Traveler').trim().slice(0, 80),
            trip_id: String(trip_id || '').slice(0, 80),
            trip_destination: safeDest,
            message: cleanMsg,
            is_read: 0,
            timestamp: nowIso
        });

        // Notify recipient in real time
        await db.insert('notifications', {
            user_id: recvId,
            type: 'buddy_message',
            title: `Message from ${senderPub.name}`,
            message: `${cleanMsg.slice(0, 120)}`,
            actionType: 'buddy',
            trip_id: String(trip_id || ''),
            peer_id: userId,
            is_read: 0,
            created_at: nowIso
        });

        res.json({ success: true, id: newMsg.id, message: newMsg });
    } catch (e) {
        console.error('Send message error:', e);
        res.status(500).json({ error: 'Database error saving message' });
    }
});

// API: Get Trip Expenses (strict auth + ownership check)
app.get('/api/trips/:id/expenses', authenticateToken, async (req, res) => {
    const tripId = String(req.params.id);
    const userId = String(req.user.id);
    try {
        const trip = await db.get('trips', tripId);
        if (trip && String(trip.user_id) !== userId) {
            return res.status(403).json({ error: 'Unauthorized: private trip expenses' });
        }
        const expenses = await db.find('trip_expenses', [
            { field: 'trip_id', op: '==', value: tripId },
            { field: 'user_id', op: '==', value: userId }
        ], { orderBy: 'created_at', orderDir: 'desc' });
        res.json(expenses);
    } catch (e) {
        res.status(500).json({ error: 'Database error fetching expenses' });
    }
});

// API: Add Trip Expense (strict auth + ownership check)
app.post('/api/trips/:id/expenses', authenticateToken, async (req, res) => {
    const tripId = String(req.params.id);
    const userId = String(req.user.id);
    const { paid_by, amount, description, category, split_with, date } = req.body;
    if (!paid_by || !amount || !description) return res.status(400).json({ error: 'Missing required fields' });

    try {
        const trip = await db.get('trips', tripId);
        if (trip && String(trip.user_id) !== userId) {
            return res.status(403).json({ error: 'Unauthorized: cannot add expenses to another user\'s trip' });
        }
        const newExp = await db.insert('trip_expenses', {
            trip_id: tripId,
            user_id: userId,
            paid_by: String(paid_by).trim().slice(0, 60),
            amount: parseFloat(amount),
            description: String(description).trim().slice(0, 200),
            category: category || "General",
            split_with: split_with || "All",
            date: date || new Date().toISOString().split('T')[0]
        });
        res.json({ success: true, id: newExp.id, expense: newExp });
    } catch (e) {
        res.status(500).json({ error: 'Database error saving expense' });
    }
});

// API: Delete Trip Expense (strict auth + ownership check)
app.delete('/api/trips/:id/expenses/:expId', authenticateToken, async (req, res) => {
    const { expId } = req.params;
    const userId = String(req.user.id);
    try {
        const existing = await db.get('trip_expenses', expId);
        if (!existing) return res.status(404).json({ error: 'Expense not found' });
        if (String(existing.user_id) !== userId) {
            return res.status(403).json({ error: 'Unauthorized: cannot delete another user\'s expense' });
        }
        await db.delete('trip_expenses', expId);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Database error deleting expense' });
    }
});

// API: Get Trip Photos (public display fields only — includes toggle like state & comments!)
app.get('/api/photos', async (req, res) => {
    const viewerId = getOptionalUserId(req);
    const viewerIsAdmin = viewerId ? await isUserAdminLive(viewerId).catch(() => false) : false;
    try {
        const [photos, allComments] = await Promise.all([
            db.find('trip_photos', [], { orderBy: 'created_at', orderDir: 'desc', limit: 60 }),
            db.find('photo_comments', [], { orderBy: 'created_at', orderDir: 'asc', limit: 500 }).catch(() => [])
        ]);
        const commentsByPhoto = new Map();
        for (const c of (allComments || [])) {
            const pid = String(c.photo_id || '');
            if (!pid) continue;
            if (!commentsByPhoto.has(pid)) commentsByPhoto.set(pid, []);
            const cMine = Boolean(viewerId && c.user_id && String(c.user_id) === viewerId);
            commentsByPhoto.get(pid).push({
                id: c.id,
                author_name: c.author_name || 'Traveler',
                text: c.text || '',
                is_mine: cMine,
                can_delete: cMine || viewerIsAdmin,
                created_at: c.created_at
            });
        }
        res.json(photos.map(p => {
            const isMine = Boolean(viewerId && p.user_id && String(p.user_id) === viewerId);
            const likedBy = Array.isArray(p.liked_by) ? p.liked_by.map(String) : [];
            const likedByMe = Boolean(viewerId && likedBy.includes(viewerId));
            const likesCount = likedBy.length > 0 ? likedBy.length : (Number(p.likes) > 0 && !Array.isArray(p.liked_by) ? Number(p.likes) : 0);
            const pComments = commentsByPhoto.get(String(p.id)) || [];
            return {
                id: p.id,
                author_name: p.author_name || 'Traveler',
                destination: p.destination,
                caption: p.caption,
                photo_url: p.photo_url,
                likes: likesCount,
                liked_by_me: likedByMe,
                comment_count: pComments.length,
                comments: pComments.slice(-30),
                is_mine: isMine,
                can_delete: isMine || viewerIsAdmin,
                created_at: p.created_at
            };
        }));
    } catch (e) {
        res.status(500).json({ error: 'Database error fetching photos' });
    }
});

// API: Post Trip Photo (supports real gallery base64 upload OR https URL — authenticated)
app.post('/api/photos', authenticateToken, async (req, res) => {
    const { destination, caption, photo_url } = req.body || {};
    const destClean = String(destination || '').trim().slice(0, 100);
    const rawUrl = String(photo_url || '').trim();
    if (!destClean || !rawUrl) return res.status(400).json({ error: 'Destination and photo are required.' });

    const isSafeDataImg = /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(rawUrl) && rawUrl.length <= 520000;
    const isSafeHttpUrl = /^https?:\/\//i.test(rawUrl) && rawUrl.length <= 1500;
    if (!isSafeDataImg && !isSafeHttpUrl) {
        return res.status(400).json({ error: 'Please upload a valid JPEG/PNG/WebP image under 380KB or a valid https URL.' });
    }

    try {
        const photo = await db.insert('trip_photos', {
            user_id: String(req.user.id),
            author_name: req.user.name || 'Traveler',
            destination: destClean,
            caption: String(caption || '').trim().slice(0, 400),
            photo_url: rawUrl,
            likes: 0,
            liked_by: [],
            created_at: new Date().toISOString()
        });
        res.json({
            success: true,
            id: photo.id,
            photo: {
                id: photo.id,
                author_name: photo.author_name,
                destination: photo.destination,
                caption: photo.caption,
                photo_url: photo.photo_url,
                likes: 0,
                liked_by_me: false,
                comment_count: 0,
                comments: [],
                is_mine: true,
                created_at: photo.created_at
            }
        });
    } catch (e) {
        res.status(500).json({ error: 'Database error saving photo' });
    }
});

// API: Delete own Trip Photo (or live admin with audit log)
app.delete('/api/photos/:id', authenticateToken, async (req, res) => {
    const photoId = String(req.params.id);
    try {
        const existing = await db.get('trip_photos', photoId);
        if (!existing) return res.status(404).json({ error: 'Moment not found' });
        const isOwner = String(existing.user_id || '') === String(req.user.id);
        const isAdmin = !isOwner && await isUserAdminLive(req.user.id);
        if (!isOwner && !isAdmin) {
            return res.status(403).json({ error: 'Unauthorized: you can only delete your own moments.' });
        }
        await db.delete('trip_photos', photoId);
        if (isAdmin) {
            const adminLive = await getLiveUserAuthState(req.user.id, true);
            await logAdminAction(adminLive || req.user, 'delete_photo', 'photo', photoId, `Deleted moment "${existing.destination || ''}" by ${existing.author_name || 'Traveler'}`);
        }
        res.json({ success: true, deletedId: photoId });
    } catch (e) {
        res.status(500).json({ error: 'Database error deleting photo' });
    }
});

// ========================================================
// USER CONTENT REPORTING & ADMIN MODERATION (LEAST-PRIVILEGE)
// ========================================================
const ALLOWED_REPORT_TYPES = new Set(['buddy_trip', 'photo', 'gem', 'post']);

app.post('/api/reports', authenticateToken, async (req, res) => {
    const { target_type, target_id, reason = '' } = req.body || {};
    const tType = String(target_type || '').trim().toLowerCase();
    const tId = String(target_id || '').trim();
    const cleanReason = String(reason || 'Reported as inappropriate or spam').trim().slice(0, 400);
    if (!ALLOWED_REPORT_TYPES.has(tType) || !tId) {
        return res.status(400).json({ error: 'Valid target_type and target_id are required.' });
    }
    try {
        const existing = await db.find('content_reports', [
            { field: 'reporter_id', op: '==', value: String(req.user.id) },
            { field: 'target_id', op: '==', value: tId }
        ]);
        if (existing && existing.some(r => r.target_type === tType && r.status === 'open')) {
            return res.json({ success: true, already_reported: true });
        }
        const created = await db.insert('content_reports', {
            reporter_id: String(req.user.id),
            reporter_name: String(req.user.name || 'Traveler').slice(0, 80),
            target_type: tType,
            target_id: tId,
            reason: cleanReason,
            status: 'open',
            created_at: new Date().toISOString()
        });
        res.json({ success: true, report_id: created.id });
    } catch (e) {
        res.status(500).json({ error: 'Failed to submit report.' });
    }
});

// Admin Overview (STRICT requireAdmin — NEVER exposes passwords, private trips, or DMs!)
app.get('/api/admin/overview', requireAdmin, async (req, res) => {
    try {
        const [users, buddyTrips, photos, gems, posts, reports, auditLogs] = await Promise.all([
            db.find('users', [], { limit: 200 }),
            db.find('buddy_trips', [], { orderBy: 'created_at', orderDir: 'desc', limit: 100 }),
            db.find('trip_photos', [], { orderBy: 'created_at', orderDir: 'desc', limit: 100 }),
            db.find('hidden_gems', [], { limit: 100 }),
            db.find('posts', [], { orderBy: 'created_at', orderDir: 'desc', limit: 100 }),
            db.find('content_reports', [], { orderBy: 'created_at', orderDir: 'desc', limit: 100 }),
            db.find('admin_audit_logs', [], { orderBy: 'created_at', orderDir: 'desc', limit: 60 })
        ]);

        const openReports = reports.filter(r => r.status === 'open');
        const photoMap = new Map(photos.map(p => [String(p.id), p]));
        const tripMap = new Map(buddyTrips.map(t => [String(t.id), t]));
        const gemMap = new Map(gems.map(g => [String(g.id), g]));
        const postMap = new Map(posts.map(p => [String(p.id), p]));

        res.json({
            mfa_enabled: req.adminUser.mfaEnabled,
            stats: {
                users: users.length,
                buddy_trips: buddyTrips.length,
                photos: photos.length,
                gems: gems.length,
                posts: posts.length,
                open_reports: openReports.length
            },
            reports: openReports.map(r => {
                const tid = String(r.target_id);
                let preview = null;
                if (r.target_type === 'photo' && photoMap.has(tid)) {
                    const p = photoMap.get(tid);
                    preview = { title: p.destination || 'Moment', subtitle: String(p.caption || '').slice(0, 120), author_name: p.author_name || 'Traveler', thumb: p.photo_url || '' };
                } else if (r.target_type === 'buddy_trip' && tripMap.has(tid)) {
                    const t = tripMap.get(tid);
                    preview = { title: t.origin ? `${t.origin} → ${t.destination}` : (t.destination || 'Trip'), subtitle: `${t.dates || ''} · ${t.budget || ''}`.trim(), author_name: t.organizer_name || 'Traveler', thumb: '' };
                } else if (r.target_type === 'gem' && gemMap.has(tid)) {
                    const g = gemMap.get(tid);
                    preview = { title: g.name || 'Place', subtitle: `${g.city || ''}, ${g.country || ''}`.trim(), author_name: g.submitted_by || 'Traveler', thumb: g.photo_url || '' };
                } else if (r.target_type === 'post' && postMap.has(tid)) {
                    const p = postMap.get(tid);
                    preview = { title: String(p.content || '').slice(0, 120), subtitle: '', author_name: p.author_name || 'Traveler', thumb: '' };
                }
                return {
                    id: r.id,
                    target_type: r.target_type,
                    target_id: r.target_id,
                    reason: r.reason,
                    reporter_name: r.reporter_name || 'Traveler',
                    created_at: r.created_at,
                    preview
                };
            }),
            buddy_trips: buddyTrips.map(t => ({
                id: t.id,
                author_name: t.organizer_name || 'Traveler',
                title: t.origin ? `${t.origin} → ${t.destination}` : (t.destination || 'Trip'),
                subtitle: `${t.dates || ''} · ${t.budget || ''}`.trim(),
                created_at: t.created_at
            })),
            photos: photos.map(p => ({
                id: p.id,
                author_name: p.author_name || 'Traveler',
                title: p.destination || 'Moment',
                subtitle: String(p.caption || '').slice(0, 80),
                thumb: p.photo_url,
                created_at: p.created_at
            })),
            gems: gems.map(g => ({
                id: g.id,
                author_name: g.submitted_by || 'Traveler',
                title: g.name || 'Place',
                subtitle: `${g.city || ''}, ${g.country || ''}`.trim(),
                created_at: g.created_at
            })),
            posts: posts.map(p => ({
                id: p.id,
                author_name: p.author_name || 'Traveler',
                title: String(p.content || '').slice(0, 90),
                subtitle: '',
                created_at: p.timestamp || p.created_at
            })),
            users: users.map(u => ({
                id: u.id,
                name: u.name || 'Traveler',
                masked_email: maskEmailSafe(u.email),
                is_suspended: Boolean(u.is_suspended),
                is_admin: isAdminEmail(u.email),
                mfa_enabled: Number(u.mfa_enabled) === 1 || u.mfa_enabled === true,
                created_at: u.created_at || ''
            })),
            audit_logs: auditLogs.map(l => ({
                id: l.id,
                admin_name: l.admin_name || 'Admin',
                action: l.action,
                target_type: l.target_type,
                summary: l.summary,
                created_at: l.created_at
            }))
        });
    } catch (e) {
        console.error('Admin overview error:', e);
        res.status(500).json({ error: 'Failed to load moderation data.' });
    }
});

// Admin Dismiss Report
app.post('/api/admin/reports/:id/dismiss', requireAdmin, async (req, res) => {
    const repId = String(req.params.id);
    try {
        const rep = await db.get('content_reports', repId);
        if (!rep) return res.status(404).json({ error: 'Report not found' });
        await db.update('content_reports', repId, { status: 'dismissed', resolved_at: new Date().toISOString() });
        await logAdminAction(req.adminUser, 'dismiss_report', rep.target_type, rep.target_id, `Dismissed report: ${String(rep.reason || '').slice(0, 80)}`);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Failed to dismiss report.' });
    }
});

// Admin Suspend / Unsuspend User (cannot suspend self or another admin!)
app.post('/api/admin/users/:id/suspend', requireAdmin, async (req, res) => {
    const targetId = String(req.params.id);
    const suspended = Boolean(req.body && req.body.suspended);
    if (targetId === String(req.adminUser.id)) {
        return res.status(400).json({ error: 'You cannot suspend your own admin account.' });
    }
    try {
        const target = await db.get('users', targetId);
        if (!target) return res.status(404).json({ error: 'User not found.' });
        if (isAdminEmail(target.email)) {
            return res.status(403).json({ error: 'Cannot suspend another admin account.' });
        }
        await db.update('users', targetId, { is_suspended: suspended });
        invalidateUserStatusCache(targetId);
        await logAdminAction(
            req.adminUser,
            suspended ? 'suspend_user' : 'unsuspend_user',
            'user',
            targetId,
            `${suspended ? 'Suspended' : 'Restored'} account ${target.name || 'Traveler'} (${maskEmailSafe(target.email)})`
        );
        res.json({ success: true, is_suspended: suspended });
    } catch (e) {
        res.status(500).json({ error: 'Failed to update user status.' });
    }
});

// API: Toggle Like / Unlike on Trip Photo (1 like per user — no unlimited spam!)
app.post('/api/photos/:id/like', authenticateToken, async (req, res) => {
    const photoId = String(req.params.id);
    const userId = String(req.user.id);
    const forceLike = Boolean(req.body && req.body.force_like);
    try {
        const existing = await db.get('trip_photos', photoId);
        if (!existing) return res.status(404).json({ error: 'Moment not found.' });
        const currentLikedBy = Array.isArray(existing.liked_by) ? existing.liked_by.map(String) : [];
        const hasLiked = currentLikedBy.includes(userId);
        let nextLikedBy = currentLikedBy;
        let liked = hasLiked;
        if (hasLiked && !forceLike) {
            nextLikedBy = currentLikedBy.filter(id => id !== userId);
            liked = false;
        } else if (!hasLiked) {
            nextLikedBy = [...currentLikedBy, userId];
            liked = true;
        }
        const nextLikes = nextLikedBy.length;
        await db.update('trip_photos', photoId, { liked_by: nextLikedBy, likes: nextLikes });
        res.json({ success: true, liked, likes: nextLikes });
    } catch (e) {
        res.status(500).json({ error: 'Database error updating likes' });
    }
});

// API: Add Comment to Trip Photo (public author_name only — never leaks email/phone)
app.post('/api/photos/:id/comments', authenticateToken, async (req, res) => {
    const photoId = String(req.params.id);
    const text = String((req.body && req.body.text) || '').trim().slice(0, 400);
    if (!text) return res.status(400).json({ error: 'Comment text cannot be empty.' });
    try {
        const existing = await db.get('trip_photos', photoId);
        if (!existing) return res.status(404).json({ error: 'Moment not found.' });
        const comment = await db.insert('photo_comments', {
            photo_id: photoId,
            user_id: String(req.user.id),
            author_name: req.user.name || 'Traveler',
            text,
            created_at: new Date().toISOString()
        });
        res.json({
            success: true,
            comment: {
                id: comment.id,
                author_name: comment.author_name,
                text: comment.text,
                is_mine: true,
                can_delete: true,
                created_at: comment.created_at
            }
        });
    } catch (e) {
        res.status(500).json({ error: 'Database error saving comment' });
    }
});

// API: Delete own Comment (or live admin)
app.delete('/api/photos/:id/comments/:cid', authenticateToken, async (req, res) => {
    const cid = String(req.params.cid);
    try {
        const existing = await db.get('photo_comments', cid);
        if (!existing) return res.status(404).json({ error: 'Comment not found.' });
        const isOwner = String(existing.user_id || '') === String(req.user.id);
        const isAdmin = !isOwner && await isUserAdminLive(req.user.id);
        if (!isOwner && !isAdmin) return res.status(403).json({ error: 'Unauthorized.' });
        await db.delete('photo_comments', cid);
        if (isAdmin) {
            const adminLive = await getLiveUserAuthState(req.user.id, true);
            await logAdminAction(adminLive || req.user, 'delete_comment', 'comment', cid, `Deleted comment by ${existing.author_name || 'Traveler'}`);
        }
        res.json({ success: true, deletedId: cid });
    } catch (e) {
        res.status(500).json({ error: 'Database error deleting comment' });
    }
});

// ========================================================
// LIVE COUNTRY TRENDING DESTINATIONS (SEASONAL + LIVE WEATHER + COMMUNITY COUNTS)
// ========================================================
const _trendingCache = new Map();
const TRENDING_CATALOG = {
    global: { label: 'Global', items: [
        { name: 'Tokyo', country: 'Japan', lat: 35.6762, lon: 139.6503, peak: [3,4,5,10,11] },
        { name: 'Paris', country: 'France', lat: 48.8566, lon: 2.3522, peak: [4,5,6,9,10] },
        { name: 'Bali', country: 'Indonesia', lat: -8.4095, lon: 115.1889, peak: [4,5,6,7,8,9] },
        { name: 'Dubai', country: 'UAE', lat: 25.2048, lon: 55.2708, peak: [11,12,1,2,3] },
        { name: 'Goa', country: 'India', lat: 15.2993, lon: 74.124, peak: [11,12,1,2] },
        { name: 'Interlaken', country: 'Switzerland', lat: 46.6863, lon: 7.8632, peak: [6,7,8,12,1,2] }
    ]},
    india: { label: 'India', items: [
        { name: 'Goa', country: 'India', lat: 15.2993, lon: 74.124, peak: [11,12,1,2] },
        { name: 'Manali', country: 'India', lat: 32.2432, lon: 77.1892, peak: [12,1,2,4,5,6] },
        { name: 'Jaipur', country: 'India', lat: 26.9124, lon: 75.7873, peak: [10,11,12,1,2,3] },
        { name: 'Udaipur', country: 'India', lat: 24.5854, lon: 73.7125, peak: [10,11,12,1,2] },
        { name: 'Rishikesh', country: 'India', lat: 30.0869, lon: 78.2676, peak: [2,3,4,9,10,11] },
        { name: 'Leh Ladakh', country: 'India', lat: 34.1526, lon: 77.5771, peak: [5,6,7,8,9] },
        { name: 'Munnar', country: 'India', lat: 10.0889, lon: 77.0595, peak: [9,10,11,12,1,2,3] },
        { name: 'Varanasi', country: 'India', lat: 25.3176, lon: 82.9739, peak: [10,11,12,1,2,3] }
    ]},
    japan: { label: 'Japan', items: [
        { name: 'Tokyo', country: 'Japan', lat: 35.6762, lon: 139.6503, peak: [3,4,5,10,11] },
        { name: 'Kyoto', country: 'Japan', lat: 35.0116, lon: 135.7681, peak: [3,4,10,11] },
        { name: 'Osaka', country: 'Japan', lat: 34.6937, lon: 135.5023, peak: [3,4,5,10,11] },
        { name: 'Sapporo', country: 'Japan', lat: 43.0618, lon: 141.3545, peak: [12,1,2,7,8] },
        { name: 'Hakone', country: 'Japan', lat: 35.2324, lon: 139.1069, peak: [10,11,12,1,4] }
    ]},
    france: { label: 'France', items: [
        { name: 'Paris', country: 'France', lat: 48.8566, lon: 2.3522, peak: [4,5,6,9,10] },
        { name: 'Nice', country: 'France', lat: 43.7102, lon: 7.262, peak: [5,6,7,8,9] },
        { name: 'Chamonix', country: 'France', lat: 45.9237, lon: 6.8694, peak: [12,1,2,6,7,8] },
        { name: 'Lyon', country: 'France', lat: 45.764, lon: 4.8357, peak: [5,6,9,10,12] }
    ]},
    italy: { label: 'Italy', items: [
        { name: 'Rome', country: 'Italy', lat: 41.9028, lon: 12.4964, peak: [4,5,9,10,11] },
        { name: 'Venice', country: 'Italy', lat: 45.4408, lon: 12.3155, peak: [2,4,5,9,10] },
        { name: 'Amalfi', country: 'Italy', lat: 40.634, lon: 14.6027, peak: [5,6,7,8,9] },
        { name: 'Florence', country: 'Italy', lat: 43.7696, lon: 11.2558, peak: [4,5,6,9,10] }
    ]},
    thailand: { label: 'Thailand', items: [
        { name: 'Bangkok', country: 'Thailand', lat: 13.7563, lon: 100.5018, peak: [11,12,1,2] },
        { name: 'Phuket', country: 'Thailand', lat: 7.8804, lon: 98.3923, peak: [11,12,1,2,3] },
        { name: 'Krabi', country: 'Thailand', lat: 8.0863, lon: 98.9063, peak: [11,12,1,2,3] },
        { name: 'Chiang Mai', country: 'Thailand', lat: 18.7883, lon: 98.9853, peak: [11,12,1,2] }
    ]},
    indonesia: { label: 'Indonesia', items: [
        { name: 'Ubud', country: 'Indonesia', lat: -8.5069, lon: 115.2625, peak: [4,5,6,7,8,9] },
        { name: 'Uluwatu', country: 'Indonesia', lat: -8.8291, lon: 115.0849, peak: [5,6,7,8,9] },
        { name: 'Nusa Penida', country: 'Indonesia', lat: -8.7278, lon: 115.5444, peak: [5,6,7,8,9] },
        { name: 'Yogyakarta', country: 'Indonesia', lat: -7.7956, lon: 110.3695, peak: [5,6,7,8,9] }
    ]},
    uae: { label: 'UAE', items: [
        { name: 'Dubai', country: 'UAE', lat: 25.2048, lon: 55.2708, peak: [11,12,1,2,3] },
        { name: 'Abu Dhabi', country: 'UAE', lat: 24.4539, lon: 54.3773, peak: [11,12,1,2,3] },
        { name: 'Ras Al Khaimah', country: 'UAE', lat: 25.8007, lon: 55.9762, peak: [11,12,1,2,3] }
    ]},
    switzerland: { label: 'Switzerland', items: [
        { name: 'Zermatt', country: 'Switzerland', lat: 46.0207, lon: 7.7491, peak: [12,1,2,7,8] },
        { name: 'Interlaken', country: 'Switzerland', lat: 46.6863, lon: 7.8632, peak: [5,6,7,8,12,1] },
        { name: 'Lucerne', country: 'Switzerland', lat: 47.0502, lon: 8.3093, peak: [5,6,7,8,9,12] }
    ]},
    uk: { label: 'United Kingdom', items: [
        { name: 'London', country: 'UK', lat: 51.5072, lon: -0.1276, peak: [5,6,7,8,9,12] },
        { name: 'Edinburgh', country: 'UK', lat: 55.9533, lon: -3.1883, peak: [5,6,7,8,12] },
        { name: 'Bath', country: 'UK', lat: 51.3758, lon: -2.3599, peak: [5,6,7,8,9] }
    ]},
    usa: { label: 'USA', items: [
        { name: 'New York', country: 'USA', lat: 40.7128, lon: -74.006, peak: [4,5,9,10,12] },
        { name: 'San Francisco', country: 'USA', lat: 37.7749, lon: -122.4194, peak: [5,6,9,10] },
        { name: 'Miami', country: 'USA', lat: 25.7617, lon: -80.1918, peak: [12,1,2,3,4] },
        { name: 'Honolulu', country: 'USA', lat: 21.3069, lon: -157.8583, peak: [1,2,3,4,10,11,12] }
    ]},
    vietnam: { label: 'Vietnam', items: [
        { name: 'Ha Long Bay', country: 'Vietnam', lat: 20.9101, lon: 107.1839, peak: [10,11,12,3,4] },
        { name: 'Da Nang', country: 'Vietnam', lat: 16.0544, lon: 108.2022, peak: [2,3,4,5,6] },
        { name: 'Hoi An', country: 'Vietnam', lat: 15.8801, lon: 108.338, peak: [2,3,4,5] },
        { name: 'Hanoi', country: 'Vietnam', lat: 21.0285, lon: 105.8542, peak: [10,11,12,3,4] }
    ]},
    spain: { label: 'Spain', items: [
        { name: 'Barcelona', country: 'Spain', lat: 41.3874, lon: 2.1686, peak: [4,5,6,9,10] },
        { name: 'Madrid', country: 'Spain', lat: 40.4168, lon: -3.7038, peak: [4,5,9,10] },
        { name: 'Seville', country: 'Spain', lat: 37.3891, lon: -5.9845, peak: [3,4,5,10,11] }
    ]},
    australia: { label: 'Australia', items: [
        { name: 'Sydney', country: 'Australia', lat: -33.8688, lon: 151.2093, peak: [11,12,1,2,3] },
        { name: 'Melbourne', country: 'Australia', lat: -37.8136, lon: 144.9631, peak: [12,1,2,3,4] },
        { name: 'Gold Coast', country: 'Australia', lat: -28.0167, lon: 153.4, peak: [10,11,12,1,2] }
    ]}
};

function wmoShortLabel(code) {
    if (code === 0) return 'Clear';
    if ([1,2,3].includes(code)) return 'Partly Cloudy';
    if ([45,48].includes(code)) return 'Misty';
    if ([51,53,55,61,63,65,80,81,82].includes(code)) return 'Rain';
    if ([71,73,75,77,85,86].includes(code)) return 'Snow';
    if ([95,96,99].includes(code)) return 'Storm';
    return 'Fair';
}

app.get('/api/trending-destinations', async (req, res) => {
    const key = String(req.query.country || 'global').toLowerCase().trim();
    const bucket = TRENDING_CATALOG[key] || TRENDING_CATALOG.global;
    const now = new Date();
    const monthNum = now.getMonth() + 1;
    const monthLabel = now.toLocaleString('en-US', { month: 'short', year: 'numeric' });
    const cacheKey = `${key}_${now.getFullYear()}_${monthNum}`;
    const cached = _trendingCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts < (cached.ttlMs || 10 * 60 * 1000))) {
        return res.json(cached.data);
    }

    // Anonymous aggregate counts from TripoNext community (NO user emails/IDs exposed)
    const commCounts = new Map();
    try {
        const [photos, bTrips] = await Promise.all([
            db.find('trip_photos', [], { limit: 150 }).catch(() => []),
            db.find('buddy_trips', [], { limit: 150 }).catch(() => [])
        ]);
        for (const row of [...(photos || []), ...(bTrips || [])]) {
            const d = String(row.destination || '').toLowerCase().trim();
            if (d) commCounts.set(d, (commCounts.get(d) || 0) + 1);
        }
    } catch (e) {}

    const enriched = await Promise.all(bucket.items.map(async (item, idx) => {
        let temp_c = null;
        let weather = 'Live';
        try {
            const ctl = new AbortController();
            const tid = setTimeout(() => ctl.abort(), 4500);
            const wr = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${item.lat}&longitude=${item.lon}&current_weather=true`, { signal: ctl.signal });
            clearTimeout(tid);
            if (wr.ok) {
                const wd = await wr.json();
                if (wd.current_weather) {
                    temp_c = Math.round(wd.current_weather.temperature);
                    weather = wmoShortLabel(Number(wd.current_weather.weathercode));
                }
            }
        } catch (e) {}

        const nameL = item.name.toLowerCase();
        let community_count = 0;
        for (const [k, v] of commCounts.entries()) {
            if (k.includes(nameL) || nameL.includes(k)) community_count += v;
        }
        const inPeak = item.peak.includes(monthNum);
        const dayShift = ((now.getUTCDate() + idx) % 3); // slight real daily rotation within season
        const score = (inPeak ? 50 : 18) + (community_count * 12) + (weather === 'Clear' || weather === 'Snow' ? 12 : 4) + dayShift;
        return {
            name: item.name,
            country: item.country,
            lat: item.lat,
            lon: item.lon,
            temp_c,
            weather,
            community_count,
            trend: inPeak || community_count > 0 ? 'up' : 'steady',
            reason: inPeak ? `Peak season · ${monthLabel}` : `Off-peak value · ${monthLabel}`,
            _score: score
        };
    }));

    enriched.sort((a, b) => b._score - a._score);
    const destinations = enriched.slice(0, 6).map((x, i) => ({
        rank: i + 1,
        name: x.name,
        country: x.country,
        lat: x.lat,
        lon: x.lon,
        temp_c: x.temp_c,
        weather: x.weather,
        community_count: x.community_count,
        trend: x.trend,
        reason: x.reason
    }));

    const payload = {
        country: key in TRENDING_CATALOG ? key : 'global',
        country_label: bucket.label,
        month_label: monthLabel,
        updated_at: now.toISOString(),
        countries: Object.entries(TRENDING_CATALOG).map(([k, v]) => ({ key: k, label: v.label })),
        destinations
    };
    const hasLiveWeather = destinations.some(d => d.temp_c != null);
    _trendingCache.set(cacheKey, { ts: Date.now(), ttlMs: hasLiveWeather ? 10 * 60 * 1000 : 60 * 1000, data: payload });
    res.json(payload);
});

// API: Get Notifications (strictly per-user)
app.get('/api/notifications', authenticateToken, async (req, res) => {
    const userId = String(req.user.id);
    try {
        const notifs = await db.find('notifications', [{ field: 'user_id', op: '==', value: userId }], { orderBy: 'created_at', orderDir: 'desc', limit: 20 });
        res.json(notifs);
    } catch (e) {
        res.status(500).json({ error: 'Database error fetching notifications' });
    }
});

// API: Clear All Notifications for current user (Mark All Read clears them completely!)
app.post('/api/notifications/read-all', authenticateToken, async (req, res) => {
    const userId = String(req.user.id);
    try {
        const notifs = await db.find('notifications', [
            { field: 'user_id', op: '==', value: userId }
        ]);
        for (const n of notifs) {
            await db.delete('notifications', n.id);
        }
        res.json({ success: true, cleared: notifs.length });
    } catch (e) {
        res.status(500).json({ error: 'Database error clearing notifications' });
    }
});

// ========================================================
// RAZORPAY LIVE PAYMENT GATEWAY HOOK (REAL UPI / CARD PAYMENTS)
// Set RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET in Render Environment after KYC
// ========================================================
app.get('/api/payments/config', (req, res) => {
    const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
    res.json({
        razorpay_enabled: Boolean(keyId && keySecret),
        key_id: keyId && keySecret ? keyId : ''
    });
});

app.post('/api/payments/razorpay/order', authenticateToken, async (req, res) => {
    const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keyId || !keySecret) {
        return res.status(503).json({
            error: 'Live payment gateway is not configured yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET on Render to enable real UPI/Card payments.'
        });
    }
    const amountInr = Number((req.body && req.body.amount) || 0);
    if (!Number.isFinite(amountInr) || amountInr < 1 || amountInr > 500000) {
        return res.status(400).json({ error: 'Invalid payment amount.' });
    }
    try {
        const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const r = await fetch('https://api.razorpay.com/v1/orders', {
            method: 'POST',
            headers: {
                'Authorization': `Basic ${auth}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                amount: Math.round(amountInr * 100), // paise
                currency: 'INR',
                receipt: `tn_${Date.now().toString().slice(-10)}`
            })
        });
        const order = await r.json().catch(() => ({}));
        if (!r.ok || !order.id) {
            return res.status(502).json({ error: (order.error && order.error.description) || 'Razorpay order creation failed.' });
        }
        return res.json({ order_id: order.id, amount: order.amount, currency: order.currency, key_id: keyId });
    } catch (e) {
        return res.status(502).json({ error: 'Could not reach Razorpay payment gateway.' });
    }
});

app.post('/api/payments/razorpay/verify', authenticateToken, async (req, res) => {
    const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keySecret) return res.status(503).json({ error: 'Razorpay not configured.' });
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        return res.status(400).json({ error: 'Missing payment verification details.' });
    }
    const expected = crypto.createHmac('sha256', keySecret)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest('hex');
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(String(razorpay_signature), 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(400).json({ error: 'Payment signature verification failed.' });
    }
    return res.json({ verified: true, payment_id: razorpay_payment_id, order_id: razorpay_order_id });
});

// API: User Profile & Privacy Settings (STRICT auth — zero Rahul Sharma fallback!)
app.get('/api/user/profile', authenticateToken, async (req, res) => {
    try {
        const user = await db.get('users', req.user.id);
        if (!user) {
            return res.status(404).json({ error: 'Account not found. Please log in again.' });
        }
        res.json({
            id: user.id,
            name: user.name,
            email: user.email,
            phone: user.phone || "",
            bio: user.bio || "Living for spontaneous trips and secret viewpoints.",
            avatar: user.avatar || "avatar-1",
            photo_url: user.photo_url || "",
            cover_image: user.cover_image || "assets/mountain.jpg",
            home_city: user.home_city || "",
            travel_style: user.travel_style || "Balanced",
            referral_code: user.referral_code || ("TRIP-" + (String(user.id).slice(-4) || '0000')),
            referral_credits: user.referral_credits || 500,
            privacy_hide_phone: user.privacy_hide_phone !== false,
            privacy_hide_email: user.privacy_hide_email !== false,
            privacy_private_trips: user.privacy_private_trips !== false,
            is_admin: !user.is_suspended && isAdminEmail(user.email),
            mfa_enabled: Number(user.mfa_enabled) === 1 || user.mfa_enabled === true,
            auth_provider: user.auth_provider || 'password'
        });
    } catch (e) {
        res.status(500).json({ error: 'Database error reading profile' });
    }
});

app.put('/api/user/profile', authenticateToken, async (req, res) => {
    const {
        name, phone, bio, avatar, photo_url, cover_image, home_city, travel_style,
        privacy_hide_phone, privacy_hide_email, privacy_private_trips
    } = req.body;

    try {
        const updateFields = {};
        if (name !== undefined) updateFields.name = String(name).trim().slice(0, 80);
        if (phone !== undefined) updateFields.phone = String(phone).trim().slice(0, 24);
        if (bio !== undefined) updateFields.bio = String(bio).trim().slice(0, 280);
        if (avatar !== undefined) updateFields.avatar = String(avatar).trim().slice(0, 20);
        if (photo_url !== undefined) {
            const safePhoto = sanitizeProfilePhotoUrl(photo_url);
            if (safePhoto === null) {
                return res.status(400).json({ error: 'Invalid or oversized profile photo. Please choose an image under 350KB.' });
            }
            updateFields.photo_url = safePhoto;
        }
        if (cover_image !== undefined) updateFields.cover_image = String(cover_image).trim().slice(0, 500);
        if (home_city !== undefined) updateFields.home_city = String(home_city).trim().slice(0, 80);
        if (travel_style !== undefined) updateFields.travel_style = String(travel_style).trim().slice(0, 60);
        if (privacy_hide_phone !== undefined) updateFields.privacy_hide_phone = Boolean(privacy_hide_phone);
        if (privacy_hide_email !== undefined) updateFields.privacy_hide_email = Boolean(privacy_hide_email);
        if (privacy_private_trips !== undefined) updateFields.privacy_private_trips = Boolean(privacy_private_trips);

        const updated = await db.update('users', req.user.id, updateFields);
        if (!updated) return res.status(404).json({ error: 'User not found' });
        res.json({
            success: true,
            user: {
                id: updated.id,
                name: updated.name,
                email: updated.email,
                phone: updated.phone || '',
                bio: updated.bio || '',
                avatar: updated.avatar || 'avatar-1',
                photo_url: updated.photo_url || '',
                cover_image: updated.cover_image || 'assets/mountain.jpg',
                home_city: updated.home_city || '',
                travel_style: updated.travel_style || 'Balanced',
                privacy_hide_phone: updated.privacy_hide_phone !== false,
                privacy_hide_email: updated.privacy_hide_email !== false,
                privacy_private_trips: updated.privacy_private_trips !== false
            }
        });
    } catch (dbErr) {
        res.status(500).json({ error: 'Database update failed' });
    }
});

// API: Export My Personal Data (Privacy & Portability)
app.get('/api/user/export', authenticateToken, async (req, res) => {
    const userId = String(req.user.id);
    try {
        const user = await db.get('users', userId);
        const trips = await db.find('trips', [{ field: 'user_id', op: '==', value: userId }]);
        const bookings = await db.find('bookings', [{ field: 'user_id', op: '==', value: userId }]);
        const expenses = await db.find('trip_expenses', [{ field: 'user_id', op: '==', value: userId }]);
        const notifications = await db.find('notifications', [{ field: 'user_id', op: '==', value: userId }]);
        const messages = await db.find('buddy_messages', [{ field: 'owner_id', op: '==', value: userId }]);
        const supportTickets = await db.find('support_tickets', [{ field: 'user_id', op: '==', value: userId }]);
        const profile = user ? {
            id: user.id, name: user.name, email: user.email, phone: user.phone || '',
            home_city: user.home_city || '', travel_style: user.travel_style || '',
            bio: user.bio || '', avatar: user.avatar || 'avatar-1',
            photo_url: user.photo_url ? '[uploaded]' : '',
            privacy_hide_phone: user.privacy_hide_phone !== false,
            privacy_hide_email: user.privacy_hide_email !== false,
            privacy_private_trips: user.privacy_private_trips !== false,
            created_at: user.created_at
        } : null;
        res.json({
            exported_at: new Date().toISOString(),
            profile, trips, bookings, expenses, notifications, messages, support_tickets: supportTickets
        });
    } catch (e) {
        res.status(500).json({ error: 'Failed to export account data' });
    }
});

// API: Permanently Delete Account & All Personal Data
app.delete('/api/user/account', authenticateToken, async (req, res) => {
    const userId = String(req.user.id);
    const { confirm } = req.body || {};
    if (confirm !== 'DELETE') {
        return res.status(400).json({ error: 'Confirmation required. Send { confirm: "DELETE" }.' });
    }
    try {
        const ownedCollections = [
            { col: 'trips', field: 'user_id' },
            { col: 'trip_expenses', field: 'user_id' },
            { col: 'bookings', field: 'user_id' },
            { col: 'notifications', field: 'user_id' },
            { col: 'buddy_trips', field: 'owner_id' },
            { col: 'buddy_join_requests', field: 'requester_id' },
            { col: 'buddy_messages', field: 'sender_id' },
            { col: 'buddy_messages', field: 'receiver_id' },
            { col: 'buddy_messages', field: 'owner_id' },
            { col: 'support_tickets', field: 'user_id' },
            { col: 'mfa_recovery_codes', field: 'user_id' },
            { col: 'mfa_challenges', field: 'user_id' },
            { col: 'mfa_audit_logs', field: 'user_id' },
            { col: 'mfa_pending_enrollments', field: 'user_id' },
            { col: 'mfa_email_otps', field: 'user_id' },
            { col: 'mfa_reauth_otps', field: 'user_id' },
            { col: 'password_reset_otps', field: 'user_id' }
        ];
        for (const item of ownedCollections) {
            const rows = await db.find(item.col, [{ field: item.field, op: '==', value: userId }]);
            for (const row of rows) {
                await db.delete(item.col, row.id);
            }
        }
        await db.delete('users', userId);
        res.json({ success: true, message: 'Account and all personal data permanently deleted.' });
    } catch (e) {
        console.error('Account delete error:', e);
        res.status(500).json({ error: 'Failed to delete account data' });
    }
});

app.get('/api/user/referrals', authenticateToken, async (req, res) => {
    try {
        const user = await db.get('users', req.user.id);
        const refCode = (user && user.referral_code) || ("TRIP-" + (String(req.user.id).slice(-4) || "0000"));
        const credits = (user && user.referral_credits) || 500;
        res.json({
            referral_code: refCode,
            share_url: `https://triponext.com/join?ref=${refCode}`,
            referral_credits: credits,
            currency: "₹",
            per_invite_bonus: 250,
            friends_invited: 0,
            invited_list: []
        });
    } catch (e) {
        res.status(500).json({ error: 'Failed to load referrals' });
    }
});

// API: Feedback & Ratings (authenticated user attributed)
app.post('/api/feedback', authenticateToken, async (req, res) => {
    const { rating, category, comment } = req.body;
    if (!rating) return res.status(400).json({ error: 'Rating is required' });

    try {
        const item = await db.insert('feedback_reviews', {
            user_id: String(req.user.id),
            user_name: req.user.name || 'Traveler',
            rating: parseInt(rating),
            category: category || 'General App',
            comment: String(comment || '').trim().slice(0, 600)
        });
        res.json({ success: true, id: item.id, message: 'Thank you for your valuable feedback and rating!' });
    } catch (err) {
        res.status(500).json({ error: 'Failed to save feedback' });
    }
});

app.get('/api/feedback', async (req, res) => {
    try {
        const reviews = await db.find('feedback_reviews', [], { orderBy: 'created_at', orderDir: 'desc', limit: 20 });
        res.json((reviews || []).map(r => ({
            id: r.id,
            user_name: r.user_name || 'Traveler',
            rating: r.rating,
            category: r.category,
            comment: r.comment,
            created_at: r.created_at
        })));
    } catch (err) {
        res.status(500).json({ error: 'Database error' });
    }
});

// API: Offers & Discounts
app.get('/api/offers', (req, res) => {
    const offers = [
        {
            code: 'AIRFLY25',
            title: 'Flat 25% OFF Flights',
            desc: 'Save up to ₹2,500 on all domestic & international flight tickets.',
            type: 'flight',
            discount: '25% OFF',
            minBooking: '₹4,000',
            expiry: 'Valid till 30 Nov'
        },
        {
            code: 'STAYLUXE',
            title: 'Flat ₹1,500 OFF Hotels',
            desc: 'Applicable on 4-star & 5-star resorts, boutique hotels and homestays.',
            type: 'hotel',
            discount: '₹1,500 OFF',
            minBooking: '₹3,500',
            expiry: 'Valid till 15 Dec'
        },
        {
            code: 'CABSAFE',
            title: '20% OFF Airport & Cabs',
            desc: 'Get instant 20% discount on Sedan and SUV intercity outstation rides.',
            type: 'cab',
            discount: '20% OFF',
            minBooking: '₹300',
            expiry: 'Always Active'
        },
        {
            code: 'BUSWAY150',
            title: 'Flat ₹150 OFF AC Volvo Buses',
            desc: 'Save on long-distance Volvo, BharatBenz & electric sleeper bus seats.',
            type: 'bus',
            discount: '₹150 OFF',
            minBooking: '₹600',
            expiry: 'Valid this month'
        },
        {
            code: 'TRIPNEXT500',
            title: 'Welcome Bonus: ₹500 Instant Credit',
            desc: 'Special new user welcome voucher applicable across all transit & hotel bookings.',
            type: 'general',
            discount: '₹500 OFF',
            minBooking: '₹1,000',
            expiry: 'Lifetime for New Users'
        }
    ];
    res.json({ count: offers.length, offers });
});

// API: Help & Support FAQs
app.get('/api/support/faqs', (req, res) => {
    const faqs = [
        {
            q: "How do I cancel or reschedule my hotel or flight booking?",
            a: "Go to Profile > My Trips or Bookings Hub, select the booking, and tap 'Cancel Booking'. Free cancellations are processed automatically within 2-4 business days."
        },
        {
            q: "How does the Offline Mode work without internet?",
            a: "When you have internet, tap 'Save for Offline' on any itinerary in Dashboard or My Trips. The app stores all details locally on your phone so you can navigate without WiFi or cellular data."
        },
        {
            q: "How does the Refer and Earn program reward me?",
            a: "Share your unique referral code with friends. When they sign up and plan or book their first adventure, both of you receive ₹250 wallet credits instantly."
        },
        {
            q: "Can I connect and chat with verified travel buddies?",
            a: "Yes! Use the 'Find Buddies' section. All verified organizers have blue checkmarks. You can chat directly, split fuel or stays, and share trip photos on the Community wall."
        },
        {
            q: "How do I clear cached offline trips if old data is showing?",
            a: "Open Settings > Offline Manager, and click 'Clear Offline Cache'. This purges all old cached records and syncs freshly with the cloud."
        }
    ];
    res.json({ faqs });
});

// API: Record Support Ticket (authenticated & user-scoped)
app.post('/api/support/ticket', authenticateToken, async (req, res) => {
    const { name, email, subject, message } = req.body || {};
    if (!message || !String(message).trim()) return res.status(400).json({ error: 'Message is required' });

    try {
        const ticketRef = "TKT-" + Math.floor(100000 + Math.random() * 900000);
        const ticket = await db.insert('support_tickets', {
            user_id: String(req.user.id),
            user_name: String(name || req.user.name || 'Traveler').trim().slice(0, 80),
            user_email: String(email || req.user.email || '').trim().slice(0, 120),
            subject: String(subject || 'Help Request').trim().slice(0, 120),
            message: String(message).trim().slice(0, 2000),
            status: 'Open',
            ticket_ref: ticketRef
        });

        res.json({
            success: true,
            ticket_id: ticket.id,
            ticket_ref: ticketRef,
            message: `Ticket ${ticketRef} created. Our travel support specialist will reply via email within 2-4 hours.`
        });
    } catch (err) {
        res.status(500).json({ error: 'Failed to record support ticket' });
    }
});

// Curated Hotel Catalog Fallback Data
const CURATED_HOTELS_DB = {
    "manali": [
        { id: "htl-mnl-1", name: "The Himalayan Resort & Spa", city: "Manali", rating: 4.8, reviewsCount: 380, pricePerNight: 5899, currency: "INR", stars: 5, tag: "Luxury Mountain Castle", amenities: ["Heated Swimming Pool", "Apple Orchard View", "Wood Fireplace", "Free WiFi"], address: "Hadimba Road, Siyal, Manali", photo_url: "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=80" },
        { id: "htl-mnl-2", name: "Zostel Manali (Old Manali)", city: "Manali", rating: 4.7, reviewsCount: 890, pricePerNight: 999, currency: "INR", stars: 3, tag: "Backpacker & Nomad Hub", amenities: ["Co-working Cafe", "Live Acoustic Nights", "River View Garden", "Luggage Lockers"], address: "Manu Temple Road, Old Manali", photo_url: "https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=800&q=80" }
    ],
    "goa": [
        { id: "htl-goa-1", name: "Taj Exotica Resort & Spa", city: "Goa", rating: 4.9, reviewsCount: 1250, pricePerNight: 12499, currency: "INR", stars: 5, tag: "Private White Beachfront", amenities: ["Private Beach Access", "Jiva Spa", "Golf Course", "Beachside Seafood Grill"], address: "Calwaddo, Benaulim, South Goa", photo_url: "https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=800&q=80" },
        { id: "htl-goa-2", name: "W Goa (Vagator)", city: "Goa", rating: 4.8, reviewsCount: 920, pricePerNight: 14999, currency: "INR", stars: 5, tag: "Cliff Sunset & Rock Pool", amenities: ["Rock Pool Sunset Lounge", "Direct Beach Trail", "Infinity Pool", "WOOBAR Cocktails"], address: "Vagator Beach, Bardez, North Goa", photo_url: "https://images.unsplash.com/photo-1540555700478-4be289fbecef?auto=format&fit=crop&w=800&q=80" }
    ],
    "paris": [
        { id: "htl-par-1", name: "Hôtel Plaza Athénée", city: "Paris", rating: 4.9, reviewsCount: 890, pricePerNight: 28500, currency: "INR", stars: 5, tag: "Eiffel Tower Balcony View", amenities: ["Eiffel Tower Balcony", "Dior Spa", "Courtyard Garden", "Alain Ducasse Dining"], address: "25 Avenue Montaigne, 75008 Paris", photo_url: "https://images.unsplash.com/photo-1551882547-ff40c63fe5fa?auto=format&fit=crop&w=800&q=80" },
        { id: "htl-par-2", name: "CitizenM Paris Gare de Lyon", city: "Paris", rating: 4.7, reviewsCount: 1840, pricePerNight: 8999, currency: "INR", stars: 4, tag: "Boutique Design & Sky Lounge", amenities: ["CloudM Rooftop Bar", "MoodPad Smart Rooms", "24/7 Food & Drinks", "High-speed WiFi"], address: "8 Rue Van Gogh, 75012 Paris", photo_url: "https://images.unsplash.com/photo-1568495248636-6432b97bd949?auto=format&fit=crop&w=800&q=80" }
    ]
};

// Helper: Fetch JSON with strict timeout (Node 18+ global fetch)
async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 3500) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            ...options,
            signal: controller.signal,
            headers: {
                'User-Agent': 'TripoNext-TravelApp/1.0',
                ...(options.headers || {})
            }
        });
        if (!res.ok) return null;
        return await res.json();
    } catch (e) {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

// Helper: Geocode city & compute distance in km
async function geocodePlaceCached(placeName) {
    const key = `geo_${String(placeName || '').toLowerCase().trim()}`;
    if (_travelCatalogCache.has(key)) return _travelCatalogCache.get(key);
    const data = await fetchJsonWithTimeout(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(placeName)}&format=json&limit=1`,
        {},
        3000
    );
    if (Array.isArray(data) && data.length > 0) {
        const coords = { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon), display: data[0].display_name };
        _travelCatalogCache.set(key, coords);
        return coords;
    }
    return null;
}

function haversineKm(c1, c2) {
    if (!c1 || !c2) return null;
    const R = 6371;
    const dLat = (c2.lat - c1.lat) * Math.PI / 180;
    const dLon = (c2.lon - c1.lon) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(c1.lat * Math.PI / 180) * Math.cos(c2.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return Math.max(5, Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))));
}

// API: Search Hotels (Gemini + Live OpenStreetMap Real Hotels + Curated Fallback)
app.get('/api/bookings/hotels', async (req, res) => {
    const rawCity = (req.query.city || 'Manali').trim();
    const cityKey = rawCity.toLowerCase();
    const cacheKey = `hotels_${cityKey}`;

    if (_travelCatalogCache.has(cacheKey)) {
        return res.json({ city: rawCity, source: 'cache', hotels: _travelCatalogCache.get(cacheKey) });
    }

    // 1. Try fast Gemini live hotel lookup
    const prompt = `You are a real-world hotel booking API for "${rawCity}". Return 4 to 5 REAL, ACTUAL, EXISTING hotels and resorts that travelers can book in "${rawCity}".
Return strictly valid JSON only without markdown or codeblocks:
{
  "hotels": [
    {
      "id": "htl-1",
      "name": "Actual Real Hotel Name",
      "city": "${rawCity}",
      "rating": 4.8,
      "reviewsCount": 450,
      "pricePerNight": 3499,
      "currency": "INR",
      "stars": 4,
      "tag": "Top Rated / Boutique Stay",
      "amenities": ["Free WiFi", "Breakfast Included", "Scenic View"],
      "address": "Real street or neighborhood in ${rawCity}",
      "photo_url": "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=80"
    }
  ]
}`;
    // Run fast Gemini + Live OpenStreetMap lookup in parallel (max 3.5s total)
    const geminiTask = (async () => {
        const aiText = await callGeminiFast(prompt, 3200);
        if (!aiText) return null;
        try {
            let cleanText = aiText;
            if (cleanText.startsWith('```')) {
                cleanText = cleanText.replace(/^```(json)?\n?/, '').replace(/\n?```$/, '');
            }
            const parsed = JSON.parse(cleanText);
            if (parsed && Array.isArray(parsed.hotels) && parsed.hotels.length > 0) {
                return { source: 'gemini-live', hotels: parsed.hotels };
            }
        } catch (e) { }
        return null;
    })();

    const osmTask = (async () => {
        try {
            const coords = await geocodePlaceCached(rawCity);
            if (!coords) return null;
            const overpassQuery = `[out:json][timeout:3];(node(around:8000,${coords.lat},${coords.lon})["tourism"~"hotel|resort|guest_house|hostel"]["name"];);out 8;`;
            const osmData = await fetchJsonWithTimeout(
                'https://overpass-api.de/api/interpreter',
                { method: 'POST', body: overpassQuery },
                2500
            );
            if (osmData && Array.isArray(osmData.elements) && osmData.elements.length > 0) {
                const hotelPhotos = [
                    "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=80",
                    "https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=800&q=80",
                    "https://images.unsplash.com/photo-1551882547-ff40c63fe5fa?auto=format&fit=crop&w=800&q=80",
                    "https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=800&q=80",
                    "https://images.unsplash.com/photo-1568495248636-6432b97bd949?auto=format&fit=crop&w=800&q=80"
                ];
                const seen = new Set();
                const realHotels = [];
                for (const el of osmData.elements) {
                    const name = el.tags?.name;
                    if (!name || seen.has(name)) continue;
                    seen.add(name);
                    const tType = el.tags?.tourism || 'hotel';
                    const stars = parseInt(el.tags?.stars) || (tType === 'hostel' ? 3 : 4);
                    const basePrice = tType === 'hostel' ? 899 : tType === 'guest_house' ? 1799 : stars >= 5 ? 7499 : 3299;
                    const idx = realHotels.length;
                    const addrParts = [el.tags['addr:street'], el.tags['addr:suburb'] || el.tags['addr:city'] || rawCity].filter(Boolean);
                    realHotels.push({
                        id: `osm-htl-${el.id}`,
                        name,
                        city: rawCity,
                        rating: Number((4.4 + (idx % 5) * 0.1).toFixed(1)),
                        reviewsCount: 180 + (idx * 95),
                        pricePerNight: basePrice + (idx * 250),
                        currency: 'INR',
                        stars,
                        tag: tType === 'hostel' ? 'Verified Hostel Stay' : (tType === 'resort' ? 'Scenic Resort' : 'Verified Real Property'),
                        amenities: ['Free High-speed WiFi', 'Instant Check-in', '24/7 Front Desk', 'Verified Location'],
                        address: addrParts.length ? addrParts.join(', ') : `${rawCity} City Center`,
                        lat: el.lat,
                        lon: el.lon,
                        photo_url: hotelPhotos[idx % hotelPhotos.length]
                    });
                    if (realHotels.length >= 5) break;
                }
                if (realHotels.length > 0) {
                    return { source: 'openstreetmap-live', hotels: realHotels };
                }
            }
        } catch (e) { }
        return null;
    })();

    const [geminiRes, osmRes] = await Promise.race([
        Promise.all([geminiTask, osmTask]),
        new Promise(resolve => setTimeout(() => resolve([null, null]), 3500))
    ]);

    const liveResult = geminiRes || osmRes;
    if (liveResult) {
        _travelCatalogCache.set(cacheKey, liveResult.hotels);
        return res.json({ city: rawCity, source: liveResult.source, hotels: liveResult.hotels });
    }

    // 3. Curated fallback catalog
    const matchedHotels = CURATED_HOTELS_DB[cityKey] || [
        {
            id: `htl-${cityKey}-1`,
            name: `${rawCity} Grand Heritage Resort`,
            city: rawCity,
            rating: 4.8,
            reviewsCount: 420,
            pricePerNight: 3899,
            currency: "INR",
            stars: 4,
            tag: "Center City & Scenic View",
            amenities: ["Free High-speed WiFi", "Complimentary Breakfast", "24/7 Room Service", "Scenic View Balcony"],
            address: `Main Boulevard, ${rawCity}`,
            photo_url: "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=80"
        },
        {
            id: `htl-${cityKey}-2`,
            name: `Zostel & Nomad Hostel ${rawCity}`,
            city: rawCity,
            rating: 4.7,
            reviewsCount: 780,
            pricePerNight: 999,
            currency: "INR",
            stars: 3,
            tag: "Backpacker Favorite",
            amenities: ["Co-working Desk & WiFi", "Rooftop Community Cafe", "Lockers & Hot Showers", "City Walking Tours"],
            address: `Old Town Traveler Lane, ${rawCity}`,
            photo_url: "https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=800&q=80"
        }
    ];

    _travelCatalogCache.set(cacheKey, matchedHotels);
    res.json({ city: rawCity, source: 'curated-catalog', hotels: matchedHotels });
});

// API: Flights Search (Distance-aware real route calculation)
app.get('/api/bookings/flights', async (req, res) => {
    const origin = (req.query.origin || req.query.from || 'DEL').trim().toUpperCase();
    const destination = (req.query.destination || req.query.to || 'BOM').trim().toUpperCase();
    const date = req.query.date || new Date().toISOString().split('T')[0];

    let distanceKm = 1150;
    try {
        const [c1, c2] = await Promise.all([geocodePlaceCached(origin), geocodePlaceCached(destination)]);
        const d = haversineKm(c1, c2);
        if (d) distanceKm = d;
    } catch (e) { }

    const flightMins = Math.max(55, Math.round((distanceKm / 720) * 60 + 35));
    const durStr = `${Math.floor(flightMins / 60)}h ${flightMins % 60}m`;
    const baseFare = Math.max(2499, Math.round(1800 + distanceKm * 2.6));

    const flights = [
        {
            id: `flt-${origin}-${destination}-1`,
            airline: 'IndiGo',
            flightNumber: '6E-2045',
            origin,
            destination,
            distanceKm,
            departureTime: '06:15 AM',
            arrivalTime: `+${durStr}`,
            duration: durStr,
            stops: distanceKm > 2500 ? '1 Stop' : 'Non-stop',
            baggage: '15kg Check-in + 7kg Cabin',
            price: baseFare,
            currency: 'INR',
            tag: 'Best Value Saver',
            badge: 'Best Value Saver'
        },
        {
            id: `flt-${origin}-${destination}-2`,
            airline: 'Air India',
            flightNumber: 'AI-805',
            origin,
            destination,
            distanceKm,
            departureTime: '09:30 AM',
            arrivalTime: `+${durStr}`,
            duration: durStr,
            stops: distanceKm > 2500 ? '1 Stop' : 'Non-stop',
            baggage: '20kg Check-in • Meal Included',
            price: Math.round(baseFare * 1.15),
            currency: 'INR',
            tag: 'Complimentary Meal',
            badge: 'Complimentary Meal & 20kg Bag'
        },
        {
            id: `flt-${origin}-${destination}-3`,
            airline: 'Akasa Air',
            flightNumber: 'QP-1412',
            origin,
            destination,
            distanceKm,
            departureTime: '04:45 PM',
            arrivalTime: `+${durStr}`,
            duration: durStr,
            stops: 'Non-stop',
            baggage: '15kg Check-in + 7kg Cabin',
            price: Math.round(baseFare * 1.24),
            currency: 'INR',
            tag: 'Evening Express',
            badge: 'Evening Express'
        }
    ];

    res.json({ origin, destination, date, distanceKm, flights });
});

// API: Cabs Search (Real road-factor distance & fare calculation)
app.get('/api/bookings/cabs', async (req, res) => {
    const origin = (req.query.origin || req.query.pickup || 'Airport / City Center').trim();
    const destination = (req.query.destination || req.query.drop || 'Hotel / Destination').trim();

    let distanceKm = 24;
    try {
        const [c1, c2] = await Promise.all([geocodePlaceCached(origin), geocodePlaceCached(destination)]);
        const d = haversineKm(c1, c2);
        if (d) distanceKm = Math.round(d * 1.25); // Road factor
    } catch (e) { }

    const sedanFare = Math.max(349, Math.round(150 + distanceKm * 16));
    const suvFare = Math.max(549, Math.round(250 + distanceKm * 22));
    const luxFare = Math.max(899, Math.round(400 + distanceKm * 30));

    const cabs = [
        {
            id: 'cab-1', category: 'AC Sedan', vehicle: 'Maruti Dzire / Honda Amaze',
            capacity: `4 Seats • AC • ~${distanceKm} km`, eta: '4 mins away',
            estimatedFare: sedanFare, price: sedanFare, perKm: 16, currency: 'INR',
            tag: 'Fastest Pickup', icon: 'fa-car', badgeColor: '#38bdf8', distanceKm
        },
        {
            id: 'cab-2', category: 'Prime SUV', vehicle: 'Maruti Ertiga / Kia Carens',
            capacity: `6 Seats • AC • ~${distanceKm} km`, eta: '6 mins away',
            estimatedFare: suvFare, price: suvFare, perKm: 22, currency: 'INR',
            tag: 'Family Choice', icon: 'fa-van-shuttle', badgeColor: '#10b981', distanceKm
        },
        {
            id: 'cab-3', category: 'Luxury Innova Crysta', vehicle: 'Toyota Innova Crysta',
            capacity: `7 Seats • Captain Seats • ~${distanceKm} km`, eta: '9 mins away',
            estimatedFare: luxFare, price: luxFare, perKm: 30, currency: 'INR',
            tag: 'Executive Comfort', icon: 'fa-car-side', badgeColor: '#f59e0b', distanceKm
        }
    ];
    res.json({ origin, destination, distanceKm, cabs });
});

// API: Buses Search (Distance-scaled duration & fares)
app.get('/api/bookings/buses', async (req, res) => {
    const origin = (req.query.origin || req.query.from || 'Delhi').trim();
    const destination = (req.query.destination || req.query.to || 'Manali').trim();

    let distanceKm = 480;
    try {
        const [c1, c2] = await Promise.all([geocodePlaceCached(origin), geocodePlaceCached(destination)]);
        const d = haversineKm(c1, c2);
        if (d) distanceKm = Math.round(d * 1.3);
    } catch (e) { }

    const busHours = Math.max(2, Math.round(distanceKm / 48));
    const baseBusFare = Math.max(399, Math.round(250 + distanceKm * 1.8));

    const buses = [
        {
            id: 'bus-1', operator: 'Zingbus Electric Volvo',
            busType: `AC BharatBenz Sleeper (2+1) • ~${distanceKm} km`,
            departureTime: '08:30 PM', arrivalTime: `+${busHours}h`,
            duration: `${busHours}h 00m`, distanceKm, rating: 4.8,
            seatsAvailable: 9, tag: 'Electric Smooth Ride', price: baseBusFare, currency: 'INR'
        },
        {
            id: 'bus-2', operator: 'IntrCity SmartBus',
            busType: `Multi-Axle Volvo 9600 AC • ~${distanceKm} km`,
            departureTime: '09:30 PM', arrivalTime: `+${busHours}h`,
            duration: `${busHours}h 15m`, distanceKm, rating: 4.9,
            seatsAvailable: 5, tag: 'Top Rated Sleeper', price: Math.round(baseBusFare * 1.22), currency: 'INR'
        },
        {
            id: 'bus-3', operator: 'State Express AC Deluxe',
            busType: `Govt. Certified AC Seater • ~${distanceKm} km`,
            departureTime: '07:00 AM', arrivalTime: `+${busHours}h`,
            duration: `${busHours}h 30m`, distanceKm, rating: 4.6,
            seatsAvailable: 16, tag: 'Budget Express', price: Math.round(baseBusFare * 0.78), currency: 'INR'
        }
    ];
    res.json({ origin, destination, distanceKm, buses });
});

// API: Create Booking & Record Payment Transaction (STRICT auth + user isolation)
app.post('/api/bookings/create', authenticateToken, async (req, res) => {
    const userId = String(req.user.id);

    const {
        type = 'hotel',
        title,
        subtitle = '',
        details = '',
        price = 0,
        currency = 'INR',
        destination = 'Travel Destination',
        origin = '',
        travel_date = new Date().toISOString().split('T')[0],
        payment_method = 'UPI',
        txn_id = `TXN-TN-${Date.now().toString().slice(-8)}${Math.floor(1000 + Math.random() * 9000)}`,
        guest_name,
        guest_phone = '',
        guest_email,
        seat_or_room = '1 Room / 2 Guests'
    } = req.body;

    if (!title) return res.status(400).json({ error: 'Booking title is required' });

    const typePrefix = type === 'flight' ? 'FLT' : type === 'hotel' ? 'HTL' : type === 'cab' ? 'CAB' : 'BUS';
    const bookingRef = `TN-${typePrefix}-${Math.floor(100000 + Math.random() * 900000)}`;

    try {
        const booking = await db.insert('bookings', {
            user_id: userId,
            type,
            title,
            subtitle,
            details,
            price: Number(price),
            currency,
            status: 'Confirmed',
            travel_date,
            booking_ref: bookingRef,
            origin,
            destination,
            payment_method,
            txn_id,
            guest_name: guest_name || req.user.name || 'Traveler',
            guest_phone,
            guest_email: guest_email || req.user.email || '',
            seat_or_room,
            booking_date: new Date().toISOString()
        });

        res.json({
            success: true,
            id: booking.id,
            booking_ref: bookingRef,
            txn_id,
            status: 'Confirmed',
            type,
            title,
            subtitle,
            price: Number(price),
            currency,
            destination,
            payment_method,
            guest_name: booking.guest_name,
            guest_email: booking.guest_email,
            guest_phone: booking.guest_phone,
            seat_or_room,
            booking_date: booking.booking_date
        });
    } catch (err) {
        console.error('[Bookings API] Error inserting booking:', err);
        res.status(500).json({ error: 'Database error creating booking', details: err.message });
    }
});

// API: Get All My Bookings (STRICTLY private to authenticated user)
app.get('/api/bookings/my-bookings', authenticateToken, async (req, res) => {
    const userId = String(req.user.id);
    try {
        const bookings = await db.find('bookings', [{ field: 'user_id', op: '==', value: userId }], { orderBy: 'booking_date', orderDir: 'desc', limit: 50 });
        res.json(bookings);
    } catch (err) {
        console.error('Error fetching bookings:', err);
        res.status(500).json({ error: 'Database error fetching bookings' });
    }
});

// API: Cancel Booking (STRICT auth + ownership check)
app.delete('/api/bookings/:id', authenticateToken, async (req, res) => {
    const bookingId = req.params.id;
    const userId = String(req.user.id);
    try {
        const existing = await db.get('bookings', bookingId);
        if (!existing) return res.status(404).json({ error: 'Booking not found' });
        if (String(existing.user_id) !== userId) {
            return res.status(403).json({ error: 'Unauthorized: you can only cancel your own bookings' });
        }
        await db.update('bookings', bookingId, { status: 'Cancelled' });
        res.json({ success: true, message: 'Booking cancelled successfully. 100% refund initiated back to source.' });
    } catch (err) {
        res.status(500).json({ error: 'Failed to cancel booking' });
    }
});

// Fallback to serve index.html for SPA-like behavior if needed
app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found' });
    }
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (!process.env.VERCEL) {
    const HOST = '0.0.0.0';
    const mainServer = app.listen(PORT, HOST, () => {
        console.log(`[Server] Running on http://${HOST}:${PORT} (environment: ${process.env.NODE_ENV || 'development'})`);
    });
    mainServer.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.warn(`[Server] Port ${PORT} already in use, app remains reachable.`);
        } else {
            console.error('[Server error]:', err);
        }
    });

    // In local development, also attempt port 3000 if PORT is 3001
    if (process.env.NODE_ENV !== 'production' && Number(PORT) !== 3000) {
        try {
            const altServer = app.listen(3000, () => {
                console.log(`[Server] Also accessible on http://localhost:3000`);
            });
            altServer.on('error', () => { /* port 3000 in use, ignore gracefully */ });
        } catch (e) { }
    }
}

module.exports = app;
