/* Screens for the second set of tabletop games: crazy eights, spades,
   texas hold'em, gomoku, backgammon, liar's dice and farkle.

   Same kit and the same habits as arcade-board.js: built once, then updated
   in place; playing surfaces keep their own colours in every theme. The card
   faces and dice come from arcade-board.js through the kit. */
(function () {
  'use strict';
  var K = window.Arcade.kit;
  var el = K.el, on = K.on, text = K.text, show = K.show, canvas = K.canvas,
    pointIn = K.pointIn, roundRect = K.roundRect, INK = K.INK;
  var cardFace = K.cardFace, cardBack = K.cardBack, die = K.die;

  var SUIT_GLYPH = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var SUIT_NAME = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };

  function bar(c, cls) {
    var box = el('div', 'bd-bar' + (cls ? ' ' + cls : ''));
    c.root.appendChild(box);
    return box;
  }
  function button(box, caption, cls, fn) {
    var b = el('button', 'btn ' + (cls || ''), caption);
    b.type = 'button';
    b.addEventListener('click', fn);
    box.appendChild(b);
    return b;
  }
  function head(c) {
    var h = el('div', 'party-head');
    c.left = el('div', 'party-meta');
    c.right = el('div', 'party-meta');
    h.appendChild(c.left); h.appendChild(c.right);
    c.root.appendChild(h);
  }
  var nameOf = function (v, seat) { return (v.seats[seat] || {}).name || ''; };
  var colourOf = function (v, seat) { var p = v.state.players[seat]; return p ? p.colour : '#888'; };
  var turnText = function (v, mine, verb) {
    if (mine === null) return 'You are watching.';
    if (v.state.turn === mine) return verb;
    return v.seats[v.state.turn] ? 'Waiting for ' + nameOf(v, v.state.turn) + '…' : '';
  };
  var isMine = function (c) { return c.ctx.view.phase === 'active' && c.ctx.view.state.turn === c.ctx.mySeat; };
  function stillCard(card) {
    var f = cardFace(card, 'is-still');
    f.disabled = true;
    return f;
  }
  function slot(label, colour, cards) {
    var wrap = el('div', 'pc-slot');
    var who = el('span', 'pc-who', label);
    if (colour) who.style.color = colour;
    wrap.appendChild(who);
    var row = el('div', 'pc-cards');
    cards.forEach(function (n) { row.appendChild(n); });
    wrap.appendChild(row);
    return wrap;
  }
  /** A hand of cards: playable ones clickable, the rest dimmed on your turn. */
  function hand(box, cards, playable, mine, pick, picked) {
    box.textContent = '';
    cards.forEach(function (card) {
      var b = cardFace(card);
      var ok = mine && playable.indexOf(card) >= 0;
      b.disabled = !ok;
      if (mine && !ok) b.classList.add('is-dim');
      if (picked === card) b.classList.add('is-picked');
      b.addEventListener('click', function () { pick(card); });
      box.appendChild(b);
    });
  }

  // =================================================================
  // Crazy Eights
  // =================================================================
  window.Arcade.add('crazy8', {
    build: function (c) {
      head(c);
      c.table = el('div', 'pc-table');
      c.root.appendChild(c.table);
      c.said = el('p', 'party-answer');
      c.root.appendChild(c.said);
      var box = bar(c);
      c.drawBtn = button(box, 'Draw a card', 'btn-primary', function () { c.ctx.act({ type: 'draw' }); });
      c.passBtn = button(box, 'Pass', '', function () { c.ctx.act({ type: 'pass' }); });
      c.suits = bar(c, 'c8-suits');
      c.suits.appendChild(el('span', 'bd-hint', 'Call a suit:'));
      ['S', 'H', 'D', 'C'].forEach(function (s) {
        var b = button(c.suits, SUIT_GLYPH[s] + ' ' + SUIT_NAME[s], 'c8-suit' + (s === 'H' || s === 'D' ? ' is-red' : ''), function () {
          if (c.eight) c.ctx.act({ type: 'play', card: c.eight, suit: s });
          c.eight = null;
        });
        b.dataset.suit = s;
      });
      c.hand = el('div', 'pc-hand');
      c.root.appendChild(c.hand);
      c.eight = null;
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, mine = isMine(c);
      text(c.left, 'Round ' + st.round + ' — first to ' + st.target);
      text(c.right, st.stock + ' in the stock');
      c.table.textContent = '';
      c.table.appendChild(slot('On the pile', null, [stillCard(st.top)]));
      var call = el('div', 'pc-slot');
      call.appendChild(el('span', 'pc-who', 'Suit to follow'));
      var big = el('span', 'c8-called' + (st.suit === 'H' || st.suit === 'D' ? ' is-red' : ''), SUIT_GLYPH[st.suit]);
      big.title = SUIT_NAME[st.suit];
      call.appendChild(big);
      c.table.appendChild(call);
      var lr = st.lastRound;
      text(c.said, lr ? 'Round ' + lr.round + ' went to ' + nameOf(v, lr.winner) + ' (+' + lr.gained + ').' : '');
      c.drawBtn.disabled = !st.canDraw;
      c.passBtn.disabled = !st.canPass;
      show(c.drawBtn, mine); show(c.passBtn, mine);
      if (!mine || (st.yourCards || []).indexOf(c.eight) < 0) c.eight = null;
      show(c.suits, !!c.eight);
      hand(c.hand, st.yourCards || [], st.canPlay || [], mine, function (card) {
        if (card[0] === '8') { c.eight = c.eight === card ? null : card; window.Arcade.render(c.ctx); return; }
        c.eight = null;
        c.ctx.act({ type: 'play', card: card });
      }, c.eight);
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Game over.';
      return turnText(v, mine, st.drawn ? 'Play a card if you can, or pass.'
        : 'Your turn — match the ' + SUIT_NAME[st.suit] + ' or the rank, or play an eight.');
    },
    note: function (p) { return p.cards + ' card' + (p.cards === 1 ? '' : 's') + ' · ' + p.score + ' pts'; }
  });

  // =================================================================
  // Spades
  // =================================================================
  window.Arcade.add('spades', {
    build: function (c) {
      head(c);
      c.teams = el('div', 'sp-teams');
      c.root.appendChild(c.teams);
      c.table = el('div', 'pc-table');
      c.root.appendChild(c.table);
      c.said = el('p', 'party-answer');
      c.root.appendChild(c.said);
      c.bids = el('div', 'sp-bids');
      for (var n = 0; n <= 13; n++) {
        (function (n) {
          var b = el('button', 'sp-bid', n === 0 ? 'Nil' : String(n));
          b.type = 'button';
          b.addEventListener('click', function () { c.ctx.act({ type: 'bid', n: n }); });
          c.bids.appendChild(b);
        })(n);
      }
      c.root.appendChild(c.bids);
      c.hand = el('div', 'pc-hand');
      c.root.appendChild(c.hand);
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, mine = isMine(c);
      text(c.left, 'Hand ' + st.hand + ' — first pair to ' + st.target);
      text(c.right, st.phase === 'bid' ? 'Bidding' : (st.broken ? 'Spades are broken' : 'Spades not yet broken'));
      c.teams.textContent = '';
      [0, 1].forEach(function (t) {
        var row = el('div', 'sp-team' + (c.ctx.mySeat !== null && c.ctx.mySeat % 2 === t ? ' is-mine' : ''));
        var who = el('span', 'sp-names', nameOf(v, t) + ' & ' + nameOf(v, t + 2));
        row.appendChild(who);
        var bid = [t, t + 2].map(function (s) { return st.bids[s]; });
        var info = st.phase === 'bid' && bid.some(function (b) { return b === null; })
          ? 'bids: ' + bid.map(function (b) { return b === null ? '…' : b === 0 ? 'nil' : b; }).join(' + ')
          : 'bid ' + bid.map(function (b) { return b === 0 ? 'nil' : b; }).join(' + ') + ' · took ' + (st.won[t] + st.won[t + 2]);
        row.appendChild(el('span', 'sp-info', info));
        row.appendChild(el('strong', 'sp-score', st.teams[t].points + ' pts · ' + st.teams[t].bags + ' bags'));
        c.teams.appendChild(row);
      });

      var shown = st.trick.length ? st.trick : (st.lastTrick ? st.lastTrick.cards : []);
      c.table.textContent = '';
      shown.forEach(function (play) {
        c.table.appendChild(slot(nameOf(v, play.seat), colourOf(v, play.seat), [stillCard(play.card)]));
      });
      var lh = st.lastHand;
      text(c.said, !st.trick.length && st.lastTrick && st.phase === 'play'
        ? nameOf(v, st.lastTrick.winner) + ' took that trick'
        : (st.phase === 'bid' && lh ? 'Last hand: ' + lh.result.map(function (r) {
          return nameOf(v, r.team) + ' & ' + nameOf(v, r.team + 2) + ' ' + (r.points >= 0 ? '+' : '') + r.points;
        }).join(', ') : ''));
      show(c.bids, mine && st.phase === 'bid');
      hand(c.hand, st.yourCards || [], st.canPlay || [], mine && st.phase === 'play', function (card) {
        c.ctx.act({ type: 'play', card: card });
      });
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Game over.';
      if (st.phase === 'bid') return turnText(v, mine, 'Your bid — how many tricks will you take? Nil is none at all.');
      return turnText(v, mine, st.trick.length ? 'Your turn — follow suit if you can.' : 'Your lead.');
    },
    note: function (p) {
      return p.bid === null || p.bid === undefined ? 'bidding…' : 'bid ' + (p.bid === 0 ? 'nil' : p.bid) + ' · took ' + p.won;
    }
  });

  // =================================================================
  // Texas Hold'em
  // =================================================================
  window.Arcade.add('holdem', {
    build: function (c) {
      head(c);
      c.board = el('div', 'pc-table he-board');
      c.root.appendChild(c.board);
      c.seats = el('div', 'he-seats');
      c.root.appendChild(c.seats);
      c.mine = el('div', 'he-mine');
      c.root.appendChild(c.mine);
      var box = bar(c, 'he-actions');
      c.foldBtn = button(box, 'Fold', 'btn-danger', function () { c.ctx.act({ type: 'fold' }); });
      c.callBtn = button(box, 'Check', 'btn-primary', function () {
        var y = c.ctx.view.state.you;
        c.ctx.act({ type: y && y.canCheck ? 'check' : 'call' });
      });
      c.raiseBox = el('label', 'he-raise');
      c.slider = el('input');
      c.slider.type = 'range';
      c.amount = el('input', 'he-amount');
      c.amount.type = 'number';
      c.raiseBox.appendChild(c.slider);
      c.raiseBox.appendChild(c.amount);
      box.appendChild(c.raiseBox);
      c.raiseBtn = button(box, 'Raise', '', function () {
        c.ctx.act({ type: 'raise', to: Number(c.amount.value) });
      });
      c.allBtn = button(box, 'All in', '', function () { c.ctx.act({ type: 'allin' }); });
      c.slider.addEventListener('input', function () { c.amount.value = c.slider.value; });
      c.amount.addEventListener('input', function () { c.slider.value = c.amount.value; });
      c.box = box;
      c.last = el('div', 'he-last');
      c.root.appendChild(c.last);
      c.turnKey = null;
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, y = st.you;
      text(c.left, 'Hand ' + st.hand + ' of ' + st.maxHands + ' · blinds ' + st.sb + '/' + st.bb);
      text(c.right, 'Pot ' + st.pot);

      c.board.textContent = '';
      var cards = st.board.map(stillCard);
      while (cards.length < 5) cards.push(el('span', 'pc pc-gap'));
      c.board.appendChild(slot(st.street === 'preflop' ? 'Before the flop' : st.street === 'over' ? 'Board' : 'The ' + st.street, null, cards));

      c.seats.textContent = '';
      st.players.forEach(function (p) {
        var s = el('div', 'he-seat' + (p.seat === st.turn ? ' is-turn' : '') + (p.folded || p.out ? ' is-out' : ''));
        var top = el('div', 'he-name', p.name);
        top.style.color = p.colour;
        if (p.seat === st.dealer) top.appendChild(el('span', 'he-chip he-dealer', 'D'));
        if (p.seat === st.sbSeat) top.appendChild(el('span', 'he-chip', 'SB'));
        if (p.seat === st.bbSeat) top.appendChild(el('span', 'he-chip', 'BB'));
        s.appendChild(top);
        s.appendChild(el('div', 'he-stack', p.out ? 'out' : p.chips + ' chips'));
        s.appendChild(el('div', 'he-bet', p.folded ? 'folded' : p.allin ? 'all in' + (p.bet ? ' · ' + p.bet : '') : p.bet ? 'bet ' + p.bet : ' '));
        c.seats.appendChild(s);
      });

      c.mine.textContent = '';
      if (st.yourCards && st.yourCards.length) {
        c.mine.appendChild(slot('Your cards', null, st.yourCards.map(stillCard)));
      }

      show(c.box, !!y);
      if (y) {
        c.callBtn.textContent = y.canCheck ? 'Check' : 'Call ' + y.toCall;
        show(c.raiseBox, y.canRaise); show(c.raiseBtn, y.canRaise);
        c.raiseBtn.textContent = st.currentBet ? 'Raise to' : 'Bet';
        // reset the amount once per turn, not on every update
        var key = st.hand + ':' + st.street + ':' + st.currentBet;
        if (c.turnKey !== key) {
          c.turnKey = key;
          c.slider.min = c.amount.min = y.minTo;
          c.slider.max = c.amount.max = y.maxTo;
          c.slider.step = c.amount.step = 1;
          c.slider.value = c.amount.value = y.minTo;
        }
      }

      var lh = st.lastHand;
      c.last.textContent = '';
      if (lh) {
        c.last.appendChild(el('h4', null, 'Hand ' + lh.hand));
        var lines = lh.pots.map(function (pot, i) {
          return pot.winners.map(function (s) { return nameOf(v, s); }).join(' & ') +
            (pot.winners.length > 1 ? ' split ' : ' won ') + pot.amount +
            (lh.pots.length > 1 ? (i ? ' (side pot)' : ' (main pot)') : '') + (pot.name ? ' with ' + pot.name.toLowerCase() : '');
        });
        c.last.appendChild(el('p', null, lines.join(' · ')));
        if (lh.shown.length) {
          var row = el('div', 'he-shown');
          lh.shown.forEach(function (sh) {
            row.appendChild(slot(nameOf(v, sh.seat) + ' — ' + sh.name, colourOf(v, sh.seat), sh.cards.map(stillCard)));
          });
          c.last.appendChild(row);
        }
      }
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Game over — the biggest stack wins.';
      if (mine === null) return 'You are watching.';
      if (st.players[mine] && st.players[mine].out) return 'You are out of chips — watching the rest.';
      if (st.turn === mine) return st.you && st.you.toCall ? 'Your turn — ' + st.you.toCall + ' to call.' : 'Your turn — check or bet.';
      return turnText(v, mine, '');
    },
    note: function (p) { return p.out ? 'out' : p.chips + ' chips' + (p.folded ? ' · folded' : ''); }
  });

  // =================================================================
  // Gomoku
  // =================================================================
  window.Arcade.add('gomoku', {
    build: function (c) {
      var n = c.ctx.view.state.n;
      c.cell = 38;
      c.pad = 26;
      c.cv = canvas(c.pad * 2 + (n - 1) * c.cell, c.pad * 2 + (n - 1) * c.cell);
      c.root.appendChild(c.cv.node);
      c.hover = null;
      var at = function (e) {
        var p = pointIn(c.cv, e);
        var x = Math.round((p.x - c.pad) / c.cell), y = Math.round((p.y - c.pad) / c.cell);
        return x >= 0 && y >= 0 && x < n && y < n ? [x, y] : null;
      };
      on(c.cv.node, 'pointermove', function (e) { c.hover = at(e); });
      on(c.cv.node, 'pointerleave', function () { c.hover = null; });
      on(c.cv.node, 'click', function (e) {
        var p = at(e);
        if (p) c.ctx.act({ type: 'place', x: p[0], y: p[1] });
      });
    },
    update: function () {},
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, S = c.cell, P = c.pad, n = st.n;
      g.fillStyle = '#dcb172'; g.fillRect(0, 0, c.cv.w, c.cv.h);
      g.strokeStyle = 'rgba(60,36,12,.75)'; g.lineWidth = 1.2;
      for (var i = 0; i < n; i++) {
        g.beginPath(); g.moveTo(P, P + i * S); g.lineTo(P + (n - 1) * S, P + i * S); g.stroke();
        g.beginPath(); g.moveTo(P + i * S, P); g.lineTo(P + i * S, P + (n - 1) * S); g.stroke();
      }
      g.fillStyle = 'rgba(60,36,12,.85)';
      [[3, 3], [11, 3], [7, 7], [3, 11], [11, 11]].forEach(function (d) {
        g.beginPath(); g.arc(P + d[0] * S, P + d[1] * S, 3.5, 0, 6.2832); g.fill();
      });
      var stone = function (x, y, seat, alpha) {
        var cx = P + x * S, cy = P + y * S;
        g.globalAlpha = alpha || 1;
        var grad = g.createRadialGradient(cx - S * 0.14, cy - S * 0.16, S * 0.05, cx, cy, S * 0.46);
        if (seat === 0) { grad.addColorStop(0, '#5a5e68'); grad.addColorStop(1, '#16181d'); }
        else { grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, '#d9d2c2'); }
        g.beginPath(); g.arc(cx, cy, S * 0.44, 0, 6.2832);
        g.fillStyle = grad; g.fill();
        g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,.45)'; g.stroke();
        g.globalAlpha = 1;
      };
      for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
        var who = st.board[y * n + x];
        if (who !== null) stone(x, y, who);
      }
      if (st.last) {
        g.fillStyle = '#e0453a';
        g.beginPath(); g.arc(P + st.last[0] * S, P + st.last[1] * S, 4, 0, 6.2832); g.fill();
      }
      if (isMine(c) && c.hover && st.board[c.hover[1] * n + c.hover[0]] === null) stone(c.hover[0], c.hover[1], c.ctx.mySeat, 0.45);
      if (st.line) {
        var a = st.line[0], b = st.line[st.line.length - 1];
        g.lineWidth = 6; g.strokeStyle = 'rgba(224,69,58,.85)'; g.lineCap = 'round';
        g.beginPath(); g.moveTo(P + a[0] * S, P + a[1] * S); g.lineTo(P + b[0] * S, P + b[1] * S); g.stroke();
        g.lineCap = 'butt';
      }
    },
    banner: function (v, mine) {
      if (v.state.over) return v.state.line ? 'Five in a row.' : 'The board is full.';
      return turnText(v, mine, 'Your turn — place a ' + (mine === 0 ? 'black' : 'white') + ' stone.');
    },
    note: function (p) { return (p.seat === 0 ? 'black' : 'white') + ' · ' + p.stones + ' stones'; }
  });

  // =================================================================
  // Backgammon
  // =================================================================
  var BG = { W: 820, H: 540, M: 18, OFF: 62, BAR: 46 };
  BG.areaW = BG.W - BG.M * 2 - BG.OFF;
  BG.pw = (BG.areaW - BG.BAR) / 12;

  /** Where index i sits on screen for this viewer: column 0–11 and top or bottom row. */
  function bgSpot(i, flip) {
    var p = flip ? 23 - i : i;
    var bottom = p <= 11;
    var col = bottom ? 11 - p : p - 12;
    var x = BG.M + col * BG.pw + (col >= 6 ? BG.BAR : 0);
    return { x: x, cx: x + BG.pw / 2, bottom: bottom };
  }
  var BAR_X = BG.M + 6 * BG.pw;
  var OFF_X = BG.M + BG.areaW + 8;

  window.Arcade.add('backgammon', {
    build: function (c) {
      c.cv = canvas(BG.W, BG.H);
      c.root.appendChild(c.cv.node);
      c.info = el('p', 'bd-hint');
      c.root.appendChild(c.info);
      var box = bar(c);
      c.rollBtn = button(box, 'Roll the dice', 'btn-primary', function () { c.ctx.act({ type: 'roll' }); });
      c.sel = null;
      on(c.cv.node, 'click', function (e) {
        var st = c.ctx.view.state;
        if (!isMine(c) || st.phase !== 'move') return;
        var hit = c.spotAt(pointIn(c.cv, e));
        if (hit === null) { c.sel = null; return; }
        if (c.sel !== null) {
          var move = st.legal.filter(function (m) { return m.from === c.sel && m.to === hit; })[0];
          if (move) { c.ctx.act({ type: 'move', from: move.from, die: move.die }); c.sel = null; return; }
        }
        c.sel = st.legal.some(function (m) { return m.from === hit; }) ? (c.sel === hit ? null : hit) : null;
      });
      c.spotAt = function (p) {
        var flip = c.ctx.mySeat === 1;
        if (p.x >= OFF_X) return 'off';
        if (p.x >= BAR_X && p.x <= BAR_X + BG.BAR) return -1;
        for (var i = 0; i < 24; i++) {
          var s = bgSpot(i, flip);
          if (p.x >= s.x && p.x < s.x + BG.pw && (s.bottom ? p.y > BG.H / 2 : p.y <= BG.H / 2)) return i;
        }
        return null;
      };
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, mine = isMine(c);
      show(c.rollBtn, mine && st.phase === 'roll');
      if (!mine || st.phase !== 'move') c.sel = null;
      var p = st.players;
      text(c.info, p.map(function (q) {
        return q.name + ': ' + q.pips + ' pips' + (q.off ? ', ' + q.off + ' off' : '');
      }).join(' · ') + (mine && st.phase === 'move' ? ' — click a checker, then where it goes' : ''));
    },
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, W = BG.W, H = BG.H, M = BG.M, pw = BG.pw;
      var flip = c.ctx.mySeat === 1, viewer = flip ? 1 : 0;
      var r = Math.min(pw * 0.46, 21);
      g.fillStyle = '#5a3a22'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#2f6b47'; g.fillRect(M, M, BG.areaW, H - M * 2);
      g.fillStyle = '#4a2f1b'; g.fillRect(BAR_X, M, BG.BAR, H - M * 2);
      g.fillStyle = '#3d2716'; g.fillRect(OFF_X, M, BG.OFF - 14, H - M * 2);

      var dests = {};
      if (c.sel !== null) st.legal.forEach(function (m) { if (m.from === c.sel) dests[m.to] = true; });
      var sources = {};
      if (isMine(c) && st.phase === 'move') st.legal.forEach(function (m) { sources[m.from] = true; });

      var triH = (H - M * 2) * 0.42;
      for (var i = 0; i < 24; i++) {
        var s = bgSpot(i, flip);
        var tipY = s.bottom ? H - M - triH : M + triH, baseY = s.bottom ? H - M : M;
        g.beginPath(); g.moveTo(s.x + 1, baseY); g.lineTo(s.x + pw - 1, baseY); g.lineTo(s.cx, tipY); g.closePath();
        g.fillStyle = i % 2 ? '#c9a46a' : '#8e3b2e'; g.fill();
        if (dests[i]) { g.fillStyle = 'rgba(255,230,90,.55)'; g.fill(); }
      }
      var checker = function (x, y, seat, hl) {
        g.beginPath(); g.arc(x, y, r, 0, 6.2832);
        g.fillStyle = seat === 0 ? '#f4efe2' : '#2b2f3a'; g.fill();
        g.lineWidth = hl ? 3 : 1.5; g.strokeStyle = hl ? '#ffd23a' : INK; g.stroke();
        g.beginPath(); g.arc(x, y, r * 0.6, 0, 6.2832);
        g.lineWidth = 1; g.strokeStyle = seat === 0 ? 'rgba(0,0,0,.18)' : 'rgba(255,255,255,.18)'; g.stroke();
      };
      var stack = function (x, fromBottom, n, seat, hl) {
        var shownN = Math.min(n, 5);
        for (var k = 0; k < shownN; k++) {
          var y = fromBottom ? H - M - r - k * r * 2 : M + r + k * r * 2;
          checker(x, y, seat, hl && k === shownN - 1);
        }
        if (n > 5) {
          var ly = fromBottom ? H - M - r - 4 * r * 2 : M + r + 4 * r * 2;
          g.save(); g.fillStyle = seat === 0 ? INK : '#fff'; g.font = '800 15px system-ui, sans-serif';
          g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), x, ly); g.restore();
        }
      };
      for (var j = 0; j < 24; j++) {
        var n = st.board[j];
        if (!n) continue;
        var sp = bgSpot(j, flip);
        stack(sp.cx, sp.bottom, Math.abs(n), n > 0 ? 0 : 1, sources[j] && (c.sel === null || c.sel === j));
      }
      // the bar: the viewer's own checkers on their half (the bottom)
      [0, 1].forEach(function (seat) {
        var cnt = st.bar[seat];
        if (!cnt) return;
        var own = seat === viewer;
        for (var k = 0; k < Math.min(cnt, 4); k++) {
          var y = own ? H / 2 + r + 8 + k * r * 2 : H / 2 - r - 8 - k * r * 2;
          checker(BAR_X + BG.BAR / 2, y, seat, own && sources[-1] && k === 0);
        }
        if (cnt > 4) {
          g.save(); g.fillStyle = '#ffd23a'; g.font = '800 14px system-ui, sans-serif'; g.textAlign = 'center';
          g.fillText('×' + cnt, BAR_X + BG.BAR / 2, own ? H - M - 6 : M + 16); g.restore();
        }
      });
      // borne off: thin slabs in the tray, the viewer's at the bottom
      [0, 1].forEach(function (seat) {
        var cnt = st.off[seat], own = seat === viewer;
        for (var k = 0; k < cnt; k++) {
          var y = own ? H - M - 8 - k * 10 : M + 2 + k * 10;
          g.fillStyle = seat === 0 ? '#f4efe2' : '#2b2f3a';
          g.fillRect(OFF_X + 4, y, BG.OFF - 22, 7);
          g.strokeStyle = INK; g.lineWidth = 1; g.strokeRect(OFF_X + 4, y, BG.OFF - 22, 7);
        }
      });
      if (dests.off) {
        g.fillStyle = 'rgba(255,230,90,.45)';
        g.fillRect(OFF_X, H / 2, BG.OFF - 14, H / 2 - M);        // the viewer's half of the tray
      }
      // dice in the half that is not the viewer's home
      if (st.rolled && st.rolled.length) {
        var left = st.dice.slice();
        var faces = st.rolled[0] === st.rolled[1] ? [st.rolled[0], st.rolled[0], st.rolled[0], st.rolled[0]] : st.rolled.slice();
        var x0 = M + 3 * pw - faces.length * 26, y0 = H / 2 - 22;
        faces.forEach(function (f, k) {
          var at = left.indexOf(f);
          var used = at < 0 || st.phase !== 'move';
          if (at >= 0) left.splice(at, 1);
          var x = x0 + k * 52;
          g.globalAlpha = used && st.phase === 'move' ? 0.35 : 1;
          g.fillStyle = st.turn === 1 ? '#2b2f3a' : '#f4efe2';
          roundRect(g, x, y0, 44, 44, 8); g.fill();
          g.lineWidth = 2; g.strokeStyle = INK; g.stroke();
          g.fillStyle = st.turn === 1 ? '#f4efe2' : '#2b2f3a';
          var pipsAt = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]],
            4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
            6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[f] || [];
          pipsAt.forEach(function (q) { g.beginPath(); g.arc(x + 22 + q[0] * 11, y0 + 22 + q[1] * 11, 4, 0, 6.2832); g.fill(); });
          g.globalAlpha = 1;
        });
      }
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Game over.';
      if (st.turn !== mine) return turnText(v, mine, '');
      if (st.phase === 'roll') return 'Your turn — roll the dice.';
      if (st.bar[mine]) return 'Bring your checker in from the bar.';
      return 'Move ' + st.dice.join(', ') + ' — click a lit checker, then a lit point.';
    },
    note: function (p) { return (p.seat === 0 ? 'ivory' : 'charcoal') + ' · ' + p.pips + ' pips' + (p.off ? ' · ' + p.off + ' off' : ''); }
  });

  // =================================================================
  // Liar's Dice
  // =================================================================
  function diceRow(values, hl) {
    var row = el('div', 'dr-dice');
    values.forEach(function (d) {
      var b = die(d, hl ? hl(d) : false);
      b.disabled = true;
      row.appendChild(b);
    });
    return row;
  }

  window.Arcade.add('liars', {
    build: function (c) {
      head(c);
      c.cup = el('div', 'ld-cup');
      c.root.appendChild(c.cup);
      c.bidBox = el('div', 'ld-bid');
      var qty = el('div', 'ld-qty');
      c.minus = el('button', 'btn btn-small', '−'); c.minus.type = 'button';
      c.qty = el('span', 'ld-n', '1');
      c.plus = el('button', 'btn btn-small', '+'); c.plus.type = 'button';
      qty.appendChild(c.minus); qty.appendChild(c.qty); qty.appendChild(c.plus);
      c.bidBox.appendChild(qty);
      c.faces = el('div', 'ld-faces');
      c.faceBtns = [2, 3, 4, 5, 6].map(function (f) {
        var b = die(f, false);
        b.addEventListener('click', function () { c.face = f; window.Arcade.render(c.ctx); });
        c.faces.appendChild(b);
        return b;
      });
      c.bidBox.appendChild(c.faces);
      c.root.appendChild(c.bidBox);
      var box = bar(c);
      c.bidBtn = button(box, 'Bid', 'btn-primary', function () { c.ctx.act({ type: 'bid', n: c.n, face: c.face }); });
      c.callBtn = button(box, 'Liar!', 'btn-danger', function () { c.ctx.act({ type: 'call' }); });
      c.minus.addEventListener('click', function () { c.n = Math.max(1, c.n - 1); window.Arcade.render(c.ctx); });
      c.plus.addEventListener('click', function () { c.n = Math.min(c.ctx.view.state.total, c.n + 1); window.Arcade.render(c.ctx); });
      c.reveal = el('div', 'ld-reveal');
      c.root.appendChild(c.reveal);
      c.n = 1; c.face = 2; c.bidKey = null;
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, mine = isMine(c);
      text(c.left, 'Round ' + st.round + ' · ' + st.total + ' dice on the table');
      text(c.right, st.bid ? nameOf(v, st.bid.seat) + ' bid ' + st.bid.n + ' × ' + st.bid.face : 'No bid yet');
      c.cup.textContent = '';
      if (st.yourDice.length) {
        c.cup.appendChild(el('span', 'pc-who', 'Under your cup (ones are wild)'));
        c.cup.appendChild(diceRow(st.yourDice, function (d) { return d === 1; }));
      }
      // start the stepper at the smallest bid that beats the last one
      var key = st.round + ':' + (st.bid ? st.bid.n + 'x' + st.bid.face : '-');
      if (c.bidKey !== key) {
        c.bidKey = key;
        if (!st.bid) { c.n = 1; c.face = 2; } else if (st.bid.face < 6) { c.n = st.bid.n; c.face = st.bid.face + 1; } else { c.n = st.bid.n + 1; c.face = 2; }
      }
      text(c.qty, String(c.n));
      c.faceBtns.forEach(function (b, i) { b.classList.toggle('is-held', c.face === i + 2); b.disabled = !mine; });
      var beats = !st.bid || c.n > st.bid.n || (c.n === st.bid.n && c.face > st.bid.face);
      show(c.bidBox, mine); show(c.bidBtn, mine); show(c.callBtn, mine && !!st.bid);
      c.bidBtn.disabled = !beats || c.n > st.total;
      c.bidBtn.textContent = 'Bid ' + c.n + ' × ' + c.face;

      c.reveal.textContent = '';
      var rv = st.reveal;
      if (rv) {
        c.reveal.appendChild(el('h4', null, 'Round ' + rv.round + ': ' + nameOf(v, rv.caller) + ' called ' +
          nameOf(v, rv.bid.seat) + '’s ' + rv.bid.n + ' × ' + rv.bid.face));
        c.reveal.appendChild(el('p', 'party-answer', 'There ' + (rv.found === 1 ? 'was ' : 'were ') + rv.found + ' — ' +
          (rv.stands ? 'the bid stood' : 'a lie') + '. ' + nameOf(v, rv.loser) + ' lost a die.'));
        rv.cups.forEach(function (cup, s) {
          if (!cup.length) return;
          var row = el('div', 'ld-row');
          var who = el('span', 'ld-who', nameOf(v, s));
          who.style.color = colourOf(v, s);
          row.appendChild(who);
          row.appendChild(diceRow(cup, function (d) { return d === rv.bid.face || d === 1; }));
          c.reveal.appendChild(row);
        });
      }
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Game over.';
      if (mine !== null && st.players[mine] && st.players[mine].out) return 'You are out of dice — watching the rest.';
      return turnText(v, mine, st.bid ? 'Your turn — raise the bid, or call it a lie.' : 'Your turn — open the bidding.');
    },
    note: function (p) { return p.out ? 'out' : p.count + ' dice'; }
  });

  // =================================================================
  // Farkle
  // =================================================================
  /** The same sums as the server: every kept die must score. */
  function farkleScore(dice) {
    if (!dice.length) return -1;
    var n = [0, 0, 0, 0, 0, 0, 0];
    dice.forEach(function (d) { n[d] += 1; });
    var ones = n.slice(1);
    if (dice.length === 6 && ones.every(function (x) { return x === 1; })) return 1500;
    if (dice.length === 6 && ones.filter(function (x) { return x === 2; }).length === 3) return 1500;
    var pts = 0;
    for (var f = 1; f <= 6; f++) {
      var k = n[f];
      if (k >= 3) pts += (f === 1 ? 1000 : f * 100) * Math.pow(2, k - 3);
      else if (f === 1) pts += k * 100;
      else if (f === 5) pts += k * 50;
      else if (k) return -1;
    }
    return pts;
  }

  window.Arcade.add('farkle', {
    build: function (c) {
      head(c);
      c.dice = el('div', 'dr-dice fk-dice');
      c.root.appendChild(c.dice);
      c.sum = el('p', 'party-answer');
      c.root.appendChild(c.sum);
      var box = bar(c);
      c.rollBtn = button(box, 'Roll', 'btn-primary', function () {
        c.ctx.act({ type: 'roll', keep: c.keep.slice() });
        c.keep = [];
      });
      c.bankBtn = button(box, 'Bank', '', function () {
        c.ctx.act({ type: 'bank', keep: c.keep.slice() });
        c.keep = [];
      });
      c.root.appendChild(el('p', 'bd-hint', '1 = 100 · 5 = 50 · three of a kind = 100 × the face (three 1s: 1000), doubled for each extra · 1–6 straight or three pairs = 1500'));
      c.keep = []; c.rollKey = null;
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, mine = isMine(c);
      text(c.left, 'First to ' + st.target + (st.finalFrom !== null ? ' — last turns!' : ''));
      text(c.right, st.rolled ? 'This turn: ' + st.turnPoints + ' · ' + st.left + ' dice in hand' : 'Yet to roll');
      if (c.rollKey !== st.rollNo) { c.rollKey = st.rollNo; c.keep = []; }
      c.dice.textContent = '';
      if (st.rolled) {
        st.dice.forEach(function (d, i) {
          var b = die(d, c.keep.indexOf(i) >= 0);
          b.disabled = !mine;
          b.addEventListener('click', function () {
            var at = c.keep.indexOf(i);
            if (at >= 0) c.keep.splice(at, 1); else c.keep.push(i);
            window.Arcade.render(c.ctx);
          });
          c.dice.appendChild(b);
        });
      } else {
        for (var k = 0; k < 6; k++) c.dice.appendChild(el('span', 'dr-die is-blank'));
      }
      var kept = farkleScore(c.keep.map(function (i) { return st.dice[i]; }));
      var lt = st.lastTurn;
      text(c.sum, mine && st.rolled
        ? (c.keep.length ? (kept > 0 ? 'Keeping ' + kept + ' — ' + (st.turnPoints + kept) + ' this turn' : 'Every die you keep has to score.') : 'Click the dice to keep.')
        : (lt ? nameOf(v, lt.seat) + (lt.farkle ? ' farkled.' : ' banked ' + lt.points + '.') : ''));
      show(c.rollBtn, mine); show(c.bankBtn, mine && st.rolled);
      var left = st.left - c.keep.length;
      c.rollBtn.textContent = !st.rolled ? 'Roll six dice' : 'Keep and roll ' + (left === 0 ? 'six again' : left);
      c.rollBtn.disabled = st.rolled && kept <= 0;
      c.bankBtn.textContent = 'Keep and bank ' + (st.turnPoints + Math.max(0, kept));
      c.bankBtn.disabled = kept <= 0;
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Game over.';
      return turnText(v, mine, st.rolled ? 'Keep scoring dice, then roll on or bank.' : 'Your turn — roll.');
    },
    note: function (p) { return p.score + ' pts' + (p.farkles ? ' · ' + p.farkles + ' farkle' + (p.farkles === 1 ? '' : 's') : ''); }
  });
})();
