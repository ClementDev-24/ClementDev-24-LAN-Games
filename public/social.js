/* Home-page social layer: the game picker, the combined lobby (chess games and
   uno/ludo/snakes tables), the global people list with live status, and
   one-to-one chat. Shares the socket opened by app.js. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var socket = window.GameSocket;
  if (!socket) return;

  var chessGames = [];
  var tableList = [];
  var chessLabel = function (tc) { return tc.base === 0 ? 'Untimed' : tc.base + '+' + tc.inc; };

  var people = [];        // every account, for messaging offline players too
  var onlineById = {};    // id -> presence entry
  var me = null;
  var dmWith = null;
  var dmMessages = [];
  var unread = {};

  var GAME_BLURB = {
    uno: 'UNO — 2 to 6 players. Match colour or number, and remember to call UNO on your second-to-last card.',
    ludo: 'Ludo — 2 to 4 players. Roll a 6 to leave the yard, capture opponents, and get all four tokens home.',
    snakes: 'Snakes & Ladders — 2 to 4 players. First to land exactly on 100 wins.'
  };

  // ------------------------------------------------------------ game picker
  var currentGame = 'chess';
  Array.prototype.forEach.call(document.querySelectorAll('.game-tab'), function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('.game-tab').forEach(function (t) { t.classList.remove('is-active'); });
      tab.classList.add('is-active');
      currentGame = tab.dataset.game;
      var isChess = currentGame === 'chess';
      $('createForm').classList.toggle('hidden', !isChess);
      $('tableForm').classList.toggle('hidden', isChess);
      if (!isChess) $('tableRules').textContent = GAME_BLURB[currentGame] || '';
      renderLobby();
    });
  });

  $('tableForm').addEventListener('submit', function (e) {
    e.preventDefault();
    socket.emit('table:create', { game: currentGame, name: $('tableName').value }, function (res) {
      if (res && res.ok) location.href = '/table.html#/t/' + res.id;
      else toast((res && res.error) || 'Could not open the table.');
    });
  });

  // ------------------------------------------------------------ lobby
  socket.on('tables:list', function (list) {
    tableList = list || [];
    renderLobby();
  });

  window.Lobby = {
    setChess: function (list, labelFn) {
      chessGames = list || [];
      if (labelFn) chessLabel = labelFn;
      renderLobby();
    }
  };

  function card(title, tagText, tagClass, subtitle, actions) {
    var el = document.createElement('div');
    el.className = 'game-card';

    var main = document.createElement('div');
    main.className = 'gc-main';
    var name = document.createElement('div');
    name.className = 'gc-name';
    name.textContent = title;
    var tag = document.createElement('span');
    tag.className = 'tag ' + tagClass;
    tag.textContent = tagText;
    name.appendChild(tag);

    var sub = document.createElement('div');
    sub.className = 'gc-sub';
    sub.textContent = subtitle;

    main.appendChild(name);
    main.appendChild(sub);

    var act = document.createElement('div');
    act.className = 'gc-actions';
    actions.forEach(function (a) {
      var b = document.createElement('button');
      b.className = a.primary ? 'btn btn-small btn-primary' : 'btn btn-small';
      b.textContent = a.label;
      b.addEventListener('click', a.onClick);
      act.appendChild(b);
    });

    el.appendChild(main);
    el.appendChild(act);
    return el;
  }

  function renderLobby() {
    var box = $('gamesList');
    if (!box) return;
    box.textContent = '';

    var showChess = currentGame === 'chess';
    var entries = [];

    if (showChess) {
      chessGames.forEach(function (g) {
        var seatFree = (!g.players.w || !g.players.b) && g.phase === 'waiting';
        var mySeat = me && [g.players.w, g.players.b].find(function (p) { return p && p.userId === me.id; });
        var actions = [];
        if (mySeat && !mySeat.connected && g.phase !== 'over') {
          actions.push({ label: 'Rejoin', primary: true, onClick: function () { location.hash = '#/g/' + g.id; } });
        } else if (seatFree) {
          actions.push({ label: 'Play', primary: true, onClick: function () { location.hash = '#/g/' + g.id; } });
        }
        actions.push({ label: 'Watch', onClick: function () { location.hash = '#/g/' + g.id; } });
        entries.push(card(
          g.name,
          g.phase === 'active' ? 'live' : g.phase === 'waiting' ? 'waiting' : (g.result || 'finished'),
          g.phase === 'active' ? 'tag-live' : g.phase === 'waiting' ? 'tag-wait' : 'tag-over',
          (g.players.w ? g.players.w.name : '—') + ' vs ' + (g.players.b ? g.players.b.name : '—') +
            ' · ' + chessLabel(g.tc) + ' · ' + g.moves + ' moves · ' + g.spectators + ' watching · #' + g.id,
          actions
        ));
      });
    } else {
      tableList.filter(function (t) { return t.game === currentGame; }).forEach(function (t) {
        var canSit = t.phase === 'waiting' && t.seatsTaken < t.maxPlayers;
        var actions = [];
        if (canSit) actions.push({ label: 'Join', primary: true, onClick: function () { location.href = '/table.html#/t/' + t.id; } });
        actions.push({ label: 'Watch', onClick: function () { location.href = '/table.html#/t/' + t.id; } });
        entries.push(card(
          t.name,
          t.phase === 'active' ? 'live' : t.phase === 'waiting' ? 'waiting' : 'finished',
          t.phase === 'active' ? 'tag-live' : t.phase === 'waiting' ? 'tag-wait' : 'tag-over',
          (t.players.join(', ') || 'nobody yet') +
            ' · ' + t.seatsTaken + '/' + t.maxPlayers + ' seats · ' +
            t.spectators + ' watching · #' + t.id,
          actions
        ));
      });
    }

    if (!entries.length) {
      var p = document.createElement('p');
      p.className = 'empty';
      p.textContent = showChess
        ? 'No chess games yet. Create the first one.'
        : 'No ' + (currentGame === 'snakes' ? 'Snakes & Ladders' : currentGame.toUpperCase()) +
          ' tables open. Start one on the left.';
      box.appendChild(p);
      return;
    }
    entries.forEach(function (e) { box.appendChild(e); });
  }

  // ------------------------------------------------------------ presence
  socket.on('presence:list', function (list) {
    onlineById = {};
    (list || []).forEach(function (p) { onlineById[p.id] = p; });
    var n = (list || []).length;
    $('onlineCount').textContent = n + ' online';
    renderPeople();
    if (dmWith) renderDmHeader();
  });

  function loadPeople() {
    socket.emit('dm:people', {}, function (res) {
      if (!res || !res.ok) return;
      people = res.people;
      unread = {};
      people.forEach(function (p) { if (p.unread) unread[p.id] = p.unread; });
      renderPeople();
    });
  }

  var STATUS_LABEL = { playing: 'playing', watching: 'watching', idle: 'online' };

  function renderPeople() {
    var box = $('peopleList');
    if (!box) return;
    box.textContent = '';

    var sorted = people.slice().sort(function (a, b) {
      var oa = onlineById[a.id] ? 0 : 1, ob = onlineById[b.id] ? 0 : 1;
      if (oa !== ob) return oa - ob;
      return a.name.localeCompare(b.name);
    });

    if (!sorted.length) {
      var p = document.createElement('p');
      p.className = 'empty';
      p.textContent = 'Nobody else has registered yet.';
      box.appendChild(p);
      return;
    }

    sorted.forEach(function (person) {
      var pres = onlineById[person.id];
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'person' + (pres ? ' is-online' : '');

      var dot = document.createElement('span');
      dot.className = 'person-dot ' + (pres ? 'st-' + pres.status : 'st-offline');

      var name = document.createElement('span');
      name.className = 'person-name';
      name.textContent = person.name;

      var status = document.createElement('span');
      status.className = 'person-status';
      status.textContent = pres
        ? (pres.status === 'idle' ? 'online' : STATUS_LABEL[pres.status] + (pres.detail ? ' ' + pres.detail : ''))
        : 'offline';

      row.appendChild(dot);
      row.appendChild(name);
      row.appendChild(status);

      if (unread[person.id]) {
        var badge = document.createElement('span');
        badge.className = 'person-badge';
        badge.textContent = unread[person.id];
        row.appendChild(badge);
      }

      row.addEventListener('click', function () { openDm(person); });
      box.appendChild(row);
    });
  }

  // ------------------------------------------------------------ direct chat
  function openDm(person) {
    dmWith = person;
    socket.emit('dm:open', { withUser: person.id }, function (res) {
      if (!res || !res.ok) return toast((res && res.error) || 'Could not open the chat.');
      dmMessages = res.messages || [];
      delete unread[person.id];
      // tell the page-wide notifier this conversation is on screen, so it
      // neither announces nor counts what is being read right now
      window.DmOpenWith = person.id;
      if (window.DmNotify) window.DmNotify.clear(person.id);
      $('dmBox').classList.remove('hidden');
      $('peopleList').classList.add('hidden');
      renderDmHeader();
      renderDm();
      renderPeople();
      $('dmInput').focus();
    });
  }

  function renderDmHeader() {
    if (!dmWith) return;
    $('dmWith').textContent = dmWith.name;
    var pres = onlineById[dmWith.id];
    $('dmStatus').textContent = pres
      ? (pres.status === 'idle' ? 'online' : STATUS_LABEL[pres.status] + (pres.detail ? ' ' + pres.detail : ''))
      : 'offline';
    $('dmStatus').className = 'dm-status ' + (pres ? 'st-' + pres.status : 'st-offline');
  }

  function renderDm() {
    var log = $('dmLog');
    log.textContent = '';
    if (!dmMessages.length) {
      var p = document.createElement('p');
      p.className = 'empty';
      p.textContent = 'No messages yet — say hello.';
      log.appendChild(p);
      return;
    }
    dmMessages.forEach(function (m) {
      var mine = me && (m.sender_id === me.id || m.from === me.id);
      var row = document.createElement('div');
      row.className = 'dm-msg' + (mine ? ' mine' : '');
      var body = document.createElement('span');
      body.className = 'dm-body';
      body.textContent = m.body;
      var time = document.createElement('span');
      time.className = 'dm-time';
      time.textContent = new Date(m.created_at || m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      row.appendChild(body);
      row.appendChild(time);
      log.appendChild(row);
    });
    log.scrollTop = log.scrollHeight;
  }

  $('dmBack').addEventListener('click', function () {
    dmWith = null;
    window.DmOpenWith = null;
    $('dmBox').classList.add('hidden');
    $('peopleList').classList.remove('hidden');
  });

  $('dmForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!dmWith) return;
    var text = $('dmInput').value;
    if (!text.trim()) return;
    socket.emit('dm:send', { to: dmWith.id, text: text }, function (res) {
      if (!res || !res.ok) toast((res && res.error) || 'Message not sent.');
    });
    $('dmInput').value = '';
  });

  socket.on('dm:message', function (msg) {
    var other = (me && msg.from === me.id) ? msg.to : msg.from;
    if (dmWith && other === dmWith.id) {
      dmMessages.push(msg);
      renderDm();
      socket.emit('dm:markRead', { withUser: dmWith.id });
    } else if (!me || msg.from !== me.id) {
      // the badge beside the person; the notice and the nav count belong to
      // dm-notify.js, which every page loads
      unread[msg.from] = (unread[msg.from] || 0) + 1;
      renderPeople();
    }
  });

  socket.on('auth:me', function (user) {
    me = user;
    loadPeople();
  });

  socket.on('connect', function () {
    socket.emit('presence:refresh');
    loadPeople();
  });

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 3200);
  }

  // people are also refreshed when someone new registers and appears online
  setInterval(loadPeople, 60000);
})();
