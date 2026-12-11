/* Screens for the board, dice and card games: draughts, reversi, connect four,
   dots & boxes, mancala, nine men's morris, battleship, dice royale, hearts,
   bluff and memory pairs.

   These register themselves with arcade.js through Arcade.add and are built
   from the same kit, so they behave like the arcade screens: built once, then
   updated in place. The playing surfaces keep their own colours in every
   theme, as the printed boards do. */
(function () {
  'use strict';
  var K = window.Arcade.kit;
  var el = K.el, on = K.on, text = K.text, show = K.show, canvas = K.canvas,
    pointIn = K.pointIn, clamp = K.clamp, roundRect = K.roundRect, INK = K.INK;

  var FELT = '#1f6b43', FELT_LINE = '#175635';
  var LIGHT_SQ = '#e9d7b2', DARK_SQ = '#9a6240';

  function shade(hex, amount) {
    var n = parseInt(hex.slice(1), 16);
    var r = clamp((n >> 16) + amount, 0, 255);
    var g = clamp((n >> 8 & 255) + amount, 0, 255);
    var b = clamp((n & 255) + amount, 0, 255);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function disc(g, x, y, r, fill, line) {
    g.beginPath(); g.arc(x, y, r, 0, 6.2832);
    g.fillStyle = fill; g.fill();
    if (line !== false) { g.lineWidth = 2; g.strokeStyle = INK; g.stroke(); }
  }
  function label(g, str, x, y, size, colour) {
    g.save();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '700 ' + size + 'px system-ui, sans-serif';
    g.fillStyle = colour || '#fff';
    g.fillText(str, x, y);
    g.restore();
  }
  var colourOf = function (v, seat) {
    var p = v.state.players[seat];
    return p ? p.colour : '#888';
  };
  /** A row of buttons under the board. */
  function bar(c) {
    var box = el('div', 'bd-bar');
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
  var turnText = function (v, mine, verb) {
    if (v.state.turn === mine) return verb;
    var seat = v.seats[v.state.turn];
    return seat ? 'Waiting for ' + seat.name + '…' : '';
  };

  // =================================================================
  // Connect Four
  // =================================================================
  window.Arcade.add('connect4', {
    build: function (c) {
      var st = c.ctx.view.state;
      c.cell = 76;
      c.cv = canvas(st.w * c.cell, (st.h + 1) * c.cell);
      c.root.appendChild(c.cv.node);
      c.hover = -1;
      on(c.cv.node, 'pointermove', function (e) {
        c.hover = Math.floor(pointIn(c.cv, e).x / c.cell);
      });
      on(c.cv.node, 'pointerleave', function () { c.hover = -1; });
      on(c.cv.node, 'click', function (e) {
        var x = Math.floor(pointIn(c.cv, e).x / c.cell);
        c.ctx.act({ type: 'drop', column: x });
      });
    },
    update: function () {},
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, S = c.cell, top = S;
      var mine = st.turn === c.ctx.mySeat && v.phase === 'active';
      g.clearRect(0, 0, c.cv.w, c.cv.h);

      if (mine && c.hover >= 0 && c.hover < st.w) {
        var full = st.board[c.hover] !== null;
        g.globalAlpha = full ? 0.3 : 1;
        disc(g, c.hover * S + S / 2, S / 2, S * 0.34, colourOf(v, c.ctx.mySeat));
        g.globalAlpha = 1;
      }

      g.fillStyle = '#2f5fae';
      roundRect(g, 0, top, st.w * S, st.h * S, 14); g.fill();
      g.lineWidth = 3; g.strokeStyle = INK; g.stroke();

      for (var y = 0; y < st.h; y++) {
        for (var x = 0; x < st.w; x++) {
          var who = st.board[y * st.w + x];
          var cx = x * S + S / 2, cy = top + y * S + S / 2;
          if (who === null) {
            disc(g, cx, cy, S * 0.38, '#13213a', false);
          } else {
            var col = colourOf(v, who);
            disc(g, cx, cy, S * 0.38, col);
            disc(g, cx - S * 0.1, cy - S * 0.11, S * 0.12, shade(col, 70), false);
          }
        }
      }
      if (st.line) {
        g.lineWidth = 7; g.strokeStyle = '#fff';
        g.beginPath();
        var a = st.line[0], b = st.line[st.line.length - 1];
        g.moveTo(a[0] * S + S / 2, top + a[1] * S + S / 2);
        g.lineTo(b[0] * S + S / 2, top + b[1] * S + S / 2);
        g.stroke();
      }
    },
    banner: function (v, mine) {
      if (v.state.over) return v.state.line ? 'Four in a row.' : 'The board is full.';
      return turnText(v, mine, 'Your turn — pick a column.');
    },
    note: function (p) { return p.score ? 'four in a row' : ''; }
  });

  // =================================================================
  // Reversi
  // =================================================================
  window.Arcade.add('reversi', {
    build: function (c) {
      c.cell = 62;
      c.cv = canvas(8 * c.cell, 8 * c.cell);
      c.root.appendChild(c.cv.node);
      on(c.cv.node, 'click', function (e) {
        var p = pointIn(c.cv, e);
        c.ctx.act({ type: 'place', x: Math.floor(p.x / c.cell), y: Math.floor(p.y / c.cell) });
      });
    },
    update: function () {},
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, S = c.cell, N = st.n;
      g.fillStyle = FELT; g.fillRect(0, 0, N * S, N * S);
      g.strokeStyle = FELT_LINE; g.lineWidth = 2;
      for (var i = 0; i <= N; i++) {
        g.beginPath(); g.moveTo(i * S, 0); g.lineTo(i * S, N * S); g.stroke();
        g.beginPath(); g.moveTo(0, i * S); g.lineTo(N * S, i * S); g.stroke();
      }
      (st.moves || []).forEach(function (m) {
        g.globalAlpha = 0.5;
        disc(g, m[0] * S + S / 2, m[1] * S + S / 2, S * 0.12, colourOf(v, c.ctx.mySeat), false);
        g.globalAlpha = 1;
      });
      for (var y = 0; y < N; y++) {
        for (var x = 0; x < N; x++) {
          var who = st.board[y * N + x];
          if (who === null) continue;
          var col = colourOf(v, who);
          disc(g, x * S + S / 2, y * S + S / 2, S * 0.4, col);
          disc(g, x * S + S / 2 - S * 0.1, y * S + S / 2 - S * 0.12, S * 0.1, shade(col, 60), false);
        }
      }
      if (st.last) {
        g.lineWidth = 3; g.strokeStyle = '#fff';
        g.beginPath(); g.arc(st.last[0] * S + S / 2, st.last[1] * S + S / 2, S * 0.46, 0, 6.2832); g.stroke();
      }
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'The board is counted.';
      if (st.passed === mine) return 'You have no move — skipped.';
      return turnText(v, mine, 'Your turn — place a disc that flips theirs.');
    },
    note: function (p) { return p.score + ' discs'; }
  });

  // =================================================================
  // Draughts
  // =================================================================
  window.Arcade.add('checkers', {
    build: function (c) {
      c.cell = 62;
      c.cv = canvas(8 * c.cell, 8 * c.cell);
      c.root.appendChild(c.cv.node);
      c.sel = null;
      on(c.cv.node, 'click', function (e) {
        var v = c.ctx.view, st = v.state, p = pointIn(c.cv, e);
        var x = Math.floor(p.x / c.cell), y = Math.floor(p.y / c.cell);
        var moves = st.moves || [];
        if (c.sel) {
          var go = moves.filter(function (m) { return m.from[0] === c.sel[0] && m.from[1] === c.sel[1]; });
          var hit = go.find(function (m) { return m.to[0] === x && m.to[1] === y; });
          if (hit) { c.ctx.act({ type: 'move', from: hit.from, to: hit.to }); c.sel = null; return; }
        }
        var any = moves.some(function (m) { return m.from[0] === x && m.from[1] === y; });
        c.sel = any ? [x, y] : null;
      });
    },
    update: function (c) { if (c.ctx.view.state.turn !== c.ctx.mySeat) c.sel = null; },
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, S = c.cell, N = st.n;
      for (var y = 0; y < N; y++) {
        for (var x = 0; x < N; x++) {
          g.fillStyle = (x + y) % 2 ? DARK_SQ : LIGHT_SQ;
          g.fillRect(x * S, y * S, S, S);
        }
      }
      var moves = st.moves || [];
      if (c.sel) {
        g.fillStyle = 'rgba(255,255,255,.45)';
        g.fillRect(c.sel[0] * S, c.sel[1] * S, S, S);
        moves.filter(function (m) { return m.from[0] === c.sel[0] && m.from[1] === c.sel[1]; })
          .forEach(function (m) {
            g.globalAlpha = 0.8;
            disc(g, m.to[0] * S + S / 2, m.to[1] * S + S / 2, S * 0.14, m.over ? '#e0453a' : '#fff', false);
            g.globalAlpha = 1;
          });
      } else {
        moves.forEach(function (m) {
          g.globalAlpha = 0.35;
          disc(g, m.from[0] * S + S / 2, m.from[1] * S + S / 2, S * 0.1, '#fff', false);
          g.globalAlpha = 1;
        });
      }
      for (y = 0; y < N; y++) {
        for (x = 0; x < N; x++) {
          var piece = st.board[y * N + x];
          if (!piece) continue;
          var col = colourOf(v, piece.s), cx = x * S + S / 2, cy = y * S + S / 2;
          disc(g, cx, cy + 2, S * 0.36, 'rgba(0,0,0,.25)', false);
          disc(g, cx, cy, S * 0.36, col);
          disc(g, cx, cy, S * 0.26, shade(col, 26), false);
          if (piece.k) label(g, '♛', cx, cy + 1, S * 0.34, '#fff');
        }
      }
      if (st.last) {
        g.lineWidth = 3; g.strokeStyle = '#2f7fd6';
        g.strokeRect(st.last.to[0] * S + 3, st.last.to[1] * S + 3, S - 6, S - 6);
      }
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Game over.';
      if (st.turn !== mine) return turnText(v, mine, '');
      if (st.chain !== null) return 'Keep taking — the same piece jumps again.';
      return (st.moves || []).some(function (m) { return m.over; })
        ? 'Your turn — you have to take.' : 'Your turn — move a piece diagonally.';
    },
    note: function (p) { return p.men + ' left' + (p.kings ? ' · ' + p.kings + ' king' + (p.kings === 1 ? '' : 's') : ''); }
  });

  // =================================================================
  // Dots & Boxes
  // =================================================================
  window.Arcade.add('dots', {
    build: function (c) {
      var st = c.ctx.view.state;
      c.gap = 64; c.pad = 28;
      c.cv = canvas(st.c * c.gap + c.pad * 2, st.r * c.gap + c.pad * 2);
      c.root.appendChild(c.cv.node);
      c.near = null;
      var find = function (e) {
        var st2 = c.ctx.view.state, p = pointIn(c.cv, e);
        var best = null, bestD = c.gap * 0.45;
        for (var y = 0; y <= st2.r; y++) {
          for (var x = 0; x < st2.c; x++) {
            if (st2.h[y * st2.c + x] !== null) continue;
            var d = Math.hypot(p.x - (c.pad + x * c.gap + c.gap / 2), p.y - (c.pad + y * c.gap));
            if (d < bestD) { bestD = d; best = { dir: 'h', x: x, y: y }; }
          }
        }
        for (y = 0; y < st2.r; y++) {
          for (x = 0; x <= st2.c; x++) {
            if (st2.v[y * (st2.c + 1) + x] !== null) continue;
            var d2 = Math.hypot(p.x - (c.pad + x * c.gap), p.y - (c.pad + y * c.gap + c.gap / 2));
            if (d2 < bestD) { bestD = d2; best = { dir: 'v', x: x, y: y }; }
          }
        }
        return best;
      };
      on(c.cv.node, 'pointermove', function (e) { c.near = find(e); });
      on(c.cv.node, 'pointerleave', function () { c.near = null; });
      on(c.cv.node, 'click', function (e) {
        var pick = find(e);
        if (pick) c.ctx.act({ type: 'line', dir: pick.dir, x: pick.x, y: pick.y });
      });
    },
    update: function () {},
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, S = c.gap, P = c.pad;
      var mine = st.turn === c.ctx.mySeat && v.phase === 'active';
      g.fillStyle = '#fdf6e4'; g.fillRect(0, 0, c.cv.w, c.cv.h);

      st.boxes.forEach(function (who, i) {
        if (who === null) return;
        var x = i % st.c, y = Math.floor(i / st.c);
        g.fillStyle = colourOf(v, who);
        g.globalAlpha = 0.35;
        g.fillRect(P + x * S, P + y * S, S, S);
        g.globalAlpha = 1;
        label(g, (v.seats[who] ? v.seats[who].name : '?').slice(0, 1).toUpperCase(),
          P + x * S + S / 2, P + y * S + S / 2, S * 0.4, colourOf(v, who));
      });

      var line = function (dir, x, y, who) {
        g.lineWidth = who === null ? 4 : 7;
        g.strokeStyle = who === null ? 'rgba(40,40,40,.14)' : colourOf(v, who);
        g.beginPath();
        if (dir === 'h') { g.moveTo(P + x * S + 5, P + y * S); g.lineTo(P + x * S + S - 5, P + y * S); }
        else { g.moveTo(P + x * S, P + y * S + 5); g.lineTo(P + x * S, P + y * S + S - 5); }
        g.stroke();
      };
      for (var y = 0; y <= st.r; y++) for (var x = 0; x < st.c; x++) line('h', x, y, st.h[y * st.c + x]);
      for (y = 0; y < st.r; y++) for (x = 0; x <= st.c; x++) line('v', x, y, st.v[y * (st.c + 1) + x]);

      if (mine && c.near) {
        g.lineWidth = 7; g.strokeStyle = colourOf(v, c.ctx.mySeat); g.globalAlpha = 0.5;
        g.beginPath();
        if (c.near.dir === 'h') {
          g.moveTo(P + c.near.x * S + 5, P + c.near.y * S); g.lineTo(P + c.near.x * S + S - 5, P + c.near.y * S);
        } else {
          g.moveTo(P + c.near.x * S, P + c.near.y * S + 5); g.lineTo(P + c.near.x * S, P + c.near.y * S + S - 5);
        }
        g.stroke();
        g.globalAlpha = 1;
      }
      for (y = 0; y <= st.r; y++) for (x = 0; x <= st.c; x++) disc(g, P + x * S, P + y * S, 5, '#3b3b3b', false);
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Every line is drawn.';
      return turnText(v, mine, 'Your turn — draw a line between two dots.');
    },
    note: function (p) { return p.score + ' box' + (p.score === 1 ? '' : 'es'); }
  });

  // =================================================================
  // Mancala
  // =================================================================
  window.Arcade.add('mancala', {
    build: function (c) {
      c.cv = canvas(760, 320);
      c.root.appendChild(c.cv.node);
      c.pitAt = function (p) {                       // pointer -> pit index
        var st = c.ctx.view.state;
        for (var i = 0; i < st.board.length; i++) {
          var box = c.boxOf(i, st);
          if (!box) continue;
          if (Math.hypot(p.x - box[0], p.y - box[1]) < box[2]) return i;
        }
        return -1;
      };
      c.boxOf = function (i, st) {
        var pits = st.pits;
        if (i === st.stores[0]) return [700, 160, 54];
        if (i === st.stores[1]) return [60, 160, 54];
        if (i < pits) return [150 + i * 85, 230, 38];                 // your row, left to right
        return [150 + (pits * 2 - i) * 85, 90, 38];                   // theirs, the other way
      };
      on(c.cv.node, 'click', function (e) {
        var i = c.pitAt(pointIn(c.cv, e));
        if (i >= 0) c.ctx.act({ type: 'sow', pit: i });
      });
    },
    update: function () {},
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g;
      var me = c.ctx.mySeat === null ? 0 : c.ctx.mySeat;
      g.fillStyle = '#8a5a3b'; roundRect(g, 0, 0, c.cv.w, c.cv.h, 26); g.fill();
      g.lineWidth = 4; g.strokeStyle = '#5e3a24'; g.stroke();

      st.board.forEach(function (seeds, i) {
        // the board is drawn from the viewer's side, so your pits are nearest you
        var at = me === 0 ? i : (i === st.stores[0] ? st.stores[1] : i === st.stores[1] ? st.stores[0]
          : i < st.pits ? i + st.pits + 1 : i - st.pits - 1);
        var box = c.boxOf(at, st);
        var isStore = i === st.stores[0] || i === st.stores[1];
        var owner = isStore ? (i === st.stores[0] ? 0 : 1) : (i < st.pits ? 0 : 1);
        g.save();
        g.beginPath();
        if (isStore) roundRect(g, box[0] - box[2] * 0.7, box[1] - box[2] * 2, box[2] * 1.4, box[2] * 4, box[2] * 0.7);
        else g.arc(box[0], box[1], box[2], 0, 6.2832);
        g.fillStyle = '#6b4327'; g.fill();
        g.lineWidth = 3; g.strokeStyle = owner === me ? colourOf(v, me) : '#4d2f1a'; g.stroke();
        g.restore();

        for (var n = 0; n < Math.min(seeds, 12); n++) {
          var a = n / 12 * 6.2832, rr = box[2] * (isStore ? 0.5 : 0.52) * (n % 3 ? 1 : 0.5);
          disc(g, box[0] + Math.cos(a) * rr, box[1] + Math.sin(a) * rr * (isStore ? 1.6 : 1), 7,
            n % 2 ? '#f3e2b8' : '#e0c98a', false);
        }
        label(g, String(seeds), box[0], box[1], isStore ? 26 : 20, '#fff');
      });
      if (st.turn >= 0) {
        var side = st.turn === me ? 'yours' : 'theirs';
        label(g, side === 'yours' ? '▼ your row' : '▲ their row', c.cv.w / 2, side === 'yours' ? 290 : 30, 15, '#f3e2b8');
      }
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'The board is counted.';
      if (st.turn === mine) return st.again ? 'Again — your seed landed in your store.' : 'Your turn — pick one of your pits.';
      return turnText(v, mine, '');
    },
    note: function (p) { return p.score + ' seeds'; }
  });

  // =================================================================
  // Nine Men's Morris
  // =================================================================
  window.Arcade.add('morris', {
    build: function (c) {
      c.unit = 72; c.pad = 44;
      c.cv = canvas(6 * c.unit + c.pad * 2, 6 * c.unit + c.pad * 2);
      c.root.appendChild(c.cv.node);
      c.sel = null;
      c.at = function (i) {
        var p = c.ctx.view.state.points[i];
        return [c.pad + p[0] * c.unit, c.pad + p[1] * c.unit];
      };
      on(c.cv.node, 'click', function (e) {
        var v = c.ctx.view, st = v.state, p = pointIn(c.cv, e);
        var near = -1, bestD = 26;
        st.points.forEach(function (_, i) {
          var at = c.at(i), d = Math.hypot(p.x - at[0], p.y - at[1]);
          if (d < bestD) { bestD = d; near = i; }
        });
        if (near < 0) return;
        if (st.phase === 'place') return c.ctx.act({ type: 'place', at: near });
        if (st.phase === 'remove') return c.ctx.act({ type: 'take', at: near });
        if (c.sel !== null && (st.moves || []).some(function (m) { return m[0] === c.sel && m[1] === near; })) {
          c.ctx.act({ type: 'move', from: c.sel, to: near });
          c.sel = null;
          return;
        }
        c.sel = (st.moves || []).some(function (m) { return m[0] === near; }) ? near : null;
      });
    },
    update: function (c) { if (c.ctx.view.state.turn !== c.ctx.mySeat) c.sel = null; },
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g;
      g.fillStyle = '#d8b98a'; g.fillRect(0, 0, c.cv.w, c.cv.h);
      g.strokeStyle = '#6b4a2a'; g.lineWidth = 3;
      st.next.forEach(function (list, i) {
        list.forEach(function (j) {
          if (j < i) return;
          var a = c.at(i), b = c.at(j);
          g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
        });
      });
      (st.moves || []).forEach(function (m) {
        if (c.sel !== null && m[0] !== c.sel) return;
        var at = c.at(m[1]);
        g.globalAlpha = 0.5; disc(g, at[0], at[1], 9, '#fff', false); g.globalAlpha = 1;
      });
      st.board.forEach(function (who, i) {
        var at = c.at(i);
        if (who === null) { disc(g, at[0], at[1], 7, '#8a6239', false); return; }
        var col = colourOf(v, who);
        disc(g, at[0], at[1] + 2, 17, 'rgba(0,0,0,.25)', false);
        disc(g, at[0], at[1], 17, col);
        disc(g, at[0], at[1], 10, shade(col, 30), false);
        if (c.sel === i) {
          g.lineWidth = 3; g.strokeStyle = '#fff';
          g.beginPath(); g.arc(at[0], at[1], 22, 0, 6.2832); g.stroke();
        }
      });
      (st.canTake || []).forEach(function (i) {
        var at = c.at(i);
        g.lineWidth = 3; g.strokeStyle = '#e0453a';
        g.beginPath(); g.arc(at[0], at[1], 22, 0, 6.2832); g.stroke();
      });
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Game over.';
      if (st.turn !== mine) return turnText(v, mine, '');
      if (st.phase === 'remove') return 'You have a mill — take one of their men.';
      if (st.phase === 'place') return 'Your turn — place a man.';
      return 'Your turn — slide a man along a line.';
    },
    note: function (p) { return (p.placed < 9 ? (9 - p.placed) + ' to place · ' : '') + p.left + ' on the board'; }
  });

  // =================================================================
  // Battleship
  // =================================================================
  window.Arcade.add('battleship', {
    build: function (c) {
      c.cell = 30; c.gap = 44; c.top = 24;
      var wide = c.cell * 10 * 2 + c.gap;
      c.cv = canvas(wide, c.cell * 10 + c.top);
      c.root.appendChild(c.cv.node);
      c.ships = null; c.sel = 0;

      c.shuffle = function () {
        var fleet = c.ctx.view.state.fleet, taken = {}, out = [];
        fleet.forEach(function (f) {
          for (var n = 0; n < 500; n++) {
            var dir = Math.random() < 0.5 ? 'h' : 'v';
            var x = Math.floor(Math.random() * (dir === 'h' ? 11 - f.len : 10));
            var y = Math.floor(Math.random() * (dir === 'v' ? 11 - f.len : 10));
            var cells = [], clash = false;
            for (var i = 0; i < f.len; i++) {
              var cx = dir === 'h' ? x + i : x, cy = dir === 'v' ? y + i : y;
              if (taken[cx + ',' + cy]) { clash = true; break; }
              cells.push([cx, cy]);
            }
            if (clash) continue;
            cells.forEach(function (p) { taken[p[0] + ',' + p[1]] = 1; });
            out.push({ x: x, y: y, dir: dir, len: f.len });
            return;
          }
        });
        c.ships = out;
      };
      /** Would this layout still be legal with one ship moved or turned? */
      c.fits = function (ships) {
        var taken = {};
        return ships.every(function (s) {
          for (var i = 0; i < s.len; i++) {
            var x = s.dir === 'h' ? s.x + i : s.x, y = s.dir === 'v' ? s.y + i : s.y;
            if (x > 9 || y > 9 || x < 0 || y < 0 || taken[x + ',' + y]) return false;
            taken[x + ',' + y] = 1;
          }
          return true;
        });
      };
      var box = bar(c);
      c.shuffleBtn = button(box, 'Shuffle', '', function () { c.shuffle(); });
      c.rotateBtn = button(box, 'Rotate', '', function () {
        var copy = c.ships.map(function (s, i) {
          return i === c.sel ? { x: s.x, y: s.y, dir: s.dir === 'h' ? 'v' : 'h', len: s.len } : s;
        });
        if (c.fits(copy)) c.ships = copy;
      });
      c.readyBtn = button(box, 'Ready', 'btn-primary', function () {
        c.ctx.act({ type: 'place', ships: c.ships });
      });
      c.hint = el('p', 'bd-hint');
      c.root.appendChild(c.hint);

      on(c.cv.node, 'click', function (e) {
        var v = c.ctx.view, st = v.state, p = pointIn(c.cv, e);
        var ownLeft = c.cell * 10 + c.gap;
        if (st.phase === 'place') {
          if (p.x < ownLeft || p.y < c.top) return;
          var gx = Math.floor((p.x - ownLeft) / c.cell), gy = Math.floor((p.y - c.top) / c.cell);
          var on2 = c.ships.findIndex(function (s) {
            for (var i = 0; i < s.len; i++) {
              var x = s.dir === 'h' ? s.x + i : s.x, y = s.dir === 'v' ? s.y + i : s.y;
              if (x === gx && y === gy) return true;
            }
            return false;
          });
          if (on2 >= 0) { c.sel = on2; return; }
          var copy = c.ships.map(function (s, i) {
            return i === c.sel ? { x: gx, y: gy, dir: s.dir, len: s.len } : s;
          });
          if (c.fits(copy)) c.ships = copy;
          return;
        }
        if (p.x > c.cell * 10 || p.y < c.top) return;      // fire at the left-hand grid
        c.ctx.act({
          type: 'fire', x: Math.floor(p.x / c.cell), y: Math.floor((p.y - c.top) / c.cell)
        });
      });
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, placing = st.phase === 'place' && c.ctx.mySeat !== null;
      if (placing && !c.ships) c.shuffle();
      var me = st.players[c.ctx.mySeat];
      var done = !!(me && me.ready);
      show(c.shuffleBtn, placing && !done);
      show(c.rotateBtn, placing && !done);
      show(c.readyBtn, placing && !done);
      text(c.hint, placing && !done
        ? 'Click a ship to pick it up, then a square to move it. Rotate turns the one you picked.'
        : (st.theirSunk || []).length ? 'Sunk: ' + st.theirSunk.map(function (s) { return s.name; }).join(', ') : '');
    },
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, S = c.cell, T = c.top;
      var ownLeft = S * 10 + c.gap;
      g.clearRect(0, 0, c.cv.w, c.cv.h);

      var grid = function (left, title) {
        g.fillStyle = '#123a5c'; g.fillRect(left, T, S * 10, S * 10);
        g.strokeStyle = '#1d5c8c'; g.lineWidth = 1;
        for (var i = 0; i <= 10; i++) {
          g.beginPath(); g.moveTo(left + i * S, T); g.lineTo(left + i * S, T + S * 10); g.stroke();
          g.beginPath(); g.moveTo(left, T + i * S); g.lineTo(left + S * 10, T + i * S); g.stroke();
        }
        label(g, title, left + S * 5, T / 2, 15, '#cfe6f7');
      };
      grid(0, 'Their waters');
      grid(ownLeft, 'Your fleet');

      // your ships
      var ships = st.phase === 'place' ? (c.ships || []) : (st.yours || []);
      ships.forEach(function (s, i) {
        var w = s.dir === 'h' ? s.len * S : S, h = s.dir === 'v' ? s.len * S : S;
        g.fillStyle = st.phase === 'place' && i === c.sel ? '#8fa6b8' : '#6b7a88';
        roundRect(g, ownLeft + s.x * S + 3, T + s.y * S + 3, w - 6, h - 6, 6);
        g.fill();
        g.lineWidth = 2; g.strokeStyle = s.sunk ? '#e0453a' : INK; g.stroke();
      });
      // their shots on you
      (st.theirShots || []).forEach(function (r, i) {
        if (!r) return;
        var x = i % 10, y = Math.floor(i / 10);
        if (r === 'hit') { disc(g, ownLeft + x * S + S / 2, T + y * S + S / 2, S * 0.26, '#e0453a', false); }
        else { disc(g, ownLeft + x * S + S / 2, T + y * S + S / 2, S * 0.12, '#9fb6c6', false); }
      });
      // your shots on them
      (st.yourShots || []).forEach(function (r, i) {
        if (!r) return;
        var x = i % 10, y = Math.floor(i / 10);
        if (r === 'hit') {
          disc(g, x * S + S / 2, T + y * S + S / 2, S * 0.3, '#e8b020', false);
          label(g, '✕', x * S + S / 2, T + y * S + S / 2 + 1, S * 0.5, '#7a2016');
        } else {
          disc(g, x * S + S / 2, T + y * S + S / 2, S * 0.12, '#9fb6c6', false);
        }
      });
      if (st.last && st.last.seat === c.ctx.mySeat) {
        g.lineWidth = 2; g.strokeStyle = '#fff';
        g.strokeRect(st.last.x * S + 1, T + st.last.y * S + 1, S - 2, S - 2);
      }
    },
    banner: function (v, mine) {
      var st = v.state, me = st.players[mine];
      if (st.over) return 'The sea is quiet again.';
      if (st.phase === 'place') {
        if (mine === null) return 'You are watching.';
        return me && me.ready ? 'Waiting for the other fleet…' : 'Lay out your fleet, then press Ready.';
      }
      if (st.turn === mine) {
        return st.last && st.last.seat === mine && st.last.hit ? 'A hit — fire again.' : 'Your turn — fire at their waters.';
      }
      return turnText(v, mine, '');
    },
    note: function (p) { return p.sunk + '/5 sunk' + (p.shots ? ' · ' + p.hits + '/' + p.shots + ' hits' : ''); }
  });

  // =================================================================
  // Dice Royale
  // =================================================================
  var PIPS = {
    1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]
  };
  function die(value, held) {
    var b = el('button', 'dr-die' + (held ? ' is-held' : ''));
    b.type = 'button';
    var svg = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="1.5" y="1.5" width="37" height="37" rx="7" fill="#fdfaf2" stroke="#2a2318" stroke-width="2"/>';
    (PIPS[value] || []).forEach(function (p) {
      svg += '<circle cx="' + (20 + p[0] * 9) + '" cy="' + (20 + p[1] * 9) + '" r="3.6" fill="#2a2318"/>';
    });
    b.innerHTML = svg + '</svg>';
    b.setAttribute('aria-label', 'Die showing ' + value + (held ? ', kept' : ''));
    return b;
  }

  window.Arcade.add('yahtzee', {
    build: function (c) {
      var head = el('div', 'party-head');
      c.count = el('div', 'party-meta');
      c.rolls = el('div', 'party-meta');
      head.appendChild(c.count); head.appendChild(c.rolls);
      c.root.appendChild(head);
      c.dice = el('div', 'dr-dice');
      c.root.appendChild(c.dice);
      var box = bar(c);
      c.rollBtn = button(box, 'Roll', 'btn-primary', function () { c.ctx.act({ type: 'roll' }); });
      c.sheet = el('div', 'dr-sheet');
      c.root.appendChild(c.sheet);
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, mine = st.turn === c.ctx.mySeat && v.phase === 'active';
      text(c.count, 'Round ' + st.round + ' of ' + st.rounds);
      text(c.rolls, st.rolls ? 'Roll ' + st.rolls + ' of ' + st.maxRolls : 'Yet to roll');

      c.dice.textContent = '';
      (st.dice.length ? st.dice : [0, 0, 0, 0, 0]).forEach(function (d, i) {
        if (!d) { c.dice.appendChild(el('span', 'dr-die is-blank')); return; }
        var b = die(d, st.held[i]);
        b.disabled = !mine || st.rolls >= st.maxRolls;
        b.addEventListener('click', function () { c.ctx.act({ type: 'hold', die: i }); });
        c.dice.appendChild(b);
      });
      c.rollBtn.disabled = !mine || st.rolls >= st.maxRolls;
      c.rollBtn.textContent = st.rolls ? 'Roll again' : 'Roll';

      var table = el('table', 'dr-table');
      var head = el('tr');
      head.appendChild(el('th', null, ''));
      st.players.forEach(function (p) {
        var th = el('th', null, p.name);
        th.style.color = p.colour;
        if (p.seat === st.turn) th.classList.add('is-turn');
        head.appendChild(th);
      });
      table.appendChild(head);
      st.cats.forEach(function (cat) {
        var tr = el('tr');
        tr.appendChild(el('th', null, cat.label));
        st.players.forEach(function (p) {
          var td = el('td');
          var got = p.sheet[cat.id];
          if (got != null) {
            td.textContent = got;
          } else if (p.seat === c.ctx.mySeat && mine && st.rolls) {
            var b = el('button', 'dr-pick', String(st.would[cat.id]));
            b.type = 'button';
            b.addEventListener('click', function () { c.ctx.act({ type: 'score', cat: cat.id }); });
            td.appendChild(b);
          } else {
            td.textContent = '–';
          }
          tr.appendChild(td);
        });
        table.appendChild(tr);
      });
      var totals = el('tr', 'dr-total');
      totals.appendChild(el('th', null, 'Total'));
      st.players.forEach(function (p) {
        totals.appendChild(el('td', null, p.totals.total + (p.totals.bonus ? ' (+35)' : '')));
      });
      table.appendChild(totals);
      c.sheet.textContent = '';
      c.sheet.appendChild(table);
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Every box is filled.';
      if (st.turn !== mine) return turnText(v, mine, '');
      if (!st.rolls) return 'Your turn — roll the dice.';
      if (st.rolls >= st.maxRolls) return 'Last throw — pick a box to write it in.';
      return 'Click a die to keep it, then roll again — or write the throw down.';
    },
    note: function (p) { return p.totals.total + ' pts'; }
  });

  // =================================================================
  // Cards: hearts and bluff
  // =================================================================
  var SUIT_GLYPH = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var RANK_TEXT = { T: '10' };
  function cardFace(card, cls) {
    var b = el('button', 'pc' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    var red = card[1] === 'H' || card[1] === 'D';
    if (red) b.classList.add('is-red');
    b.appendChild(el('span', 'pc-rank', RANK_TEXT[card[0]] || card[0]));
    b.appendChild(el('span', 'pc-suit', SUIT_GLYPH[card[1]]));
    b.setAttribute('aria-label', card);
    return b;
  }
  function cardBack() {
    var n = el('span', 'pc pc-back');
    return n;
  }

  window.Arcade.add('hearts', {
    build: function (c) {
      var head = el('div', 'party-head');
      c.count = el('div', 'party-meta');
      c.status = el('div', 'party-meta');
      head.appendChild(c.count); head.appendChild(c.status);
      c.root.appendChild(head);
      c.table = el('div', 'pc-table');
      c.root.appendChild(c.table);
      c.took = el('p', 'party-answer');
      c.root.appendChild(c.took);
      c.hand = el('div', 'pc-hand');
      c.root.appendChild(c.hand);
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, mine = st.turn === c.ctx.mySeat && v.phase === 'active';
      text(c.count, 'Hand ' + st.hand + ' — first past ' + st.limit + ' ends it');
      text(c.status, st.broken ? 'Hearts are broken' : 'Hearts not yet broken');

      var shown = st.trick.length ? st.trick : (st.lastTrick ? st.lastTrick.cards : []);
      c.table.textContent = '';
      shown.forEach(function (play) {
        var wrap = el('div', 'pc-slot');
        var who = el('span', 'pc-who', (v.seats[play.seat] || {}).name || '');
        who.style.color = (st.players[play.seat] || {}).colour;
        wrap.appendChild(who);
        var row = el('div', 'pc-cards');
        var face = cardFace(play.card, 'is-still');
        face.disabled = true;
        row.appendChild(face);
        wrap.appendChild(row);
        c.table.appendChild(wrap);
      });
      text(c.took, !st.trick.length && st.lastTrick
        ? ((v.seats[st.lastTrick.winner] || {}).name || '') + ' took that trick' +
          (st.lastTrick.points ? ' and ' + st.lastTrick.points + ' point' + (st.lastTrick.points === 1 ? '' : 's') : '')
        : '');

      c.hand.textContent = '';
      (st.yourCards || []).forEach(function (card) {
        var b = cardFace(card);
        var ok = mine && st.canPlay.indexOf(card) >= 0;
        b.disabled = !ok;
        if (mine && !ok) b.classList.add('is-dim');
        b.addEventListener('click', function () { c.ctx.act({ type: 'play', card: card }); });
        c.hand.appendChild(b);
      });
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Game over — the lowest score wins.';
      if (mine === null) return 'You are watching.';
      if (st.turn === mine) return st.trick.length ? 'Your turn — follow suit if you can.' : 'Your lead.';
      return turnText(v, mine, '');
    },
    note: function (p) { return p.points + ' pts' + (p.taken ? ' · ' + p.taken + ' this hand' : ''); }
  });

  window.Arcade.add('bluff', {
    build: function (c) {
      var head = el('div', 'party-head');
      c.claim = el('div', 'party-meta');
      c.pile = el('div', 'party-meta');
      head.appendChild(c.claim); head.appendChild(c.pile);
      c.root.appendChild(head);
      c.table = el('div', 'pc-table');
      c.root.appendChild(c.table);
      c.reveal = el('p', 'party-answer');
      c.root.appendChild(c.reveal);
      var box = bar(c);
      c.playBtn = button(box, 'Play', 'btn-primary', function () {
        if (c.picked.length) c.ctx.act({ type: 'play', cards: c.picked.slice() });
      });
      c.callBtn = button(box, 'Call bluff', 'btn-danger', function () { c.ctx.act({ type: 'call' }); });
      c.hand = el('div', 'pc-hand');
      c.root.appendChild(c.hand);
      c.picked = [];
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, mine = st.turn === c.ctx.mySeat && v.phase === 'active';
      var rank = (st.names[st.rank] || st.rank);
      text(c.claim, 'The claim is ' + rank + 's');
      text(c.pile, st.pile + ' card' + (st.pile === 1 ? '' : 's') + ' in the pile');

      c.table.textContent = '';
      if (st.pending) {
        var wrap = el('div', 'pc-slot');
        var who = el('span', 'pc-who', ((v.seats[st.pending.seat] || {}).name || '') + ' says ' +
          st.pending.n + ' × ' + (st.names[st.pending.rank] || st.pending.rank));
        who.style.color = (st.players[st.pending.seat] || {}).colour;
        wrap.appendChild(who);
        var backs = el('div', 'pc-cards');
        for (var i = 0; i < st.pending.n; i++) backs.appendChild(cardBack());
        wrap.appendChild(backs);
        c.table.appendChild(wrap);
      }
      if (st.reveal) {
        var r = el('div', 'pc-slot');
        r.appendChild(el('span', 'pc-who', 'Turned over'));
        var shown2 = el('div', 'pc-cards');
        st.reveal.cards.forEach(function (card) {
          var face = cardFace(card, 'is-still');
          face.disabled = true;
          if (card[0] !== st.reveal.rank) face.classList.add('is-lie');
          shown2.appendChild(face);
        });
        r.appendChild(shown2);
        c.table.appendChild(r);
      }
      text(c.reveal, st.reveal
        ? (st.reveal.honest ? 'Honest — the caller picks the pile up.' : 'A bluff — the pile goes to them.')
        : '');

      c.picked = c.picked.filter(function (card) { return (st.yourCards || []).indexOf(card) >= 0; });
      c.hand.textContent = '';
      (st.yourCards || []).forEach(function (card) {
        var b = cardFace(card);
        if (c.picked.indexOf(card) >= 0) b.classList.add('is-picked');
        b.disabled = !mine;
        b.addEventListener('click', function () {
          var at = c.picked.indexOf(card);
          if (at >= 0) c.picked.splice(at, 1);
          else if (c.picked.length < 4) c.picked.push(card);
          window.Arcade.render(c.ctx);
        });
        c.hand.appendChild(b);
      });
      c.playBtn.disabled = !mine || !c.picked.length;
      c.playBtn.textContent = c.picked.length ? 'Play ' + c.picked.length + ' as ' + rank + 's' : 'Play';
      show(c.callBtn, !!st.pending && mine);
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Game over.';
      if (mine === null) return 'You are watching.';
      if (st.turn !== mine) return turnText(v, mine, '');
      return st.pending
        ? 'Your turn — play on, or call ' + ((v.seats[st.pending.seat] || {}).name || 'them') + ' a liar.'
        : 'Your turn — pick cards and claim them as ' + (st.names[st.rank] || st.rank) + 's.';
    },
    note: function (p) { return p.cards + ' cards' + (p.caught ? ' · caught ' + p.caught : ''); }
  });

  // =================================================================
  // Memory Pairs
  // =================================================================
  window.Arcade.add('memory', {
    build: function (c) {
      var head = el('div', 'party-head');
      c.count = el('div', 'party-meta');
      c.status = el('div', 'party-meta');
      head.appendChild(c.count); head.appendChild(c.status);
      c.root.appendChild(head);
      c.grid = el('div', 'mp-grid');
      c.root.appendChild(c.grid);
      c.cells = [];
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, mine = st.turn === c.ctx.mySeat && v.phase === 'active';
      text(c.count, st.found + ' of ' + st.pairs + ' pairs found');
      text(c.status, st.endsIn ? 'Turning back…' : (mine ? 'Your turn' : ''));

      if (c.cells.length !== st.cards.length) {
        c.grid.textContent = '';
        c.cells = st.cards.map(function (card) {
          var b = el('button', 'mp-card');
          b.type = 'button';
          b.addEventListener('click', function () { c.ctx.act({ type: 'flip', card: card.id }); });
          c.grid.appendChild(b);
          return b;
        });
      }
      st.cards.forEach(function (card, i) {
        var b = c.cells[i];
        text(b, card.face || '');
        b.classList.toggle('is-up', !!card.face);
        b.classList.toggle('is-won', card.owner !== null);
        b.style.borderColor = card.owner !== null ? colourOf(v, card.owner) : '';
        b.disabled = !mine || !!card.face;
      });
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Every pair has been found.';
      if (st.endsIn) return 'No match — they turn back over.';
      return turnText(v, mine, 'Your turn — turn two cards over.');
    },
    note: function (p) { return p.pairs + ' pair' + (p.pairs === 1 ? '' : 's') + (p.tries ? ' · ' + p.tries + ' tries' : ''); }
  });

  // the card faces and dice, for the screens in arcade-tabletop.js
  K.cardFace = cardFace;
  K.cardBack = cardBack;
  K.die = die;
})();
