/* Direct-message notifications, on every signed-in page.
 *
 * The chat itself lives on the home page, but a message can arrive while you
 * are anywhere — reading the scoreboard, changing settings, sitting at a table.
 * This keeps one socket per page listening for it, shows a notice when one
 * lands, and carries a running unread count on the Play link so a message sent
 * while you were elsewhere is still waiting for you when you look up.
 *
 * Loaded alongside social.js on the home page; there it only handles the notice
 * and the count, because social.js already draws the conversation itself.
 */
(function () {
  'use strict';
  if (!window.io) return;                       // socket.io is not on this page

  // Share the connection app.js opened rather than opening a second one.
  var socket = window.GameSocket || window.io();
  window.GameSocket = socket;

  var unread = {};                              // sender id -> unread count
  var me = null;

  function total() {
    var n = 0;
    for (var id in unread) {
      if (Object.prototype.hasOwnProperty.call(unread, id)) n += unread[id];
    }
    return n;
  }

  // -------------------------------------------------- unread count on the nav
  function renderBadge() {
    var host = document.querySelector('.topnav a[href="/"]');
    if (!host) return;
    var badge = host.querySelector('.nav-badge');
    var n = total();

    if (!n) {
      if (badge) badge.parentNode.removeChild(badge);
      host.removeAttribute('title');
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'nav-badge';
      host.appendChild(badge);
    }
    badge.textContent = n > 99 ? '99+' : String(n);
    host.title = n === 1 ? '1 unread message' : n + ' unread messages';
  }

  // ------------------------------------------------------------- the notice
  function toastEl() {
    var el = document.getElementById('toast');
    if (el) return el;
    // some pages have no toast of their own, so give them one
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast hidden';
    document.body.appendChild(el);
    return el;
  }

  var timer = null;
  function popup(text) {
    var el = toastEl();
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(timer);
    timer = setTimeout(function () { el.classList.add('hidden'); }, 4500);
  }

  // ------------------------------------------------------------------ state
  /* Ask the server what is still unread, so a count survives a page load. */
  function refresh() {
    socket.emit('dm:people', {}, function (res) {
      if (!res || !res.ok) return;
      unread = {};
      (res.people || []).forEach(function (p) {
        if (p.unread) unread[p.id] = p.unread;
      });
      renderBadge();
    });
  }

  // social.js calls these as conversations are opened and read
  window.DmNotify = {
    refresh: refresh,
    clear: function (id) { delete unread[id]; renderBadge(); }
  };

  // Identity over REST, because only the home page emits `hello` and so only
  // the home page ever receives auth:me.
  fetch('/api/auth/me')
    .then(function (r) { return r.json(); })
    .then(function (d) { me = d && d.user; })
    .catch(function () { /* not signed in; the socket would have failed too */ });

  socket.on('auth:me', function (user) { me = user; });
  socket.on('connect', refresh);
  if (socket.connected) refresh();

  socket.on('dm:message', function (msg) {
    if (me && msg.from === me.id) return;       // our own message, echoed back
    // the home page sets this while a conversation is on screen; a message you
    // are already looking at does not need announcing
    if (window.DmOpenWith && window.DmOpenWith === msg.from) return;

    unread[msg.from] = (unread[msg.from] || 0) + 1;
    renderBadge();
    if (window.Sfx) { try { window.Sfx.play('chat'); } catch (e) { /* no sound */ } }
    popup(msg.fromName + ': ' + String(msg.body || '').slice(0, 60));
  });

  // ------------------------------------------------------------ game invites
  var inviteTimer = null;
  function inviteBanner() {
    var el = document.getElementById('gameInvite');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'gameInvite';
    el.className = 'game-invite hidden';
    document.body.appendChild(el);
    return el;
  }

  function showInvite(invite) {
    var box = inviteBanner();
    box.textContent = '';

    var text = document.createElement('div');
    text.className = 'game-invite-text';
    text.textContent = invite.fromName + ' invited you to ' + invite.name;
    box.appendChild(text);

    var actions = document.createElement('div');
    actions.className = 'game-invite-actions';

    var join = document.createElement('button');
    join.type = 'button';
    join.className = 'btn btn-small btn-primary';
    join.textContent = 'Join';
    join.addEventListener('click', function () {
      box.classList.add('hidden');
      clearTimeout(inviteTimer);
      location.href = invite.link;
    });

    var dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'btn btn-small';
    dismiss.textContent = 'Dismiss';
    dismiss.addEventListener('click', function () {
      box.classList.add('hidden');
      clearTimeout(inviteTimer);
    });

    actions.appendChild(join);
    actions.appendChild(dismiss);
    box.appendChild(actions);

    box.classList.remove('hidden');
    if (window.Sfx) { try { window.Sfx.play('chat'); } catch (e) { /* no sound */ } }
    clearTimeout(inviteTimer);
    inviteTimer = setTimeout(function () { box.classList.add('hidden'); }, 20000);
  }

  socket.on('game:invite', function (invite) {
    if (!invite) return;
    showInvite(invite);
  });
})();
