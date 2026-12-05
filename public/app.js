/* Client: lobby, board interaction, clocks and chat.
   The server owns the truth — this file renders what it is told and asks for moves. */
(function () {
  'use strict';

  var GLYPH = ChessThemes.GLYPH;
  var VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };

  // Elements can live in the Picture-in-Picture document, so resolve across both.
  var $ = function (id) {
    return window.PiP ? PiP.byId(id) : document.getElementById(id);
  };
  var $q = function (sel) {
    return window.PiP ? PiP.query(sel) : document.querySelector(sel);
  };

  // ---------------------------------------------------------- identity
  // Who you are comes from the signed-in account, not from this page.
  var me = null;
  var settings = ChessThemes.normalise(
    JSON.parse(localStorage.getItem('chess_settings') || '{}')
  );
  ChessThemes.apply(document.body, settings);

  function adoptSettings(s) {
    settings = ChessThemes.apply(document.body, s);
    // The account's colour theme wins over whatever this browser had.
    if (settings.uiTheme && window.ArchonTheme) ArchonTheme.set(settings.uiTheme, false);
    localStorage.setItem('chess_settings', JSON.stringify(settings));
    if (window.Sfx) Sfx.setEnabled(settings.sounds);
    updateSoundButton();
    if (window.Chess3D && Chess3D.active()) Chess3D.themeChanged();
    if (game) renderBoard();
  }

  function updateSoundButton() {
    var btn = $('soundBtn');
    if (!btn) return;
    btn.textContent = settings.sounds ? '🔊' : '🔈';
    btn.title = settings.sounds ? 'Sound on — click to mute' : 'Sound off — click to unmute';
  }

  $('soundBtn').addEventListener('click', function () {
    settings.sounds = !settings.sounds;
    Sfx.setEnabled(settings.sounds);
    updateSoundButton();
    localStorage.setItem('chess_settings', JSON.stringify(settings));
    // remember the choice against the account too
    fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: { sounds: settings.sounds } })
    }).catch(function () {});
    if (settings.sounds) Sfx.play('turn');
  });

  fetch('/api/auth/me').then(function (r) { return r.json(); }).then(function (data) {
    if (!data.user) { location.href = '/login.html'; return; }
    me = data.user;
    $('whoami').textContent = me.name + ' · ' + me.rating;
    revealAdminLink(me);
    adoptSettings(me.settings);
  }).catch(function () {});

  $('logoutBtn').addEventListener('click', function () {
    fetch('/api/auth/logout', { method: 'POST' })
      .then(function () { location.href = '/login.html'; });
  });

  // ---------------------------------------------------------- socket
  var socket = io();
  window.GameSocket = socket;      // social.js shares this connection
  var game = null;         // latest game view from the server
  var myRole = null;       // 'w' | 'b' | 'spectator'
  var flipped = false;
  var selected = null;     // square the user picked up
  var pendingPromotion = null;
  var localClock = null;
  var viewPly = null;      // null = live; otherwise the ply of history being browsed

  socket.on('connect', function () {
    setConn(true);
    socket.emit('hello');
    var id = gameIdFromHash();
    if (id) socket.emit('game:join', { gameId: id }, onJoined);
  });
  socket.on('disconnect', function () { setConn(false); });

  // The server refuses sockets without a valid session.
  socket.on('connect_error', function (err) {
    if (err && err.message === 'unauthorised') location.href = '/login.html';
  });

  socket.on('auth:me', function (user) {
    me = user;
    $('whoami').textContent = user.name + ' · ' + user.rating;
    revealAdminLink(user);
    adoptSettings(user.settings);
  });

  // The Admin tab only exists for administrators.
  function revealAdminLink(user) {
    var link = document.getElementById('adminLink');
    if (link && user && user.isAdmin) link.classList.remove('hidden');
  }

  function setConn(on) {
    var el = $('connStatus');
    el.textContent = on ? 'connected' : 'disconnected';
    el.className = 'conn ' + (on ? 'conn-on' : 'conn-off');
  }

  socket.on('lobby:list', renderLobby);
  socket.on('game:state', function (view) {
    game = view;
    game.receivedAt = Date.now();     // the away timers below count from here
    if (viewPly !== null && viewPly > game.history.length) viewPly = null;
    renderGame();
  });
  socket.on('game:clock', function (c) {
    if (!game) return;
    game.clock = { w: c.w, b: c.b };
    game.turn = c.turn;
    renderClocks();
  });
  socket.on('game:chat', function (msg) {
    if (!game) return;
    game.chat.push(msg);
    appendChat(msg);
  });
  socket.on('game:error', toast);
  socket.on('game:role', function (role) {
    myRole = role;                 // a rematch can hand us the other colour
    flipped = role === 'b';
    selected = null;
    viewPly = null;
    renderGame();
  });

  // ---------------------------------------------------------- routing
  function gameIdFromHash() {
    var m = location.hash.match(/^#\/g\/([A-Z0-9]{4,8})$/i);
    return m ? m[1].toUpperCase() : null;
  }

  window.addEventListener('hashchange', function () {
    var id = gameIdFromHash();
    if (id) {
      if (!game || game.id !== id) socket.emit('game:join', { gameId: id }, onJoined);
    } else {
      leaveToLobby(false);
    }
  });

  function onJoined(res) {
    if (!res || !res.ok) {
      toast((res && res.error) || 'Could not join that game.');
      location.hash = '';
      return;
    }
    myRole = res.role;
    flipped = res.role === 'b';
    lastMoveCount = 0;
    lastPhase = null;
    viewPly = null;
    $('lobbyView').classList.add('hidden');
    $('gameView').classList.remove('hidden');
    if (window.Voice) Voice.init(socket, $('voiceBar'));
    if (res.role === 'spectator') toast('Watching as a spectator.');
  }

  function leaveToLobby(notifyServer) {
    if (window.Voice) Voice.reset();
    if (notifyServer !== false) socket.emit('game:leave');
    game = null; myRole = null; selected = null;
    $('gameView').classList.add('hidden');
    $('lobbyView').classList.remove('hidden');
    if (location.hash) location.hash = '';
    socket.emit('lobby:refresh');
  }

  // ---------------------------------------------------------- lobby UI
  var presetButtons = Array.prototype.slice.call(document.querySelectorAll('.preset'));
  presetButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      presetButtons.forEach(function (o) { o.classList.remove('is-active'); });
      b.classList.add('is-active');
      $('baseMinutes').value = b.dataset.base;
      $('incrementSeconds').value = b.dataset.inc;
    });
  });
  ['baseMinutes', 'incrementSeconds'].forEach(function (id) {
    $(id).addEventListener('input', function () {
      presetButtons.forEach(function (o) { o.classList.remove('is-active'); });
    });
  });

  $('createForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var colour = document.querySelector('input[name=colour]:checked').value;
    socket.emit('game:create', {
      name: $('gameName').value,
      baseMinutes: $('baseMinutes').value,
      incrementSeconds: $('incrementSeconds').value,
      colour: colour === 'r' ? null : colour
    }, function (res) {
      if (res && res.ok) location.hash = '#/g/' + res.id;
      else toast('Could not create the game.');
    });
  });

  $('joinForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var code = $('joinCode').value.trim().toUpperCase();
    if (code) location.hash = '#/g/' + code;
    $('joinCode').value = '';
  });

  $('refreshBtn').addEventListener('click', function () { socket.emit('lobby:refresh'); });

  function tcLabel(tc) {
    return tc.base === 0 ? 'Untimed' : tc.base + '+' + tc.inc;
  }

  // The lobby mixes chess games with uno/ludo/snakes tables, so social.js owns
  // the rendering and this file just hands over the chess half.
  function renderLobby(list) {
    if (window.Lobby) window.Lobby.setChess(list, tcLabel);
  }

  function button(label, cls, fn) {
    var b = document.createElement('button');
    b.className = cls; b.textContent = label;
    b.addEventListener('click', fn);
    return b;
  }

  // ---------------------------------------------------------- game UI
  $('flipBtn').addEventListener('click', function () { flipped = !flipped; renderBoard(); });

  $('viewBtn').addEventListener('click', function () {
    if (window.PiP && PiP.isOpen()) return toast('Close the floating window to use the 3D board.');
    view3d = !view3d;
    localStorage.setItem('chess_view3d', view3d ? '1' : '0');
    renderBoard();
  });

  /* chess3d.js is a module, so it finishes loading after this script runs.
     Re-render once it is ready so the first paint is not stuck in 2D. */
  window.addEventListener('chess3d-ready', function () {
    if (game) renderBoard(); else updateViewButton();
  });

  // ------------------------------------------------------- move history nav
  // Browsing the past is purely a local view — the server's game state (and
  // your ability to move) is untouched until you jump back to Live.
  function totalPlies() { return game ? game.history.length : 0; }
  function currentViewPly() { return viewPly === null ? totalPlies() : viewPly; }

  function boardAt(ply) {
    if (ply <= 0) return ChessEngine.newGame().board;
    var h = game.history[ply - 1];
    return (h && h.board) ? h.board : game.board;
  }
  function lastMoveAt(ply) {
    if (ply <= 0) return null;
    var h = game.history[ply - 1];
    return h ? { from: h.from, to: h.to } : null;
  }

  function goToPly(p) {
    if (!game) return;
    var max = totalPlies();
    p = Math.max(0, Math.min(max, p));
    viewPly = (p === max) ? null : p;
    selected = null;
    renderBoard();
    renderMoves();
    renderNavState();
  }

  $('mvFirst').addEventListener('click', function () { goToPly(0); });
  $('mvPrev').addEventListener('click', function () { goToPly(currentViewPly() - 1); });
  $('mvNext').addEventListener('click', function () { goToPly(currentViewPly() + 1); });
  $('mvLive').addEventListener('click', function () { goToPly(totalPlies()); });

  document.addEventListener('keydown', function (e) {
    if (!game || $('gameView').classList.contains('hidden')) return;
    if (e.target && /input|textarea/i.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); goToPly(currentViewPly() - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); goToPly(currentViewPly() + 1); }
  });

  function renderNavState() {
    if (!game) return;
    var max = totalPlies(), ply = currentViewPly();
    $('mvFirst').disabled = ply === 0;
    $('mvPrev').disabled = ply === 0;
    $('mvNext').disabled = ply === max;
    $('mvLive').disabled = viewPly === null;
    var banner = $('viewingBanner');
    if (viewPly === null) {
      banner.classList.add('hidden');
    } else {
      banner.textContent = 'Viewing move ' + viewPly + ' of ' + max + ' — browsing history, moves are paused.';
      banner.classList.remove('hidden');
    }
  }

  // ---------------------------------------------------- picture-in-picture
  // The live board nodes are moved into the floating window, so play carries on
  // there with the same handlers — nothing is duplicated or re-wired.
  if (!PiP.supported) {
    $('pipBtn').title = 'Your browser lacks Document Picture-in-Picture — opens a small window instead';
  }
  $('pipBtn').addEventListener('click', function () {
    if (PiP.isOpen()) return PiP.close();

    if (!PiP.supported) {
      if (!PiP.openPopup()) toast('Allow pop-ups for this site to use the floating window.');
      return;
    }
    PiP.open({
      title: game ? game.name : 'Chess',
      width: 380,
      height: 580,
      nodes: [$('stripTop'), $q('.board-wrap'), $('stripBottom'), $('voiceBar'), $('gameStatus'), $('toast')],
      anchor: $q('.board-column'),
      onClose: function () { $('pipBtn').textContent = '🗗 Pop out'; renderBoard(); }
    }).then(function () {
      $('pipBtn').textContent = '🗗 Bring back';
      renderBoard();
    }).catch(function (err) {
      if (err && err.message === 'unsupported') PiP.openPopup();
      else toast('Could not open the floating window.');
    });
  });

  // Compact mode is the popup fallback rendering of this same page.
  if (new URLSearchParams(location.search).get('compact') === '1') {
    document.body.classList.add('compact');
  }
  $('leaveBtn').addEventListener('click', function () { leaveToLobby(true); });
  $('resignBtn').addEventListener('click', function () {
    if (confirm('Resign this game?')) socket.emit('game:resign');
  });
  $('drawBtn').addEventListener('click', function () {
    if (!game) return;
    var offeredToMe = game.drawOffer && game.drawOffer !== myRole;
    socket.emit('game:draw', { action: offeredToMe ? 'accept' : 'offer' });
  });
  $('rematchBtn').addEventListener('click', function () { socket.emit('game:rematch'); });
  $('claimBtn').addEventListener('click', function () {
    socket.emit('game:claim', null, function (res) {
      if (res && !res.ok) toast(res.error || 'Could not claim the win.');
    });
  });

  $('gameCode').addEventListener('click', function () {
    var url = location.origin + '/#/g/' + game.id;
    if (navigator.clipboard) navigator.clipboard.writeText(url);
    toast('Invite link copied: ' + url);
  });

  $('chatForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var text = $('chatInput').value;
    if (!text.trim()) return;
    socket.emit('chat:send', { text: text });
    $('chatInput').value = '';
  });

  // Sound cues are driven by what changed since the last state we rendered.
  var lastMoveCount = 0;
  var lastPhase = null;

  function playStateSounds() {
    if (game.history.length > lastMoveCount) {
      var san = game.history[game.history.length - 1].san || '';
      if (san.indexOf('O-O') === 0) Sfx.play('castle');
      else if (/[+#]/.test(san)) Sfx.play('check');
      else if (san.indexOf('x') >= 0) Sfx.play('capture');
      else Sfx.play('move');
    }
    lastMoveCount = game.history.length;

    if (game.phase === 'over' && lastPhase && lastPhase !== 'over') {
      var iWon = (game.result === '1-0' && myRole === 'w') || (game.result === '0-1' && myRole === 'b');
      var iLost = (game.result === '1-0' && myRole === 'b') || (game.result === '0-1' && myRole === 'w');
      Sfx.play(iWon ? 'win' : iLost ? 'lose' : 'turn');
    }
    lastPhase = game.phase;
  }

  function renderGame() {
    if (!game) return;
    playStateSounds();
    $('gameTitle').textContent = game.name;
    $('gameCode').textContent = '#' + game.id;

    $('gameMeta').textContent = (game.tc.base === 0
      ? 'No time limit'
      : game.tc.base + ' min + ' + game.tc.inc + ' sec') +
      ' · you are ' + (myRole === 'w' ? 'White' : myRole === 'b' ? 'Black' : 'watching');

    $('gameStatus').textContent = statusText();
    $('spectatorLine').textContent = game.spectators.length
      ? 'Watching: ' + game.spectators.join(', ')
      : 'No spectators yet.';

    renderBoard();
    renderStrips();
    renderClocks();
    renderMoves();
    renderNavState();
    renderChat();
    renderControls();
    renderOverlay();
  }

  function statusText() {
    if (game.phase === 'waiting') return 'Waiting for an opponent — share the game code to invite one.';
    if (game.phase === 'over') {
      return resultPhrase() + ' (' + game.reason + ')';
    }
    var side = game.turn === 'w' ? 'White' : 'Black';
    var s = side + ' to move';
    if (game.check) s += ' — check!';
    if (game.drawOffer) {
      s += game.drawOffer === myRole ? ' · draw offer sent' : ' · draw offered to you';
    }
    return s;
  }

  function resultPhrase() {
    if (game.result === '1-0') return 'White wins';
    if (game.result === '0-1') return 'Black wins';
    return 'Draw';
  }

  // ---------------------------------------------------------- 3D board
  /* The 3D board is a view layer over exactly the same state the flat board
     reads, so it can be switched at any time — including mid-game. It is the
     default where WebGL works; everything falls back to the DOM board. */
  var view3d = localStorage.getItem('chess_view3d') !== '0';

  function can3d() {
    // Picture-in-Picture moves the board into another document, which would
    // orphan the WebGL context, so the flat board takes over while it is open.
    return !!(window.Chess3D && Chess3D.ready()) && !(window.PiP && PiP.isOpen());
  }

  function updateViewButton() {
    var btn = $('viewBtn');
    if (!btn) return;
    if (!(window.Chess3D && Chess3D.ready())) {
      btn.classList.add('hidden');
      return;
    }
    btn.classList.remove('hidden');
    var on = Chess3D.active();
    btn.textContent = on ? '\u25A6 2D' : '\u265F 3D';
    btn.title = on ? 'Switch to the flat board' : 'Switch to the 3D board';
    btn.disabled = !!(window.PiP && PiP.isOpen());
  }

  /** Mount or unmount the 3D stage so it matches the current preference. */
  function syncBoardMode() {
    var host = $('board3d');
    var flat = $('board');
    if (!host || !flat) return;

    if (view3d && can3d()) {
      if (!Chess3D.active() && !Chess3D.mount(host, onSquare)) {
        view3d = false;           // WebGL refused after all
        return syncBoardMode();
      }
      flat.classList.add('hidden');
      host.classList.remove('hidden');
    } else {
      if (window.Chess3D && Chess3D.active()) Chess3D.unmount();
      host.classList.add('hidden');
      flat.classList.remove('hidden');
    }
    updateViewButton();
  }

  // ------------------------------------------------------------- board
  function renderBoard() {
    if (!game) return;

    var live = viewPly === null;
    var ply = currentViewPly();
    var boardArr = live ? game.board : boardAt(ply);
    var lastMove = live ? game.lastMove : lastMoveAt(ply);

    syncBoardMode();
    if (window.Chess3D && Chess3D.active()) {
      Chess3D.update({
        board: boardArr,
        moveMap: game.moveMap || {},
        lastMove: lastMove,
        check: game.check,
        turn: game.turn,
        phase: game.phase,
        selected: live ? selected : null,
        flipped: flipped,
        myRole: myRole,
        live: live
      });
      return;
    }

    var board = $('board');
    board.textContent = '';

    var order = [];
    for (var i = 0; i < 64; i++) order.push(i);
    if (flipped) order.reverse();

    var kingInCheck = -1;
    if (live && game.check && game.phase === 'active') {
      for (var k = 0; k < 64; k++) if (boardArr[k] === game.turn + 'k') kingInCheck = k;
    }

    var myTurn = live && game.phase === 'active' && myRole === game.turn;
    var targets = live && selected && game.moveMap[selected] ? game.moveMap[selected] : [];

    order.forEach(function (idx) {
      var r = idx >> 3, f = idx & 7;
      var name = 'abcdefgh'[f] + (8 - r);
      var el = document.createElement('div');
      el.className = 'sq ' + ((r + f) % 2 === 0 ? 'light' : 'dark');
      el.dataset.sq = name;

      if (lastMove && (lastMove.from === name || lastMove.to === name)) {
        el.classList.add('lastmove');
      }
      if (live && selected === name) el.classList.add('selected');
      if (idx === kingInCheck) el.classList.add('incheck');

      var piece = boardArr[idx];
      if (piece) el.appendChild(ChessThemes.pieceEl(piece));
      if (targets.indexOf(name) >= 0) {
        el.classList.add('target');
        if (piece) el.classList.add('capture');
      }
      if (myTurn && (game.moveMap[name] || targets.indexOf(name) >= 0)) el.classList.add('movable');

      // coordinates along the two outer edges
      if ((flipped ? r === 0 : r === 7)) el.appendChild(coord('file', 'abcdefgh'[f]));
      if ((flipped ? f === 7 : f === 0)) el.appendChild(coord('rank', String(8 - r)));

      if (live) el.addEventListener('click', function () { onSquare(name); });
      board.appendChild(el);
    });
  }

  function coord(kind, text) {
    var c = document.createElement('span');
    c.className = 'coord ' + kind;
    c.textContent = text;
    return c;
  }

  function onSquare(name) {
    if (!game || game.phase !== 'active') return;
    if (myRole !== 'w' && myRole !== 'b') return toast('You are watching this game.');
    if (game.turn !== myRole) return;

    if (selected && game.moveMap[selected] && game.moveMap[selected].indexOf(name) >= 0) {
      var piece = game.board[squareIndex(selected)];
      var lastRank = myRole === 'w' ? '8' : '1';
      if (piece && piece[1] === 'p' && name[1] === lastRank && !settings.autoQueen) {
        askPromotion(selected, name);
      } else {
        socket.emit('game:move', { from: selected, to: name });
        selected = null;
        renderBoard();
      }
      return;
    }

    var own = game.board[squareIndex(name)];
    if (own && own[0] === myRole && game.moveMap[name]) selected = name;
    else selected = null;
    renderBoard();
  }

  function squareIndex(name) {
    return (8 - parseInt(name[1], 10)) * 8 + 'abcdefgh'.indexOf(name[0]);
  }

  function askPromotion(from, to) {
    pendingPromotion = { from: from, to: to };
    var box = $('promotion');
    box.textContent = '';
    var label = document.createElement('div');
    label.textContent = 'Promote to';
    var choices = document.createElement('div');
    choices.className = 'choices';
    ['q', 'r', 'b', 'n'].forEach(function (p) {
      var b = document.createElement('button');
      b.appendChild(ChessThemes.pieceEl(myRole + p));
      b.title = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[p];
      b.addEventListener('click', function () {
        socket.emit('game:move', { from: from, to: to, promotion: p });
        pendingPromotion = null;
        selected = null;
        box.classList.add('hidden');
        renderBoard();
      });
      choices.appendChild(b);
    });
    box.appendChild(label);
    box.appendChild(choices);
    box.classList.remove('hidden');
  }

  // ------------------------------------------------------------ strips
  function capturedBy(colour) {
    // count what is missing from the opponent's starting material
    var start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    var opp = colour === 'w' ? 'b' : 'w';
    var alive = { p: 0, n: 0, b: 0, r: 0, q: 0 };
    game.board.forEach(function (p) {
      if (p && p[0] === opp && alive[p[1]] !== undefined) alive[p[1]]++;
    });
    var pieces = [], score = 0;
    ['q', 'r', 'b', 'n', 'p'].forEach(function (t) {
      var n = start[t] - alive[t];
      for (var i = 0; i < n; i++) pieces.push(opp + t);
      score += n * VALUE[t];
    });
    return { pieces: pieces, score: score };
  }

  function renderStrips() {
    // bottom strip is always "my" side of the board
    var bottom = flipped ? 'b' : 'w';
    var top = bottom === 'w' ? 'b' : 'w';
    fillStrip($('stripTop'), top);
    fillStrip($('stripBottom'), bottom);
  }

  function fillStrip(el, colour) {
    el.textContent = '';
    var seat = game.players[colour];
    var left = document.createElement('div');
    left.className = 'ps-left';

    var dot = document.createElement('span');
    dot.className = 'ps-dot' + (seat && seat.connected ? ' on' : '');
    var name = document.createElement('span');
    name.className = 'ps-name';
    name.textContent = seat ? seat.name : 'Waiting for a player…';

    var side = document.createElement('span');
    side.className = 'ps-edge';
    side.textContent = (colour === 'w' ? 'White' : 'Black') + (colour === myRole ? ' (you)' : '');

    var cap = capturedBy(colour);
    var capEl = document.createElement('span');
    capEl.className = 'ps-captured';
    var oppScore = capturedBy(colour === 'w' ? 'b' : 'w').score;
    cap.pieces.forEach(function (code) { capEl.appendChild(ChessThemes.pieceEl(code)); });
    if (cap.score > oppScore) {
      var lead = document.createElement('span');
      lead.className = 'ps-lead';
      lead.textContent = '+' + (cap.score - oppScore);
      capEl.appendChild(lead);
    }

    left.appendChild(dot);
    left.appendChild(name);
    left.appendChild(side);
    left.appendChild(capEl);

    var clock = document.createElement('span');
    clock.className = 'clock';
    clock.dataset.clock = colour;

    el.appendChild(left);
    el.appendChild(clock);
  }

  function fmtClock(ms) {
    if (ms == null) return '∞';
    var total = Math.max(0, Math.ceil(ms / 100) / 10);
    var m = Math.floor(total / 60);
    var s = total - m * 60;
    if (ms < 20000) return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
    return m + ':' + String(Math.floor(s)).padStart(2, '0');
  }

  function renderClocks() {
    if (!game) return;
    ['w', 'b'].forEach(function (c) {
      var el = $q('[data-clock="' + c + '"]');
      if (!el) return;
      el.textContent = fmtClock(game.clock[c]);
      el.className = 'clock' +
        (game.clock[c] == null ? ' flat' : '') +
        (game.phase === 'active' && game.turn === c ? ' running' : '') +
        (game.clock[c] != null && game.clock[c] < 20000 ? ' low' : '');
    });
  }

  // Smooth interpolation between the server's 250 ms pulses.
  if (localClock) clearInterval(localClock);
  localClock = setInterval(function () {
    if (!game || game.phase !== 'active' || game.clock[game.turn] == null) return;
    game.clock[game.turn] = Math.max(0, game.clock[game.turn] - 100);
    renderClocks();
  }, 100);

  // ------------------------------------------------------------- moves
  function renderMoves() {
    var list = $('moveList');
    list.textContent = '';
    var ply = currentViewPly();
    for (var i = 0; i < game.history.length; i += 2) {
      var num = document.createElement('li');
      num.className = 'num';
      num.textContent = (i / 2 + 1) + '.';
      list.appendChild(num);
      for (var j = 0; j < 2; j++) {
        var cell = document.createElement('li');
        cell.className = 'mv';
        if (game.history[i + j]) {
          var idx = i + j;
          cell.textContent = game.history[idx].san;
          cell.classList.add('clickable');
          if (idx + 1 === ply) cell.classList.add('current');
          cell.addEventListener('click', function (p) {
            return function () { goToPly(p); };
          }(idx + 1));
        }
        list.appendChild(cell);
      }
    }
    if (viewPly === null) list.scrollTop = list.scrollHeight;
  }

  // -------------------------------------------------------------- chat
  function renderChat() {
    var log = $('chatLog');
    log.textContent = '';
    game.chat.forEach(function (m) { appendChat(m, true); });
    log.scrollTop = log.scrollHeight;
  }

  function appendChat(m, bulk) {
    var log = $('chatLog');
    var row = document.createElement('div');
    row.className = 'chat-msg' + (m.system ? ' system' : '');
    if (m.system) {
      row.textContent = m.text;
    } else {
      var who = document.createElement('span');
      who.className = 'who ' + (m.colour || 'spec');
      who.textContent = m.name;
      var role = document.createElement('span');
      role.className = 'role';
      role.textContent = '(' + m.role + ')';
      var body = document.createElement('span');
      body.className = 'body';
      body.textContent = m.text;
      row.appendChild(who);
      row.appendChild(role);
      row.appendChild(body);
    }
    log.appendChild(row);
    if (!bulk) log.scrollTop = log.scrollHeight;
  }

  // ---------------------------------------------------------- controls
  function renderControls() {
    var playing = (myRole === 'w' || myRole === 'b');
    var live = game.phase === 'active';
    $('resignBtn').classList.toggle('hidden', !(playing && live));
    $('drawBtn').classList.toggle('hidden', !(playing && live));
    $('rematchBtn').classList.toggle('hidden', !(playing && game.phase === 'over'));

    if (playing && live) {
      var offeredToMe = game.drawOffer && game.drawOffer !== myRole;
      $('drawBtn').textContent = offeredToMe ? 'Accept draw' : 'Offer draw';
      $('drawBtn').disabled = game.drawOffer === myRole;
    }
    if (playing && game.phase === 'over') {
      $('rematchBtn').textContent = game.rematch[myRole] ? 'Rematch requested…' : 'Rematch';
      $('rematchBtn').disabled = !!game.rematch[myRole];
    }
    $('chatInput').disabled = false;
    renderClaim(playing && live);
  }

  /* The opponent dropped out. After a minute away the win can be claimed;
   * until then the button counts down so nobody wonders why it is grey. */
  var claimTimer = null;
  function renderClaim(eligible) {
    clearTimeout(claimTimer);
    var btn = $('claimBtn');
    var opp = eligible ? game.players[myRole === 'w' ? 'b' : 'w'] : null;
    if (!opp || opp.connected || opp.awayFor == null) { btn.classList.add('hidden'); return; }
    var left = (game.abandonMs || 60000) - opp.awayFor - (Date.now() - (game.receivedAt || Date.now()));
    btn.classList.remove('hidden');
    if (left > 0) {
      btn.disabled = true;
      btn.textContent = 'Claim win in ' + Math.ceil(left / 1000) + 's';
      claimTimer = setTimeout(function () { if (game) renderClaim(game.phase === 'active'); }, 1000);
    } else {
      btn.disabled = false;
      btn.textContent = 'Claim win (' + opp.name + ' left)';
    }
  }

  function renderOverlay() {
    var box = $('gameOver');
    if (game.phase !== 'over') { box.classList.add('hidden'); return; }
    box.textContent = '';
    var r = document.createElement('div');
    r.className = 'go-result';
    r.textContent = game.result;
    var p = document.createElement('div');
    p.className = 'go-reason';
    p.textContent = resultPhrase() + ' by ' + game.reason;
    box.appendChild(r);
    box.appendChild(p);
    box.classList.remove('hidden');
  }

  // -------------------------------------------------------------- misc
  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 3200);
  }
})();
