/* Accounts: office-domain registration, password login, passkeys and sessions.
 *
 * Passwords are hashed with scrypt (node built-in, no native module needed).
 * Session tokens are random 32-byte values; only their SHA-256 is stored, so the
 * database never holds anything that can be replayed as a login.
 */
const crypto = require('crypto');
// cookie v2 exports named helpers and takes a single descriptor object.
const { parseCookie, stringifySetCookie } = require('cookie');
const db = require('./db');
const mailer = require('./mailer');
const limit = require('./ratelimit');

const {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse
} = require('@simplewebauthn/server');

const COOKIE = 'chess_session';
const SESSION_DAYS = 30;

const ALLOWED_DOMAINS = String(process.env.ALLOWED_EMAIL_DOMAINS || '')
  .split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);

// When on, a correct domain is not enough: you need an invitation, or an access
// request an administrator has approved.
const REQUIRE_INVITE =
  String(process.env.REQUIRE_INVITE || 'true').toLowerCase() !== 'false';

// ------------------------------------------------------------------ passwords

// scrypt runs on libuv's thread pool, so a sign-in never stalls the game
// clocks and frames running on the main thread.
const scrypt = (password, salt, len, opts) => new Promise((resolve, reject) => {
  crypto.scrypt(password, salt, len, opts, (err, key) => (err ? reject(err) : resolve(key)));
});

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${hash.toString('base64')}`;
}

// Checked against when the account does not exist, so a missing address
// takes as long to reject as a wrong password.
const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');

async function verifyPassword(password, stored) {
  const parts = String(stored || DUMMY_HASH).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, hashB64] = parts;
  const salt = Buffer.from(saltB64, 'base64');
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(String(password), salt, expected.length,
    { N: Number(N), r: Number(r), p: Number(p) });
  return !!stored && expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

// ------------------------------------------------------------- rate limits

// Wrong passwords: per address (stops guessing one account from many IPs) and
// per IP (stops one machine trying many accounts). Only failures count.
const FAIL_WINDOW = 15 * 60000;
const FAIL_PER_EMAIL = 8;
const FAIL_PER_IP = 30;

function loginBlocked(req, email) {
  return limit.blocked('fail-ip:' + req.ip, FAIL_PER_IP, FAIL_WINDOW) ||
    (email ? limit.blocked('fail-email:' + email, FAIL_PER_EMAIL, FAIL_WINDOW) : 0);
}
function loginFailed(req, email) {
  limit.hit('fail-ip:' + req.ip, FAIL_WINDOW);
  if (email) limit.hit('fail-email:' + email, FAIL_WINDOW);
}
const tooMany = (res, wait) => {
  res.set('Retry-After', String(wait));
  return res.status(429).json({ error: `Too many attempts. Try again in ${limit.fmt(wait)}.` });
};

// ------------------------------------------------------------------ validation

function emailDomainAllowed(email) {
  if (!ALLOWED_DOMAINS.length) return true;         // no restriction configured
  const domain = email.split('@')[1];
  return !!domain && ALLOWED_DOMAINS.includes(domain.toLowerCase());
}

function validateRegistration({ email, name, password }) {
  const e = String(email || '').trim().toLowerCase();
  const n = String(name || '').trim();
  const p = String(password || '');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return { error: 'Enter a valid email address.' };
  if (!emailDomainAllowed(e)) {
    return { error: `Registration is limited to ${ALLOWED_DOMAINS.join(', ')} addresses.` };
  }
  if (n.length < 2 || n.length > 20) return { error: 'Display name must be 2–20 characters.' };
  if (p.length < 8) return { error: 'Password must be at least 8 characters.' };
  if (p.length > 200) return { error: 'Password is too long.' };
  return { email: e, name: n, password: p };
}

// ------------------------------------------------------------------ sessions

async function createSession(res, userId, userAgent) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);

  await db.query(
    'INSERT INTO sessions (token_hash, user_id, expires_at, user_agent) VALUES ($1,$2,$3,$4)',
    [tokenHash, userId, expires, String(userAgent || '').slice(0, 300)]
  );
  res.setHeader('Set-Cookie', stringifySetCookie({
    name: COOKIE,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
    // Secure whenever this sign-in arrived over HTTPS (directly, or through a
    // trusted proxy), so the token is never sent back over plain HTTP. A
    // plain-HTTP LAN setup still works because there the request is not secure.
    secure: !!(res.req && res.req.secure) || String(process.env.COOKIE_SECURE || '') === 'true'
  }));
  return token;
}

async function userFromCookieHeader(header) {
  const token = parseCookie(header || '')[COOKIE];
  if (!token) return null;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const { rows } = await db.query(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()
       AND u.is_active AND u.is_approved`,
    [tokenHash]
  );
  return rows[0] || null;
}

async function destroySession(req, res) {
  const token = parseCookie(req.headers.cookie || '')[COOKIE];
  if (token) {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }
  res.setHeader('Set-Cookie', stringifySetCookie({
    name: COOKIE, value: '', httpOnly: true, path: '/', maxAge: 0
  }));
}

// Express middleware: attaches req.user when a valid session cookie is present.
async function attachUser(req, res, next) {
  try {
    req.user = await userFromCookieHeader(req.headers.cookie);
  } catch (err) {
    console.error('[auth] session lookup failed:', err.message);
    req.user = null;
  }
  next();
}

const requireUser = (req, res, next) =>
  req.user ? next() : res.status(401).json({ error: 'Sign in first.' });

// ------------------------------------------------------------------ webauthn

// The relying-party ID must be the bare hostname the page is served from.
function rpFromRequest(req) {
  const host = String(req.headers.host || 'localhost:3000');
  const hostname = host.split(':')[0];
  const proto = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http');
  return { rpID: hostname, origin: `${proto}://${host}` };
}

const CHALLENGE_TTL_MS = 5 * 60000;

async function storeChallenge(kind, challenge, userId) {
  const handle = crypto.randomBytes(16).toString('base64url');
  await db.query(
    `INSERT INTO webauthn_challenges (handle, challenge, user_id, kind, expires_at)
     VALUES ($1,$2,$3,$4,$5)`,
    [handle, challenge, userId || null, kind, new Date(Date.now() + CHALLENGE_TTL_MS)]
  );
  return handle;
}

async function takeChallenge(handle, kind) {
  const { rows } = await db.query(
    `DELETE FROM webauthn_challenges
     WHERE handle = $1 AND kind = $2 AND expires_at > now()
     RETURNING challenge, user_id`,
    [String(handle || ''), kind]
  );
  return rows[0] || null;
}

// --------------------------------------------------------------- one-time codes

const OTP_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_SECONDS = 60;

const hashCode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');

/** Six digits, drawn from the CSPRNG rather than Math.random. */
function generateCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

/** Create a code, store its hash, and email it. */
async function issueAndSend(user, purpose) {
  const code = generateCode();
  const expiresAt = new Date(Date.now() + OTP_MINUTES * 60000);
  await db.issueOtp(user.id, purpose, hashCode(code), expiresAt);
  await mailer.sendOtp({
    email: user.email,
    name: user.display_name,
    code,
    purpose,
    minutes: OTP_MINUTES
  });
}

/**
 * Check a submitted code. Returns { ok } or { error }.
 * Counts attempts so a six-digit code cannot be guessed by brute force.
 */
async function checkCode(user, purpose, submitted) {
  const code = String(submitted || '').trim();
  if (!/^\d{6}$/.test(code)) return { error: 'Enter the 6-digit code from your email.' };

  const row = await db.latestOtp(user.id, purpose);
  if (!row) return { error: 'No code is outstanding. Request a new one.' };

  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db.dropOtp(row.id);
    return { error: 'That code has expired. Request a new one.' };
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    await db.dropOtp(row.id);
    return { error: 'Too many incorrect attempts. Request a new code.' };
  }

  const expected = Buffer.from(row.code_hash, 'hex');
  const actual = Buffer.from(hashCode(code), 'hex');
  const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

  if (!matches) {
    const attempts = await db.bumpOtpAttempts(row.id);
    const left = Math.max(0, OTP_MAX_ATTEMPTS - attempts);
    return { error: left ? `Incorrect code — ${left} attempt${left === 1 ? '' : 's'} left.`
                         : 'Too many incorrect attempts. Request a new code.' };
  }

  await db.consumeOtp(row.id);
  return { ok: true };
}

/** Stop someone hammering the resend button (and our mail quota). */
async function resendTooSoon(user, purpose) {
  const row = await db.latestOtp(user.id, purpose);
  if (!row) return false;
  const age = (Date.now() - new Date(row.created_at).getTime()) / 1000;
  return age < OTP_RESEND_SECONDS ? Math.ceil(OTP_RESEND_SECONDS - age) : false;
}


// ------------------------------------------------------------------ routes

function mount(app) {
  // Only the API needs to know who is asking. Scoping this keeps a session
  // lookup in Postgres off every script, stylesheet and image request.
  app.use('/api', attachUser);

  // A general ceiling on the routes that send email or check secrets.
  const authBurst = limit.perIp('auth', 40, 15 * 60000);
  ['/api/auth/register', '/api/auth/verify', '/api/auth/otp/resend',
    '/api/auth/password/forgot', '/api/auth/password/reset',
    '/api/auth/passkey/login/options', '/api/auth/passkey/login/verify',
    '/api/access/request'].forEach((route) => app.post(route, authBurst));

  app.get('/api/auth/config', (req, res) => {
    res.json({
      domains: ALLOWED_DOMAINS,
      requireInvite: REQUIRE_INVITE,
      // WebAuthn needs a secure context: HTTPS, or localhost as a special case.
      passkeysAvailable: true
    });
  });

  app.get('/api/auth/me', (req, res) => {
    res.json({ user: req.user ? db.publicUser(req.user) : null });
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const v = validateRegistration(req.body || {});
      if (v.error) return res.status(400).json({ error: v.error });

      if (await db.findUserByEmail(v.email)) {
        return res.status(409).json({ error: 'That email is already registered — sign in instead.' });
      }

      // An invitation link is proof the address works, so it stands in for the code.
      const admin = require('./admin');
      const token = String((req.body || {}).invite || '').trim();
      let invitation = null;
      if (token) {
        invitation = await db.findInvitation(admin.hashToken(token));
        if (!invitation) {
          return res.status(400).json({ error: 'That invitation has expired or has already been used.' });
        }
        if (invitation.email !== v.email) {
          return res.status(400).json({ error: 'That invitation was issued for a different email address.' });
        }
      }

      // Not invited and not already approved: take the account now but hold it
      // closed, and put the person in front of an administrator. Deliberately
      // free of any email step, so signing up works whether or not SMTP is set.
      if (!invitation && REQUIRE_INVITE && !(await db.approvedRequestFor(v.email))) {
        const held = await db.createUser({
          email: v.email, name: v.name, passwordHash: await hashPassword(v.password),
          approved: false
        });
        await db.createAccessRequest(v.email, v.name, null);
        admin.notifyAdmins(req, { applicant: v.name, applicantEmail: v.email, note: null });
        console.log(`[auth] ${v.email} signed up and is waiting for approval`);

        return res.json({
          pendingApproval: true,
          email: held.email,
          message: 'Your account has been created and is waiting for an administrator '
            + 'to approve it. Once it is approved you can sign in with the password '
            + 'you just chose.'
        });
      }

      const row = await db.createUser({
        email: v.email, name: v.name, passwordHash: await hashPassword(v.password)
      });

      if (invitation) {
        await db.acceptInvitation(invitation.id);
        await db.markVerified(row.id);        // receiving the invitation already proved the address
        await createSession(res, row.id, req.headers['user-agent']);
        await db.touchLogin(row.id);
        const fresh = await db.findUserById(row.id);
        return res.json({ user: db.publicUser(fresh) });
      }

      // No invitation: fall back to proving the address with a code.
      await issueAndSend(row, 'signup');
      res.json({
        needsVerification: true,
        email: row.email,
        message: `We sent a 6-digit code to ${row.email}. Enter it to finish setting up your account.`
      });
    } catch (err) {
      console.error('[auth] register:', err);
      res.status(500).json({ error: 'Could not create the account.' });
    }
  });

  // ---- confirm the address with the emailed code ----
  app.post('/api/auth/verify', async (req, res) => {
    try {
      const email = String((req.body || {}).email || '').trim().toLowerCase();
      const user = await db.findUserByEmail(email);
      if (!user) return res.status(400).json({ error: 'That code is not valid.' });
      if (user.email_verified) return res.status(400).json({ error: 'This address is already verified — just sign in.' });

      const result = await checkCode(user, 'signup', (req.body || {}).code);
      if (result.error) return res.status(400).json({ error: result.error });

      await db.markVerified(user.id);
      // Confirming the address is not the same as being let in.
      if (user.is_approved === false) {
        return res.status(403).json({
          error: 'Your address is confirmed, but an administrator still has to approve your account.',
          pendingApproval: true
        });
      }
      await createSession(res, user.id, req.headers['user-agent']);
      await db.touchLogin(user.id);
      const fresh = await db.findUserById(user.id);
      res.json({ user: db.publicUser(fresh) });
    } catch (err) {
      console.error('[auth] verify:', err);
      res.status(500).json({ error: 'Could not verify that code.' });
    }
  });

  // ---- send another code ----
  app.post('/api/auth/otp/resend', async (req, res) => {
    const generic = { ok: true, message: 'If that address needs a code, one is on its way.' };
    try {
      const email = String((req.body || {}).email || '').trim().toLowerCase();
      const purpose = (req.body || {}).purpose === 'reset' ? 'reset' : 'signup';
      const user = await db.findUserByEmail(email);
      if (!user) return res.json(generic);
      if (purpose === 'signup' && user.email_verified) return res.json(generic);

      const wait = await resendTooSoon(user, purpose);
      if (wait) return res.status(429).json({ error: `Please wait ${wait}s before asking for another code.` });

      await issueAndSend(user, purpose);
      res.json(generic);
    } catch (err) {
      console.error('[auth] resend:', err);
      res.json(generic);
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const email = String((req.body || {}).email || '').trim().toLowerCase();
      const password = String((req.body || {}).password || '');
      const wait = loginBlocked(req, email);
      if (wait) return tooMany(res, wait);
      const row = await db.findUserByEmail(email);
      // Same message either way, so this cannot be used to probe for addresses.
      if (!(await verifyPassword(password, row && row.password_hash))) {
        loginFailed(req, email);
        return res.status(401).json({ error: 'Email or password is incorrect.' });
      }
      limit.clear('fail-email:' + email);
      // Signed up, but no administrator has let them in yet.
      if (row.is_approved === false) {
        return res.status(403).json({
          error: 'Your account is still waiting for an administrator to approve it.',
          pendingApproval: true
        });
      }
      if (row.is_active === false) {
        return res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      }
      // Correct password, but the address was never confirmed.
      if (!row.email_verified) {
        await issueAndSend(row, 'signup').catch(() => {});
        return res.status(403).json({
          error: 'Confirm your email address first — we have sent you a new code.',
          needsVerification: true,
          email: row.email
        });
      }
      await createSession(res, row.id, req.headers['user-agent']);
      await db.touchLogin(row.id);
      res.json({ user: db.publicUser(row) });
    } catch (err) {
      console.error('[auth] login:', err);
      res.status(500).json({ error: 'Sign-in failed.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    await destroySession(req, res);
    res.json({ ok: true });
  });

  // ---- passkey enrolment (must already be signed in) ----
  app.post('/api/auth/passkey/register/options', requireUser, async (req, res) => {
    try {
      const { rpID } = rpFromRequest(req);
      const { rows } = await db.query(
        'SELECT credential_id, transports FROM webauthn_credentials WHERE user_id = $1',
        [req.user.id]
      );
      const options = await generateRegistrationOptions({
        rpName: 'Archon Gaming',
        rpID,
        userID: Buffer.from(String(req.user.id)),
        userName: req.user.email,
        userDisplayName: req.user.display_name,
        attestationType: 'none',
        excludeCredentials: rows.map((r) => ({ id: r.credential_id, transports: r.transports || undefined })),
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' }
      });
      const handle = await storeChallenge('register', options.challenge, req.user.id);
      res.json({ options, handle });
    } catch (err) {
      console.error('[auth] passkey options:', err);
      res.status(500).json({ error: 'Could not start passkey setup.' });
    }
  });

  app.post('/api/auth/passkey/register/verify', requireUser, async (req, res) => {
    try {
      const { handle, response, label } = req.body || {};
      const saved = await takeChallenge(handle, 'register');
      if (!saved || saved.user_id !== req.user.id) {
        return res.status(400).json({ error: 'Passkey setup expired — try again.' });
      }
      const { rpID, origin } = rpFromRequest(req);
      const verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: saved.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID
      });
      if (!verification.verified) return res.status(400).json({ error: 'Passkey could not be verified.' });

      const info = verification.registrationInfo;
      const cred = info.credential;
      await db.query(
        `INSERT INTO webauthn_credentials (user_id, credential_id, public_key, counter, transports, label)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (credential_id) DO NOTHING`,
        [req.user.id, cred.id, Buffer.from(cred.publicKey), cred.counter || 0,
         cred.transports || null, String(label || 'Passkey').slice(0, 40)]
      );
      res.json({ ok: true });
    } catch (err) {
      console.error('[auth] passkey verify:', err);
      res.status(500).json({ error: 'Passkey registration failed.' });
    }
  });

  app.get('/api/auth/passkey/list', requireUser, async (req, res) => {
    const { rows } = await db.query(
      `SELECT id, label, created_at, last_used_at FROM webauthn_credentials
       WHERE user_id = $1 ORDER BY created_at`,
      [req.user.id]
    );
    res.json({ passkeys: rows });
  });

  app.delete('/api/auth/passkey/:id', requireUser, async (req, res) => {
    await db.query('DELETE FROM webauthn_credentials WHERE id = $1 AND user_id = $2',
      [Number(req.params.id) || 0, req.user.id]);
    res.json({ ok: true });
  });

  // ---- passkey sign-in ----
  app.post('/api/auth/passkey/login/options', async (req, res) => {
    try {
      const { rpID } = rpFromRequest(req);
      const email = String((req.body || {}).email || '').trim().toLowerCase();
      let allow;
      if (email) {
        const user = await db.findUserByEmail(email);
        if (user) {
          const { rows } = await db.query(
            'SELECT credential_id, transports FROM webauthn_credentials WHERE user_id = $1',
            [user.id]
          );
          allow = rows.map((r) => ({ id: r.credential_id, transports: r.transports || undefined }));
        }
      }
      const options = await generateAuthenticationOptions({
        rpID,
        userVerification: 'preferred',
        allowCredentials: allow && allow.length ? allow : undefined
      });
      const handle = await storeChallenge('login', options.challenge, null);
      res.json({ options, handle });
    } catch (err) {
      console.error('[auth] passkey login options:', err);
      res.status(500).json({ error: 'Could not start passkey sign-in.' });
    }
  });

  app.post('/api/auth/passkey/login/verify', async (req, res) => {
    try {
      const { handle, response } = req.body || {};
      const saved = await takeChallenge(handle, 'login');
      if (!saved) return res.status(400).json({ error: 'Sign-in expired — try again.' });

      const { rows } = await db.query(
        'SELECT * FROM webauthn_credentials WHERE credential_id = $1',
        [String((response || {}).id || '')]
      );
      const stored = rows[0];
      if (!stored) return res.status(401).json({ error: 'This passkey is not registered.' });

      const { rpID, origin } = rpFromRequest(req);
      const verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: saved.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: stored.credential_id,
          publicKey: new Uint8Array(stored.public_key),
          counter: Number(stored.counter),
          transports: stored.transports || undefined
        }
      });
      if (!verification.verified) return res.status(401).json({ error: 'Passkey rejected.' });

      await db.query(
        'UPDATE webauthn_credentials SET counter = $2, last_used_at = now() WHERE id = $1',
        [stored.id, verification.authenticationInfo.newCounter]
      );
      const user = await db.findUserById(stored.user_id);
      if (!user) return res.status(401).json({ error: 'This passkey is not registered.' });
      if (user.is_active === false) {
        return res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      }
      if (user.is_approved === false) {
        return res.status(403).json({
          error: 'Your account is still waiting for an administrator to approve it.',
          pendingApproval: true
        });
      }
      await createSession(res, user.id, req.headers['user-agent']);
      await db.touchLogin(user.id);
      res.json({ user: db.publicUser(user) });
    } catch (err) {
      console.error('[auth] passkey login verify:', err);
      res.status(500).json({ error: 'Passkey sign-in failed.' });
    }
  });

  // ---- password change (signed in, knows the current password) ----
  app.post('/api/auth/password/change', requireUser, async (req, res) => {
    try {
      const current = String((req.body || {}).currentPassword || '');
      const next = String((req.body || {}).newPassword || '');
      const wait = loginBlocked(req, req.user.email);
      if (wait) return tooMany(res, wait);
      if (!(await verifyPassword(current, req.user.password_hash))) {
        loginFailed(req, req.user.email);
        // 403, not 401: the session is perfectly valid, the password was wrong.
        // A 401 here would make the client think it had been signed out.
        return res.status(403).json({ error: 'Your current password is incorrect.' });
      }
      if (next.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });
      if (next === current) return res.status(400).json({ error: 'Pick a password you have not used here before.' });

      await db.setPassword(req.user.id, await hashPassword(next));
      // Invalidate every session, then hand this browser a fresh one.
      await db.dropSessionsFor(req.user.id);
      await createSession(res, req.user.id, req.headers['user-agent']);
      res.json({ ok: true, signedOutElsewhere: true });
    } catch (err) {
      console.error('[auth] password change:', err);
      res.status(500).json({ error: 'Could not change the password.' });
    }
  });

  // ---- forgot password ----
  // The reset link is emailed when SMTP is configured; otherwise it is written
  // to the server log for an administrator to pass on. Either way the response
  // is identical, so this cannot be used to discover which emails exist.
  app.post('/api/auth/password/forgot', async (req, res) => {
    // Always the same answer, so this cannot be used to discover which
    // addresses have accounts.
    const generic = { ok: true, message: 'If that address has an account, a 6-digit code is on its way.' };
    try {
      const email = String((req.body || {}).email || '').trim().toLowerCase();
      const user = await db.findUserByEmail(email);
      if (user) {
        const wait = await resendTooSoon(user, 'reset');
        if (!wait) await issueAndSend(user, 'reset');
      }
      res.json(generic);
    } catch (err) {
      console.error('[auth] forgot password:', err);
      res.json(generic);
    }
  });

  app.post('/api/auth/password/reset', async (req, res) => {
    try {
      const email = String((req.body || {}).email || '').trim().toLowerCase();
      const password = String((req.body || {}).password || '');
      if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });

      const user = await db.findUserByEmail(email);
      // Same wording whether or not the address exists.
      if (!user) return res.status(400).json({ error: 'That code is not valid.' });

      const result = await checkCode(user, 'reset', (req.body || {}).code);
      if (result.error) return res.status(400).json({ error: result.error });

      await db.setPassword(user.id, await hashPassword(password));
      // A confirmed reset also proves the address works.
      if (!user.email_verified) await db.markVerified(user.id);
      await db.dropSessionsFor(user.id);        // kick out anyone holding an old session
      // A new password does not get an unapproved account past the gate either.
      if (user.is_approved === false) {
        return res.json({
          pendingApproval: true,
          message: 'Your password has been changed, but your account is still waiting '
            + 'for an administrator to approve it.'
        });
      }
      await createSession(res, user.id, req.headers['user-agent']);
      const fresh = await db.findUserById(user.id);
      res.json({ user: db.publicUser(fresh) });
    } catch (err) {
      console.error('[auth] reset password:', err);
      res.status(500).json({ error: 'Could not reset the password.' });
    }
  });

  // ---- profile, settings, scoreboard ----
  app.put('/api/settings', requireUser, async (req, res) => {
    const incoming = (req.body || {}).settings || {};
    const allowed = ['pieceTheme', 'boardTheme', 'showCoords', 'showLegalMoves', 'autoQueen', 'sounds'];
    const merged = Object.assign({}, req.user.settings || {});
    for (const key of allowed) {
      if (incoming[key] !== undefined) merged[key] = incoming[key];
    }
    // The interface colour theme. It ends up in a data attribute on every
    // page, so only a short lowercase id is accepted.
    if (typeof incoming.uiTheme === 'string' && /^[a-z]{1,20}$/.test(incoming.uiTheme)) {
      merged.uiTheme = incoming.uiTheme;
    }
    const saved = await db.saveSettings(req.user.id, merged);
    res.json({ settings: saved });
  });

  app.get('/api/scoreboard', async (req, res) => {
    try {
      // One board per game, each counting only what was played since it was
      // last reset. `recent` still feeds the chess history table below them.
      const [boards, recent] = await Promise.all([db.allBoards(50), db.recentGames(20)]);
      res.json({ boards, recent });
    } catch (err) {
      console.error('[scoreboard]', err);
      res.status(500).json({ error: 'Could not load the scoreboards.' });
    }
  });

  app.get('/api/history', requireUser, async (req, res) => {
    res.json({ games: await db.gameHistory(req.user.id, 30) });
  });
}

module.exports = {
  mount, attachUser, requireUser, userFromCookieHeader,
  hashPassword, verifyPassword, emailDomainAllowed, validateRegistration,
  ALLOWED_DOMAINS, REQUIRE_INVITE
};
