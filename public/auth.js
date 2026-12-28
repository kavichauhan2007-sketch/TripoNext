// TripoNext Authentication & Secure MFA Controller

let _currentMfaChallenge = null;
let _mfaTimerInterval = null;
let _mfaMethod = 'totp'; // 'totp' | 'recovery_code' | 'email_otp'

document.addEventListener('DOMContentLoaded', () => {
    // Redirect if already authenticated with a real JWT and not explicitly logged out
    const existingToken = localStorage.getItem('token');
    const isValid = typeof window.hasValidTripoNextToken === 'function'
        ? window.hasValidTripoNextToken(existingToken)
        : (existingToken && existingToken.split('.').length === 3);
    if (isValid && sessionStorage.getItem('triponext_explicit_logout') !== 'true') {
        window.location.replace('index.html');
        return;
    }
    if (existingToken && !isValid) {
        if (typeof window.tnClearUserSession === 'function') {
            window.tnClearUserSession(false);
        } else {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
        }
    }

    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const mfaForm = document.getElementById('mfa-form');

    // 1. Primary Login Handler
    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const emailInput = document.getElementById('login-email');
            const passwordInput = document.getElementById('login-password');
            const submitBtn = loginForm.querySelector('button[type="submit"]');

            const email = emailInput.value.trim();
            const password = passwordInput.value;

            if (!email || !password) return;

            const originalBtnText = submitBtn.innerHTML;
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Authenticating...';

            try {
                const res = await fetch('/api/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email, password })
                });

                const data = await res.json();
                submitBtn.disabled = false;
                submitBtn.innerHTML = originalBtnText;

                if (res.ok) {
                    // Check if second factor is required
                    if (data.mfa_required) {
                        startMfaVerification(data);
                        return;
                    }

                    // Direct login if MFA is not enabled — wipe any prior user's session cache first
                    if (typeof window.tnClearUserSession === 'function') {
                        window.tnClearUserSession(false);
                    }
                    sessionStorage.removeItem('triponext_explicit_logout');
                    localStorage.setItem('token', data.token);
                    localStorage.setItem('user', JSON.stringify(data.user));
                    if (typeof window.resetTripoNextProfileCache === 'function') {
                        window.resetTripoNextProfileCache();
                    }
                    window.location.replace('index.html');
                } else {
                    showAuthAlert(data.error || 'Invalid email or password.');
                }
            } catch (err) {
                console.warn("Login request failed:", err);
                submitBtn.disabled = false;
                submitBtn.innerHTML = originalBtnText;
                showAuthAlert("Unable to reach the TripoNext server. Please check your internet connection and try again.");
            }
        });
    }

    // 2. Registration Handler
    if (registerForm) {
        registerForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = document.getElementById('reg-name').value.trim();
            const email = document.getElementById('reg-email').value.trim();
            const phone = document.getElementById('reg-phone') ? document.getElementById('reg-phone').value.trim() : '';
            const password = document.getElementById('reg-password').value;
            const submitBtn = registerForm.querySelector('button[type="submit"]');

            const originalBtnText = submitBtn.innerHTML;
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Creating account...';

            try {
                const res = await fetch('/api/register', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name, email, password, phone })
                });

                const data = await res.json();
                submitBtn.disabled = false;
                submitBtn.innerHTML = originalBtnText;

                if (res.ok) {
                    if (typeof window.tnClearUserSession === 'function') {
                        window.tnClearUserSession(false);
                    }
                    sessionStorage.removeItem('triponext_explicit_logout');
                    localStorage.setItem('token', data.token);
                    localStorage.setItem('user', JSON.stringify(data.user));
                    if (typeof window.resetTripoNextProfileCache === 'function') {
                        window.resetTripoNextProfileCache();
                    }
                    window.location.replace('index.html');
                } else {
                    showAuthAlert(data.error || 'Registration failed.');
                }
            } catch (err) {
                console.warn("Registration request failed:", err);
                submitBtn.disabled = false;
                submitBtn.innerHTML = originalBtnText;
                showAuthAlert("Unable to reach the TripoNext server. Please check your internet connection and try again.");
            }
        });
    }

    // 3. MFA Verification Form Submission
    if (mfaForm) {
        mfaForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!_currentMfaChallenge) {
                showMfaStatus('Verification session expired. Please log in again.', 'error');
                return;
            }

            let code = '';
            if (_mfaMethod === 'recovery_code') {
                code = document.getElementById('mfa-recovery-code').value.trim();
            } else {
                code = document.getElementById('mfa-code').value.trim();
            }

            if (!code) {
                showMfaStatus('Please enter your verification code.', 'error');
                return;
            }

            const verifyBtn = document.getElementById('mfa-verify-btn');
            const verifyText = document.getElementById('mfa-verify-btn-text');
            const originalHtml = verifyText.innerHTML;

            verifyBtn.disabled = true;
            verifyText.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Verifying...';

            try {
                const res = await fetch('/api/auth/mfa/verify', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        mfa_token: _currentMfaChallenge.mfa_token,
                        code: code,
                        method: _mfaMethod
                    })
                });

                const data = await res.json();
                verifyBtn.disabled = false;
                verifyText.innerHTML = originalHtml;

                if (res.ok) {
                    clearInterval(_mfaTimerInterval);
                    showMfaStatus('Verification successful! Redirecting...', 'success');

                    // Store authenticated session cleanly (clear any prior user's cache)
                    if (typeof window.tnClearUserSession === 'function') {
                        window.tnClearUserSession(false);
                    }
                    sessionStorage.removeItem('triponext_explicit_logout');
                    localStorage.setItem('token', data.token);
                    localStorage.setItem('user', JSON.stringify(data.user));
                    if (typeof window.resetTripoNextProfileCache === 'function') {
                        window.resetTripoNextProfileCache();
                    }

                    setTimeout(() => {
                        window.location.replace('index.html');
                    }, 400);
                } else {
                    showMfaStatus(data.error || 'Verification failed. Please check the code and try again.', 'error');
                    if (data.attempts_left !== undefined) {
                        const countEl = document.getElementById('mfa-attempts-count');
                        if (countEl) countEl.textContent = data.attempts_left;
                        if (data.attempts_left <= 0) {
                            verifyBtn.disabled = true;
                            showMfaStatus('Maximum attempts exceeded. Please cancel and log in again.', 'error');
                        }
                    }
                }
            } catch (err) {
                verifyBtn.disabled = false;
                verifyText.innerHTML = originalHtml;
                showMfaStatus('Network error while verifying code. Please try again.', 'error');
            }
        });
    }

    // Auto-advance digits or format input
    const mfaCodeInput = document.getElementById('mfa-code');
    if (mfaCodeInput) {
        mfaCodeInput.addEventListener('input', (e) => {
            e.target.value = e.target.value.replace(/[^0-9]/g, '').slice(0, 6);
            if (e.target.value.length === 6) {
                // Auto submit when 6 digits are reached
                const mfaFormEl = document.getElementById('mfa-form');
                if (mfaFormEl && _mfaMethod !== 'recovery_code') {
                    mfaFormEl.dispatchEvent(new Event('submit', { cancelable: true }));
                }
            }
        });
    }

    const mfaRecoveryInput = document.getElementById('mfa-recovery-code');
    if (mfaRecoveryInput) {
        mfaRecoveryInput.addEventListener('input', (e) => {
            let val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (val.length > 4) {
                val = val.slice(0, 4) + '-' + val.slice(4, 8);
            }
            e.target.value = val.slice(0, 9);
        });
    }

    // 4. Passwordless Email OTP Login Handlers
    const otpRequestForm = document.getElementById('otp-request-form');
    const otpVerifyForm = document.getElementById('otp-verify-form');
    const otpCodeInput = document.getElementById('otp-code-input');

    if (otpRequestForm) {
        otpRequestForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await requestLoginOtp(false);
        });
    }

    if (otpVerifyForm) {
        otpVerifyForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await verifyLoginOtp();
        });
    }

    if (otpCodeInput) {
        otpCodeInput.addEventListener('input', (e) => {
            e.target.value = e.target.value.replace(/[^0-9]/g, '').slice(0, 6);
            if (e.target.value.length === 6) {
                verifyLoginOtp();
            }
        });
    }
});

let _otpEmail = '';
let _otpName = '';
let _otpExpiryTimer = null;
let _otpCooldownTimer = null;
let _otpVerifying = false;

window.switchLoginMethod = function (method) {
    const pwForm = document.getElementById('login-form');
    const otpPanel = document.getElementById('otp-login-panel');
    const tabPw = document.getElementById('tab-pw-login');
    const tabOtp = document.getElementById('tab-otp-login');

    const isOtp = method === 'otp';
    if (pwForm) pwForm.style.display = isOtp ? 'none' : 'block';
    if (otpPanel) otpPanel.style.display = isOtp ? 'block' : 'none';
    if (tabPw) {
        tabPw.classList.toggle('active', !isOtp);
        tabPw.setAttribute('aria-selected', String(!isOtp));
    }
    if (tabOtp) {
        tabOtp.classList.toggle('active', isOtp);
        tabOtp.setAttribute('aria-selected', String(isOtp));
    }
    if (isOtp) {
        const otpEmailEl = document.getElementById('otp-email');
        const pwEmailEl = document.getElementById('login-email');
        if (otpEmailEl && !otpEmailEl.value && pwEmailEl && pwEmailEl.value) {
            otpEmailEl.value = pwEmailEl.value;
        }
    }
};

function showOtpStatus(message, type = 'info', demoOtp = null) {
    const banner = document.getElementById('otp-status-banner');
    if (!banner) return;
    banner.className = `otp-status-banner ${type}`;
    banner.textContent = message;
    if (demoOtp) {
        const codeBadge = document.createElement('div');
        codeBadge.className = 'otp-demo-pill';
        codeBadge.textContent = `Demo OTP: ${demoOtp}`;
        banner.appendChild(codeBadge);
    }
    banner.style.display = 'block';
}

function startOtpTimers(expirySeconds = 300, cooldownSeconds = 30) {
    clearInterval(_otpExpiryTimer);
    clearInterval(_otpCooldownTimer);

    let expLeft = expirySeconds;
    const expiryEl = document.getElementById('otp-expiry-timer');
    const renderExp = () => {
        if (!expiryEl) return;
        const m = Math.floor(Math.max(0, expLeft) / 60);
        const s = Math.max(0, expLeft) % 60;
        expiryEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    };
    renderExp();
    _otpExpiryTimer = setInterval(() => {
        expLeft -= 1;
        renderExp();
        if (expLeft <= 0) {
            clearInterval(_otpExpiryTimer);
            showOtpStatus('OTP expired. Tap Resend OTP to get a fresh code.', 'error');
        }
    }, 1000);

    let cdLeft = cooldownSeconds;
    const resendBtn = document.getElementById('otp-resend-btn');
    if (resendBtn) {
        resendBtn.disabled = true;
        resendBtn.textContent = `Resend in ${cdLeft}s`;
    }
    _otpCooldownTimer = setInterval(() => {
        cdLeft -= 1;
        if (resendBtn) {
            if (cdLeft <= 0) {
                resendBtn.disabled = false;
                resendBtn.textContent = 'Resend OTP';
                clearInterval(_otpCooldownTimer);
            } else {
                resendBtn.textContent = `Resend in ${cdLeft}s`;
            }
        }
    }, 1000);
}

async function requestLoginOtp(isResend) {
    const emailInput = document.getElementById('otp-email');
    const sendBtn = document.getElementById('otp-send-btn');
    const resendBtn = document.getElementById('otp-resend-btn');

    const email = isResend ? _otpEmail : (emailInput ? emailInput.value.trim() : '');

    if (!email) {
        showOtpStatus('Please enter your registered email address first.', 'error');
        return;
    }

    const activeBtn = isResend ? resendBtn : sendBtn;
    const origHtml = activeBtn ? activeBtn.innerHTML : '';
    if (activeBtn) {
        activeBtn.disabled = true;
        activeBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending...';
    }

    try {
        const res = await fetch('/api/auth/otp/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email })
        });
        const data = await res.json().catch(() => ({}));
        if (activeBtn) {
            activeBtn.disabled = false;
            activeBtn.innerHTML = origHtml;
        }

        if (res.ok) {
            _otpEmail = email;
            _otpName = '';
            const reqForm = document.getElementById('otp-request-form');
            const verForm = document.getElementById('otp-verify-form');
            if (reqForm) reqForm.style.display = 'none';
            if (verForm) verForm.style.display = 'block';
            const codeEl = document.getElementById('otp-code-input');
            if (codeEl) {
                codeEl.value = '';
                setTimeout(() => codeEl.focus(), 100);
            }
            showOtpStatus(data.message || `6-digit OTP sent to ${data.email_masked || email}`, 'success', data.demo_otp || null);
            startOtpTimers(data.expires_in || 300, data.cooldown || 30);
        } else if (data.code === 'account_not_found') {
            showOtpStatus(data.error || 'No account found with this email. Please Sign Up first.', 'error');
            const banner = document.getElementById('otp-status-banner');
            if (banner) {
                const cta = document.createElement('button');
                cta.type = 'button';
                cta.className = 'auth-btn';
                cta.style.cssText = 'margin-top:0.65rem; padding:0.55rem 0.9rem; font-size:0.84rem; width:100%;';
                cta.innerHTML = '<i class="fa-solid fa-user-plus" style="margin-right:6px;"></i> Create Account (Sign Up)';
                cta.onclick = () => {
                    if (typeof toggleAuth === 'function') toggleAuth();
                    const regEmail = document.getElementById('register-email') || document.getElementById('reg-email');
                    if (regEmail) regEmail.value = email;
                };
                banner.appendChild(cta);
            }
        } else {
            showOtpStatus(data.error || 'Could not send OTP. Please try again.', 'error');
            if (data.retry_after && resendBtn) {
                startOtpTimers(300, Number(data.retry_after));
            }
        }
    } catch (err) {
        if (activeBtn) {
            activeBtn.disabled = false;
            activeBtn.innerHTML = origHtml;
        }
        showOtpStatus('Unable to reach server. Check your internet connection and try again.', 'error');
    }
}

window.resendLoginOtp = function () {
    requestLoginOtp(true);
};

window.resetOtpLoginStep = function () {
    clearInterval(_otpExpiryTimer);
    clearInterval(_otpCooldownTimer);
    const reqForm = document.getElementById('otp-request-form');
    const verForm = document.getElementById('otp-verify-form');
    const banner = document.getElementById('otp-status-banner');
    if (reqForm) reqForm.style.display = 'block';
    if (verForm) verForm.style.display = 'none';
    if (banner) banner.style.display = 'none';
};

async function verifyLoginOtp() {
    if (_otpVerifying) return;
    const codeEl = document.getElementById('otp-code-input');
    const verifyBtn = document.getElementById('otp-verify-btn');
    const code = codeEl ? codeEl.value.replace(/\D/g, '').trim() : '';

    if (!_otpEmail || code.length !== 6) {
        showOtpStatus('Please enter the 6-digit OTP code.', 'error');
        return;
    }

    _otpVerifying = true;
    const origHtml = verifyBtn ? verifyBtn.innerHTML : '';
    if (verifyBtn) {
        verifyBtn.disabled = true;
        verifyBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Verifying...';
    }

    try {
        const res = await fetch('/api/auth/otp/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: _otpEmail, code, name: _otpName })
        });
        const data = await res.json().catch(() => ({}));
        _otpVerifying = false;
        if (verifyBtn) {
            verifyBtn.disabled = false;
            verifyBtn.innerHTML = origHtml;
        }

        if (res.ok) {
            clearInterval(_otpExpiryTimer);
            clearInterval(_otpCooldownTimer);
            if (data.mfa_required) {
                startMfaVerification(data);
                return;
            }
            if (typeof window.tnClearUserSession === 'function') {
                window.tnClearUserSession(false);
            }
            sessionStorage.removeItem('triponext_explicit_logout');
            localStorage.setItem('token', data.token);
            localStorage.setItem('user', JSON.stringify(data.user));
            if (typeof window.resetTripoNextProfileCache === 'function') {
                window.resetTripoNextProfileCache();
            }
            showOtpStatus('Verified! Opening your TripoNext account...', 'success');
            setTimeout(() => window.location.replace('index.html'), 250);
        } else {
            showOtpStatus(data.error || 'Incorrect OTP code. Please try again.', 'error');
        }
    } catch (err) {
        _otpVerifying = false;
        if (verifyBtn) {
            verifyBtn.disabled = false;
            verifyBtn.innerHTML = origHtml;
        }
        showOtpStatus('Network error while verifying OTP.', 'error');
    }
}

/**
 * Initiates the MFA verification screen when backend responds with mfa_required = true
 */
function startMfaVerification(challengeData) {
    _currentMfaChallenge = challengeData;
    _mfaMethod = 'totp';

    const loginBox = document.getElementById('login-box');
    const registerBox = document.getElementById('register-box');
    const mfaBox = document.getElementById('mfa-box');

    if (loginBox) loginBox.style.display = 'none';
    if (registerBox) registerBox.style.display = 'none';
    if (mfaBox) mfaBox.style.display = 'block';

    const subtitleEl = document.getElementById('mfa-subtitle');
    if (subtitleEl && challengeData.user_email_masked) {
        subtitleEl.textContent = `Security verification for ${challengeData.user_email_masked}. Enter your 6-digit authenticator code.`;
    }

    // Reset fields & method
    resetMfaInputs();

    // Start 5-minute challenge countdown timer
    startMfaTimer(300);

    // Focus input
    setTimeout(() => {
        const input = document.getElementById('mfa-code');
        if (input) input.focus();
    }, 150);
}

/**
 * Starts countdown timer for MFA challenge
 */
function startMfaTimer(secondsTotal) {
    clearInterval(_mfaTimerInterval);
    let secondsLeft = secondsTotal;

    const updateTimerDisplay = () => {
        const mins = Math.floor(secondsLeft / 60);
        const secs = secondsLeft % 60;
        const timerEl = document.getElementById('mfa-timer');
        if (timerEl) {
            timerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
            if (secondsLeft <= 60) {
                timerEl.style.color = '#df8a6c'; // red warning
            } else {
                timerEl.style.color = '#34335a'; // yellow standard
            }
        }

        if (secondsLeft <= 0) {
            clearInterval(_mfaTimerInterval);
            showMfaStatus('Verification challenge has expired. Please cancel and log in again.', 'error');
            const verifyBtn = document.getElementById('mfa-verify-btn');
            if (verifyBtn) verifyBtn.disabled = true;
        }
        secondsLeft--;
    };

    updateTimerDisplay();
    _mfaTimerInterval = setInterval(updateTimerDisplay, 1000);
}

/**
 * Toggle between TOTP app code and backup recovery code
 */
function toggleMfaRecoveryMethod() {
    const codeWrapper = document.getElementById('mfa-code-input-wrapper');
    const recoveryWrapper = document.getElementById('mfa-recovery-input-wrapper');
    const toggleText = document.getElementById('mfa-toggle-text');
    const codeLabel = document.getElementById('mfa-code-label');

    if (_mfaMethod === 'recovery_code') {
        _mfaMethod = 'totp';
        codeWrapper.style.display = 'block';
        recoveryWrapper.style.display = 'none';
        toggleText.textContent = 'Use a backup recovery code';
        if (codeLabel) codeLabel.innerHTML = '<i class="fa-solid fa-key" style="margin-right: 5px; color: var(--primary);"></i> Authenticator 6-Digit Code';
        const codeInput = document.getElementById('mfa-code');
        if (codeInput) codeInput.focus();
    } else {
        _mfaMethod = 'recovery_code';
        codeWrapper.style.display = 'none';
        recoveryWrapper.style.display = 'block';
        toggleText.textContent = 'Use authenticator app instead';
        const recoveryInput = document.getElementById('mfa-recovery-code');
        if (recoveryInput) recoveryInput.focus();
    }
}

/**
 * Request an Email OTP code for verification
 */
async function requestMfaEmailOtp() {
    if (!_currentMfaChallenge || !_currentMfaChallenge.mfa_token) {
        showMfaStatus('Verification session missing. Please log in again.', 'error');
        return;
    }

    const emailBtn = document.getElementById('mfa-send-email-btn');
    const originalText = emailBtn.innerHTML;
    emailBtn.disabled = true;
    emailBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending code...';

    try {
        const res = await fetch('/api/auth/mfa/email-otp/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mfa_token: _currentMfaChallenge.mfa_token })
        });
        const data = await res.json();
        emailBtn.disabled = false;
        emailBtn.innerHTML = originalText;

        if (res.ok) {
            _mfaMethod = 'email_otp';
            const codeWrapper = document.getElementById('mfa-code-input-wrapper');
            const recoveryWrapper = document.getElementById('mfa-recovery-input-wrapper');
            const codeLabel = document.getElementById('mfa-code-label');

            codeWrapper.style.display = 'block';
            recoveryWrapper.style.display = 'none';
            if (codeLabel) codeLabel.innerHTML = '<i class="fa-regular fa-envelope" style="margin-right: 5px; color: #5b7ec2;"></i> Email OTP 6-Digit Code';

            showMfaStatus(data.message || 'Verification code sent to your email!', 'success');
            const codeInput = document.getElementById('mfa-code');
            if (codeInput) {
                codeInput.value = '';
                codeInput.focus();
            }
        } else {
            showMfaStatus(data.error || 'Failed to dispatch email verification code.', 'error');
        }
    } catch (e) {
        emailBtn.disabled = false;
        emailBtn.innerHTML = originalText;
        showMfaStatus('Network error while requesting email code.', 'error');
    }
}

/**
 * Cancel MFA flow and return to regular login
 */
function cancelMfaVerification() {
    clearInterval(_mfaTimerInterval);
    _currentMfaChallenge = null;
    _mfaMethod = 'totp';

    const loginBox = document.getElementById('login-box');
    const registerBox = document.getElementById('register-box');
    const mfaBox = document.getElementById('mfa-box');

    if (mfaBox) mfaBox.style.display = 'none';
    if (loginBox) loginBox.style.display = 'block';
    if (registerBox) registerBox.style.display = 'none';

    // Clear password input for security
    const pass = document.getElementById('login-password');
    if (pass) pass.value = '';
}

/**
 * Reset inputs and status banner
 */
function resetMfaInputs() {
    const codeInput = document.getElementById('mfa-code');
    const recoveryInput = document.getElementById('mfa-recovery-code');
    const codeWrapper = document.getElementById('mfa-code-input-wrapper');
    const recoveryWrapper = document.getElementById('mfa-recovery-input-wrapper');
    const banner = document.getElementById('mfa-status-banner');
    const toggleText = document.getElementById('mfa-toggle-text');
    const codeLabel = document.getElementById('mfa-code-label');
    const attemptsCount = document.getElementById('mfa-attempts-count');
    const verifyBtn = document.getElementById('mfa-verify-btn');

    if (codeInput) codeInput.value = '';
    if (recoveryInput) recoveryInput.value = '';
    if (codeWrapper) codeWrapper.style.display = 'block';
    if (recoveryWrapper) recoveryWrapper.style.display = 'none';
    if (banner) { banner.style.display = 'none'; banner.textContent = ''; }
    if (toggleText) toggleText.textContent = 'Use a backup recovery code';
    if (codeLabel) codeLabel.innerHTML = '<i class="fa-solid fa-key" style="margin-right: 5px; color: var(--primary);"></i> Authenticator 6-Digit Code';
    if (attemptsCount) attemptsCount.textContent = '5';
    if (verifyBtn) verifyBtn.disabled = false;
}

/**
 * Display alert/banner in MFA box
 */
function showMfaStatus(message, type = 'error') {
    const banner = document.getElementById('mfa-status-banner');
    if (!banner) return;

    banner.textContent = message;
    banner.style.display = 'block';

    if (type === 'success') {
        banner.style.background = 'rgba(141, 185, 240, 0.2)';
        banner.style.border = '1px solid rgba(141, 185, 240, 0.4)';
        banner.style.color = '#34335a';
    } else {
        banner.style.background = 'rgba(245, 182, 158, 0.2)';
        banner.style.border = '1px solid rgba(245, 182, 158, 0.4)';
        banner.style.color = '#df8a6c';
    }
}

/**
 * Universal alert fallback
 */
function showAuthAlert(msg) {
    alert(msg);
}

function toggleAuth() {
    const loginBox = document.getElementById('login-box');
    const registerBox = document.getElementById('register-box');
    const mfaBox = document.getElementById('mfa-box');
    const forgotBox = document.getElementById('forgot-box');

    if (mfaBox) mfaBox.style.display = 'none';
    if (forgotBox) forgotBox.style.display = 'none';

    if (loginBox.style.display === 'none') {
        loginBox.style.display = 'block';
        registerBox.style.display = 'none';
    } else {
        loginBox.style.display = 'none';
        registerBox.style.display = 'block';
    }
}

// ========================================================
// FORGOT / SET PASSWORD FLOW (EMAIL OTP)
// ========================================================
let _forgotEmail = '';
let _forgotCooldownTimer = null;

function setForgotBanner(msg, type = 'info') {
    const b = document.getElementById('forgot-status-banner');
    if (!b) return;
    if (!msg) { b.style.display = 'none'; return; }
    b.textContent = msg;
    b.className = `otp-status-banner ${type}`;
    b.style.display = 'block';
}

function startForgotResendCooldown() {
    const btn = document.getElementById('forgot-resend-btn');
    if (!btn) return;
    let left = 30;
    btn.disabled = true;
    btn.textContent = `Resend in ${left}s`;
    clearInterval(_forgotCooldownTimer);
    _forgotCooldownTimer = setInterval(() => {
        left -= 1;
        if (left <= 0) {
            clearInterval(_forgotCooldownTimer);
            btn.disabled = false;
            btn.textContent = 'Resend Code';
        } else {
            btn.textContent = `Resend in ${left}s`;
        }
    }, 1000);
}

window.openForgotPasswordBox = function () {
    const loginBox = document.getElementById('login-box');
    const registerBox = document.getElementById('register-box');
    const mfaBox = document.getElementById('mfa-box');
    const forgotBox = document.getElementById('forgot-box');
    if (loginBox) loginBox.style.display = 'none';
    if (registerBox) registerBox.style.display = 'none';
    if (mfaBox) mfaBox.style.display = 'none';
    if (forgotBox) forgotBox.style.display = 'block';
    const preEmail = (document.getElementById('login-email')?.value || '').trim();
    const fe = document.getElementById('forgot-email');
    if (preEmail && fe && !fe.value) fe.value = preEmail;
    window.resetForgotStep();
};

window.closeForgotPasswordBox = function () {
    clearInterval(_forgotCooldownTimer);
    const forgotBox = document.getElementById('forgot-box');
    const loginBox = document.getElementById('login-box');
    if (forgotBox) forgotBox.style.display = 'none';
    if (loginBox) loginBox.style.display = 'block';
};

window.resetForgotStep = function () {
    clearInterval(_forgotCooldownTimer);
    const reqF = document.getElementById('forgot-request-form');
    const confF = document.getElementById('forgot-confirm-form');
    if (reqF) reqF.style.display = 'block';
    if (confF) confF.style.display = 'none';
    setForgotBanner('');
};

async function sendForgotResetOtp(email) {
    const btn = document.getElementById('forgot-send-btn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending...'; }
    try {
        const res = await fetch('/api/auth/password/reset/request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            setForgotBanner(data.error || 'Could not send reset code.', 'error');
            return false;
        }
        _forgotEmail = email;
        document.getElementById('forgot-request-form').style.display = 'none';
        document.getElementById('forgot-confirm-form').style.display = 'block';
        setForgotBanner(data.message || 'Check your email for the 6-digit reset code.', 'success');
        startForgotResendCooldown();
        const codeEl = document.getElementById('forgot-code');
        if (codeEl) codeEl.focus();
        return true;
    } catch (e) {
        setForgotBanner('Network error. Please try again.', 'error');
        return false;
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-paper-plane" style="margin-right: 6px;"></i> Send Reset Code'; }
    }
}

window.resendForgotOtp = function () {
    if (_forgotEmail) sendForgotResetOtp(_forgotEmail);
};

document.addEventListener('DOMContentLoaded', () => {
    const reqForm = document.getElementById('forgot-request-form');
    const confForm = document.getElementById('forgot-confirm-form');
    if (reqForm) {
        reqForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = (document.getElementById('forgot-email')?.value || '').trim().toLowerCase();
            if (!email) return;
            await sendForgotResetOtp(email);
        });
    }
    if (confForm) {
        confForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const code = (document.getElementById('forgot-code')?.value || '').replace(/\D/g, '').trim();
            const pw = document.getElementById('forgot-new-password')?.value || '';
            const cpw = document.getElementById('forgot-confirm-password')?.value || '';
            if (code.length !== 6) {
                setForgotBanner('Please enter the 6-digit code from your email.', 'error');
                return;
            }
            if (pw.length < 6) {
                setForgotBanner('Password must be at least 6 characters long.', 'error');
                return;
            }
            if (pw !== cpw) {
                setForgotBanner('Both password fields do not match.', 'error');
                return;
            }
            const btn = document.getElementById('forgot-confirm-btn');
            if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...'; }
            try {
                const res = await fetch('/api/auth/password/reset/confirm', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: _forgotEmail, code, new_password: pw })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                    setForgotBanner(data.error || 'Could not reset password.', 'error');
                    return;
                }
                const loginEmail = document.getElementById('login-email');
                if (loginEmail) loginEmail.value = _forgotEmail;
                alert(data.message || 'Password updated! You can now sign in with your new password.');
                window.closeForgotPasswordBox();
                if (typeof window.switchLoginMethod === 'function') window.switchLoginMethod('password');
            } catch (err) {
                setForgotBanner('Network error. Please try again.', 'error');
            } finally {
                if (btn) { btn.disabled = false; btn.textContent = 'Save New Password'; }
            }
        });
    }
});

window.loginAsGuest = function() {
    showAuthAlert('Please sign in or create your personal account so your trips, bookings, and profile photo stay completely private.');
};

// Interactive preview of the MFA screen
window.previewMfaScreen = function() {
    startMfaVerification({
        mfa_required: true,
        mfa_token: 'preview-demo-challenge-token',
        user_email_masked: 'demo***@triponext.com',
        expires_in: 300
    });
    showMfaStatus('Interactive 2FA Preview Mode. Test the 6-digit code or switch to recovery code.', 'info');
};

// Auto-fill demo account with 2FA enabled
window.fillDemo2faLogin = function() {
    const emailEl = document.getElementById('login-email');
    const passEl = document.getElementById('login-password');
    if (emailEl && passEl) {
        emailEl.value = 'demo2fa@triponext.com';
        passEl.value = 'Password123!';
        const loginForm = document.getElementById('login-form');
        if (loginForm) {
            loginForm.dispatchEvent(new Event('submit', { cancelable: true }));
        }
    }
};

// Global export for window scope
window.toggleMfaRecoveryMethod = toggleMfaRecoveryMethod;
window.requestMfaEmailOtp = requestMfaEmailOtp;
window.cancelMfaVerification = cancelMfaVerification;
window.toggleAuth = toggleAuth;

