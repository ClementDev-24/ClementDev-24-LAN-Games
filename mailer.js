/* Outbound email: one-time passcodes for sign-up verification and password reset.
 *
 * Configure either SMTP_URL, or the SMTP_HOST/PORT/USER/PASS set. With neither,
 * codes are printed to the server log so the flow still works on a box without
 * a mail server — useful for testing, not for real users.
 */
'use strict';

const nodemailer = require('nodemailer');

let transport = null;
let mode = 'log';        // 'smtp' | 'log'

function build() {
  if (process.env.SMTP_URL) {
    transport = nodemailer.createTransport(process.env.SMTP_URL);
    mode = 'smtp';
    return;
  }
  if (process.env.SMTP_HOST) {
    const port = Number(process.env.SMTP_PORT) || 587;
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      // 465 is implicit TLS; 587 upgrades with STARTTLS
      secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined
    });
    mode = 'smtp';
    return;
  }
  transport = null;
  mode = 'log';
}

build();

const from = () =>
  process.env.SMTP_FROM || process.env.SMTP_USER || 'Archon Gaming <no-reply@localhost>';

/** Check the connection at boot so misconfiguration is obvious immediately. */
async function verify() {
  if (mode !== 'smtp') {
    console.warn('[mail] no SMTP configured — one-time codes will be printed to this log.');
    console.warn('[mail] set SMTP_URL (or SMTP_HOST/USER/PASS) in .env to send real email.');
    return false;
  }
  try {
    await transport.verify();
    console.log(`[mail] SMTP ready, sending as ${from()}`);
    return true;
  } catch (err) {
    console.error('[mail] SMTP check failed:', err.message);
    console.error('[mail] codes will be printed to this log until it is fixed.');
    return false;
  }
}

const PURPOSE_COPY = {
  signup: {
    subject: 'Your Archon Gaming verification code',
    lead: 'Welcome to Archon Gaming. Use this code to finish creating your account:'
  },
  reset: {
    subject: 'Your Archon Gaming password reset code',
    lead: 'Use this code to choose a new password:'
  }
};

function textBody(name, code, purpose, minutes) {
  const copy = PURPOSE_COPY[purpose] || PURPOSE_COPY.signup;
  return `Hello ${name},\n\n${copy.lead}\n\n    ${code}\n\n` +
    `The code expires in ${minutes} minutes and can be used once.\n\n` +
    `If you did not request this, you can ignore this email.\n`;
}

function htmlBody(name, code, purpose, minutes) {
  const copy = PURPOSE_COPY[purpose] || PURPOSE_COPY.signup;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<div style="font-family:Segoe UI,system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1d2026">
  <h2 style="margin:0 0 4px">&#9812; Archon Gaming</h2>
  <p style="margin:0 0 18px;color:#5b6172">Hello ${esc(name)}, ${esc(copy.lead)}</p>
  <div style="font-size:34px;font-weight:700;letter-spacing:10px;text-align:center;
              background:#f2f4f8;border:1px solid #dfe3ea;border-radius:10px;padding:16px 8px">
    ${esc(code)}
  </div>
  <p style="margin:18px 0 0;color:#5b6172;font-size:13px">
    The code expires in ${minutes} minutes and can be used once.
    If you did not request this, you can ignore this email.
  </p>
</div>`;
}

/**
 * Deliver a one-time code. Returns true when it actually went out by email.
 * Never throws — a mail outage must not take the sign-up flow down with it.
 */
async function sendOtp({ email, name, code, purpose, minutes }) {
  const copy = PURPOSE_COPY[purpose] || PURPOSE_COPY.signup;

  if (mode === 'smtp') {
    try {
      await transport.sendMail({
        from: from(),
        to: email,
        subject: copy.subject,
        text: textBody(name, code, purpose, minutes),
        html: htmlBody(name, code, purpose, minutes)
      });
      console.log(`[mail] ${purpose} code sent to ${email}`);
      return true;
    } catch (err) {
      console.error(`[mail] could not send to ${email}:`, err.message);
      // fall through and log it, so the user is not stranded
    }
  }

  console.log('\n=== ONE-TIME CODE (' + purpose + ') ===');
  console.log(`to   : ${name} <${email}>`);
  console.log(`code : ${code}`);
  console.log(`valid: ${minutes} minutes, single use`);
  console.log('(configure SMTP in .env to email these instead)\n');
  return false;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Generic sender used by the invitation and decision notices. */
async function send({ to, subject, heading, lines, action }) {
  const text = lines.join('\n\n') + (action ? `\n\n${action.url}\n` : '\n');

  if (mode === 'smtp') {
    try {
      const html = `<div style="font-family:Segoe UI,system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1d2026">
  <h2 style="margin:0 0 14px">&#9812; Archon Gaming</h2>
  <h3 style="margin:0 0 10px;font-weight:600">${esc(heading)}</h3>
  ${lines.map((l) => `<p style="margin:0 0 12px;color:#3d4453">${esc(l)}</p>`).join('')}
  ${action ? `<p style="margin:22px 0"><a href="${esc(action.url)}"
      style="background:#2f6fed;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;
             display:inline-block;font-weight:600">${esc(action.label)}</a></p>
   <p style="margin:0;color:#767d8d;font-size:12px;word-break:break-all">${esc(action.url)}</p>` : ''}
</div>`;
      await transport.sendMail({ from: from(), to, subject, text, html });
      console.log(`[mail] "${subject}" sent to ${to}`);
      return true;
    } catch (err) {
      console.error(`[mail] could not send to ${to}:`, err.message);
    }
  }

  console.log('\n=== EMAIL (' + subject + ') ===');
  console.log(`to   : ${to}`);
  lines.forEach((l) => console.log(`       ${l}`));
  if (action) console.log(`link : ${action.url}`);
  console.log('(configure SMTP in .env to email these instead)\n');
  return false;
}

/** Invitation to join, sent by an administrator or on approval. */
const sendInvite = ({ email, link, invitedBy, days }) => send({
  to: email,
  subject: 'You have been invited to Archon Gaming',
  heading: 'You have been invited to join Archon Gaming',
  lines: [
    `${invitedBy} has invited you to the company game server — chess, UNO, Ludo and Snakes & Ladders.`,
    'Use the link below to choose a display name and password. It is tied to your email address, so there is no code to enter.',
    `The invitation expires in ${days} days.`
  ],
  action: { label: 'Accept the invitation', url: link }
});

/** Told to someone whose access request was turned down. */
const sendRequestRejected = ({ email, name }) => send({
  to: email,
  subject: 'About your Archon Gaming access request',
  heading: 'Your access request was not approved',
  lines: [
    `Hello ${name},`,
    'An administrator has reviewed your request to join Archon Gaming and did not approve it this time.',
    'If you think this is a mistake, speak to whoever runs the server.'
  ]
});

/** Nudge to the admins that somebody is waiting. */
const sendRequestNotice = ({ to, applicant, applicantEmail, note, link }) => send({
  to,
  subject: `Access request from ${applicant}`,
  heading: 'Someone has asked to join Archon Gaming',
  lines: [
    `${applicant} <${applicantEmail}> has requested access.`,
    note ? `They said: "${note}"` : 'They did not leave a note.',
    'Approve or decline it on the admin page.'
  ],
  action: { label: 'Open the admin page', url: link }
});

module.exports = {
  sendOtp, verify, mode: () => mode,
  sendInvite, sendRequestRejected, sendRequestNotice
};
