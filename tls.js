/* Optional HTTPS support.
 *
 * Browsers only expose the microphone (and passkeys) in a secure context, and
 * "secure" means HTTPS everywhere except localhost. To let people on the LAN
 * use voice chat, the server can also listen on TLS using a self-signed
 * certificate generated on first run.
 *
 * A self-signed certificate makes browsers show a warning the first time.
 * That is expected — once accepted, the origin counts as secure and the
 * microphone works. Use a real certificate if you put this on the internet.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const CERT_DIR = path.join(__dirname, 'certs');
const KEY_FILE = path.join(CERT_DIR, 'server.key');
const CRT_FILE = path.join(CERT_DIR, 'server.crt');

/** Every address this machine answers on, so the certificate covers them all. */
function localAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  Object.keys(ifaces).forEach((name) => {
    (ifaces[name] || []).forEach((net) => {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    });
  });
  return out;
}

// selfsigned v5 generates asynchronously, so this whole path is a promise.
async function generate() {
  const selfsigned = require('selfsigned');
  const ips = localAddresses();

  const altNames = [
    { type: 2, value: 'localhost' },
    { type: 2, value: os.hostname() },
    { type: 7, ip: '127.0.0.1' }
  ].concat(ips.map((ip) => ({ type: 7, ip })));

  const pems = await selfsigned.generate(
    [{ name: 'commonName', value: 'localhost' }],
    { days: 3650, keySize: 2048, algorithm: 'sha256', extensions: [{ name: 'subjectAltName', altNames }] }
  );

  fs.mkdirSync(CERT_DIR, { recursive: true });
  fs.writeFileSync(KEY_FILE, pems.private);
  fs.writeFileSync(CRT_FILE, pems.cert);
  console.log(`[tls] generated a self-signed certificate for: localhost, ${ips.join(', ') || '(no LAN address found)'}`);
  return { key: pems.private, cert: pems.cert };
}

/**
 * Does an existing certificate still cover every address we answer on?
 *
 * A machine that moves between networks gets a new LAN address, and a
 * certificate naming the old one fails with a name mismatch rather than the
 * ordinary self-signed warning — which browsers make much harder to click past,
 * and which takes the microphone with it. Cheaper to notice and reissue.
 */
function certCoversCurrentAddresses(certPem) {
  const ips = localAddresses();
  if (!ips.length) return true;                 // nothing to miss
  try {
    const { X509Certificate } = require('crypto');
    const names = String(new X509Certificate(certPem).subjectAltName || '');
    return ips.every((ip) => names.includes('IP Address:' + ip));
  } catch (err) {
    return true;      // can't tell — leave the existing pair alone
  }
}

/** Explicit paths win; otherwise reuse or create the self-signed pair. */
async function credentials() {
  if (process.env.HTTPS_KEY && process.env.HTTPS_CERT) {
    return {
      key: fs.readFileSync(process.env.HTTPS_KEY),
      cert: fs.readFileSync(process.env.HTTPS_CERT)
    };
  }
  if (fs.existsSync(KEY_FILE) && fs.existsSync(CRT_FILE)) {
    const cert = fs.readFileSync(CRT_FILE);
    if (certCoversCurrentAddresses(cert)) {
      return { key: fs.readFileSync(KEY_FILE), cert };
    }
    console.log('[tls] this machine has a new address since the certificate was made — reissuing.');
  }
  return generate();
}

module.exports = { credentials, localAddresses };
