/* Admin page: invite people, review access requests, manage accounts. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var me = null;

  function api(url, opts) {
    return fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts))
      .then(function (r) {
        if (r.status === 401) { location.href = '/login.html'; throw new Error('Signed out.'); }
        return r.json().then(function (d) {
          if (!r.ok) throw new Error(d.error || 'Request failed.');
          return d;
        });
      });
  }

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.add('hidden'); }, 4000);
  }

  var when = function (iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  function cell(row, text, cls) {
    var td = document.createElement('td');
    td.textContent = text;
    if (cls) td.className = cls;
    row.appendChild(td);
    return td;
  }

  function emptyRow(table, cols, text) {
    var tr = document.createElement('tr');
    var td = document.createElement('td');
    td.colSpan = cols; td.className = 'empty'; td.textContent = text;
    tr.appendChild(td);
    table.querySelector('tbody').appendChild(tr);
  }

  // ------------------------------------------------------------- inviting
  $('inviteForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('inviteEmail').value.trim();
    $('inviteResult').textContent = 'Sending…';
    api('/api/admin/invite', { method: 'POST', body: JSON.stringify({ email: email }) })
      .then(function (d) {
        $('inviteEmail').value = '';
        if (d.emailed) {
          $('inviteResult').textContent = 'Invitation emailed to ' + d.email + '.';
        } else {
          // no SMTP configured — surface the link so it can be passed on by hand
          $('inviteResult').textContent = 'No mail server configured. Send them this link: ' + d.link;
        }
        loadInvitations();
      })
      .catch(function (err) { $('inviteResult').textContent = err.message; });
  });

  // ------------------------------------------------------------- requests
  function loadRequests() {
    api('/api/admin/requests').then(function (d) {
      var body = $('requestTable').querySelector('tbody');
      body.textContent = '';
      var rows = d.requests || [];
      var pending = rows.filter(function (r) { return r.status === 'pending'; });
      $('pendingCount').textContent = pending.length + ' pending';
      $('pendingCount').className = 'tag ' + (pending.length ? 'tag-wait' : 'tag-over');

      if (!rows.length) return emptyRow($('requestTable'), 6, 'Nobody has asked to join yet.');

      rows.forEach(function (req) {
        var tr = document.createElement('tr');
        cell(tr, when(req.created_at));
        cell(tr, req.display_name);
        cell(tr, req.email);
        cell(tr, req.note || '—');
        cell(tr, req.status, req.status === 'pending' ? 'res-d' : req.status === 'approved' ? 'res-w' : 'res-b');

        var actions = document.createElement('td');
        if (req.status === 'pending') {
          var ok = document.createElement('button');
          ok.className = 'btn btn-small btn-primary';
          ok.textContent = 'Approve';
          ok.addEventListener('click', function () {
            ok.disabled = true;
            api('/api/admin/requests/' + req.id + '/approve', { method: 'POST', body: '{}' })
              .then(function () { toast('Approved — an invitation has been sent.'); loadRequests(); loadInvitations(); })
              .catch(function (err) { toast(err.message); ok.disabled = false; });
          });

          var no = document.createElement('button');
          no.className = 'btn btn-small btn-danger';
          no.textContent = 'Decline';
          no.addEventListener('click', function () {
            if (!confirm('Decline the request from ' + req.display_name + '?')) return;
            api('/api/admin/requests/' + req.id + '/reject', { method: 'POST', body: '{}' })
              .then(function () { toast('Request declined.'); loadRequests(); })
              .catch(function (err) { toast(err.message); });
          });

          actions.appendChild(ok);
          actions.appendChild(no);
        } else {
          actions.textContent = req.decided_by_name ? 'by ' + req.decided_by_name : '';
        }
        tr.appendChild(actions);
        body.appendChild(tr);
      });
    }).catch(function (err) { toast(err.message); });
  }

  // ---------------------------------------------------------- invitations
  function loadInvitations() {
    api('/api/admin/invitations').then(function (d) {
      var body = $('inviteTable').querySelector('tbody');
      body.textContent = '';
      var rows = d.invitations || [];
      if (!rows.length) return emptyRow($('inviteTable'), 6, 'No invitations sent yet.');

      rows.forEach(function (inv) {
        var expired = !inv.accepted_at && new Date(inv.expires_at) < new Date();
        var tr = document.createElement('tr');
        cell(tr, inv.email);
        cell(tr, inv.invited_by || '—');
        cell(tr, when(inv.created_at));
        cell(tr, when(inv.expires_at));
        cell(tr, inv.accepted_at ? 'accepted' : expired ? 'expired' : 'waiting',
          inv.accepted_at ? 'res-w' : expired ? 'res-b' : 'res-d');

        var actions = document.createElement('td');
        if (!inv.accepted_at) {
          var revoke = document.createElement('button');
          revoke.className = 'btn btn-small btn-danger';
          revoke.textContent = 'Revoke';
          revoke.addEventListener('click', function () {
            api('/api/admin/invitations/' + inv.id, { method: 'DELETE' })
              .then(function () { toast('Invitation revoked.'); loadInvitations(); });
          });
          actions.appendChild(revoke);
        }
        tr.appendChild(actions);
        body.appendChild(tr);
      });
    }).catch(function () {});
  }

  // --------------------------------------------------------------- people
  function loadUsers() {
    api('/api/admin/users').then(function (d) {
      var body = $('userTable').querySelector('tbody');
      body.textContent = '';
      (d.users || []).forEach(function (u) {
        var tr = document.createElement('tr');
        if (me && u.id === me.id) tr.className = 'is-me';
        cell(tr, u.name + (me && u.id === me.id ? ' (you)' : ''));
        cell(tr, u.email);
        cell(tr, String(u.rating));
        cell(tr, when(u.created_at));
        cell(tr, u.last_login_at ? when(u.last_login_at) : 'never');

        tr.appendChild(toggleCell(u.is_admin, function (on) {
          return api('/api/admin/users/' + u.id + '/role', {
            method: 'POST', body: JSON.stringify({ isAdmin: on })
          });
        }));
        tr.appendChild(toggleCell(u.is_active, function (on) {
          return api('/api/admin/users/' + u.id + '/active', {
            method: 'POST', body: JSON.stringify({ isActive: on })
          });
        }));
        body.appendChild(tr);
      });
    }).catch(function (err) { toast(err.message); });
  }

  function toggleCell(value, onChange) {
    var td = document.createElement('td');
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !!value;
    box.addEventListener('change', function () {
      var wanted = box.checked;
      box.disabled = true;
      onChange(wanted)
        .then(function () { toast('Saved.'); loadUsers(); })
        .catch(function (err) { toast(err.message); box.checked = !wanted; })
        .then(function () { box.disabled = false; });
    });
    td.appendChild(box);
    return td;
  }

  // ------------------------------------------------------------ scoreboards
  function loadBoards() {
    return api('/api/admin/scoreboards').then(function (d) {
      var table = $('boardTable');
      var body = table.querySelector('tbody');
      body.textContent = '';
      var boards = d.boards || [];
      if (!boards.length) { emptyRow(table, 5, 'No games are set up.'); return; }

      boards.forEach(function (b) {
        var scoring = b.rows.filter(function (r) { return r.played > 0; });

        var tr = document.createElement('tr');
        cell(tr, b.label, 'strong');
        cell(tr, String(scoring.length));
        cell(tr, String(b.counted));      // finished games, not per-player rows
        cell(tr, b.resetAt ? when(b.resetAt) : 'the beginning');

        var td = document.createElement('td');
        var btn = document.createElement('button');
        btn.className = 'btn btn-small';
        btn.textContent = 'Reset';
        btn.disabled = !scoring.length;
        btn.addEventListener('click', function () {
          var msg = 'Reset the ' + b.label + ' scoreboard?\n\n'
            + 'Every score goes back to zero. Match history is kept.'
            + (b.game === 'chess' ? '\nEvery rating also returns to 1200.' : '');
          if (!window.confirm(msg)) return;
          btn.disabled = true;
          api('/api/admin/scoreboard/' + b.game + '/reset', { method: 'POST', body: '{}' })
            .then(function () { toast(b.label + ' scoreboard reset.'); loadBoards(); loadUsers(); })
            .catch(function (err) { toast(err.message); btn.disabled = false; });
        });
        td.appendChild(btn);
        tr.appendChild(td);
        body.appendChild(tr);
      });
    });
  }

  // ----------------------------------------------------------------- boot
  $('refreshBtn').addEventListener('click', function () {
    loadRequests(); loadInvitations(); loadUsers(); loadBoards();
  });
  $('logoutBtn').addEventListener('click', function () {
    api('/api/auth/logout', { method: 'POST', body: '{}' })
      .then(function () { location.href = '/login.html'; });
  });

  api('/api/auth/me').then(function (d) {
    if (!d.user) { location.href = '/login.html'; return; }
    if (!d.user.isAdmin) { location.href = '/'; return; }
    me = d.user;
    $('whoami').textContent = me.name + ' · admin';
    loadRequests();
    loadInvitations();
    loadUsers();
    loadBoards();
  }).catch(function () { location.href = '/login.html'; });

  fetch('/api/auth/config').then(function (r) { return r.json(); }).then(function (cfg) {
    if (cfg.domains && cfg.domains.length) {
      $('inviteHint').textContent =
        'Send an invitation to a colleague. Only ' +
        cfg.domains.map(function (d) { return '@' + d; }).join(' or ') + ' addresses are accepted.';
      $('inviteEmail').placeholder = 'colleague@' + cfg.domains[0];
    }
  }).catch(function () {});
})();
