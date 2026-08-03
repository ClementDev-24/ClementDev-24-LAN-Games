/* Sign-in / registration, including passkey authentication. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var webauthn = window.SimpleWebAuthnBrowser;

  function showError(msg) {
    var el = $('authError');
    el.textContent = msg;
    el.classList.toggle('hidden', !msg);
    if (msg) showNotice('');
  }

  function showNotice(msg) {
    var el = $('authNotice');
    el.textContent = msg;
    el.classList.toggle('hidden', !msg);
  }

  function openPane(name) {
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('is-active', t.dataset.pane === name);
    });
    document.querySelectorAll('.auth-form').forEach(function (f) {
      f.classList.toggle('hidden', f.dataset.pane !== name);
    });
  }

  function post(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) {
          // carry the payload through, so callers can react to e.g. needsVerification
          var err = new Error(data.error || 'Request failed.');
          Object.keys(data).forEach(function (k) { if (k !== 'error') err[k] = data[k]; });
          throw err;
        }
        return data;
      });
    });
  }

  // tabs
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (tab) {
    tab.addEventListener('click', function () {
      openPane(tab.dataset.pane);
      showError('');
      showNotice('');
    });
  });

  // ---------------------------------------------------- invitation link
  // /login.html?invite=TOKEN drops you straight into account creation.
  var inviteToken = new URLSearchParams(location.search).get('invite');
  if (inviteToken) {
    openPane('signup');
    showNotice('You have been invited. Choose a display name and password to finish.');
  }

  // ------------------------------------------------------ request access
  $('requestForm').addEventListener('submit', function (e) {
    e.preventDefault();
    showError('');
    post('/api/access/request', {
      email: $('rqEmail').value,
      name: $('rqName').value,
      note: $('rqNote').value
    })
      .then(function (d) {
        $('requestForm').classList.add('hidden');
        showNotice(d.message);
      })
      .catch(function (err) { showError(err.message); });
  });

  // Tell the user which addresses are accepted.
  fetch('/api/auth/config').then(function (r) { return r.json(); }).then(function (cfg) {
    if (cfg.domains && cfg.domains.length) {
      $('domainNote').textContent = 'Sign in with your ' +
        cfg.domains.map(function (d) { return '@' + d; }).join(' or ') + ' address.';
    }
  }).catch(function () {});

  // Passkeys need a secure context — HTTPS, or localhost as a browser exception.
  var secure = window.isSecureContext;
  if (!secure) {
    $('passkeyLogin').disabled = true;
    $('passkeyHint').textContent =
      'Passkeys need HTTPS. Over plain HTTP on a LAN address, use your password.';
  }

  // ------------------------------------------------------ verification step
  var pendingEmail = null;

  function showVerify(email, lead) {
    pendingEmail = email;
    document.querySelectorAll('.auth-form').forEach(function (f) { f.classList.add('hidden'); });
    document.querySelector('.tabs').classList.add('hidden');
    $('verifyForm').classList.remove('hidden');
    $('verifyLead').textContent = lead || ('Enter the 6-digit code we emailed to ' + email + '.');
    $('otpCode').value = '';
    $('otpCode').focus();
  }

  $('verifyForm').addEventListener('submit', function (e) {
    e.preventDefault();
    showError('');
    post('/api/auth/verify', { email: pendingEmail, code: $('otpCode').value })
      .then(function () { location.href = '/'; })
      .catch(function (err) { showError(err.message); });
  });

  $('resendBtn').addEventListener('click', function () {
    showError('');
    var btn = $('resendBtn');
    btn.disabled = true;
    post('/api/auth/otp/resend', { email: pendingEmail, purpose: 'signup' })
      .then(function (d) { showError(''); $('verifyLead').textContent = d.message; })
      .catch(function (err) { showError(err.message); })
      .then(function () { setTimeout(function () { btn.disabled = false; }, 15000); });
  });

  // ------------------------------------------------------------- sign in
  $('signinForm').addEventListener('submit', function (e) {
    e.preventDefault();
    showError('');
    var email = $('siEmail').value.trim().toLowerCase();
    post('/api/auth/login', { email: email, password: $('siPassword').value })
      .then(function () { location.href = '/'; })
      .catch(function (err) {
        // an unverified account is sent straight to the code step
        if (err.needsVerification) return showVerify(err.email || email, err.message);
        showError(err.message);
      });
  });

  $('signupForm').addEventListener('submit', function (e) {
    e.preventDefault();
    showError('');
    post('/api/auth/register', {
      email: $('suEmail').value,
      name: $('suName').value,
      password: $('suPassword').value,
      invite: inviteToken || undefined
    })
      .then(function (d) {
        // held for an administrator: nothing to do but wait, so say so plainly
        if (d.pendingApproval) {
          openPane('signin');
          showNotice(d.message);
          return;
        }
        // an invitation proves the address, so those sign-ins skip the code
        if (d.needsVerification) showVerify(d.email, d.message);
        else location.href = '/';
      })
      .catch(function (err) {
        showError(err.message);
        // no invitation? point them at the request form
        if (err.needsRequest) {
          $('rqEmail').value = $('suEmail').value;
          $('rqName').value = $('suName').value;
          openPane('request');
        }
      });
  });

  $('passkeyLogin').addEventListener('click', function () {
    showError('');
    if (!webauthn || !webauthn.startAuthentication) {
      return showError('This browser does not support passkeys.');
    }
    post('/api/auth/passkey/login/options', { email: $('siEmail').value.trim() })
      .then(function (data) {
        return webauthn.startAuthentication({ optionsJSON: data.options })
          .then(function (response) {
            return post('/api/auth/passkey/login/verify', { handle: data.handle, response: response });
          });
      })
      .then(function () { location.href = '/'; })
      .catch(function (err) {
        showError(err.name === 'NotAllowedError' ? 'Passkey sign-in was cancelled.' : err.message);
      });
  });
})();
