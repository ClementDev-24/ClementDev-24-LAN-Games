/* Forgotten password: request a 6-digit code, then set a new password with it. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var email = null;

  function show(id, msg) {
    var el = $(id);
    el.textContent = msg;
    el.classList.toggle('hidden', !msg);
  }
  var error = function (m) { show('error', m); };
  var notice = function (m) { show('notice', m); };

  function post(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok) throw new Error(d.error || 'Request failed.');
        return d;
      });
    });
  }

  $('requestForm').addEventListener('submit', function (e) {
    e.preventDefault();
    error(''); notice('');
    email = $('fpEmail').value.trim().toLowerCase();
    post('/api/auth/password/forgot', { email: email })
      .then(function (d) {
        notice(d.message);
        $('requestForm').classList.add('hidden');
        $('resetForm').classList.remove('hidden');
        $('resetLead').textContent = 'Enter the code sent to ' + email + ', then choose a new password.';
        $('rpCode').focus();
      })
      .catch(function (err) { error(err.message); });
  });

  $('resetForm').addEventListener('submit', function (e) {
    e.preventDefault();
    error(''); notice('');
    var pw = $('rpPassword').value;
    if (pw !== $('rpConfirm').value) return error('The two passwords do not match.');
    post('/api/auth/password/reset', { email: email, code: $('rpCode').value, password: pw })
      .then(function () { location.href = '/'; })
      .catch(function (err) { error(err.message); });
  });

  $('rpResend').addEventListener('click', function () {
    error('');
    var btn = $('rpResend');
    btn.disabled = true;
    post('/api/auth/otp/resend', { email: email, purpose: 'reset' })
      .then(function (d) { notice(d.message); })
      .catch(function (err) { error(err.message); })
      .then(function () { setTimeout(function () { btn.disabled = false; }, 15000); });
  });
})();
