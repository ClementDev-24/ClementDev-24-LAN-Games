/* Table client for every game except chess. One page — the server tells us
   which game we are in. The board games are drawn here; the arcade and party
   games are drawn by arcade.js, which this file hands the stage to. */
(function () {
  'use strict';
  // Elements can live in the Picture-in-Picture document, so resolve across both.
  var $ = function (id) {
    return window.PiP ? PiP.byId(id) : document.getElementById(id);
  };

  var socket = io();
  window.GameSocket = socket;      // dm-panel.js / social.js share this connection
  var view = null;
  var mySeat = null;
  var tableId = null;

  // ------------------------------------------------------------- plumbing
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.add('hidden'); }, 3000);
  }

  function idFromHash() {
    var m = location.hash.match(/^#\/t\/([A-Z0-9]{4,8})$/i);
    return m ? m[1].toUpperCase() : null;
  }

  socket.on('connect', function () {
    $('connStatus').textContent = 'connected';
    $('connStatus').className = 'conn conn-on';
    socket.emit('hello');
    tableId = idFromHash();
    if (!tableId) { location.href = '/'; return; }
    socket.emit('table:join', { tableId: tableId }, function (res) {
      if (!res || !res.ok) { toast((res && res.error) || 'No such table.'); location.href = '/'; return; }
      mySeat = res.seat;
      Voice.init(socket, $('voiceBar'));
    });
  });

  socket.on('disconnect', function () {
    $('connStatus').textContent = 'disconnected';
    $('connStatus').className = 'conn conn-off';
  });

  socket.on('connect_error', function (err) {
    if (err && err.message === 'unauthorised') location.href = '/login.html';
  });

  socket.on('auth:me', function (user) {
    $('whoami').textContent = user.name + ' · ' + user.rating;
    var adminLink = document.getElementById('adminLink');
    if (adminLink && user.isAdmin) adminLink.classList.remove('hidden');
    var s = (user.settings && user.settings.sounds !== undefined) ? user.settings.sounds : true;
    Sfx.setEnabled(s);
  });

  socket.on('table:error', toast);
  socket.on('table:state', function (v) { view = v; view.receivedAt = Date.now(); mySeat = v.yourSeat; render(); });
  socket.on('table:chat', function (m) { view && view.chat.push(m); appendChat(m); });
  // Arcade games send positions many times a second, separately from the full state.
  socket.on('table:frame', function (s) {
    if (!view || !view.state || view.phase !== 'active') return;
    Object.keys(s).forEach(function (k) { view.state[k] = s[k]; });
    Arcade.frame(view);
  });
  socket.on('table:relay', function (m) { Arcade.relay(m); });

  $('logoutBtn').addEventListener('click', function () {
    fetch('/api/auth/logout', { method: 'POST' }).then(function () { location.href = '/login.html'; });
  });
  $('leaveBtn').addEventListener('click', function () {
    Voice.reset();
    socket.emit('table:leave');
    location.href = '/';
  });
  // ---------------------------------------------------- picture-in-picture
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
      title: view ? view.name : 'Table',
      width: view && view.game === 'uno' ? 460 : 420,
      height: 640,
      nodes: [$('seatStrip'), $('stage'), $('controls'), $('turnBanner'), $('voiceBar'),
              $('colourPicker'), $('toast')],
      anchor: $('pipAnchor'),
      onClose: function () { $('pipBtn').textContent = '🗗 Pop out'; render(); }
    }).then(function () {
      $('pipBtn').textContent = '🗗 Bring back';
      render();
    }).catch(function (err) {
      if (err && err.message === 'unsupported') PiP.openPopup();
      else toast('Could not open the floating window.');
    });
  });

  if (new URLSearchParams(location.search).get('compact') === '1') {
    document.body.classList.add('compact');
  }

  $('viewBtn').addEventListener('click', function () {
    if (window.PiP && PiP.isOpen()) return toast('Close the floating window to use the 3D board.');
    view3d = !view3d;
    localStorage.setItem('table_view3d', view3d ? '1' : '0');
    render();
  });

  /* table3d.js is a module, so it runs after this script. Re-render when it
     arrives so the first paint is not stuck on the flat board. */
  window.addEventListener('table3d-ready', function () {
    if (view) render(); else updateViewButton();
  });

  $('tableCode').addEventListener('click', function () {
    var url = location.origin + '/table.html#/t/' + tableId;
    if (navigator.clipboard) navigator.clipboard.writeText(url);
    toast('Invite link copied: ' + url);
  });
  $('chatForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var text = $('chatInput').value;
    if (!text.trim()) return;
    socket.emit('table:chat', { text: text });
    $('chatInput').value = '';
  });

  var act = function (action) { socket.emit('table:action', { action: action }); };
  var isArcade = function () { return !!(view && Arcade.has(view.game)); };

  // ---------------------------------------------------------- sound cues
  // Driven by diffing the incoming state against the last one rendered.
  var prev = { dice: null, topId: null, hand: 0, turn: null, phase: null, lastLog: '' };

  function playSounds() {
    var st = view.state;

    if (view.phase === 'over' && prev.phase && prev.phase !== 'over') {
      var winner = view.result && view.result.standings && view.result.standings[0];
      var iWon = winner && mySeat !== null && winner.seat === mySeat && !view.result.tied;
      Sfx.play(iWon ? 'win' : 'lose');
      prev.phase = view.phase;
      return;
    }
    prev.phase = view.phase;
    if (!st) return;

    if (view.game === 'uno') {
      if (st.top && st.top.id !== prev.topId) {
        if (prev.topId !== null) Sfx.play(st.top.colour === 'wild' ? 'wild' : 'card');
        prev.topId = st.top.id;
      }
      if (st.hand && st.hand.length > prev.hand && prev.hand !== 0) Sfx.play('draw');
      prev.hand = st.hand ? st.hand.length : 0;
    } else {
      // a roll counter where the game has one; dice that arrive as a list are
      // compared by value, since every state brings a fresh array
      var dice = st.rollNo != null ? st.rollNo : Array.isArray(st.dice) ? st.dice.join() : st.dice;
      if (dice != null && dice !== '' && dice !== prev.dice) Sfx.play('dice');
      prev.dice = dice;
    }

    // the newest log line tells us what actually happened
    var lines = st.log || [];
    var latest = lines.length ? lines[lines.length - 1] : '';
    if (latest && latest !== prev.lastLog) {
      if (/ladder/i.test(latest)) Sfx.play('ladder');
      else if (/snake/i.test(latest)) Sfx.play('snake');
      else if (/captured/i.test(latest)) Sfx.play('capturedToken');
      else if (/called UNO/i.test(latest)) Sfx.play('uno');
      else if (/moved a token|brought a token out|sent a token home/i.test(latest)) Sfx.play('hop');
      prev.lastLog = latest;
    }

    if (st.turn === mySeat && prev.turn !== mySeat && view.phase === 'active') Sfx.play('turn');
    prev.turn = st.turn;
  }

  // --------------------------------------------------------------- render
  /* A die, built as a real one: an ivory cube with sunken pips, laid out on
     a 3x3 grid. The Unicode die faces (U+2680..) were drawing at a fraction
     of their line box in the fallback font and came out as a smudge at any
     size that fitted the layout. */
  var DIE_PIPS = {
    1: [[2, 2]],
    2: [[1, 1], [3, 3]],
    3: [[1, 1], [2, 2], [3, 3]],
    4: [[1, 1], [1, 3], [3, 1], [3, 3]],
    5: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]],
    6: [[1, 1], [1, 3], [2, 1], [2, 3], [3, 1], [3, 3]]
  };
  function dieEl(n) {
    var d = document.createElement('span');
    d.className = 'die';
    d.title = 'Rolled ' + n;
    var pips = DIE_PIPS[n];
    if (!pips) { d.classList.add('die-plain'); d.textContent = n; return d; }
    d.setAttribute('aria-label', n + '');
    pips.forEach(function (pos) {
      var pip = document.createElement('i');
      pip.style.gridArea = pos[0] + ' / ' + pos[1];
      d.appendChild(pip);
    });
    return d;
  }

  function render() {
    if (!view) return;
    playSounds();
    $('tableTitle').textContent = view.name;
    $('tableCode').textContent = '#' + view.id;
    $('tableMeta').textContent = view.gameName + ' · ' +
      view.seats.length + '/' + view.maxPlayers + ' players' +
      (mySeat === null ? ' · you are watching' : ' · you are seat ' + (mySeat + 1));

    renderSeats();
    renderControls();
    renderChat();
    renderLog();

    var stage = $('stage');
    if (view.phase === 'waiting') {
      stage.textContent = '';
      var wait = document.createElement('div');
      wait.className = 'waiting-note';
      wait.textContent = view.seats.length < view.minPlayers
        ? 'Waiting for players — ' + view.minPlayers + ' needed to start.'
        : 'Ready when the host starts the game.';
      stage.appendChild(wait);
      $('turnBanner').textContent = 'Share #' + view.id + ' to invite people.';
      if (isArcade()) $('viewBtn').classList.add('hidden');   // these have no 3D board
      return;
    }

    if (isArcade()) {
      if (window.Table3D && Table3D.active()) { Table3D.unmount(); host3d = panels3d = null; }
      $('viewBtn').classList.add('hidden');
      Arcade.render({
        view: view, mySeat: mySeat, stage: stage, act: act, toast: toast,
        input: function (data) { socket.emit('table:input', { data: data }); }
      });
      return;
    }

    if (use3d()) return render3d();

    // Leaving 3D: release the GL context before the 2D renderer wipes the
    // stage out from under it.
    if (window.Table3D && Table3D.active()) {
      Table3D.unmount();
      host3d = panels3d = null;
    }

    if (view.game === 'uno') renderUno();
    else if (view.game === 'ludo') renderLudo();
    else if (view.game === 'monopoly') renderMonopoly();
    else renderSnakes();
    updateViewButton();
  }

  // ------------------------------------------------------------ 3D boards
  /* The canvas shows the board; the controls each game draws inside the
     stage — Ludo's token buttons, Monopoly's build panel, the UNO hand —
     stay as DOM underneath it, so nothing about playing changes. */
  var view3d = localStorage.getItem('table_view3d') !== '0';
  var host3d = null, panels3d = null;

  function use3d() {
    return view3d && !!(window.Table3D && Table3D.ready()) &&
      !(window.PiP && PiP.isOpen());
  }

  function updateViewButton() {
    var btn = $('viewBtn');
    if (!btn) return;
    if (!(window.Table3D && Table3D.ready())) { btn.classList.add('hidden'); return; }
    btn.classList.remove('hidden');
    var on = Table3D.active();
    btn.textContent = on ? '\u25A6 2D' : '\u2684 3D';
    btn.title = on ? 'Switch to the flat board' : 'Switch to the 3D board';
    btn.disabled = !!(window.PiP && PiP.isOpen());
  }

  /** The stage holds a persistent canvas host plus a panel area that is
   *  rebuilt each update. The canvas must survive, or every state change
   *  would tear down and rebuild the WebGL context. */
  function ensure3dLayout() {
    var stage = $('stage');
    if (host3d && host3d.parentNode === stage) return;
    /* The host is gone — a 2D render cleared the stage, or Picture-in-Picture
       moved it to another document. A live stage would still be drawing into
       that detached element, so drop it before building a new one. */
    if (window.Table3D && Table3D.active()) Table3D.unmount();
    stage.textContent = '';
    host3d = document.createElement('div');
    host3d.className = 'stage-3d';
    panels3d = document.createElement('div');
    panels3d.className = 'stage-panels';
    stage.appendChild(host3d);
    stage.appendChild(panels3d);
  }

  function render3d() {
    ensure3dLayout();
    if (!Table3D.active() && !Table3D.mount(host3d, view.game)) {
      view3d = false;              // WebGL refused; fall back for good
      return render();
    }
    Table3D.update(view);

    panels3d.textContent = '';
    var st = view.state;
    if (view.game === 'uno') panels3d.appendChild(unoHand(st));
    else if (view.game === 'ludo') panels3d.appendChild(ludoPanels(st));
    else if (view.game === 'monopoly') panels3d.appendChild(monopolyPanel(st));
    updateViewButton();
  }

  function renderSeats() {
    var box = $('seatStrip');
    box.textContent = '';
    view.seats.forEach(function (s, i) {
      var el = document.createElement('div');
      el.className = 'seat' + (view.state && view.state.turn === i ? ' is-turn' : '') +
        (i === mySeat ? ' is-me' : '');
      var dot = document.createElement('span');
      dot.className = 'ps-dot' + (s.connected ? ' on' : '');
      var name = document.createElement('span');
      name.className = 'seat-name';
      name.textContent = s.name + (i === mySeat ? ' (you)' : '');
      el.appendChild(dot);
      el.appendChild(name);

      if (view.state && view.game === 'uno') {
        var p = view.state.players[i];
        if (p) {
          var cards = document.createElement('span');
          cards.className = 'seat-extra';
          cards.textContent = p.cards + ' cards' + (p.calledUno ? ' · UNO!' : '');
          el.appendChild(cards);
          if (p.catchable && i !== mySeat) {
            var catchBtn = document.createElement('button');
            catchBtn.className = 'btn btn-small btn-danger';
            catchBtn.textContent = 'Catch!';
            catchBtn.addEventListener('click', function () { act({ type: 'catch', seat: i }); });
            el.appendChild(catchBtn);
          }
        }
      }
      if (view.state && isArcade()) {
        var note = Arcade.note(view, i);
        if (note) {
          var chip = document.createElement('span');
          chip.className = 'seat-swatch';
          chip.style.background = note.colour;
          el.insertBefore(chip, name);
          var extra = document.createElement('span');
          extra.className = 'seat-extra';
          extra.textContent = note.text;
          el.appendChild(extra);
        }
      }
      if (view.state && (view.game === 'ludo' || view.game === 'snakes')) {
        var pl = view.state.players[i];
        if (pl) {
          var swatch = document.createElement('span');
          swatch.className = 'seat-swatch';
          swatch.style.background = pl.colour;
          el.insertBefore(swatch, name);
          if (pl.place) {
            var place = document.createElement('span');
            place.className = 'seat-extra';
            place.textContent = 'finished #' + pl.place;
            el.appendChild(place);
          }
        }
      }
      box.appendChild(el);
    });
  }

  /** After a game: vote to go again with the same people. */
  function playAgainButton() {
    var me = view.seats[mySeat];
    var voted = me && (view.again || []).indexOf(me.userId) >= 0;
    var waiting = view.seats.filter(function (s) {
      return s.connected && (view.again || []).indexOf(s.userId) < 0;
    }).length;
    var b = document.createElement('button');
    b.className = 'btn btn-primary';
    b.textContent = voted
      ? 'Waiting for ' + waiting + ' more…'
      : (view.again && view.again.length ? 'Play again (' + view.again.length + ' ready)' : 'Play again');
    b.disabled = !!voted;
    b.addEventListener('click', function () {
      socket.emit('table:again', null, function (res) {
        if (res && !res.ok) toast(res.error || 'Could not start another game.');
      });
    });
    return b;
  }

  /* Somebody dropped out mid-game. After a minute the rest may end it rather
   * than wait on a turn that never comes. Counts down until then. */
  var claimTimer = null;
  function renderClaim(box) {
    clearTimeout(claimTimer);
    var old = document.getElementById('claimBtn');
    if (old) old.remove();
    if (mySeat === null || view.phase !== 'active') return;
    var since = Date.now() - (view.receivedAt || Date.now());
    var gone = view.seats.filter(function (s) { return !s.connected && s.awayFor != null; });
    if (!gone.length) return;
    var soonest = Math.min.apply(null, gone.map(function (s) {
      return (view.abandonMs || 60000) - s.awayFor - since;
    }));
    var b = document.createElement('button');
    b.id = 'claimBtn';
    b.className = 'btn';
    var names = gone.map(function (s) { return s.name; }).join(', ');
    if (soonest > 0) {
      b.disabled = true;
      b.textContent = names + ' left. End game in ' + Math.ceil(soonest / 1000) + 's';
      claimTimer = setTimeout(function () { renderClaim(box); }, 1000);
    } else {
      b.textContent = 'End game (' + names + ' left)';
      b.addEventListener('click', function () {
        socket.emit('table:claim', null, function (res) {
          if (res && !res.ok) toast(res.error || 'Could not end the game.');
        });
      });
    }
    box.appendChild(b);
  }

  function renderControls() {
    var box = $('controls');
    box.textContent = '';

    if (view.phase === 'waiting') {
      if (mySeat !== null && view.seats.length >= view.minPlayers) {
        var start = document.createElement('button');
        start.className = 'btn btn-primary';
        start.textContent = 'Start game';
        start.addEventListener('click', function () { socket.emit('table:start'); });
        box.appendChild(start);
      }
      return;
    }
    if (view.phase === 'over') {
      var again = document.createElement('span');
      again.className = 'result-line';
      var winner = view.result && view.result.standings && view.result.standings[0];
      again.textContent = view.result && view.result.text ? view.result.text
        : view.result && view.result.tied ? 'It is a draw.'
        : winner ? winner.name + ' wins!' : 'Game over.';
      box.appendChild(again);
      if (mySeat !== null) box.appendChild(playAgainButton());
      $('turnBanner').textContent = '';
      return;
    }
    renderClaim(box);

    var myTurn = view.state && view.state.turn === mySeat;

    if (isArcade()) {
      // these games are played on the stage itself; only the hint line lives here
      $('turnBanner').textContent = Arcade.banner(view, mySeat);
      return;
    }

    if (view.game === 'monopoly') {
      monopolyControls(box, myTurn);
    } else if (view.game === 'uno') {
      var drawBtn = document.createElement('button');
      drawBtn.className = 'btn';
      drawBtn.textContent = view.state.pendingDraw > 0
        ? 'Draw ' + view.state.pendingDraw : 'Draw a card';
      drawBtn.disabled = !myTurn;
      drawBtn.addEventListener('click', function () { act({ type: 'draw' }); });
      box.appendChild(drawBtn);

      if (view.state.mustPlayDrawn) {
        var pass = document.createElement('button');
        pass.className = 'btn';
        pass.textContent = 'Pass';
        pass.disabled = !myTurn;
        pass.addEventListener('click', function () { act({ type: 'pass' }); });
        box.appendChild(pass);
      }

      var mine = view.state.players[mySeat];
      if (mine && mine.cards <= 2) {
        var uno = document.createElement('button');
        uno.className = 'btn btn-primary';
        uno.textContent = 'Call UNO!';
        uno.addEventListener('click', function () { act({ type: 'uno' }); });
        box.appendChild(uno);
      }
    } else {
      var roll = document.createElement('button');
      roll.className = 'btn btn-primary';
      roll.textContent = 'Roll the dice';
      roll.disabled = !myTurn || (view.game === 'ludo' && view.state.awaitingMove);
      roll.addEventListener('click', function () { act({ type: 'roll' }); });
      box.appendChild(roll);

      if (view.state.dice) box.appendChild(dieEl(view.state.dice));
    }

    var turnName = view.state.turn >= 0 && view.seats[view.state.turn]
      ? view.seats[view.state.turn].name : '';
    $('turnBanner').textContent = view.state.turn === mySeat
      ? 'Your turn.'
      : (turnName ? 'Waiting for ' + turnName + '…' : '');
  }

  // ----------------------------------------------------------------- UNO
  /* A card is drawn the way a printed one is: the value in two opposite
     corners so it reads in a fanned hand, and large in a tilted oval in the
     middle. Skip and reverse are drawn symbols, not font glyphs, which came
     out differently (or as an empty box) from one machine to the next. */
  var UNO_TEXT = { draw2: '+2', wild4: '+4' };
  var UNO_NAME = { skip: 'skip', reverse: 'reverse', draw2: 'draw two', wild: 'wild', wild4: 'wild draw four' };
  var UNO_ART = {
    skip: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="3.2"/>' +
          '<path d="M6.2 17.8 17.8 6.2" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>',
    reverse: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2.500l7 5.5-7 5.500V10H8.500a3 3 0 0 0-3 3v.500H2V13a6.5 6.5 0 0 1 6.5-6.500H13z"/>' +
             '<path d="M11 21.500l-7-5.5 7-5.500V14h4.500a3 3 0 0 0 3-3v-.500H22V11a6.5 6.5 0 0 1-6.5 6.500H11z"/></svg>',
    wild: '<svg viewBox="0 0 24 24"><path d="M12 12V3a9 9 0 0 1 9 9z" fill="#e23b3b"/><path d="M12 12h9a9 9 0 0 1-9 9z" fill="#2f74d0"/>' +
          '<path d="M12 12v9a9 9 0 0 1-9-9z" fill="#f2c318"/><path d="M12 12H3a9 9 0 0 1 9-9z" fill="#34a853"/></svg>'
  };

  function unoFace(value, cls) {
    var s = document.createElement('span');
    s.className = cls;
    if (UNO_ART[value]) s.innerHTML = UNO_ART[value];          // static markup, see above
    else s.textContent = UNO_TEXT[value] || value;
    return s;
  }

  function unoCard(c, opts) {
    var el = document.createElement(opts && opts.button ? 'button' : 'div');
    el.className = 'uno-card c-' + c.colour + (opts && opts.playable ? ' playable' : '') +
      (opts && opts.dim ? ' dim' : '');
    var label = (c.colour === 'wild' ? '' : c.colour + ' ') + (UNO_NAME[c.value] || c.value);
    el.title = label.charAt(0).toUpperCase() + label.slice(1);
    el.setAttribute('aria-label', el.title);
    var corner = c.value === 'wild' ? 'W' : c.value;
    el.appendChild(unoFace(corner, 'uc-corner uc-tl'));
    el.appendChild(unoFace(c.value, 'uc-value'));
    el.appendChild(unoFace(corner, 'uc-corner uc-br'));
    return el;
  }

  /** The draw pile: a face-down card with the count on its back. */
  function unoBack(count) {
    var el = document.createElement('div');
    el.className = 'uno-card uno-back';
    el.title = count + ' cards left to draw';
    var n = document.createElement('span');
    n.className = 'uc-value';
    n.textContent = count;
    el.appendChild(n);
    return el;
  }

  function renderUno() {
    var stage = $('stage');
    stage.textContent = '';
    var st = view.state;

    var table = document.createElement('div');
    table.className = 'uno-table';

    var pile = document.createElement('div');
    pile.className = 'uno-pile';
    var cards = document.createElement('div');
    cards.className = 'uno-piles';
    cards.appendChild(unoBack(st.deckCount));
    cards.appendChild(unoCard(st.top));
    pile.appendChild(cards);

    var colour = document.createElement('div');
    colour.className = 'uno-colour c-' + st.colour;
    colour.textContent = 'Colour: ' + st.colour;
    pile.appendChild(colour);

    var deck = document.createElement('div');
    deck.className = 'uno-label';
    deck.textContent = 'Play runs ' + (st.direction === 1 ? 'clockwise' : 'anticlockwise');
    pile.appendChild(deck);

    table.appendChild(pile);
    stage.appendChild(table);

    stage.appendChild(unoHand(st));
  }

  /** Your hand, as clickable cards. Shared by the flat and 3D views. */
  function unoHand(st) {
    if (mySeat === null) {
      var note = document.createElement('p');
      note.className = 'waiting-note';
      note.textContent = 'You are watching — hands are hidden from spectators.';
      return note;
    }

    var handWrap = document.createElement('div');
    handWrap.className = 'uno-hand';
    var myTurn = st.turn === mySeat;

    st.hand.forEach(function (c) {
      var playable = myTurn && c.playable &&
        (!st.mustPlayDrawn || st.mustPlayDrawn === c.id);
      var el = unoCard(c, { button: true, playable: playable, dim: !playable });
      el.addEventListener('click', function () {
        if (!playable) return toast(myTurn ? 'That card does not match.' : 'Not your turn.');
        if (c.colour === 'wild') pickColour(c.id);
        else act({ type: 'play', card: c.id });
      });
      handWrap.appendChild(el);
    });
    return handWrap;
  }

  function pickColour(cardId) {
    var box = $('colourPicker');
    box.textContent = '';
    var label = document.createElement('div');
    label.textContent = 'Choose a colour';
    var row = document.createElement('div');
    row.className = 'choices';
    ['red', 'yellow', 'green', 'blue'].forEach(function (col) {
      var b = document.createElement('button');
      b.className = 'colour-swatch c-' + col;
      b.textContent = col;
      b.addEventListener('click', function () {
        act({ type: 'play', card: cardId, colour: col });
        box.classList.add('hidden');
      });
      row.appendChild(b);
    });
    box.appendChild(label);
    box.appendChild(row);
    box.classList.remove('hidden');
  }

  // ---------------------------------------------------------------- LUDO
  function renderLudo() {
    var stage = $('stage');
    stage.textContent = '';
    var st = view.state;

    var board = document.createElement('div');
    board.className = 'ludo-board';

    // the 52-cell ring, laid out as a square track
    for (var i = 0; i < st.ring; i++) {
      var cell = document.createElement('div');
      cell.className = 'ludo-cell' + (st.safeCells.indexOf(i) >= 0 ? ' safe' : '');
      cell.style.gridArea = ringPosition(i);
      cell.dataset.cell = i;

      st.players.forEach(function (p) {
        p.cells.forEach(function (c, tokenIndex) {
          if (c === i) {
            var tok = document.createElement('span');
            tok.className = 'ludo-token';
            tok.style.background = p.colour;
            tok.title = p.name + ' token ' + (tokenIndex + 1);
            cell.appendChild(tok);
          }
        });
      });
      // each player's own entry square is marked in their colour
      st.players.forEach(function (p) {
        if (p.start === i) { cell.classList.add('is-start'); cell.style.setProperty('--pc', p.colour); }
      });
      board.appendChild(cell);
    }
    board.appendChild(ludoYards(st));
    stage.appendChild(board);

    stage.appendChild(ludoPanels(st));
  }

  /* The middle of the board: one yard per player, in the corner nearest
     their entry square. A yard shows where all four of that player's tokens
     are that the ring cannot — waiting in the yard, on the home column, or
     home — so the whole position is readable from the board alone. */
  var YARD_CORNER = ['tl', 'tr', 'br', 'bl'];

  function ludoYards(st) {
    var wrap = document.createElement('div');
    wrap.className = 'ludo-yards';
    st.players.forEach(function (p) {
      var yard = document.createElement('div');
      yard.className = 'ludo-yard y-' + YARD_CORNER[Math.round(p.start / 13) % 4] + (st.turn === p.seat ? ' is-turn' : '');
      yard.style.setProperty('--pc', p.colour);

      var name = document.createElement('div');
      name.className = 'ly-name';
      name.textContent = p.name;
      yard.appendChild(name);

      var slots = document.createElement('div');
      slots.className = 'ly-slots';
      p.tokens.forEach(function (progress, index) {
        var slot = document.createElement('span');
        slot.className = 'ly-slot';
        var where = progress === -1 ? 'in the yard'
          : progress === st.homeAt ? 'home'
          : progress > 50 ? 'on the home column, step ' + (progress - 50)
          : 'on the track';
        slot.title = 'Token ' + (index + 1) + ': ' + where;
        if (progress === -1) slot.classList.add('in-yard');
        else if (progress === st.homeAt) { slot.classList.add('is-home'); slot.textContent = '✓'; }
        else if (progress > 50) { slot.classList.add('on-column'); slot.textContent = progress - 50; }
        else slot.classList.add('is-out');
        slots.appendChild(slot);
      });
      yard.appendChild(slots);
      wrap.appendChild(yard);
    });
    var home = document.createElement('div');
    home.className = 'ludo-home';
    home.title = 'Home';
    wrap.appendChild(home);
    return wrap;
  }

  /** Each player's four tokens as buttons — this is how a move is chosen,
   *  in both the flat and the 3D view. */
  function ludoPanels(st) {
    var panels = document.createElement('div');
    panels.className = 'ludo-panels';
    st.players.forEach(function (p) {
      var panel = document.createElement('div');
      panel.className = 'ludo-panel' + (st.turn === p.seat ? ' is-turn' : '');
      panel.style.borderColor = p.colour;

      var title = document.createElement('div');
      title.className = 'lp-title';
      title.textContent = p.name + ' (' + p.colourName + ')';
      panel.appendChild(title);

      var row = document.createElement('div');
      row.className = 'lp-tokens';
      p.tokens.forEach(function (progress, index) {
        var t = document.createElement('button');
        t.className = 'lp-token';
        t.style.background = p.colour;
        t.textContent = progress === -1 ? 'yard'
          : progress === st.homeAt ? 'home'
          : progress > 50 ? 'col ' + (progress - 50)
          : String(progress);

        var move = (p.seat === mySeat) && (st.moves || []).find(function (m) { return m.index === index; });
        if (move) {
          t.classList.add('movable');
          t.addEventListener('click', function () { act({ type: 'move', token: index }); });
        } else {
          t.disabled = true;
        }
        row.appendChild(t);
      });
      panel.appendChild(row);
      panels.appendChild(panel);
    });

    if (st.awaitingMove && st.turn === mySeat) {
      var hint = document.createElement('p');
      hint.className = 'waiting-note';
      hint.textContent = 'You rolled ' + st.dice + ' — pick a highlighted token.';
      panels.appendChild(hint);
    }
    return panels;
  }

  /* Lay the 52 ring cells around the edge of a 14x14 grid. */
  function ringPosition(i) {
    var side = Math.floor(i / 13), step = i % 13;
    if (side === 0) return '1 / ' + (step + 1) + ' / 2 / ' + (step + 2);
    if (side === 1) return (step + 1) + ' / 14 / ' + (step + 2) + ' / 15';
    if (side === 2) return '14 / ' + (13 - step + 1) + ' / 15 / ' + (13 - step + 2);
    return (13 - step + 1) + ' / 1 / ' + (13 - step + 2) + ' / 2';
  }

  // ------------------------------------------------------ SNAKES & LADDERS
  function renderSnakes() {
    var stage = $('stage');
    stage.textContent = '';
    var st = view.state;

    var board = document.createElement('div');
    board.className = 'snakes-board';

    // rows run 100..91, then 81..90 boustrophedon, like a real board
    for (var row = 9; row >= 0; row--) {
      var cells = [];
      for (var col = 0; col < 10; col++) cells.push(row * 10 + col + 1);
      if (row % 2 === 1) cells.reverse();
      cells.forEach(function (n) {
        var cell = document.createElement('div');
        cell.className = 'snake-cell';
        if (st.ladders[n]) cell.classList.add('ladder-foot');
        if (st.snakes[n]) cell.classList.add('snake-head');

        var num = document.createElement('span');
        num.className = 'sc-num';
        num.textContent = n;
        cell.appendChild(num);

        if (st.ladders[n]) cell.title = 'Ladder: climb to ' + st.ladders[n];
        if (st.snakes[n]) cell.title = 'Snake: slide down to ' + st.snakes[n];
        if (n === 100) cell.classList.add('is-finish');

        st.players.forEach(function (p) {
          if (p.square === n) {
            var tok = document.createElement('span');
            tok.className = 'snake-token';
            tok.style.background = p.colour;
            tok.title = p.name;
            cell.appendChild(tok);
          }
        });
        board.appendChild(cell);
      });
    }
    board.appendChild(snakesArt(st));
    stage.appendChild(board);

    var start = document.createElement('div');
    start.className = 'snakes-start';
    var waiting = st.players.filter(function (p) { return p.square === 0; });
    start.textContent = waiting.length
      ? 'Not yet started: ' + waiting.map(function (p) { return p.name; }).join(', ')
      : 'Everyone is on the board.';
    stage.appendChild(start);
  }

  /* The snakes and the ladders themselves, drawn over the grid from one
     square's centre to the other's. The board is 10 units square, one unit
     per cell, so a square's centre falls out of its number directly. */
  var SNAKE_SKINS = ['#2f9e44', '#d6336c', '#7048e8', '#e8590c', '#0c8599', '#c2255c'];

  function snakeXY(n) {
    var row = Math.floor((n - 1) / 10), col = (n - 1) % 10;
    if (row % 2 === 1) col = 9 - col;
    return { x: col + 0.5, y: 9 - row + 0.5 };
  }

  function f2(v) { return Math.round(v * 100) / 100; }

  function snakesArt(st) {
    var out = '';

    Object.keys(st.ladders).forEach(function (from) {
      var a = snakeXY(+from), b = snakeXY(+st.ladders[from]);
      var dx = b.x - a.x, dy = b.y - a.y, len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / len * 0.17, ny = dx / len * 0.17;       // half the ladder's width
      var rails = 'M' + f2(a.x + nx) + ' ' + f2(a.y + ny) + 'L' + f2(b.x + nx) + ' ' + f2(b.y + ny) +
                  'M' + f2(a.x - nx) + ' ' + f2(a.y - ny) + 'L' + f2(b.x - nx) + ' ' + f2(b.y - ny);
      var rungs = '', count = Math.max(2, Math.round(len / 0.42));
      for (var i = 1; i < count; i++) {
        var t = i / count, x = a.x + dx * t, y = a.y + dy * t;
        rungs += 'M' + f2(x + nx) + ' ' + f2(y + ny) + 'L' + f2(x - nx) + ' ' + f2(y - ny);
      }
      out += '<path class="sl-ladder-edge" d="' + rails + rungs + '"/>' +
             '<path class="sl-ladder" d="' + rails + rungs + '"/>';
    });

    Object.keys(st.snakes).forEach(function (from, index) {
      var head = snakeXY(+from), tail = snakeXY(+st.snakes[from]);
      var dx = tail.x - head.x, dy = tail.y - head.y, len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / len, ny = dx / len, bend = Math.min(1.1, len * 0.28);
      // an S: the two control points sit on opposite sides of the straight line
      var d = 'M' + f2(head.x) + ' ' + f2(head.y) +
        'C' + f2(head.x + dx * 0.3 + nx * bend) + ' ' + f2(head.y + dy * 0.3 + ny * bend) + ' ' +
              f2(head.x + dx * 0.7 - nx * bend) + ' ' + f2(head.y + dy * 0.7 - ny * bend) + ' ' +
              f2(tail.x) + ' ' + f2(tail.y);
      var skin = SNAKE_SKINS[index % SNAKE_SKINS.length];
      out += '<path class="sl-snake-edge" d="' + d + '"/>' +
             '<path class="sl-snake" stroke="' + skin + '" d="' + d + '"/>' +
             '<path class="sl-snake-belly" d="' + d + '"/>' +
             '<circle class="sl-head" fill="' + skin + '" cx="' + f2(head.x) + '" cy="' + f2(head.y) + '" r=".3"/>' +
             '<circle class="sl-eye" cx="' + f2(head.x - 0.11) + '" cy="' + f2(head.y - 0.08) + '" r=".07"/>' +
             '<circle class="sl-eye" cx="' + f2(head.x + 0.11) + '" cy="' + f2(head.y - 0.08) + '" r=".07"/>';
    });

    var wrap = document.createElement('div');
    wrap.className = 'snakes-art';
    // numbers computed above only; no player-supplied text reaches this markup
    wrap.innerHTML = '<svg viewBox="0 0 10 10" aria-hidden="true">' + out + '</svg>';
    return wrap;
  }

  // ---------------------------------------------------------------- misc
  function renderLog() {
    var box = $('eventLog');
    box.textContent = '';
    var lines = (view.state && view.state.log) || [];
    if (!lines.length) {
      var p = document.createElement('p');
      p.className = 'empty';
      p.textContent = 'Nothing yet.';
      box.appendChild(p);
      return;
    }
    lines.forEach(function (line) {
      var row = document.createElement('div');
      row.className = 'event-row';
      row.textContent = line;
      box.appendChild(row);
    });
    box.scrollTop = box.scrollHeight;
  }

  function renderChat() {
    var log = $('chatLog');
    log.textContent = '';
    view.chat.forEach(function (m) { appendChat(m, true); });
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
      who.className = 'who spec';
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

  // ------------------------------------------------------------- MONOPOLY
  /* The board is an 11x11 grid with the 40 spaces around its edge, which is
     how a real board is laid out: GO bottom-right, then anticlockwise. */
  function monoCoords(i) {
    if (i === 0) return { r: 11, c: 11 };
    if (i < 10) return { r: 11, c: 11 - i };
    if (i === 10) return { r: 11, c: 1 };
    if (i < 20) return { r: 11 - (i - 10), c: 1 };
    if (i === 20) return { r: 1, c: 1 };
    if (i < 30) return { r: 1, c: 1 + (i - 20) };
    if (i === 30) return { r: 1, c: 11 };
    return { r: 1 + (i - 30), c: 11 };
  }

  var MONO_CORNER = { go: 'Go', jail: 'Jail', parking: 'Free parking', gotojail: 'Go to jail' };

  function monoSpace(sp, st) {
    var cell = document.createElement('div');
    cell.className = 'mono-space t-' + sp.type + (sp.group ? ' g-' + sp.group : '');
    var pos = monoCoords(sp.i);
    cell.style.gridRow = pos.r;
    cell.style.gridColumn = pos.c;

    if (sp.group) {
      var bar = document.createElement('div');
      bar.className = 'mono-bar';
      cell.appendChild(bar);
    }

    var name = document.createElement('div');
    name.className = 'mono-name';
    name.textContent = MONO_CORNER[sp.type] || sp.name;
    cell.appendChild(name);

    if (sp.price) {
      var price = document.createElement('div');
      price.className = 'mono-price';
      price.textContent = sp.mortgaged ? 'Mortgaged' : '$' + sp.price;
      cell.appendChild(price);
    }

    if (sp.owner !== null && sp.owner !== undefined) {
      var own = st.players[sp.owner];
      cell.classList.add('is-owned');
      var flag = document.createElement('div');
      flag.className = 'mono-owner';
      flag.style.background = own ? own.colour : '#888';
      flag.title = (own ? own.name : 'someone') + ' owns this';
      cell.appendChild(flag);
    }

    if (sp.houses > 0) {
      var built = document.createElement('div');
      built.className = 'mono-built';
      for (var h = 0; h < (sp.houses === 5 ? 1 : sp.houses); h++) {
        var house = document.createElement('i');
        house.className = sp.houses === 5 ? 'mono-hotel' : 'mono-house';
        built.appendChild(house);
      }
      built.title = sp.houses === 5 ? 'Hotel' : sp.houses + ' house(s)';
      cell.appendChild(built);
    }

    var tokens = document.createElement('div');
    tokens.className = 'mono-tokens';
    st.players.forEach(function (p) {
      if (p.pos !== sp.i || p.bankrupt) return;
      var t = document.createElement('span');
      t.className = 'mono-token' + (p.seat === st.turn ? ' is-turn' : '');
      t.style.background = p.colour;
      t.title = p.name;
      tokens.appendChild(t);
    });
    cell.appendChild(tokens);
    return cell;
  }

  function renderMonopoly() {
    var stage = $('stage');
    stage.textContent = '';
    var st = view.state;

    var wrap = document.createElement('div');
    wrap.className = 'mono-wrap';

    var board = document.createElement('div');
    board.className = 'mono-board';
    st.spaces.forEach(function (sp) { board.appendChild(monoSpace(sp, st)); });

    // the middle of the board carries the dice, the last card and the log
    var centre = document.createElement('div');
    centre.className = 'mono-centre';
    centre.style.gridRow = '2 / 11';
    centre.style.gridColumn = '2 / 11';

    var title = document.createElement('div');
    title.className = 'mono-centre-title';
    title.textContent = 'Monopoly';
    centre.appendChild(title);

    var roundLine = document.createElement('div');
    roundLine.className = 'mono-round';
    roundLine.textContent = 'Round ' + st.round + ' of ' + st.maxRounds;
    centre.appendChild(roundLine);

    if (st.dice) {
      var dice = document.createElement('div');
      dice.className = 'mono-dice';
      st.dice.forEach(function (d) { dice.appendChild(dieEl(d)); });
      centre.appendChild(dice);
    }

    if (st.lastCard) {
      var card = document.createElement('div');
      card.className = 'mono-card ' + st.lastCard.deck;
      var ch = document.createElement('strong');
      ch.textContent = st.lastCard.deck === 'chance' ? 'Chance' : 'Community Chest';
      card.appendChild(ch);
      var cb = document.createElement('span');
      cb.textContent = st.lastCard.text;
      card.appendChild(cb);
      centre.appendChild(card);
    }

    var bank = document.createElement('div');
    bank.className = 'mono-bank';
    bank.textContent = 'Bank: ' + st.bank.houses + ' houses, ' + st.bank.hotels + ' hotels';
    centre.appendChild(bank);

    board.appendChild(centre);
    wrap.appendChild(board);
    wrap.appendChild(monopolyPanel(st));
    stage.appendChild(wrap);
  }

  /* Money, who owns what, and the buttons for building on your own streets. */
  function monopolyPanel(st) {
    var panel = document.createElement('div');
    panel.className = 'mono-panel';

    st.players.forEach(function (p) {
      var row = document.createElement('div');
      row.className = 'mono-player' + (p.seat === st.turn ? ' is-turn' : '') +
        (p.bankrupt ? ' is-out' : '');

      var dot = document.createElement('span');
      dot.className = 'mono-dot';
      dot.style.background = p.colour;
      row.appendChild(dot);

      var nm = document.createElement('span');
      nm.className = 'mono-pname';
      nm.textContent = p.name + (p.seat === mySeat ? ' (you)' : '');
      row.appendChild(nm);

      var cash = document.createElement('span');
      cash.className = 'mono-cash';
      cash.textContent = p.bankrupt ? 'bankrupt' : '$' + p.cash;
      row.appendChild(cash);

      var note = document.createElement('span');
      note.className = 'mono-note';
      note.textContent = (p.jail ? 'in jail ' : '') +
        (p.getOut ? '×' + p.getOut + ' card ' : '') +
        (p.bankrupt ? '' : 'worth $' + p.worth);
      row.appendChild(note);

      panel.appendChild(row);
    });

    if (mySeat === null) return panel;
    var mine = st.spaces.filter(function (sp) { return sp.owner === mySeat; });
    if (!mine.length) {
      var none = document.createElement('p');
      none.className = 'empty';
      none.textContent = 'You do not own anything yet.';
      panel.appendChild(none);
      return panel;
    }

    var head = document.createElement('div');
    head.className = 'mono-panel-head';
    head.textContent = 'Your property';
    panel.appendChild(head);

    mine.forEach(function (sp) {
      var row = document.createElement('div');
      row.className = 'mono-holding' + (sp.mortgaged ? ' is-mortgaged' : '');

      if (sp.group) {
        var swatch = document.createElement('span');
        swatch.className = 'mono-swatch g-' + sp.group;
        row.appendChild(swatch);
      }

      var nm = document.createElement('span');
      nm.className = 'mono-hname';
      nm.textContent = sp.name + (sp.houses === 5 ? ' (hotel)' : sp.houses ? ' (' + sp.houses + ')' : '');
      row.appendChild(nm);

      if (sp.type === 'street' && !sp.mortgaged) {
        // only offer Build when the rules would actually allow it, rather than
        // letting the click bounce off the engine
        var group = st.spaces.filter(function (g) { return g.group === sp.group; });
        var whole = group.every(function (g) { return g.owner === mySeat; });
        var anyMortgaged = group.some(function (g) { return g.mortgaged; });
        var lowest = Math.min.apply(null, group.map(function (g) { return g.houses; }));
        var canBuild = whole && !anyMortgaged && sp.houses < 5 && sp.houses <= lowest;
        var buildBtn = monoBtn('Build', 'build', sp.i, !canBuild);
        if (!whole) buildBtn.title = 'You need the whole colour group first';
        else if (sp.houses >= 5) buildBtn.title = 'Already a hotel';
        else if (!canBuild) buildBtn.title = 'Build evenly across the group';
        row.appendChild(buildBtn);

        if (sp.houses > 0) {
          var highest = Math.max.apply(null, group.map(function (g) { return g.houses; }));
          row.appendChild(monoBtn('Sell', 'sell', sp.i, sp.houses < highest));
        }
      }
      row.appendChild(sp.mortgaged
        ? monoBtn('Lift', 'unmortgage', sp.i)
        : monoBtn('Mortgage', 'mortgage', sp.i, sp.houses > 0));

      panel.appendChild(row);
    });
    return panel;
  }

  function monoBtn(label, type, space, disabled) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-small';
    b.textContent = label;
    b.disabled = !!disabled;
    b.addEventListener('click', function () { act({ type: type, space: space }); });
    return b;
  }

  /* The buttons change with what the board is waiting for, so there is only
     ever one obvious thing to press. */
  function monopolyControls(box, myTurn) {
    var st = view.state;
    var me = st.players[mySeat];
    var pending = st.pending;

    function add(label, action, primary, disabled) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn' + (primary ? ' btn-primary' : '');
      b.textContent = label;
      b.disabled = !myTurn || !!disabled;
      b.addEventListener('click', function () { act(action); });
      box.appendChild(b);
      return b;
    }

    if (pending && pending.type === 'debt') {
      var owe = document.createElement('span');
      owe.className = 'result-line';
      owe.textContent = 'You owe $' + pending.amount + ' — sell or mortgage to raise it.';
      box.appendChild(owe);
      add('Pay $' + pending.amount, { type: 'settle' }, true, me && me.cash < pending.amount);
      add('Declare bankruptcy', { type: 'bankrupt' });
      return;
    }

    if (pending && pending.type === 'buy') {
      var sp = st.spaces[pending.space];
      var offer = document.createElement('span');
      offer.className = 'result-line';
      offer.textContent = sp.name + ' — $' + sp.price;
      box.appendChild(offer);
      add('Buy for $' + sp.price, { type: 'buy' }, true, me && me.cash < sp.price);
      add('Pass', { type: 'decline' });
      return;
    }

    if (me && me.jail) {
      add('Pay $50 fine', { type: 'jailPay' }, true, me.cash < 50);
      if (me.getOut > 0) add('Use card', { type: 'jailCard' });
      add('Roll for doubles', { type: 'jailRoll' });
      return;
    }

    if (!st.rolled) add('Roll the dice', { type: 'roll' }, true);
    else add('End turn', { type: 'endTurn' }, true);

    if (st.dice) {
      var d = document.createElement('span');
      d.className = 'mono-rolled';
      d.textContent = st.dice[0] + ' + ' + st.dice[1] + ' = ' + (st.dice[0] + st.dice[1]);
      box.appendChild(d);
    }
  }
})();
