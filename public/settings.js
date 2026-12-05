/* Settings: theme pickers with live previews, board options and passkey management.
   Changes save to the user's row in Postgres, so they follow them to any device. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var webauthn = window.SimpleWebAuthnBrowser;

  var settings = ChessThemes.normalise({});
  var me = null;
  var saveTimer = null;

  // ------------------------------------------------------------- plumbing
  function api(url, opts) {
    return fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts))
      .then(function (r) {
        if (r.status === 401) { location.href = '/login.html'; throw new Error('Signed out.'); }
        return r.json().then(function (data) {
          if (!r.ok) throw new Error(data.error || 'Request failed.');
          return data;
        });
      });
  }

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    setTimeout(function () { el.classList.add('hidden'); }, 2600);
  }

  function save() {
    $('saveState').textContent = 'Saving…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      api('/api/settings', { method: 'PUT', body: JSON.stringify({ settings: settings }) })
        .then(function () {
          $('saveState').textContent = 'Saved.';
          // keep a local copy so the board renders correctly before the API replies
          localStorage.setItem('chess_settings', JSON.stringify(settings));
        })
        .catch(function (err) { $('saveState').textContent = err.message; });
    }, 250);
  }

  function applyEverywhere() {
    ChessThemes.apply(document.body, settings);
    document.querySelectorAll('.preview-board').forEach(function (b) {
      // previews of the *piece* grid follow the chosen board, and vice versa
      if (b.dataset.lockBoard) ChessThemes.apply(b, Object.assign({}, settings, { boardTheme: b.dataset.lockBoard }));
      else if (b.dataset.lockPiece) ChessThemes.apply(b, Object.assign({}, settings, { pieceTheme: b.dataset.lockPiece }));
      else ChessThemes.apply(b, settings);
    });
    document.querySelectorAll('.ui-theme-card').forEach(function (c) {
      var on = c.dataset.id === ArchonTheme.current();
      c.classList.toggle('is-active', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    document.querySelectorAll('.theme-card').forEach(function (c) {
      var active = (c.dataset.kind === 'piece' && c.dataset.id === settings.pieceTheme) ||
                   (c.dataset.kind === 'board' && c.dataset.id === settings.boardTheme);
      c.classList.toggle('is-active', active);
    });
  }

  // ---------------------------------------------------------- colour theme
  /* Each option is a miniature of the interface in that theme, painted from
     the theme's own four colours so it looks right whichever theme is on. */
  function buildUiThemes() {
    var box = $('uiThemes');
    box.textContent = '';
    ArchonTheme.THEMES.forEach(function (theme) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'ui-theme-card';
      card.dataset.id = theme.id;

      var mini = document.createElement('div');
      mini.className = 'ui-theme-mini';
      mini.style.background = theme.swatch[0];
      [['m-panel', 1], ['m-btn', 2], ['m-chip', 3], ['m-line', 2]].forEach(function (part) {
        var i = document.createElement('i');
        i.className = part[0];
        i.style.background = theme.swatch[part[1]];
        mini.appendChild(i);
      });

      var name = document.createElement('div');
      name.className = 'tc-name';
      name.textContent = theme.name;
      var blurb = document.createElement('div');
      blurb.className = 'tc-blurb';
      blurb.textContent = theme.blurb;

      card.appendChild(mini);
      card.appendChild(name);
      card.appendChild(blurb);
      card.addEventListener('click', function () {
        settings.uiTheme = ArchonTheme.set(theme.id);
        applyEverywhere();
        save();
      });
      box.appendChild(card);
    });
  }

  // --------------------------------------------------------- theme pickers
  function buildPieceThemes() {
    var box = $('pieceThemes');
    box.textContent = '';
    ChessThemes.PIECE_THEMES.forEach(function (theme) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'theme-card';
      card.dataset.kind = 'piece';
      card.dataset.id = theme.id;

      var name = document.createElement('div');
      name.className = 'tc-name';
      name.textContent = theme.name;

      var preview = ChessThemes.previewBoard(
        Object.assign({}, settings, { pieceTheme: theme.id }),
        [['bq', 'bn'], ['wp', 'wk']]
      );
      preview.dataset.lockPiece = theme.id;

      var blurb = document.createElement('div');
      blurb.className = 'tc-blurb';
      blurb.textContent = theme.blurb;

      card.appendChild(name);
      card.appendChild(preview);
      card.appendChild(blurb);
      card.addEventListener('click', function () {
        settings.pieceTheme = theme.id;
        applyEverywhere();
        save();
      });
      box.appendChild(card);
    });
  }

  function buildBoardThemes() {
    var box = $('boardThemes');
    box.textContent = '';
    ChessThemes.BOARD_THEMES.forEach(function (theme) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'theme-card';
      card.dataset.kind = 'board';
      card.dataset.id = theme.id;

      var name = document.createElement('div');
      name.className = 'tc-name';
      name.textContent = theme.name;

      var preview = ChessThemes.previewBoard(
        Object.assign({}, settings, { boardTheme: theme.id }),
        [['br', 'bp'], ['wp', 'wr']]
      );
      preview.dataset.lockBoard = theme.id;

      card.appendChild(name);
      card.appendChild(preview);
      card.addEventListener('click', function () {
        settings.boardTheme = theme.id;
        applyEverywhere();
        save();
      });
      box.appendChild(card);
    });
  }

  // -------------------------------------------------------------- toggles
  var TOGGLES = [
    ['optCoords', 'showCoords'],
    ['optHints', 'showLegalMoves'],
    ['optAutoQueen', 'autoQueen'],
    ['optSounds', 'sounds']
  ];

  TOGGLES.forEach(function (pair) {
    $(pair[0]).addEventListener('change', function () {
      settings[pair[1]] = this.checked;
      applyEverywhere();
      save();
    });
  });

  // ------------------------------------------------------------- passkeys
  function loadPasskeys() {
    api('/api/auth/passkey/list').then(function (data) {
      var box = $('passkeyList');
      box.textContent = '';
      if (!data.passkeys.length) {
        var p = document.createElement('p');
        p.className = 'hint';
        p.textContent = 'No passkeys yet.';
        box.appendChild(p);
        return;
      }
      data.passkeys.forEach(function (pk) {
        var row = document.createElement('div');
        row.className = 'passkey-row';
        var label = document.createElement('span');
        label.textContent = pk.label || 'Passkey';
        var when = document.createElement('span');
        when.className = 'hint';
        when.textContent = 'added ' + new Date(pk.created_at).toLocaleDateString();
        var del = document.createElement('button');
        del.className = 'btn btn-small btn-danger';
        del.textContent = 'Remove';
        del.addEventListener('click', function () {
          api('/api/auth/passkey/' + pk.id, { method: 'DELETE' })
            .then(loadPasskeys)
            .then(function () { toast('Passkey removed.'); });
        });
        row.appendChild(label);
        row.appendChild(when);
        row.appendChild(del);
        box.appendChild(row);
      });
    }).catch(function () {});
  }

  if (!window.isSecureContext) {
    $('addPasskey').disabled = true;
    $('passkeyNote').textContent =
      'Passkeys require HTTPS (or localhost). On this plain-HTTP address you can still sign in with your password.';
  }

  $('addPasskey').addEventListener('click', function () {
    if (!webauthn || !webauthn.startRegistration) return toast('This browser does not support passkeys.');
    api('/api/auth/passkey/register/options', { method: 'POST', body: '{}' })
      .then(function (data) {
        return webauthn.startRegistration({ optionsJSON: data.options }).then(function (response) {
          return api('/api/auth/passkey/register/verify', {
            method: 'POST',
            body: JSON.stringify({
              handle: data.handle,
              response: response,
              label: navigator.platform || 'This device'
            })
          });
        });
      })
      .then(function () { toast('Passkey added.'); loadPasskeys(); })
      .catch(function (err) {
        toast(err.name === 'NotAllowedError' ? 'Passkey setup was cancelled.' : err.message);
      });
  });

  // -------------------------------------------------------- password change
  $('passwordForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var next = $('pwNew').value;
    if (next !== $('pwConfirm').value) return toast('The two new passwords do not match.');
    api('/api/auth/password/change', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: $('pwCurrent').value, newPassword: next })
    })
      .then(function () {
        $('passwordForm').reset();
        toast('Password updated. Other devices have been signed out.');
      })
      .catch(function (err) { toast(err.message); });
  });

  $('logoutBtn').addEventListener('click', function () {
    api('/api/auth/logout', { method: 'POST' }).then(function () { location.href = '/login.html'; });
  });

  // ----------------------------------------------------------------- boot
  api('/api/auth/me').then(function (data) {
    if (!data.user) { location.href = '/login.html'; return; }
    me = data.user;
    settings = ChessThemes.normalise(me.settings);
    // The account's colour theme wins over this browser's; an account that
    // has never chosen one keeps whatever is showing.
    if (settings.uiTheme) ArchonTheme.set(settings.uiTheme);
    else settings.uiTheme = ArchonTheme.current();
    $('whoami').textContent = me.name;
    var adminLink = $('adminLink');
    if (adminLink && me.isAdmin) adminLink.classList.remove('hidden');
    $('accEmail').textContent = me.email;
    $('accName').textContent = me.name;
    $('accRating').textContent = me.rating;

    TOGGLES.forEach(function (pair) { $(pair[0]).checked = !!settings[pair[1]]; });
    buildUiThemes();
    buildPieceThemes();
    buildBoardThemes();
    applyEverywhere();
    loadPasskeys();
  }).catch(function () { location.href = '/login.html'; });
})();
