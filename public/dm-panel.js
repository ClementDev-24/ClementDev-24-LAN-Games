/* Direct messages and voice calls, reachable from every page.
 *
 * A launcher sits in the corner; opening it gives the people list, the
 * conversation, and the call controls. Messaging rides the same dm:* events the
 * home page uses, and calls are handed to voice.js, which owns the WebRTC mesh —
 * so an in-game call and a call started here are the same call, and a person can
 * only be on one at a time.
 */
(function () {
  'use strict';
  if (!window.io) return;

  var socket = window.GameSocket || window.io();
  window.GameSocket = socket;
  if (window.Voice) window.Voice.attach(socket);

  var $ = function (id) { return document.getElementById(id); };

  var me = null;
  var people = [];
  var onlineById = {};
  var unread = {};
  var openWith = null;        // the person whose conversation is on screen
  var messages = [];
  var selecting = false;      // picking people for a group call
  var selected = {};
  var call = { joined: false, roster: [], incoming: null, status: '', muted: false };

  // --------------------------------------------------------------- markup
  var launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.id = 'dmLauncher';
  launcher.className = 'dm-launcher';
  launcher.title = 'Messages and calls';
  launcher.innerHTML = '<span class="dm-launcher-icon">&#128172;</span>'
    + '<span class="dm-launcher-badge hidden" id="dmLauncherBadge"></span>';

  var panel = document.createElement('div');
  panel.id = 'dmPanel';
  panel.className = 'dm-panel hidden';
  panel.innerHTML = [
    '<div class="dm-panel-head">',
    '  <button type="button" class="dm-icon hidden" id="dmPanelBack" title="Back">&#8592;</button>',
    '  <div class="dm-panel-titles">',
    '    <strong id="dmPanelTitle">Messages</strong>',
    '    <span class="dm-panel-sub" id="dmPanelSub"></span>',
    '  </div>',
    '  <button type="button" class="dm-icon hidden" id="dmCallBtn" title="Voice call">&#128222;</button>',
    '  <button type="button" class="dm-icon" id="dmPanelClose" title="Close">&#10005;</button>',
    '</div>',
    '<div class="dm-incoming hidden" id="dmIncoming"></div>',
    '<div class="dm-callbar hidden" id="dmCallBar"></div>',
    '<div class="dm-panel-body" id="dmPanelPeople">',
    '  <div class="dm-panel-actions">',
    '    <button type="button" class="btn btn-small" id="dmGroupBtn">&#128101; Group call</button>',
    '    <button type="button" class="btn btn-small btn-primary hidden" id="dmGroupGo">Call selected</button>',
    '    <button type="button" class="btn btn-small hidden" id="dmGroupCancel">Cancel</button>',
    '  </div>',
    '  <div class="dm-people-note hidden" id="dmPeopleNote"></div>',
    '  <div id="dmPeopleList"></div>',
    '</div>',
    '<div class="dm-panel-body hidden" id="dmPanelChat">',
    '  <div class="dm-panel-log" id="dmPanelLog"></div>',
    '  <form class="dm-panel-form" id="dmPanelForm">',
    '    <input id="dmPanelInput" placeholder="Write a message…" autocomplete="off" maxlength="1000">',
    '    <button type="submit" class="btn btn-small btn-primary">Send</button>',
    '  </form>',
    '</div>'
  ].join('');

  function mount() {
    document.body.appendChild(launcher);
    document.body.appendChild(panel);
    wire();
    loadPeople();
  }

  // ---------------------------------------------------------------- helpers
  function totalUnread() {
    var n = 0;
    for (var k in unread) if (Object.prototype.hasOwnProperty.call(unread, k)) n += unread[k];
    return n;
  }

  function renderLauncher() {
    var badge = $('dmLauncherBadge');
    var n = totalUnread();
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.classList.toggle('hidden', !n);
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  var isOpen = function () { return !panel.classList.contains('hidden'); };

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function fmtLastSeen(iso) {
    if (!iso) return 'offline';
    var then = new Date(iso), now = new Date();
    var diffMs = now - then;
    if (diffMs < 60000) return 'last seen just now';
    if (diffMs < 3600000) return 'last seen ' + Math.floor(diffMs / 60000) + 'm ago';
    if (sameDay(then, now)) {
      return 'last seen at ' + then.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    var yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (sameDay(then, yesterday)) return 'last seen yesterday';
    return 'last seen ' + then.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  function dayLabel(d) {
    var now = new Date();
    if (sameDay(d, now)) return 'Today';
    var yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (sameDay(d, yesterday)) return 'Yesterday';
    var opts = { month: 'long', day: 'numeric' };
    if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString([], opts);
  }

  function inviteToGame(person) {
    socket.emit('game:invite', { toUserId: person.id }, function (res) {
      if (!res || !res.ok) return setPeopleNote((res && res.error) || 'Could not send the invite.');
      setPeopleNote('Invite sent to ' + person.name + '.');
    });
  }

  var peopleNoteTimer = null;
  function setPeopleNote(text) {
    var note = $('dmPeopleNote');
    if (!note) return;
    note.textContent = text;
    note.classList.toggle('hidden', !text);
    clearTimeout(peopleNoteTimer);
    if (text) peopleNoteTimer = setTimeout(function () { note.classList.add('hidden'); }, 3200);
  }

  // ------------------------------------------------------------ people list
  function loadPeople() {
    socket.emit('dm:people', {}, function (res) {
      if (!res || !res.ok) return;
      people = res.people || [];
      unread = {};
      people.forEach(function (p) { if (p.unread) unread[p.id] = p.unread; });
      renderLauncher();
      renderPeople();
    });
  }

  function renderPeople() {
    var box = $('dmPeopleList');
    box.textContent = '';
    if (!people.length) {
      box.appendChild(el('p', 'empty', 'Nobody else has an account yet.'));
      return;
    }
    // online first, then anyone with unread waiting, then by name
    var sorted = people.slice().sort(function (a, b) {
      var ao = onlineById[a.id] ? 0 : 1, bo = onlineById[b.id] ? 0 : 1;
      if (ao !== bo) return ao - bo;
      var au = unread[a.id] ? 0 : 1, bu = unread[b.id] ? 0 : 1;
      if (au !== bu) return au - bu;
      return a.name.localeCompare(b.name);
    });

    sorted.forEach(function (person) {
      var on = !!onlineById[person.id];
      var row = el('button', 'dm-person' + (on ? ' is-online' : ''));
      row.type = 'button';

      if (selecting) {
        var box2 = el('span', 'dm-check' + (selected[person.id] ? ' is-on' : ''));
        box2.textContent = selected[person.id] ? '✓' : '';
        row.appendChild(box2);
      } else {
        row.appendChild(el('span', 'dm-dot ' + (on ? 'st-online' : 'st-offline')));
      }

      row.appendChild(el('span', 'dm-person-name', person.name));
      row.appendChild(el('span', 'dm-person-status', on ? 'online' : fmtLastSeen(person.lastSeen)));

      if (unread[person.id]) {
        row.appendChild(el('span', 'dm-badge', String(unread[person.id])));
      }

      row.addEventListener('click', function () {
        if (selecting) {
          if (selected[person.id]) delete selected[person.id];
          else selected[person.id] = true;
          renderPeople();
          updateGroupButtons();
        } else {
          openConversation(person);
        }
      });

      var wrap = el('div', 'dm-person-row');
      wrap.appendChild(row);
      if (on && !selecting) {
        var invite = el('button', 'dm-invite', 'Invite');
        invite.type = 'button';
        invite.title = 'Invite ' + person.name + ' to your game';
        invite.addEventListener('click', function (e) {
          e.stopPropagation();
          inviteToGame(person);
        });
        wrap.appendChild(invite);
      }
      box.appendChild(wrap);
    });
  }

  function updateGroupButtons() {
    var n = Object.keys(selected).length;
    var go = $('dmGroupGo');
    go.textContent = n ? 'Call ' + n + ' selected' : 'Call selected';
    go.disabled = !n;
  }

  // ---------------------------------------------------------- conversation
  function showPeopleView() {
    openWith = null;
    window.DmOpenWith = null;
    $('dmPanelChat').classList.add('hidden');
    $('dmPanelPeople').classList.remove('hidden');
    $('dmPanelBack').classList.add('hidden');
    $('dmCallBtn').classList.add('hidden');
    $('dmPanelTitle').textContent = 'Messages';
    $('dmPanelSub').textContent = '';
    renderPeople();
  }

  function openConversation(person) {
    socket.emit('dm:open', { withUser: person.id }, function (res) {
      if (!res || !res.ok) return;
      openWith = person;
      messages = res.messages || [];
      delete unread[person.id];
      // tell dm-notify not to announce what is already on screen
      window.DmOpenWith = person.id;
      if (window.DmNotify) window.DmNotify.clear(person.id);

      $('dmPanelPeople').classList.add('hidden');
      $('dmPanelChat').classList.remove('hidden');
      $('dmPanelBack').classList.remove('hidden');
      $('dmCallBtn').classList.remove('hidden');
      $('dmPanelTitle').textContent = person.name;
      $('dmPanelSub').textContent = onlineById[person.id] ? 'online' : fmtLastSeen(person.lastSeen);
      renderLauncher();
      renderMessages();
      $('dmPanelInput').focus();
    });
  }

  function renderMessages() {
    var log = $('dmPanelLog');
    log.textContent = '';
    if (!messages.length) {
      log.appendChild(el('p', 'empty', 'No messages yet — say hello.'));
      return;
    }
    var lastDay = null;
    messages.forEach(function (m) {
      var when = new Date(m.created_at || m.at);
      if (!lastDay || !sameDay(when, lastDay)) {
        log.appendChild(el('div', 'day-sep', dayLabel(when)));
        lastDay = when;
      }
      var mine = me && (m.sender_id === me.id || m.from === me.id);
      var row = el('div', 'dm-msg' + (mine ? ' mine' : ''));
      row.appendChild(el('span', 'dm-body', m.body));
      row.appendChild(el('span', 'dm-time', when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
      log.appendChild(row);
    });
    log.scrollTop = log.scrollHeight;
  }

  // ------------------------------------------------------------------ calls
  function nameOf(id) {
    for (var i = 0; i < people.length; i++) if (people[i].id === id) return people[i].name;
    return 'Someone';
  }

  function renderIncoming() {
    var box = $('dmIncoming');
    box.textContent = '';
    if (!call.incoming) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');

    var who = call.incoming.fromName || nameOf(call.incoming.from);
    box.appendChild(el('div', 'dm-incoming-who',
      who + (call.incoming.group ? ' is starting a group call' : ' is calling')));

    var actions = el('div', 'dm-incoming-actions');
    var yes = el('button', 'btn btn-small btn-primary', 'Answer');
    yes.type = 'button';
    yes.addEventListener('click', function () {
      var roomId = call.incoming.roomId;
      window.Voice.accept(roomId).catch(function (err) { setCallNote(err.message); });
    });
    var no = el('button', 'btn btn-small btn-danger', 'Decline');
    no.type = 'button';
    no.addEventListener('click', function () { window.Voice.decline(call.incoming.roomId); });

    actions.appendChild(yes);
    actions.appendChild(no);
    box.appendChild(actions);

    // an incoming call is worth opening the panel for
    if (!isOpen()) openPanel();
  }

  function setCallNote(text) {
    call.status = text || '';
    renderCallBar();
  }

  function renderCallBar() {
    var bar = $('dmCallBar');
    bar.textContent = '';
    if (!call.joined && !call.status) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');

    var line = el('div', 'dm-callbar-people');
    if (call.roster.length) {
      call.roster.forEach(function (p) {
        line.appendChild(el('span', 'dm-chip' + (p.muted ? ' is-muted' : ''),
          p.name + (p.muted ? ' (muted)' : '')));
      });
    } else if (call.status) {
      line.appendChild(el('span', 'dm-callbar-note', call.status));
    }
    bar.appendChild(line);

    if (call.joined) {
      if (call.status && call.roster.length) {
        bar.appendChild(el('div', 'dm-callbar-note', call.status));
      }
      var actions = el('div', 'dm-callbar-actions');

      var mute = el('button', 'btn btn-small' + (call.muted ? ' btn-danger' : ''),
        call.muted ? '🎤 Unmute' : '🔇 Mute');
      mute.type = 'button';
      mute.addEventListener('click', function () { window.Voice.toggleMute(); });

      var end = el('button', 'btn btn-small btn-danger', '📴 Hang up');
      end.type = 'button';
      end.addEventListener('click', function () { window.Voice.hangUp(); });

      actions.appendChild(mute);
      actions.appendChild(end);
      bar.appendChild(actions);
    }
  }

  function startCallWith(ids, label) {
    if (!window.Voice) return;
    var blocked = window.Voice.blockedReason();
    if (blocked) { setCallNote(blocked); openPanel(); return; }
    setCallNote('Calling ' + label + '…');
    openPanel();
    window.Voice.startCall(ids).catch(function (err) { setCallNote(err.message); });
  }

  // ----------------------------------------------------------------- wiring
  function openPanel() {
    panel.classList.remove('hidden');
    launcher.classList.add('is-open');
    if (openWith) window.DmOpenWith = openWith.id;
  }

  function closePanel() {
    panel.classList.add('hidden');
    launcher.classList.remove('is-open');
    window.DmOpenWith = null;
  }

  function wire() {
    launcher.addEventListener('click', function () {
      if (isOpen()) return closePanel();
      openPanel();
      loadPeople();
    });
    $('dmPanelClose').addEventListener('click', closePanel);
    $('dmPanelBack').addEventListener('click', showPeopleView);

    $('dmCallBtn').addEventListener('click', function () {
      if (!openWith) return;
      startCallWith([openWith.id], openWith.name);
    });

    $('dmGroupBtn').addEventListener('click', function () {
      selecting = true;
      selected = {};
      $('dmGroupBtn').classList.add('hidden');
      $('dmGroupGo').classList.remove('hidden');
      $('dmGroupCancel').classList.remove('hidden');
      updateGroupButtons();
      renderPeople();
    });

    $('dmGroupCancel').addEventListener('click', function () {
      selecting = false;
      selected = {};
      $('dmGroupBtn').classList.remove('hidden');
      $('dmGroupGo').classList.add('hidden');
      $('dmGroupCancel').classList.add('hidden');
      renderPeople();
    });

    $('dmGroupGo').addEventListener('click', function () {
      var ids = Object.keys(selected).map(Number);
      if (!ids.length) return;
      var label = ids.length === 1 ? nameOf(ids[0]) : ids.length + ' people';
      $('dmGroupCancel').click();
      // already on a call? bring them in rather than starting a second one
      if (call.joined) {
        window.Voice.inviteMore(ids)
          .then(function () { setCallNote('Ringing ' + label + '…'); })
          .catch(function (err) { setCallNote(err.message); });
        return;
      }
      startCallWith(ids, label);
    });

    $('dmPanelForm').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!openWith) return;
      var text = $('dmPanelInput').value;
      if (!text.trim()) return;
      socket.emit('dm:send', { to: openWith.id, text: text }, function () {});
      $('dmPanelInput').value = '';
    });

    socket.on('dm:message', function (msg) {
      var other = (me && msg.from === me.id) ? msg.to : msg.from;
      if (openWith && other === openWith.id) {
        messages.push(msg);
        renderMessages();
        socket.emit('dm:markRead', { withUser: openWith.id });
      } else if (!me || msg.from !== me.id) {
        unread[msg.from] = (unread[msg.from] || 0) + 1;
        renderLauncher();
        renderPeople();
      }
    });

    socket.on('presence:list', function (list) {
      onlineById = {};
      (list || []).forEach(function (p) { onlineById[p.id] = p; });
      renderPeople();
      if (openWith) $('dmPanelSub').textContent = onlineById[openWith.id] ? 'online' : fmtLastSeen(openWith.lastSeen);
    });

    socket.on('auth:me', function (user) { me = user; });
    socket.on('connect', function () {
      socket.emit('presence:refresh');
      loadPeople();
    });

    if (window.Voice) {
      window.Voice.subscribe(function (snap) {
        var wasIncoming = call.incoming && call.incoming.roomId;
        call.joined = snap.joined;
        call.muted = snap.muted;
        call.roster = snap.roster || [];
        call.incoming = snap.incoming;
        if (snap.status) call.status = snap.status;
        if (!snap.joined && !snap.incoming && !snap.status) call.status = '';
        renderCallBar();
        if (wasIncoming !== (snap.incoming && snap.incoming.roomId)) renderIncoming();
        else if (!snap.incoming) renderIncoming();
      });
    }
  }

  // identity over REST: only the home page emits `hello`, so auth:me is not
  // guaranteed anywhere else
  fetch('/api/auth/me')
    .then(function (r) { return r.json(); })
    .then(function (d) { me = d && d.user; })
    .catch(function () { /* the socket would have failed too */ });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
})();
