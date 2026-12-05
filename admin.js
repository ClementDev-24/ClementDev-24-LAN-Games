/* Administration: the default account, invitations, and access requests.
 *
 * Onboarding has two directions, and both end in the same place — an
 * invitation tied to an organisation address:
 *
 *   1. An admin invites someone by email.
 *   2. Someone asks for access, and an admin approves it.
 *
 * Because an invitation link can only be read by whoever receives the email,
 * accepting one proves the address; those sign-ups skip the OTP step.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const mailer = require('./mailer');

const INVITE_DAYS = 7;

const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');

/** Invitations are only useful with a real link, so work out our own address. */
function baseUrl(req) {
  const host = req.headers.host || `localhost:${process.env.PORT || 3000}`;
  const proto = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http');
  return `${proto}://${host}`;
}

/**
 * Tell every active administrator that somebody is waiting. Fire-and-forget:
 * a mail problem must never fail the sign-up that triggered it. With no SMTP
 * configured the notice lands in the server log, and the admin page still
 * shows the request either way.
 */
function notifyAdmins(req, { applicant, applicantEmail, note }) {
  db.listAllUsers()
    .then((users) => users.filter((u) => u.is_admin && u.is_active))
    .then((admins) => Promise.all(admins.map((a) => mailer.sendRequestNotice({
      to: a.email,
      applicant,
      applicantEmail,
      note,
      link: `${baseUrl(req)}/admin.html`
    }))))
    .catch((err) => console.error('[admin] could not notify admins:', err.message));
}

/** Create the invitation row and email the link. Returns the plain token. */
async function inviteEmail(email, invitedByUser, req) {
  const token = newToken();
  const expires = new Date(Date.now() + INVITE_DAYS * 86400000);
  await db.createInvitation(email, hashToken(token), invitedByUser ? invitedByUser.id : null, expires);

  const link = `${baseUrl(req)}/login.html?invite=${token}`;
  await mailer.sendInvite({
    email,
    link,
    invitedBy: invitedByUser ? invitedByUser.display_name : 'An administrator',
    days: INVITE_DAYS
  });
  return { token, link, expires };
}

// ------------------------------------------------------------ default admin

/**
 * Make sure there is always a way in. Runs at boot: if no active admin exists,
 * create (or promote) the configured address. Without ADMIN_PASSWORD a strong
 * one is generated and printed once — it is never stored in plain text.
 */
// Passwords that have appeared in documentation are as good as public.
const KNOWN_SAMPLE_PASSWORDS = ['ChangeMe-Archon-2026!', 'change-me', 'changeme', 'admin', 'password'];
const PASSWORD_FILE = path.join(__dirname, '.admin-password');

async function ensureDefaultAdmin(hashPassword) {
  if (KNOWN_SAMPLE_PASSWORDS.includes(String(process.env.ADMIN_PASSWORD || ''))) {
    console.warn('[admin] ADMIN_PASSWORD in .env is a published sample. Change it, and change the '
      + 'administrator password in Settings if that account already exists.');
  }
  const existing = await db.countAdmins();
  if (existing > 0) return null;

  const email = String(process.env.ADMIN_EMAIL || 'admin@platform3solutions.com').trim().toLowerCase();
  const name = String(process.env.ADMIN_NAME || 'Administrator').trim().slice(0, 20);

  let user = await db.findUserByEmail(email);
  if (user) {
    await db.setAdmin(user.id, true);
    await db.setActive(user.id, true);
    console.log(`[admin] promoted the existing account ${email} to administrator.`);
    return { email, promoted: true };
  }

  const generated = !process.env.ADMIN_PASSWORD;
  const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');

  user = await db.createUser({ email, name, passwordHash: await hashPassword(password) });
  await db.setAdmin(user.id, true);
  await db.markVerified(user.id);           // the bootstrap account needs no email round trip

  console.log('\n========================================================');
  console.log(' Default administrator created');
  console.log(`   email    : ${email}`);
  if (generated) {
    // Not printed: stdout usually ends up in server.log, which outlives the
    // moment and is easy to share. A file only this user can read is safer.
    try {
      fs.writeFileSync(PASSWORD_FILE, password + '\n', { mode: 0o600 });
      console.log(`   password : written to ${PASSWORD_FILE} (readable only by you)`);
      console.log('   ^ sign in, change it in Settings, then delete that file.');
    } catch (err) {
      console.log(`   password : ${password}`);
      console.log(`   (could not write ${PASSWORD_FILE}: ${err.message}) Change it in Settings now.`);
    }
  } else {
    console.log('   password : (from ADMIN_PASSWORD in .env)');
  }
  console.log('========================================================\n');
  return { email, password: generated ? password : null, created: true };
}

// ------------------------------------------------------------------ routes

function mount(app, { requireUser }) {
  const requireAdmin = (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Sign in first.' });
    if (!req.user.is_admin) return res.status(403).json({ error: 'Administrators only.' });
    next();
  };

  // ---- anyone with an organisation address may ask to be let in ----
  app.post('/api/access/request', async (req, res) => {
    // Deliberately uniform: never reveal whether an address already has an account.
    const generic = {
      ok: true,
      message: 'Your request has been sent. An administrator will review it and you will get an email.'
    };
    try {
      const auth = require('./auth');
      const email = String((req.body || {}).email || '').trim().toLowerCase();
      const name = String((req.body || {}).name || '').trim();
      const note = String((req.body || {}).note || '').trim().slice(0, 300);

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Enter a valid email address.' });
      }
      if (!auth.emailDomainAllowed(email)) {
        return res.status(400).json({
          error: `Access is limited to ${auth.ALLOWED_DOMAINS.join(', ')} addresses.`
        });
      }
      if (name.length < 2 || name.length > 20) {
        return res.status(400).json({ error: 'Give a display name of 2–20 characters.' });
      }

      const existing = await db.findUserByEmail(email);
      if (existing) return res.json(generic);          // already has an account

      await db.createAccessRequest(email, name, note || null);
      notifyAdmins(req, { applicant: name, applicantEmail: email, note });

      res.json(generic);
    } catch (err) {
      console.error('[admin] access request:', err);
      res.json(generic);
    }
  });

  // ---- admin: who is waiting ----
  app.get('/api/admin/requests', requireAdmin, async (req, res) => {
    res.json({ requests: await db.listAccessRequests(req.query.status || null) });
  });

  app.post('/api/admin/requests/:id/approve', requireAdmin, async (req, res) => {
    try {
      const row = await db.decideAccessRequest(Number(req.params.id) || 0, 'approved', req.user.id);
      if (!row) return res.status(404).json({ error: 'That request is no longer pending.' });

      // Someone who used the create-account page already has an account waiting
      // behind this request. Switching it on is all that is needed, and it needs
      // no email: they sign in with the password they chose when they signed up.
      const waiting = await db.findUserByEmail(row.email);
      if (waiting && waiting.is_approved === false) {
        await db.approveUser(waiting.id);
        return res.json({ ok: true, request: row, activated: true });
      }

      // Nobody has an account yet, so fall back to inviting them by email.
      const invite = await inviteEmail(row.email, req.user, req);
      res.json({ ok: true, request: row, invitedUntil: invite.expires });
    } catch (err) {
      console.error('[admin] approve:', err);
      res.status(500).json({ error: 'Could not approve that request.' });
    }
  });

  app.post('/api/admin/requests/:id/reject', requireAdmin, async (req, res) => {
    try {
      const row = await db.decideAccessRequest(Number(req.params.id) || 0, 'rejected', req.user.id);
      if (!row) return res.status(404).json({ error: 'That request is no longer pending.' });

      // Drop the account that was held behind this request so the address can
      // apply again later. Only ever removes a never-approved account, so no
      // history belonging to a real player can be caught by this.
      await db.deletePendingUser(row.email);

      mailer.sendRequestRejected({ email: row.email, name: row.display_name })
        .catch((err) => console.error('[admin] rejection notice failed:', err.message));
      res.json({ ok: true, request: row });
    } catch (err) {
      console.error('[admin] reject:', err);
      res.status(500).json({ error: 'Could not reject that request.' });
    }
  });

  // ---- admin: invite somebody directly ----
  app.post('/api/admin/invite', requireAdmin, async (req, res) => {
    try {
      const auth = require('./auth');
      const email = String((req.body || {}).email || '').trim().toLowerCase();

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Enter a valid email address.' });
      }
      if (!auth.emailDomainAllowed(email)) {
        return res.status(400).json({
          error: `Invitations are limited to ${auth.ALLOWED_DOMAINS.join(', ')} addresses.`
        });
      }
      if (await db.findUserByEmail(email)) {
        return res.status(409).json({ error: 'That address already has an account.' });
      }

      const invite = await inviteEmail(email, req.user, req);
      res.json({
        ok: true,
        email,
        expiresAt: invite.expires,
        emailed: mailer.mode() === 'smtp',
        // Without SMTP the link only reaches the server log, so hand it to the
        // admin who is already authorised to create the account anyway.
        link: mailer.mode() === 'smtp' ? undefined : invite.link
      });
    } catch (err) {
      console.error('[admin] invite:', err);
      res.status(500).json({ error: 'Could not send that invitation.' });
    }
  });

  app.get('/api/admin/invitations', requireAdmin, async (req, res) => {
    res.json({ invitations: await db.listInvitations(100) });
  });

  app.delete('/api/admin/invitations/:id', requireAdmin, async (req, res) => {
    const ok = await db.revokeInvitation(Number(req.params.id) || 0);
    res.json({ ok });
  });

  // ---- admin: manage people ----
  app.get('/api/admin/users', requireAdmin, async (req, res) => {
    res.json({ users: await db.listAllUsers() });
  });

  app.post('/api/admin/users/:id/role', requireAdmin, async (req, res) => {
    const id = Number(req.params.id) || 0;
    const makeAdmin = !!(req.body || {}).isAdmin;
    // Never let the last administrator remove their own access.
    if (!makeAdmin && (await db.countAdmins()) <= 1) {
      return res.status(400).json({ error: 'There must be at least one administrator.' });
    }
    await db.setAdmin(id, makeAdmin);
    res.json({ ok: true });
  });

  // ---- admin: the per-game boards, and clearing them ----
  app.get('/api/admin/scoreboards', requireAdmin, async (req, res) => {
    try {
      res.json({ boards: await db.allBoards(50) });
    } catch (err) {
      console.error('[admin] scoreboards:', err);
      res.status(500).json({ error: 'Could not load the scoreboards.' });
    }
  });

  app.post('/api/admin/scoreboard/:game/reset', requireAdmin, async (req, res) => {
    try {
      const game = String(req.params.game || '').toLowerCase();
      if (!db.isScoreGame(game)) return res.status(400).json({ error: 'Unknown game.' });

      const row = await db.resetScoreboard(game, req.user.id);
      console.log(`[admin] ${req.user.email} reset the ${game} scoreboard`);
      res.json({ ok: true, game, resetAt: row.reset_at });
    } catch (err) {
      console.error('[admin] scoreboard reset:', err);
      res.status(500).json({ error: 'Could not reset that scoreboard.' });
    }
  });

  app.post('/api/admin/users/:id/active', requireAdmin, async (req, res) => {
    const id = Number(req.params.id) || 0;
    const active = !!(req.body || {}).isActive;
    if (id === req.user.id && !active) {
      return res.status(400).json({ error: 'You cannot deactivate your own account.' });
    }
    if (!active) {
      const target = await db.findUserById(id);
      if (target && target.is_admin && (await db.countAdmins()) <= 1) {
        return res.status(400).json({ error: 'There must be at least one active administrator.' });
      }
    }
    await db.setActive(id, active);
    if (!active) await db.dropSessionsFor(id);       // sign them out immediately
    res.json({ ok: true });
  });
}

module.exports = {
  mount, ensureDefaultAdmin, inviteEmail, hashToken, notifyAdmins, INVITE_DAYS
};
