/* Table client for UNO, Ludo and Snakes & Ladders.
   One page, three renderers — the server tells us which game we are in. */
(function () {
  'use strict';
  // Elements can live in the Picture-in-Picture document, so resolve across both.
  var $ = function (id) {
    return window.PiP ? PiP.byId(id) : document.getElementById(id);
  };

  var socket = io();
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
  socket.on('table:state', function (v) { view = v; mySeat = v.yourSeat; render(); });
  socket.on('table:chat', function (m) { view && view.chat.push(m); appendChat(m); });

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

  // ---------------------------------------------------------- sound cues
  // Driven by diffing the incoming state against the last one rendered.
  var prev = { dice: null, topId: null, hand: 0, turn: null, phase: null, lastLog: '' };

  function playSounds() {
    var st = view.state;

    if (view.phase === 'over' && prev.phase && prev.phase !== 'over') {
      var winner = view.result && view.result.standings && view.result.standings[0];
      var iWon = winner && mySeat !== null && winner.seat === mySeat;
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
      if (st.dice != null && st.dice !== prev.dice) Sfx.play('dice');
      prev.dice = st.dice;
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
      return;
    }

    if (view.game === 'uno') renderUno();
    else if (view.game === 'ludo') renderLudo();
    else renderSnakes();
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
      again.textContent = winner ? winner.name + ' wins!' : 'Game over.';
      box.appendChild(again);
      return;
    }

    var myTurn = view.state && view.state.turn === mySeat;

    if (view.game === 'uno') {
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

      if (view.state.dice) {
        var die = document.createElement('span');
        die.className = 'die';
        die.textContent = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][view.state.dice];
        die.title = 'Rolled ' + view.state.dice;
        box.appendChild(die);
      }
    }

    var turnName = view.state.turn >= 0 && view.seats[view.state.turn]
      ? view.seats[view.state.turn].name : '';
    $('turnBanner').textContent = view.state.turn === mySeat
      ? 'Your turn.'
      : (turnName ? 'Waiting for ' + turnName + '…' : '');
  }

  // ----------------------------------------------------------------- UNO
  var UNO_GLYPH = { skip: '⊘', reverse: '⇄', draw2: '+2', wild: '★', wild4: '+4' };

  function unoCard(c, opts) {
    var el = document.createElement(opts && opts.button ? 'button' : 'div');
    el.className = 'uno-card c-' + c.colour + (opts && opts.playable ? ' playable' : '') +
      (opts && opts.dim ? ' dim' : '');
    var v = document.createElement('span');
    v.className = 'uc-value';
    v.textContent = UNO_GLYPH[c.value] || c.value;
    el.appendChild(v);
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
    var topLabel = document.createElement('div');
    topLabel.className = 'uno-label';
    topLabel.textContent = 'Top card';
    pile.appendChild(topLabel);
    pile.appendChild(unoCard(st.top));

    var colour = document.createElement('div');
    colour.className = 'uno-colour c-' + st.colour;
    colour.textContent = 'Colour: ' + st.colour;
    pile.appendChild(colour);

    var deck = document.createElement('div');
    deck.className = 'uno-label';
    deck.textContent = st.deckCount + ' cards in the pile · ' +
      (st.direction === 1 ? 'clockwise ↻' : 'anticlockwise ↺');
    pile.appendChild(deck);

    table.appendChild(pile);
    stage.appendChild(table);

    if (mySeat === null) {
      var note = document.createElement('p');
      note.className = 'waiting-note';
      note.textContent = 'You are watching — hands are hidden from spectators.';
      stage.appendChild(note);
      return;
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
    stage.appendChild(handWrap);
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
      board.appendChild(cell);
    }
    stage.appendChild(board);

    // yards, home columns and the move buttons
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
    stage.appendChild(panels);

    if (st.awaitingMove && st.turn === mySeat) {
      var hint = document.createElement('p');
      hint.className = 'waiting-note';
      hint.textContent = 'You rolled ' + st.dice + ' — pick a highlighted token.';
      stage.appendChild(hint);
    }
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

        if (st.ladders[n]) {
          var l = document.createElement('span');
          l.className = 'sc-hint';
          l.textContent = '▲' + st.ladders[n];
          cell.appendChild(l);
        }
        if (st.snakes[n]) {
          var s = document.createElement('span');
          s.className = 'sc-hint';
          s.textContent = '▼' + st.snakes[n];
          cell.appendChild(s);
        }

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
    stage.appendChild(board);

    var start = document.createElement('div');
    start.className = 'snakes-start';
    var waiting = st.players.filter(function (p) { return p.square === 0; });
    start.textContent = waiting.length
      ? 'Not yet started: ' + waiting.map(function (p) { return p.name; }).join(', ')
      : 'Everyone is on the board.';
    stage.appendChild(start);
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
})();
