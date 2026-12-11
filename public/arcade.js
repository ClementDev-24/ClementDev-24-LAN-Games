/* Screens for the arcade games (snake, tanks, race, bike, trails, drag, pool, carrom) and the party games
   (draw, quiz, anagram, hangman).

   table.js owns the page — seats, chat, voice, the start button — and hands
   the stage to this file whenever Arcade.has(view.game). Unlike the board
   games, a screen here is built once and then updated in place: several of
   these redraw twenty times a second, and the ones with a text box must not
   lose what is being typed every time a score changes.

   Playing fields keep their own colours in every theme (felt is green, tarmac
   is grey), the same way the printed boards do. Everything around them uses
   the theme tokens through arcade.css. */
(function () {
  'use strict';

  var G = {};       // game id -> { build, update, draw?, key?, relay?, banner, note }
  var cur = null;   // the screen that is mounted now

  // ------------------------------------------------------------ helpers
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    cur.off.push(function () { target.removeEventListener(type, fn, opts); });
  }
  function text(node, value) { if (node.textContent !== value) node.textContent = value; }
  function show(node, yes) { node.classList.toggle('hidden', !yes); }
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  function lerpAngle(a, b, t) {
    var d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    return a + d * t;
  }
  var INK = '#1b1d24';

  /** A canvas drawn at twice its logical size so lines stay sharp. */
  function canvas(w, h, cls) {
    var c = el('canvas', 'arcade-canvas' + (cls ? ' ' + cls : ''));
    c.width = w * 2; c.height = h * 2;
    c.style.aspectRatio = w + ' / ' + h;
    var g = c.getContext('2d');
    g.scale(2, 2);
    return { node: c, g: g, w: w, h: h };
  }
  /** Pointer position in the canvas's own units. */
  function pointIn(cv, e) {
    var r = cv.node.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * cv.w, y: (e.clientY - r.top) / r.height * cv.h };
  }
  function secondsLeft() {
    return cur.deadline ? Math.max(0, Math.ceil((cur.deadline - performance.now()) / 1000)) : 0;
  }
  function clock(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
  }
  /** Text sized to the canvas, but never wider than it: "3" fills the screen,
      "Round over" shrinks until it fits. */
  function fitFont(g, str, size, max, weight) {
    var px = size;
    for (var n = 0; n < 24; n++) {
      g.font = weight + ' ' + Math.round(px) + 'px system-ui, sans-serif';
      if (g.measureText(str).width <= max || px < 11) break;
      px *= 0.9;
    }
    return px;
  }
  function bigText(g, w, h, str, sub) {
    g.save();
    g.fillStyle = 'rgba(10,12,18,.45)'; g.fillRect(0, 0, w, h);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    fitFont(g, str, h / 4.5, w * 0.86, 800);
    g.lineWidth = 8; g.strokeStyle = INK; g.strokeText(str, w / 2, h / 2);
    g.fillStyle = '#fff'; g.fillText(str, w / 2, h / 2);
    if (sub) {
      fitFont(g, sub, h / 20, w * 0.9, 700);
      g.lineWidth = 5; g.strokeText(sub, w / 2, h * 0.7); g.fillText(sub, w / 2, h * 0.7);
    }
    g.restore();
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  // ----------------------------------------------------------- keyboard
  var KEYMAP = {
    ArrowUp: 'u', ArrowDown: 'd', ArrowLeft: 'l', ArrowRight: 'r',
    w: 'u', s: 'd', a: 'l', d: 'r', W: 'u', S: 'd', A: 'l', D: 'r', ' ': 'fire'
  };
  function typing(e) {
    var t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }
  function press(k, down) {
    if (!cur || !G[cur.game].key) return;
    if (!!cur.keys[k] === down) return;
    cur.keys[k] = down;
    if (cur.ctx.mySeat !== null && cur.ctx.view.phase === 'active') G[cur.game].key(cur, k, down);
  }
  function bindKeys() {
    var docs = cur.doc === document ? [document] : [document, cur.doc];
    docs.forEach(function (d) {
      on(d, 'keydown', function (e) {
        var k = KEYMAP[e.key];
        if (!k || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        press(k, true);
      });
      on(d, 'keyup', function (e) { var k = KEYMAP[e.key]; if (k) press(k, false); });
    });
    on(window, 'blur', function () {
      Object.keys(cur.keys).forEach(function (k) { press(k, false); });
    });
  }

  /** On-screen buttons for phones and tablets; hidden for mouse users by CSS. */
  var ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5 21 19H3z" fill="currentColor"/></svg>';
  function pad(buttons) {
    var box = el('div', 'arcade-pad');
    buttons.forEach(function (b) {
      var btn = el('button', 'arcade-key key-' + b.k);
      btn.type = 'button';
      btn.setAttribute('aria-label', b.label);
      if (b.k === 'fire') btn.textContent = b.text || 'Fire'; else btn.innerHTML = ARROW;
      var set = function (down) { return function (e) { e.preventDefault(); press(b.k, down); }; };
      btn.addEventListener('pointerdown', set(true));
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) { btn.addEventListener(t, set(false)); });
      btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      box.appendChild(btn);
    });
    return box;
  }
  var DPAD = [
    { k: 'u', label: 'Up' }, { k: 'l', label: 'Left' }, { k: 'd', label: 'Down' }, { k: 'r', label: 'Right' }
  ];

  /** Keep the last two frames so movement can be drawn smoothly between them. */
  function pushFrame(list) {
    var now = performance.now();
    cur.was = cur.now || { at: now, list: list };
    cur.now = { at: now, list: list };
  }
  function blend(tickMs) {
    return cur.now ? clamp((performance.now() - cur.now.at) / tickMs, 0, 1) : 1;
  }

  // =================================================================
  // Snake arena
  // =================================================================
  G.snake = {
    build: function (c) {
      var st = c.ctx.view.state;
      c.cv = canvas(st.w * 20, st.h * 20);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(DPAD));
    },
    update: function () {},
    key: function (c, k, down) { if (down && k !== 'fire') c.ctx.input({ dir: k }); },
    draw: function (c) {
      var st = c.ctx.view.state, g = c.cv.g, S = 20, W = c.cv.w, H = c.cv.h;
      g.fillStyle = '#0f1a2e'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#13213a';
      for (var y = 0; y < st.h; y++) for (var x = (y % 2); x < st.w; x += 2) g.fillRect(x * S, y * S, S, S);

      if (st.inset) {                       // the ring that has closed in
        var k = st.inset * S;
        g.fillStyle = 'rgba(214,69,58,.5)';
        g.fillRect(0, 0, W, k); g.fillRect(0, H - k, W, k);
        g.fillRect(0, k, k, H - 2 * k); g.fillRect(W - k, k, k, H - 2 * k);
      }
      st.food.forEach(function (f) {
        g.fillStyle = '#f4c542'; g.strokeStyle = INK; g.lineWidth = 2;
        g.beginPath(); g.arc(f[0] * S + S / 2, f[1] * S + S / 2, S * 0.32, 0, 7); g.fill(); g.stroke();
      });
      st.snakes.forEach(function (s) {
        if (!s.alive || !s.body.length) return;
        var p = st.players[s.seat], mine = s.seat === c.ctx.mySeat;
        g.strokeStyle = INK; g.lineWidth = 2;
        for (var i = s.body.length - 1; i >= 0; i--) {
          var b = s.body[i];
          g.fillStyle = p.colour;
          roundRect(g, b[0] * S + 1.5, b[1] * S + 1.5, S - 3, S - 3, i ? 5 : 7);
          g.fill(); g.stroke();
        }
        var h = s.body[0];
        if (mine) {
          g.strokeStyle = '#fff'; g.lineWidth = 2.5;
          roundRect(g, h[0] * S - 1, h[1] * S - 1, S + 2, S + 2, 8); g.stroke();
        }
        g.fillStyle = '#fff';
        g.beginPath(); g.arc(h[0] * S + 7, h[1] * S + 8, 2.6, 0, 7); g.arc(h[0] * S + 13, h[1] * S + 8, 2.6, 0, 7); g.fill();
      });

      if (c.ctx.view.phase !== 'active') return;
      if (st.phase === 'countdown') bigText(g, W, H, String(secondsLeft() || 'Go'), 'Round ' + st.round);
      else if (st.phase === 'roundEnd') bigText(g, W, H, 'Round over', 'Next round in ' + secondsLeft());
    },
    banner: function (v, mine) {
      return mine === null ? 'First to ' + v.state.target + ' rounds wins.'
        : 'Steer with the arrow keys or W A S D. Last snake moving takes the round; first to ' + v.state.target + ' wins.';
    },
    note: function (p) { return p.score + (p.score === 1 ? ' round' : ' rounds'); }
  };

  // =================================================================
  // Tank battle
  // =================================================================
  G.tanks = {
    build: function (c) {
      var st = c.ctx.view.state;
      c.hud = el('div', 'arcade-hud');
      c.root.appendChild(c.hud);
      c.cv = canvas(st.w, st.h);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(DPAD.concat([{ k: 'fire', label: 'Fire' }])));
      pushFrame(st.tanks);
    },
    update: function (c) { pushFrame(c.ctx.view.state.tanks); },
    frame: function (c) { pushFrame(c.ctx.view.state.tanks); },
    key: function (c) {
      var k = c.keys;
      c.ctx.input({ f: (k.u ? 1 : 0) - (k.d ? 1 : 0), t: (k.r ? 1 : 0) - (k.l ? 1 : 0), fire: !!k.fire });
    },
    draw: function (c) {
      var st = c.ctx.view.state, g = c.cv.g, W = st.w, H = st.h, R = st.r;
      text(c.hud, st.phase === 'play' ? 'Time left ' + clock(c.deadline - performance.now()) +
        ' — first to ' + st.target + ' kills' : 'First to ' + st.target + ' kills');

      g.fillStyle = '#cdbb8e'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#c4b183';
      for (var y = 0; y < H; y += 60) for (var x = (y / 60 % 2) * 60; x < W; x += 120) g.fillRect(x, y, 60, 60);
      g.fillStyle = '#4d5562'; g.strokeStyle = INK; g.lineWidth = 3;
      st.walls.forEach(function (w) {
        roundRect(g, w[0], w[1], w[2], w[3], 5); g.fill(); g.stroke();
      });
      g.strokeRect(1.5, 1.5, W - 3, H - 3);

      var t = blend(50);
      c.now.list.forEach(function (tk, i) {
        if (!tk.alive) return;
        var old = c.was.list[i] && c.was.list[i].alive ? c.was.list[i] : tk;
        var x = lerp(old.x, tk.x, t), y = lerp(old.y, tk.y, t), a = lerpAngle(old.a, tk.a, t);
        var p = st.players[tk.seat];
        g.save(); g.translate(x, y); g.rotate(a);
        g.strokeStyle = INK; g.lineWidth = 2.5;
        g.fillStyle = '#3b3f48';
        roundRect(g, -R, -R, 2 * R, 7, 2); g.fill(); g.stroke();
        roundRect(g, -R, R - 7, 2 * R, 7, 2); g.fill(); g.stroke();
        g.fillStyle = p.colour;
        roundRect(g, -R + 3, -R + 5, 2 * R - 6, 2 * R - 10, 4); g.fill(); g.stroke();
        g.fillRect(2, -3, R + 6, 6); g.strokeRect(2, -3, R + 6, 6);
        g.beginPath(); g.arc(0, 0, 7, 0, 7); g.fill(); g.stroke();
        g.restore();

        if (tk.shield) {
          g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2.5; g.setLineDash([5, 5]);
          g.beginPath(); g.arc(x, y, R + 8, 0, 7); g.stroke(); g.setLineDash([]);
        }
        for (var h = 0; h < 3; h++) {
          g.fillStyle = h < tk.hp ? '#3aa655' : 'rgba(27,29,36,.25)';
          g.fillRect(x - 15 + h * 11, y - R - 14, 8, 5);
        }
        g.font = '700 12px system-ui, sans-serif'; g.textAlign = 'center';
        g.fillStyle = INK;
        g.fillText(p.name + (tk.seat === c.ctx.mySeat ? ' (you)' : ''), x, y + R + 16);
      });
      g.fillStyle = INK;
      st.shells.forEach(function (s) { g.beginPath(); g.arc(s[0], s[1], 4, 0, 7); g.fill(); });

      if (c.ctx.view.phase === 'active' && st.phase === 'countdown') bigText(g, W, H, String(secondsLeft() || 'Go'));
    },
    banner: function (v, mine) {
      return mine === null ? 'Three hits destroys a tank. First to ' + v.state.target + ' kills wins.'
        : 'W and S drive, A and D turn, space fires. Shells bounce once. First to ' + v.state.target + ' kills wins.';
    },
    note: function (p) { return p.score + (p.score === 1 ? ' kill' : ' kills'); }
  };

  // =================================================================
  // Circuit race and bike race (one screen, two machines)
  // =================================================================
  /** The same "random" numbers every time for one circuit, so scenery does not jump about. */
  function seeded(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return function () {
      h += 0x6D2B79F5;
      var t = Math.imul(h ^ (h >>> 15), 1 | h);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function paintTrack(st) {
    var cv = canvas(st.w, st.h), g = cv.g, pts = st.track, rnd = seeded(st.trackId);
    var path = function () {
      g.beginPath();
      pts.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
      g.closePath();
    };
    var clearOf = function (x, y, gap) {
      return pts.every(function (p) { return Math.hypot(p[0] - x, p[1] - y) > gap; });
    };
    g.fillStyle = '#4c9447'; g.fillRect(0, 0, st.w, st.h);
    g.fillStyle = '#458a41';
    for (var y = 0; y < st.h; y += 40) for (var x = (y / 40 % 2) * 40; x < st.w; x += 80) g.fillRect(x, y, 40, 40);

    // a sand trap or two, then trees, all clear of the tarmac
    for (var s = 0; s < 40; s++) {
      var sx = rnd() * st.w, sy = rnd() * st.h, sr = 22 + rnd() * 26;
      if (!clearOf(sx, sy, st.width / 2 + sr + 16)) continue;
      g.fillStyle = '#d9c58a'; g.strokeStyle = 'rgba(27,29,36,.35)'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(sx, sy, sr * 1.4, sr, rnd() * 3, 0, 7); g.fill(); g.stroke();
      if (s > 6) break;
    }
    g.lineJoin = 'round'; g.lineCap = 'round';
    path(); g.strokeStyle = INK; g.lineWidth = st.width + 16; g.stroke();
    path(); g.strokeStyle = '#f2f2ee'; g.lineWidth = st.width + 10; g.stroke();
    path(); g.strokeStyle = '#d6453a'; g.lineWidth = st.width + 10; g.setLineDash([18, 18]); g.stroke(); g.setLineDash([]);
    path(); g.strokeStyle = '#4a4e58'; g.lineWidth = st.width; g.stroke();
    path(); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; g.setLineDash([14, 16]); g.stroke(); g.setLineDash([]);

    for (var t = 0; t < 140; t++) {
      var tx = rnd() * st.w, ty = rnd() * st.h, tr = 9 + rnd() * 8;
      if (!clearOf(tx, ty, st.width / 2 + tr + 14)) continue;
      g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.arc(tx + 4, ty + 5, tr, 0, 7); g.fill();
      g.fillStyle = '#2f6f3a'; g.strokeStyle = INK; g.lineWidth = 2;
      g.beginPath(); g.arc(tx, ty, tr, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#3f8a4b'; g.beginPath(); g.arc(tx - tr * 0.25, ty - tr * 0.25, tr * 0.5, 0, 7); g.fill();
    }

    // the start and finish line, chequered across the track
    var a = pts[0], b = pts[1], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    g.save(); g.translate(a[0], a[1]); g.rotate(ang);
    for (var i = 0; i < 12; i++) for (var j = 0; j < 2; j++) {
      g.fillStyle = (i + j) % 2 ? '#fff' : INK;
      g.fillRect(j * 7 - 7, -st.width / 2 + i * st.width / 12, 7, st.width / 12);
    }
    g.restore();
    return cv.node;
  }
  var ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];
  var lapTime = function (ms) { return ms == null ? '—' : (ms / 1000).toFixed(2) + 's'; };

  function drawCar(g, colour, burn) {
    if (burn) {
      g.fillStyle = '#ffb020'; g.beginPath(); g.moveTo(-14, -5); g.lineTo(-30, 0); g.lineTo(-14, 5); g.fill();
      g.fillStyle = '#fff3c4'; g.beginPath(); g.moveTo(-14, -2.5); g.lineTo(-22, 0); g.lineTo(-14, 2.5); g.fill();
    }
    g.strokeStyle = INK; g.lineWidth = 2.2;
    g.fillStyle = INK;
    g.fillRect(-10, -10, 7, 20); g.fillRect(5, -10, 7, 20);
    g.fillStyle = colour;
    roundRect(g, -14, -7.5, 28, 15, 4); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.75)'; g.fillRect(2, -5, 5, 10);
    g.fillStyle = 'rgba(27,29,36,.35)'; g.fillRect(-9, -5, 4, 10);
  }
  function drawBike(g, colour, burn) {
    if (burn) {
      g.fillStyle = '#ffb020'; g.beginPath(); g.moveTo(-12, -3.5); g.lineTo(-26, 0); g.lineTo(-12, 3.5); g.fill();
    }
    g.strokeStyle = INK; g.lineWidth = 2;
    g.fillStyle = INK;
    roundRect(g, -14, -2.5, 8, 5, 2); g.fill();          // rear wheel
    roundRect(g, 7, -2.2, 8, 4.4, 2); g.fill();          // front wheel
    g.fillStyle = colour;
    roundRect(g, -8, -4, 17, 8, 3.5); g.fill(); g.stroke();
    g.fillStyle = INK; g.fillRect(5, -7, 2.5, 14);       // handlebars
    g.fillStyle = '#f6efdd';
    g.beginPath(); g.arc(-1, 0, 4.2, 0, 7); g.fill(); g.stroke();   // helmet
  }

  G.race = {
    build: function (c) {
      var st = c.ctx.view.state;
      c.hud = el('div', 'arcade-hud');
      c.root.appendChild(c.hud);
      c.cv = canvas(st.w, st.h);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(DPAD.concat([{ k: 'fire', label: 'Nitro', text: 'Nitro' }])));
      c.trackId = st.trackId;
      c.track = paintTrack(st);
      c.marks = canvas(st.w, st.h);              // tyre marks build up here over the race
      pushFrame(st.cars);
    },
    update: function (c) {
      var st = c.ctx.view.state;
      if (st.trackId !== c.trackId) { c.trackId = st.trackId; c.track = paintTrack(st); }
      pushFrame(st.cars);
    },
    frame: function (c) {
      var st = c.ctx.view.state, g = c.marks.g, bike = st.kind === 'bike';
      st.cars.forEach(function (car) {
        if (!car.skid) return;
        var s = Math.sin(car.a), k = Math.cos(car.a);
        g.fillStyle = 'rgba(20,20,24,.3)';
        (bike ? [0] : [-6, 6]).forEach(function (off) {
          g.beginPath(); g.arc(car.x - k * 9 - s * off, car.y - s * 9 + k * off, 2.2, 0, 7); g.fill();
        });
      });
      pushFrame(st.cars);
    },
    key: function (c) {
      var k = c.keys;
      c.ctx.input({ u: (k.u ? 1 : 0) - (k.d ? 1 : 0), s: (k.r ? 1 : 0) - (k.l ? 1 : 0), b: !!k.fire });
    },
    draw: function (c) {
      var st = c.ctx.view.state, g = c.cv.g, t = blend(50), bike = st.kind === 'bike';
      g.drawImage(c.track, 0, 0, st.w, st.h);
      g.drawImage(c.marks.node, 0, 0, st.w, st.h);

      var order = st.cars.slice().sort(function (a, b) {
        return (a.place || 99) - (b.place || 99) || b.prog - a.prog;
      });
      var mine = st.cars[c.ctx.mySeat];
      var hud = st.trackName + ' — ' + st.laps + ' laps';
      if (mine) {
        hud = mine.place ? 'You finished ' + ORD[mine.place] + ' — best lap ' + lapTime(mine.best)
          : 'Lap ' + mine.lap + ' of ' + st.laps + ' — ' + ORD[order.indexOf(mine) + 1] +
            ' — this lap ' + (mine.lapMs / 1000).toFixed(1) + 's — best ' + lapTime(mine.best) +
            (mine.off ? ' — off the track' : '');
      }
      if (st.phase === 'race' && st.endsIn) hud += ' — race closes in ' + secondsLeft() + 's';
      text(c.hud, hud);

      c.now.list.forEach(function (car, i) {
        var old = c.was.list[i] || car, p = st.players[car.seat];
        var x = lerp(old.x, car.x, t), y = lerp(old.y, car.y, t), a = lerpAngle(old.a, car.a, t);
        g.save(); g.translate(x, y); g.rotate(a);
        (bike ? drawBike : drawCar)(g, p.colour, car.burn);
        g.restore();
        if (car.seat === c.ctx.mySeat) {
          g.strokeStyle = '#fff'; g.lineWidth = 2;
          g.beginPath(); g.arc(x, y, 21, 0, 7); g.stroke();
        }
      });

      // running order, top left
      g.font = '700 13px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillStyle = 'rgba(16,18,26,.72)';
      roundRect(g, 10, 10, 150, 12 + order.length * 20, 8); g.fill();
      order.forEach(function (car, i) {
        var p = st.players[car.seat], y = 26 + i * 20;
        g.fillStyle = p.colour; g.beginPath(); g.arc(24, y, 5.5, 0, 7); g.fill();
        g.fillStyle = car.seat === c.ctx.mySeat ? '#ffd84a' : '#fff';
        var name = p.name.length > 11 ? p.name.slice(0, 10) + '…' : p.name;
        g.fillText((i + 1) + '  ' + name, 36, y);
        g.textAlign = 'right';
        g.fillText(car.place ? 'done' : 'L' + car.lap, 150, y);
        g.textAlign = 'left';
      });

      if (mine && !mine.place) {                  // nitro tank, bottom left
        g.fillStyle = 'rgba(16,18,26,.72)'; roundRect(g, 10, st.h - 34, 170, 24, 8); g.fill();
        g.fillStyle = '#fff'; g.fillText('Nitro', 20, st.h - 22);
        g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(66, st.h - 27, 104, 10);
        g.fillStyle = mine.burn ? '#ffb020' : '#4fc3f7'; g.fillRect(66, st.h - 27, 104 * mine.boost / 100, 10);
      }

      if (c.ctx.view.phase === 'active' && st.phase === 'countdown') {
        bigText(g, st.w, st.h, String(secondsLeft() || 'Go'), st.trackName + ' — ' + st.laps + ' laps');
      }
    },
    banner: function (v, mine) {
      return mine === null ? v.state.trackName + ', ' + v.state.laps + ' laps.'
        : 'Up accelerates, down brakes, left and right steer (arrow keys or W A S D). Space fires the nitro. Stay on the tarmac.';
    },
    note: function (p, st) {
      var car = st.cars[p.seat];
      return car && car.place ? ORD[car.place] : 'lap ' + (car ? car.lap : 1);
    }
  };
  G.bike = G.race;

  // =================================================================
  // Trail bikes
  // =================================================================
  G.trails = {
    build: function (c) {
      var st = c.ctx.view.state;
      c.S = 10;
      c.cv = canvas(st.w * c.S, st.h * c.S);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(DPAD.concat([{ k: 'fire', label: 'Boost', text: 'Boost' }])));
      c.layer = canvas(st.w * c.S, st.h * c.S);   // the trails, painted once and added to
      G.trails.repaint(c);
    },
    cell: function (c, seat, x, y) {
      var g = c.layer.g, S = c.S, p = c.ctx.view.state.players[seat];
      g.fillStyle = p.colour; g.fillRect(x * S, y * S, S, S);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x * S + 3, y * S + 3, S - 6, S - 6);
    },
    repaint: function (c) {
      var st = c.ctx.view.state;
      c.layer.g.clearRect(0, 0, c.layer.w, c.layer.h);
      st.trails.forEach(function (trail, seat) {
        trail.forEach(function (p) { G.trails.cell(c, seat, p[0], p[1]); });
      });
    },
    update: function (c) { G.trails.repaint(c); },
    frame: function (c) {
      var st = c.ctx.view.state;
      st.fresh.forEach(function (f) {
        st.trails[f[0]].push([f[1], f[2]]);       // keep the full picture for a later repaint
        G.trails.cell(c, f[0], f[1], f[2]);
      });
    },
    key: function (c, k, down) {
      if (k === 'fire') c.ctx.input({ b: down });
      else if (down) c.ctx.input({ dir: k });
    },
    draw: function (c) {
      var st = c.ctx.view.state, g = c.cv.g, S = c.S, W = c.cv.w, H = c.cv.h;
      g.fillStyle = '#0c1120'; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(120,150,220,.1)'; g.lineWidth = 1;
      g.beginPath();
      for (var x = 0; x <= W; x += S * 5) { g.moveTo(x, 0); g.lineTo(x, H); }
      for (var y = 0; y <= H; y += S * 5) { g.moveTo(0, y); g.lineTo(W, y); }
      g.stroke();
      g.drawImage(c.layer.node, 0, 0, W, H);

      st.heads.forEach(function (b) {
        if (!b.alive) return;
        var cx = b.x * S + S / 2, cy = b.y * S + S / 2;
        g.fillStyle = '#fff'; g.strokeStyle = st.players[b.seat].colour; g.lineWidth = 3;
        g.beginPath(); g.arc(cx, cy, b.burn ? 8 : 6.5, 0, 7); g.fill(); g.stroke();
        if (b.seat === c.ctx.mySeat) {
          g.strokeStyle = '#fff'; g.lineWidth = 2;
          g.beginPath(); g.arc(cx, cy, 13, 0, 7); g.stroke();
        }
      });
      var mine = st.heads[c.ctx.mySeat];
      if (mine && mine.alive) {
        g.font = '700 13px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
        g.fillStyle = 'rgba(16,18,26,.72)'; roundRect(g, 10, H - 34, 170, 24, 8); g.fill();
        g.fillStyle = '#fff'; g.fillText('Boost', 20, H - 22);
        g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(70, H - 27, 100, 10);
        g.fillStyle = mine.burn ? '#ffb020' : '#4fc3f7'; g.fillRect(70, H - 27, mine.boost, 10);
      }
      if (c.ctx.view.phase !== 'active') return;
      if (st.phase === 'countdown') bigText(g, W, H, String(secondsLeft() || 'Go'), 'Round ' + st.round);
      else if (st.phase === 'roundEnd') bigText(g, W, H, 'Round over', 'Next round in ' + secondsLeft());
    },
    banner: function (v, mine) {
      return mine === null ? 'First to ' + v.state.target + ' rounds wins.'
        : 'Steer with the arrow keys or W A S D; hold space to boost. Every bike leaves a wall behind it — do not hit one.';
    },
    note: function (p) { return p.score + (p.score === 1 ? ' round' : ' rounds'); }
  };

  // =================================================================
  // Drag race
  // =================================================================
  var SHIFT_TEXT = { good: 'Good shift', early: 'Too early', late: 'Too late' };
  G.drag = {
    build: function (c) {
      var st = c.ctx.view.state;
      c.lane = 62; c.top = 70;
      c.cv = canvas(1000, c.top + st.players.length * c.lane + 112);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad([{ k: 'fire', label: 'Go or shift', text: 'Go / Shift' }]));
      on(c.cv.node, 'pointerdown', function (e) { e.preventDefault(); G.drag.key(c, 'fire', true); });
      pushFrame(st.cars);
    },
    update: function (c) { pushFrame(c.ctx.view.state.cars); },
    frame: function (c) { pushFrame(c.ctx.view.state.cars); },
    key: function (c, k, down) {
      if (down && (k === 'fire' || k === 'u') && c.ctx.mySeat !== null && c.ctx.view.phase === 'active') {
        c.ctx.input({ go: true });
      }
    },
    draw: function (c) {
      var st = c.ctx.view.state, g = c.cv.g, W = c.cv.w, H = c.cv.h, t = blend(50);
      var x0 = 70, x1 = 940, laneH = c.lane, top = c.top, n = st.players.length;
      g.fillStyle = '#8fc7e8'; g.fillRect(0, 0, W, top);
      g.fillStyle = '#4c9447'; g.fillRect(0, top - 14, W, 14);
      g.fillStyle = '#4a4e58'; g.fillRect(0, top, W, n * laneH);
      g.fillStyle = '#23252c'; g.fillRect(0, top + n * laneH, W, H - top - n * laneH);

      // the lights: amber while staging, green to go
      var green = st.phase === 'run' || st.phase === 'heatEnd' || st.phase === 'over';
      g.fillStyle = INK; roundRect(g, W / 2 - 62, 8, 124, 40, 10); g.fill();
      [-36, 0, 36].forEach(function (dx) {
        g.fillStyle = green ? '#3ddc68' : (st.phase === 'stage' ? '#ffb020' : '#555');
        g.beginPath(); g.arc(W / 2 + dx, 28, 11, 0, 7); g.fill();
      });
      g.font = '700 14px system-ui, sans-serif'; g.textBaseline = 'middle';
      g.fillStyle = INK; g.textAlign = 'left';
      g.fillText('Heat ' + st.heat + ' of ' + st.heats, 14, 28);
      g.textAlign = 'right';
      g.fillText(st.phase === 'stage' ? 'Wait for green…' : st.phase === 'run' ? (st.runMs / 1000).toFixed(1) + 's'
        : st.phase === 'heatEnd' ? 'Next heat in ' + secondsLeft() + 's' : '', W - 14, 28);

      for (var i = 0; i <= n; i++) {
        g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(0, top + i * laneH - 1, W, 2);
      }
      g.fillStyle = '#fff'; g.fillRect(x0 + 20, top, 4, n * laneH);
      for (var k = 0; k < n * laneH / 10; k++) {
        g.fillStyle = k % 2 ? '#fff' : INK; g.fillRect(x1 + 22, top + k * 10, 8, 10);
        g.fillStyle = k % 2 ? INK : '#fff'; g.fillRect(x1 + 30, top + k * 10, 8, 10);
      }

      c.now.list.forEach(function (car, i) {
        var old = c.was.list[i] || car, p = st.players[car.seat];
        var metres = old.x <= car.x ? lerp(old.x, car.x, t) : car.x;
        var x = x0 + metres / st.dist * (x1 - x0), y = top + i * laneH + laneH / 2 + 6;
        g.strokeStyle = INK; g.lineWidth = 2.2; g.fillStyle = p.colour;
        g.beginPath();
        g.moveTo(x - 34, y + 6); g.lineTo(x - 34, y - 4); g.lineTo(x - 20, y - 8); g.lineTo(x - 10, y - 18);
        g.lineTo(x + 8, y - 18); g.lineTo(x + 18, y - 8); g.lineTo(x + 34, y - 4); g.lineTo(x + 34, y + 6);
        g.closePath(); g.fill(); g.stroke();
        g.fillStyle = 'rgba(255,255,255,.75)';
        g.beginPath(); g.moveTo(x - 7, y - 15); g.lineTo(x + 6, y - 15); g.lineTo(x + 13, y - 8); g.lineTo(x - 14, y - 8); g.closePath(); g.fill();
        g.fillStyle = INK;
        [-20, 20].forEach(function (dx) { g.beginPath(); g.arc(x + dx, y + 7, 8, 0, 7); g.fill(); });
        g.fillStyle = '#c9ccd4';
        [-20, 20].forEach(function (dx) { g.beginPath(); g.arc(x + dx, y + 7, 3.2, 0, 7); g.fill(); });

        g.font = '700 13px system-ui, sans-serif'; g.textAlign = 'left'; g.fillStyle = '#fff';
        var label = p.name + (car.seat === c.ctx.mySeat ? ' (you)' : '');
        if (car.time) label += ' — ' + (car.time / 1000).toFixed(2) + 's, ' + ORD[car.place];
        else if (car.held) label += ' — jumped the start, held';
        else if (st.phase === 'run' && !car.launched) label += ' — on the line';
        g.fillText(label, 10, top + i * laneH + 12);
      });

      // my rev counter
      var mine = st.cars[c.ctx.mySeat], gy = top + n * laneH + 18;
      g.textAlign = 'left'; g.textBaseline = 'middle';
      if (!mine) {
        g.fillStyle = '#fff'; g.font = '700 15px system-ui, sans-serif';
        g.fillText('You are watching.', 20, gy + 26);
        return;
      }
      var bx = 130, bw = 620, bh = 30;
      g.fillStyle = '#fff'; g.font = '800 44px system-ui, sans-serif';
      g.fillText(String(mine.gear), 30, gy + 30);
      g.font = '700 13px system-ui, sans-serif'; g.fillText('gear', 62, gy + 40);
      g.fillStyle = '#0e0f13'; roundRect(g, bx - 4, gy + 10, bw + 8, bh + 8, 8); g.fill();
      g.fillStyle = '#3a3d47'; g.fillRect(bx, gy + 14, bw, bh);
      g.fillStyle = '#2f9e52'; g.fillRect(bx + bw * st.band[0] / 100, gy + 14, bw * (st.band[1] - st.band[0]) / 100, bh);
      g.fillStyle = '#b8342a'; g.fillRect(bx + bw * 0.97, gy + 14, bw * 0.03, bh);
      g.fillStyle = '#fff'; g.fillRect(bx + bw * mine.revs / 100 - 3, gy + 8, 6, bh + 12);
      g.fillStyle = '#fff'; g.font = '800 26px system-ui, sans-serif';
      g.fillText(mine.kmh + ' km/h', bx + bw + 26, gy + 30);
      g.font = '700 14px system-ui, sans-serif';
      var tip = mine.time ? 'Finished in ' + (mine.time / 1000).toFixed(2) + 's'
        : mine.held ? 'Too soon — held on the line'
        : st.phase === 'stage' ? 'Press space when the lights go green'
        : !mine.launched ? 'GO — press space'
        : mine.gear >= st.gears ? 'Top gear — hold on'
        : mine.revs >= 97 ? 'On the limiter — change up now'
        : mine.lastShift ? SHIFT_TEXT[mine.lastShift] + ' — shift again in the green'
        : 'Press space to change up when the needle is in the green';
      g.fillStyle = mine.lastShift === 'good' && !mine.time ? '#7be495' : '#fff';
      g.fillText(tip, bx, gy + 72);
    },
    banner: function (v, mine) {
      return mine === null ? 'Three heats over a quarter-mile.'
        : 'One button: space (or click the track). Launch on green, then change up each time the needle reaches the green band.';
    },
    note: function (p) { return p.score + ' pts'; }
  };

  // =================================================================
  // Pocket pool
  // =================================================================
  var BALLS = ['#ffffff', '#f2c318', '#2f6fd0', '#d8402f', '#7a3fb0', '#f07a1f',
    '#2c9a55', '#8a2f2f', '#22252d', '#e0569a', '#16a5a5'];
  var RAIL = 30;
  G.pool = {
    build: function (c) {
      var st = c.ctx.view.state;
      c.cv = canvas(st.w + 2 * RAIL, st.h + 2 * RAIL);
      c.root.appendChild(c.cv.node);
      c.seenShot = st.shot ? st.shot.n : 0;     // do not replay a shot already finished
      c.anim = null; c.aim = null;
      var cvn = c.cv.node;
      var aimAt = function (e) {
        var p = pointIn(c.cv, e);
        c.aim = { x: p.x - RAIL, y: p.y - RAIL };
      };
      on(cvn, 'pointermove', aimAt);
      on(cvn, 'pointerdown', function (e) { aimAt(e); e.preventDefault(); });
      on(cvn, 'pointerleave', function (e) { if (e.pointerType === 'mouse') c.aim = null; });
      on(cvn, 'pointerup', function (e) {
        aimAt(e);
        var shot = G.pool.aimed(c);
        if (shot) { c.ctx.act({ type: 'shoot', angle: shot.angle, power: shot.power }); c.aim = null; }
      });
    },
    /** The shot the pointer describes, when it is this player's turn to take one. */
    aimed: function (c) {
      var v = c.ctx.view, st = v.state;
      if (v.phase !== 'active' || st.turn !== c.ctx.mySeat || c.anim || !c.aim) return null;
      var cue = st.balls[0], dx = c.aim.x - cue.x, dy = c.aim.y - cue.y, d = Math.hypot(dx, dy);
      if (d < 6) return null;
      return { angle: Math.atan2(dy, dx), power: clamp(d / 330, 0.08, 1), cue: cue };
    },
    update: function (c) {
      var shot = c.ctx.view.state.shot;
      if (shot && shot.n !== c.seenShot) {
        c.seenShot = shot.n;
        c.anim = { frames: shot.frames, at: performance.now() };
      }
    },
    draw: function (c) {
      var st = c.ctx.view.state, g = c.cv.g, R = st.r;
      g.save();
      g.fillStyle = '#6a4326'; roundRect(g, 0, 0, c.cv.w, c.cv.h, 18); g.fill();
      g.strokeStyle = INK; g.lineWidth = 3; roundRect(g, 1.5, 1.5, c.cv.w - 3, c.cv.h - 3, 18); g.stroke();
      g.translate(RAIL, RAIL);
      g.fillStyle = '#1f7c4e'; g.fillRect(-8, -8, st.w + 16, st.h + 16);
      g.fillStyle = '#23875a'; g.fillRect(0, 0, st.w, st.h);
      g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(200, 0); g.lineTo(200, st.h); g.stroke();
      g.fillStyle = '#0c0d10';
      st.pockets.forEach(function (p) { g.beginPath(); g.arc(p[0], p[1], st.pocketR, 0, 7); g.fill(); });

      // where every ball is right now: mid-shot from the recorded path, otherwise at rest
      var pos = st.balls.map(function (b) { return b.in ? null : [b.x, b.y]; });
      if (c.anim) {
        var f = (performance.now() - c.anim.at) / (1000 / 30), fr = c.anim.frames;
        if (f >= fr.length - 1) c.anim = null;
        else {
          var a = fr[Math.floor(f)], b = fr[Math.floor(f) + 1], t = f - Math.floor(f);
          pos = st.balls.map(function (_b, i) {
            if (a[2 * i] < 0) return null;
            if (b[2 * i] < 0) return [a[2 * i], a[2 * i + 1]];
            return [lerp(a[2 * i], b[2 * i], t), lerp(a[2 * i + 1], b[2 * i + 1], t)];
          });
        }
      }

      var shot = G.pool.aimed(c);
      if (shot) {
        var len = 60 + shot.power * 300;
        g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 2; g.setLineDash([7, 7]);
        g.beginPath(); g.moveTo(shot.cue.x, shot.cue.y);
        g.lineTo(shot.cue.x + Math.cos(shot.angle) * len, shot.cue.y + Math.sin(shot.angle) * len);
        g.stroke(); g.setLineDash([]);
        // the cue, drawn back further the harder the shot
        var back = R + 8 + shot.power * 46;
        g.strokeStyle = INK; g.lineWidth = 7; g.lineCap = 'round';
        g.beginPath();
        g.moveTo(shot.cue.x - Math.cos(shot.angle) * back, shot.cue.y - Math.sin(shot.angle) * back);
        g.lineTo(shot.cue.x - Math.cos(shot.angle) * (back + 150), shot.cue.y - Math.sin(shot.angle) * (back + 150));
        g.stroke();
        g.strokeStyle = '#e2b871'; g.lineWidth = 4; g.stroke();
        g.lineCap = 'butt';
      }

      pos.forEach(function (p, i) {
        if (!p) return;
        g.fillStyle = 'rgba(0,0,0,.28)';
        g.beginPath(); g.arc(p[0] + 2.5, p[1] + 3, R, 0, 7); g.fill();
        g.fillStyle = BALLS[i % BALLS.length]; g.strokeStyle = INK; g.lineWidth = 1.8;
        g.beginPath(); g.arc(p[0], p[1], R, 0, 7); g.fill(); g.stroke();
        if (i) {
          g.fillStyle = '#fff'; g.beginPath(); g.arc(p[0], p[1], R * 0.5, 0, 7); g.fill();
          g.fillStyle = INK; g.font = '800 8px system-ui, sans-serif';
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(String(i), p[0], p[1] + 0.5);
        }
      });
      g.restore();

      if (shot) {
        g.fillStyle = INK; g.fillRect(RAIL, c.cv.h - 20, 160, 10);
        g.fillStyle = shot.power > 0.75 ? '#d8402f' : '#f2c318';
        g.fillRect(RAIL + 2, c.cv.h - 18, 156 * shot.power, 6);
      }
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.turn === mine) return 'Your shot. Point where the cue ball should go — further away hits harder — then click.';
      return v.seats[st.turn] ? 'Waiting for ' + v.seats[st.turn].name + '. ' + st.left + ' balls left.' : '';
    },
    note: function (p) { return p.score + (p.score === 1 ? ' ball' : ' balls'); }
  };

  // =================================================================
  // Carrom
  // =================================================================
  var COIN = { w: '#f6efdd', b: '#2c2c32', q: '#d8402f' };
  var FRAME = 26;
  G.carrom = {
    build: function (c) {
      var st = c.ctx.view.state;
      c.cv = canvas(st.size + 2 * FRAME, st.size + 2 * FRAME);
      c.root.appendChild(c.cv.node);

      // where along your line the striker sits
      c.slide = el('label', 'carrom-slide');
      c.slide.appendChild(el('span', null, 'Striker position'));
      c.pos = el('input');
      c.pos.type = 'range'; c.pos.min = 0; c.pos.max = 1000; c.pos.value = 500;
      c.slide.appendChild(c.pos);
      c.root.appendChild(c.slide);

      c.seenShot = st.shot ? st.shot.n : 0;
      c.anim = null; c.aim = null;
      var cvn = c.cv.node;
      var aimAt = function (e) {
        var p = pointIn(c.cv, e);
        c.aim = { x: p.x - FRAME, y: p.y - FRAME };
      };
      on(cvn, 'pointermove', aimAt);
      on(cvn, 'pointerdown', function (e) { aimAt(e); e.preventDefault(); });
      on(cvn, 'pointerleave', function (e) { if (e.pointerType === 'mouse') c.aim = null; });
      on(cvn, 'pointerup', function (e) {
        aimAt(e);
        var shot = G.carrom.aimed(c);
        if (!shot) return;
        c.ctx.act({ type: 'shoot', pos: shot.pos, angle: shot.angle, power: shot.power });
        c.aim = null;
      });
    },
    /** Where my striker sits, when it is my turn and nothing is moving. */
    striker: function (c) {
      var v = c.ctx.view, st = v.state, me = st.players[c.ctx.mySeat];
      if (v.phase !== 'active' || !me || st.turn !== c.ctx.mySeat || c.anim) return null;
      var t = c.pos.value / 1000, l = me.line;
      return { pos: t, x: lerp(l[0], l[2], t), y: lerp(l[1], l[3], t) };
    },
    aimed: function (c) {
      var s = G.carrom.striker(c);
      if (!s || !c.aim) return null;
      var dx = c.aim.x - s.x, dy = c.aim.y - s.y, d = Math.hypot(dx, dy);
      if (d < 8) return null;
      return { pos: s.pos, x: s.x, y: s.y, angle: Math.atan2(dy, dx), power: clamp(d / 300, 0.08, 1) };
    },
    update: function (c) {
      var v = c.ctx.view, shot = v.state.shot;
      if (shot && shot.n !== c.seenShot) {
        c.seenShot = shot.n;
        c.anim = { frames: shot.frames, at: performance.now() };
      }
      show(c.slide, v.phase === 'active' && v.state.turn === c.ctx.mySeat);
    },
    draw: function (c) {
      var st = c.ctx.view.state, g = c.cv.g, S = st.size, mid = S / 2;
      g.save();
      g.fillStyle = '#5a3a22'; roundRect(g, 0, 0, c.cv.w, c.cv.h, 16); g.fill();
      g.strokeStyle = INK; g.lineWidth = 3; roundRect(g, 1.5, 1.5, c.cv.w - 3, c.cv.h - 3, 16); g.stroke();
      g.translate(FRAME, FRAME);
      g.fillStyle = '#e8cf9e'; g.fillRect(0, 0, S, S);
      g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(0, 0, S, S);

      g.fillStyle = '#17181c';
      st.pockets.forEach(function (p) { g.beginPath(); g.arc(p[0], p[1], st.pocketR, 0, 7); g.fill(); });

      // each player's line, in their colour; the one to shoot is drawn heavier
      st.players.forEach(function (p) {
        var l = p.line, live = p.seat === st.turn;
        g.strokeStyle = live ? p.colour : 'rgba(90,58,34,.55)';
        g.lineWidth = live ? 5 : 2.5; g.lineCap = 'round';
        g.beginPath(); g.moveTo(l[0], l[1]); g.lineTo(l[2], l[3]); g.stroke();
        g.fillStyle = p.colour; g.strokeStyle = INK; g.lineWidth = 1.5;
        [[l[0], l[1]], [l[2], l[3]]].forEach(function (e) {
          g.beginPath(); g.arc(e[0], e[1], 7, 0, 7); g.fill(); g.stroke();
        });
      });
      g.lineCap = 'butt';
      g.strokeStyle = 'rgba(90,58,34,.6)'; g.lineWidth = 2;
      g.beginPath(); g.arc(mid, mid, 62, 0, 7); g.stroke();
      g.beginPath(); g.arc(mid, mid, 12, 0, 7); g.stroke();

      // coins and striker: mid-shot from the recorded path, otherwise at rest
      var pos = st.coins.map(function (k) { return k.in ? null : [k.x, k.y]; });
      var strikerPos = null;
      if (c.anim) {
        var f = (performance.now() - c.anim.at) / (1000 / 30), fr = c.anim.frames;
        if (f >= fr.length - 1) c.anim = null;
        else {
          var a = fr[Math.floor(f)], b = fr[Math.floor(f) + 1], t = f - Math.floor(f);
          var at = function (i) {
            if (a[2 * i] < 0) return null;
            if (b[2 * i] < 0) return [a[2 * i], a[2 * i + 1]];
            return [lerp(a[2 * i], b[2 * i], t), lerp(a[2 * i + 1], b[2 * i + 1], t)];
          };
          strikerPos = at(0);
          pos = st.coins.map(function (_k, i) { return at(i + 1); });
        }
      }

      var mine = G.carrom.striker(c), shot = G.carrom.aimed(c);
      if (shot) {
        var len = 50 + shot.power * 260;
        g.strokeStyle = 'rgba(27,29,36,.75)'; g.lineWidth = 2; g.setLineDash([7, 7]);
        g.beginPath(); g.moveTo(shot.x, shot.y);
        g.lineTo(shot.x + Math.cos(shot.angle) * len, shot.y + Math.sin(shot.angle) * len);
        g.stroke(); g.setLineDash([]);
      }
      var disc = function (p, r, fill, ring) {
        g.fillStyle = 'rgba(0,0,0,.22)';
        g.beginPath(); g.arc(p[0] + 2, p[1] + 2.5, r, 0, 7); g.fill();
        g.fillStyle = fill; g.strokeStyle = INK; g.lineWidth = 1.8;
        g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); g.stroke();
        g.strokeStyle = ring; g.lineWidth = 1.4;
        g.beginPath(); g.arc(p[0], p[1], r * 0.58, 0, 7); g.stroke();
      };
      pos.forEach(function (p, i) {
        if (!p) return;
        var kind = st.coins[i].kind;
        disc(p, st.coinR, COIN[kind], kind === 'b' ? 'rgba(255,255,255,.4)' : 'rgba(27,29,36,.4)');
      });
      if (strikerPos) disc(strikerPos, st.strikerR, '#4f8fd6', 'rgba(255,255,255,.7)');
      else if (mine) disc([mine.x, mine.y], st.strikerR, '#4f8fd6', 'rgba(255,255,255,.7)');
      g.restore();

      if (shot) {
        g.fillStyle = INK; g.fillRect(FRAME, c.cv.h - 18, 160, 10);
        g.fillStyle = shot.power > 0.75 ? '#d8402f' : '#f2c318';
        g.fillRect(FRAME + 2, c.cv.h - 16, 156 * shot.power, 6);
      }
    },
    banner: function (v, mine) {
      var st = v.state, queen = st.queenWith === st.turn ? ' The queen needs covering.' : '';
      if (st.turn === mine) {
        return 'Your shot. Slide the striker along your line, point where it should go — further away hits harder — then click.' + queen;
      }
      return v.seats[st.turn] ? 'Waiting for ' + v.seats[st.turn].name + '. ' + st.left + ' coins left.' + queen : '';
    },
    note: function (p) { return p.score + ' pts'; }
  };

  // =================================================================
  // Draw and guess
  // =================================================================
  var pen = { turnId: null, strokes: [] };   // outlives the screen, so pop-out and rejoin keep the picture
  var PEN_COLOURS = ['#1d1d1f', '#d8402f', '#f07a1f', '#f2c318', '#2c9a55', '#2f6fd0', '#7a3fb0', '#8a5a34', '#ffffff'];
  var PEN_SIZES = [4, 9, 20];

  function strokeSegment(g, s, from) {
    var p = s.pts, X = 0.8, Y = 0.6;
    g.strokeStyle = g.fillStyle = s.c; g.lineWidth = s.w; g.lineCap = g.lineJoin = 'round';
    if (p.length === 2) { g.beginPath(); g.arc(p[0] * X, p[1] * Y, s.w / 2, 0, 7); g.fill(); return; }
    var i = Math.max(0, (from || 0) - 2);
    g.beginPath(); g.moveTo(p[i] * X, p[i + 1] * Y);
    for (i += 2; i < p.length; i += 2) g.lineTo(p[i] * X, p[i + 1] * Y);
    g.stroke();
  }
  function repaint() {
    if (!cur || cur.game !== 'draw') return;
    var g = cur.cv.g;
    g.fillStyle = '#fffdf7'; g.fillRect(0, 0, 800, 600);
    pen.strokes.forEach(function (s) { strokeSegment(g, s, 0); });
  }

  G.draw = {
    build: function (c) {
      var head = el('div', 'party-head');
      c.word = el('div', 'dg-word');
      c.meta = el('div', 'party-meta');
      head.appendChild(c.word); head.appendChild(c.meta);
      c.root.appendChild(head);

      c.choices = el('div', 'dg-choices');
      c.root.appendChild(c.choices);

      c.cv = canvas(800, 600, 'dg-paper');
      c.root.appendChild(c.cv.node);

      // pen tools, for the artist
      c.tools = el('div', 'dg-tools');
      c.colour = PEN_COLOURS[0]; c.size = PEN_SIZES[1];
      PEN_COLOURS.forEach(function (col) {
        var b = el('button', 'dg-swatch' + (col === c.colour ? ' is-active' : ''));
        b.type = 'button'; b.style.background = col;
        b.setAttribute('aria-label', col === '#ffffff' ? 'Eraser' : 'Colour ' + col);
        b.title = col === '#ffffff' ? 'Eraser' : '';
        b.addEventListener('click', function () {
          c.colour = col;
          c.tools.querySelectorAll('.dg-swatch').forEach(function (x) { x.classList.toggle('is-active', x === b); });
        });
        c.tools.appendChild(b);
      });
      PEN_SIZES.forEach(function (size) {
        var b = el('button', 'dg-size' + (size === c.size ? ' is-active' : ''));
        b.type = 'button'; b.setAttribute('aria-label', 'Pen width ' + size);
        var dot = el('i'); dot.style.width = dot.style.height = Math.min(22, size + 2) + 'px';
        b.appendChild(dot);
        b.addEventListener('click', function () {
          c.size = size;
          c.tools.querySelectorAll('.dg-size').forEach(function (x) { x.classList.toggle('is-active', x === b); });
        });
        c.tools.appendChild(b);
      });
      var clear = el('button', 'btn btn-small', 'Clear page');
      clear.type = 'button';
      clear.addEventListener('click', function () { c.ctx.act({ type: 'clear' }); });
      c.tools.appendChild(clear);
      c.root.appendChild(c.tools);

      // guess box, for everyone else
      c.form = el('form', 'party-form');
      c.guess = el('input');
      c.guess.maxLength = 40; c.guess.placeholder = 'Type your guess'; c.guess.autocomplete = 'off';
      var send = el('button', 'btn btn-primary', 'Guess');
      send.type = 'submit';
      c.form.appendChild(c.guess); c.form.appendChild(send);
      c.form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!c.guess.value.trim()) return;
        c.ctx.act({ type: 'guess', text: c.guess.value });
        c.guess.value = '';
      });
      c.root.appendChild(c.form);

      // drawing
      var line = null, queue = [], timer = null;
      var canDraw = function () {
        var v = c.ctx.view;
        return v.phase === 'active' && v.state.phase === 'draw' && v.state.turn === c.ctx.mySeat;
      };
      var at = function (e) {
        var p = pointIn(c.cv, e);
        return [clamp(Math.round(p.x / 0.8), 0, 1000), clamp(Math.round(p.y / 0.6), 0, 1000)];
      };
      var flush = function () {
        timer = null;
        if (queue.length) { c.ctx.input({ t: 'p', pts: queue }); queue = []; }
      };
      on(c.cv.node, 'pointerdown', function (e) {
        if (!canDraw()) return;
        e.preventDefault();
        c.cv.node.setPointerCapture(e.pointerId);
        var p = at(e);
        line = { c: c.colour, w: c.size, pts: p.slice() };
        pen.strokes.push(line);
        strokeSegment(c.cv.g, line, 0);
        c.ctx.input({ t: 's', c: line.c, w: line.w, x: p[0], y: p[1] });
      });
      on(c.cv.node, 'pointermove', function (e) {
        if (!line) return;
        var p = at(e), n = line.pts.length;
        if (p[0] === line.pts[n - 2] && p[1] === line.pts[n - 1]) return;
        line.pts.push(p[0], p[1]); queue.push(p[0], p[1]);
        strokeSegment(c.cv.g, line, n);
        if (!timer) timer = setTimeout(flush, 45);
      });
      var end = function () { if (line) { line = null; flush(); } };
      on(c.cv.node, 'pointerup', end);
      on(c.cv.node, 'pointercancel', end);
      repaint();
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, me = c.ctx.mySeat;
      if (st.turnId !== pen.turnId) { pen = { turnId: st.turnId, strokes: [] }; repaint(); }
      var artist = v.seats[st.turn] ? v.seats[st.turn].name : 'Someone';
      var iDraw = st.turn === me && v.phase === 'active';

      c.word.classList.toggle('is-mask', v.phase === 'active' && st.phase === 'draw' && !st.word);
      if (v.phase === 'over') text(c.word, 'Finished');
      else if (st.phase === 'choose') text(c.word, iDraw ? 'Pick a word to draw' : artist + ' is choosing a word');
      else if (st.word) text(c.word, st.word);
      else text(c.word, st.mask.split('').join(' '));

      c.choices.textContent = '';
      (st.choices || []).forEach(function (w, i) {
        var b = el('button', 'btn btn-primary', w);
        b.type = 'button';
        b.addEventListener('click', function () { c.ctx.act({ type: 'pick', index: i }); });
        c.choices.appendChild(b);
      });
      show(c.choices, !!(st.choices && v.phase === 'active'));
      show(c.tools, iDraw && st.phase === 'draw');
      c.cv.node.classList.toggle('can-draw', iDraw && st.phase === 'draw');
      var mine = st.players[me];
      show(c.form, v.phase === 'active' && st.phase === 'draw' && me !== null && !iDraw && !(mine && mine.guessed));
    },
    draw: function (c) {
      var v = c.ctx.view, st = v.state;
      var meta = 'Drawing ' + st.turnNo + ' of ' + st.turns;
      if (v.phase === 'active') {
        meta += st.phase === 'reveal' ? ' — next in ' + secondsLeft() + 's' : ' — ' + secondsLeft() + 's left';
      }
      text(c.meta, meta);
    },
    relay: function (m) {
      if (m.t === 'sync') { pen = { turnId: m.turnId, strokes: m.strokes || [] }; return repaint(); }
      if (m.turnId !== pen.turnId) pen = { turnId: m.turnId, strokes: [] };
      if (m.t === 'clear') { pen.strokes = []; return repaint(); }
      var live = cur && cur.game === 'draw';
      if (m.t === 's') {
        var s = { c: m.c, w: m.w, pts: [m.x, m.y] };
        pen.strokes.push(s);
        if (live) strokeSegment(cur.cv.g, s, 0);
      } else if (m.t === 'p' && pen.strokes.length) {
        var last = pen.strokes[pen.strokes.length - 1], n = last.pts.length;
        Array.prototype.push.apply(last.pts, m.pts);
        if (live) strokeSegment(cur.cv.g, last, n);
      }
    },
    banner: function (v, mine) {
      var st = v.state, artist = v.seats[st.turn] ? v.seats[st.turn].name : '';
      if (st.phase === 'reveal') return 'The word was "' + st.word + '".';
      if (st.turn === mine) return st.phase === 'choose' ? 'Your turn to draw — pick a word.' : 'Draw it. No letters or numbers.';
      if (st.phase === 'choose') return artist + ' is choosing.';
      var me = st.players[mine];
      return me && me.guessed ? 'You got it. Waiting for the others.' : 'Guess what ' + artist + ' is drawing.';
    },
    note: function (p) { return p.score + ' pts' + (p.guessed ? ' · got it' : ''); }
  };

  // =================================================================
  // Quiz
  // =================================================================
  function timerBar(c) {
    c.bar = el('div', 'party-timer');
    c.barFill = el('i');
    c.bar.appendChild(c.barFill);
    return c.bar;
  }
  function runBar(c, total, running) {
    var left = running && c.deadline ? clamp((c.deadline - performance.now()) / total, 0, 1) : 0;
    c.barFill.style.width = (left * 100).toFixed(1) + '%';
    c.barFill.classList.toggle('is-low', left < 0.25);
  }

  G.quiz = {
    build: function (c) {
      var head = el('div', 'party-head');
      c.count = el('div', 'party-meta');
      c.status = el('div', 'party-meta');
      head.appendChild(c.count); head.appendChild(c.status);
      c.root.appendChild(head);
      c.root.appendChild(timerBar(c));
      c.question = el('h3', 'quiz-question');
      c.root.appendChild(c.question);
      c.options = el('div', 'quiz-options');
      c.root.appendChild(c.options);
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, me = c.ctx.mySeat;
      var reveal = st.correct !== null;
      text(c.count, 'Question ' + st.number + ' of ' + st.total);
      var answered = st.players.filter(function (p) { return p.answered; }).length;
      text(c.status, reveal ? 'Answer' : answered + ' of ' + st.players.length + ' answered');
      text(c.question, st.question);

      c.options.textContent = '';
      st.options.forEach(function (opt, i) {
        var b = el('button', 'quiz-option');
        b.type = 'button';
        b.appendChild(el('span', 'quiz-letter', 'ABCD'[i]));
        b.appendChild(el('span', 'quiz-text', opt));
        if (st.yourChoice === i) b.classList.add('is-picked');
        if (reveal) {
          if (i === st.correct) b.classList.add('is-right');
          else if (st.yourChoice === i) b.classList.add('is-wrong');
          var who = st.players.filter(function (p) { return p.choice === i; })
            .map(function (p) { return p.name; });
          if (who.length) b.appendChild(el('span', 'quiz-who', who.join(', ')));
        }
        b.disabled = reveal || me === null || st.yourChoice !== null || v.phase !== 'active';
        b.addEventListener('click', function () { c.ctx.act({ type: 'answer', choice: i }); });
        c.options.appendChild(b);
      });
    },
    draw: function (c) {
      var v = c.ctx.view;
      runBar(c, v.state.answerMs, v.phase === 'active' && v.state.phase === 'question');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.correct !== null) {
        var me = st.players[mine];
        if (!me) return 'The answer was ' + st.options[st.correct] + '.';
        return me.gained ? 'Right — ' + me.gained + ' points.' : 'The answer was ' + st.options[st.correct] + '.';
      }
      if (mine === null) return 'You are watching.';
      return st.yourChoice !== null ? 'Locked in. Waiting for the others.' : 'Pick an answer — faster is worth more.';
    },
    note: function (p) { return p.score + ' pts' + (p.answered ? ' · answered' : ''); }
  };

  // =================================================================
  // Anagram race
  // =================================================================
  function tiles(box, word, cls) {
    box.textContent = '';
    word.split('').forEach(function (ch) {
      box.appendChild(el('span', 'tile' + (cls ? ' ' + cls : '') + (ch === '_' ? ' is-blank' : ''), ch === '_' ? '' : ch));
    });
  }
  function wordForm(c, placeholder, label, send) {
    c.form = el('form', 'party-form');
    c.guess = el('input');
    c.guess.maxLength = 20; c.guess.placeholder = placeholder; c.guess.autocomplete = 'off';
    c.guess.setAttribute('autocapitalize', 'off'); c.guess.spellcheck = false;
    var b = el('button', 'btn btn-primary', label);
    b.type = 'submit';
    c.form.appendChild(c.guess); c.form.appendChild(b);
    c.form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!c.guess.value.trim()) return;
      send(c.guess.value);
      c.guess.value = '';
    });
    return c.form;
  }

  G.anagram = {
    build: function (c) {
      var head = el('div', 'party-head');
      c.count = el('div', 'party-meta');
      c.status = el('div', 'party-meta');
      head.appendChild(c.count); head.appendChild(c.status);
      c.root.appendChild(head);
      c.root.appendChild(timerBar(c));
      c.tiles = el('div', 'tiles');
      c.root.appendChild(c.tiles);
      c.answer = el('p', 'party-answer');
      c.root.appendChild(c.answer);
      c.root.appendChild(wordForm(c, 'Unscramble the word', 'Answer', function (t) {
        c.ctx.act({ type: 'guess', text: t });
      }));
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, me = c.ctx.mySeat;
      var reveal = st.phase === 'reveal' || v.phase === 'over';
      text(c.count, 'Word ' + st.number + ' of ' + st.total);
      var solved = st.players.filter(function (p) { return p.solved; }).length;
      text(c.status, solved + ' of ' + st.players.length + ' solved');
      tiles(c.tiles, (st.letters || '').toUpperCase());
      text(c.answer, st.word ? (reveal ? 'It was ' : 'You solved it: ') + st.word.toUpperCase() : '');
      show(c.form, v.phase === 'active' && !reveal && me !== null && !st.word);
    },
    draw: function (c) {
      var v = c.ctx.view;
      runBar(c, v.state.solveMs, v.phase === 'active' && v.state.phase === 'solve');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.phase === 'reveal') return 'Next word coming up.';
      if (mine === null) return 'You are watching.';
      return st.word ? 'Solved. Waiting for the others.' : 'Rearrange the letters into a word. First in scores most.';
    },
    note: function (p) { return p.score + ' pts' + (p.solved ? ' · solved' : ''); }
  };

  // =================================================================
  // Hangman
  // =================================================================
  var GALLOWS = '<svg viewBox="0 0 120 130" class="hm-art" aria-hidden="true">' +
    '<g fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M10 124h70M28 124V8h50v14"/><path d="M28 30 48 8" stroke-width="4"/>' +
    '<circle class="hm-p" cx="78" cy="34" r="12"/><path class="hm-p" d="M78 46v34"/>' +
    '<path class="hm-p" d="M78 54 62 68"/><path class="hm-p" d="M78 54 94 68"/>' +
    '<path class="hm-p" d="M78 80 64 102"/><path class="hm-p" d="M78 80 92 102"/></g></svg>';

  G.hangman = {
    build: function (c) {
      var head = el('div', 'party-head');
      c.count = el('div', 'party-meta');
      c.status = el('div', 'party-meta');
      head.appendChild(c.count); head.appendChild(c.status);
      c.root.appendChild(head);

      var row = el('div', 'hm-row');
      c.art = el('div', 'hm-gallows');
      c.art.innerHTML = GALLOWS;
      row.appendChild(c.art);
      c.tiles = el('div', 'tiles');
      row.appendChild(c.tiles);
      c.root.appendChild(row);

      c.last = el('p', 'party-answer');
      c.root.appendChild(c.last);
      c.keys26 = el('div', 'hm-keys');
      c.root.appendChild(c.keys26);
      c.root.appendChild(wordForm(c, 'Or guess the whole word', 'Guess word', function (t) {
        c.ctx.act({ type: 'word', text: t });
      }));
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, mine = st.turn === c.ctx.mySeat && v.phase === 'active';
      text(c.count, 'Word ' + st.number + ' of ' + st.total);
      text(c.status, (st.maxMisses - st.misses) + ' wrong guesses left');
      c.art.querySelectorAll('.hm-p').forEach(function (part, i) {
        part.style.visibility = i < st.misses ? 'visible' : 'hidden';
      });
      tiles(c.tiles, st.mask.toUpperCase());
      text(c.last, st.lastWord ? 'Last word: ' + st.lastWord.toUpperCase() : '');

      c.keys26.textContent = '';
      'abcdefghijklmnopqrstuvwxyz'.split('').forEach(function (ch) {
        var b = el('button', 'hm-key', ch.toUpperCase());
        b.type = 'button';
        var used = st.tried.indexOf(ch) >= 0;
        if (used) b.classList.add(st.mask.indexOf(ch) >= 0 ? 'is-hit' : 'is-miss');
        b.disabled = used || !mine;
        b.addEventListener('click', function () { c.ctx.act({ type: 'letter', letter: ch }); });
        c.keys26.appendChild(b);
      });
      show(c.form, mine);
      show(c.keys26, v.phase === 'active');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.turn === mine) return 'Your turn — pick a letter, or guess the whole word.';
      return v.seats[st.turn] ? 'Waiting for ' + v.seats[st.turn].name + '…' : '';
    },
    note: function (p) { return p.score + ' pts'; }
  };

  // ------------------------------------------------------------ mounting
  function unmount() {
    if (!cur) return;
    cancelAnimationFrame(cur.raf);
    cur.off.forEach(function (fn) { fn(); });
    cur = null;
  }

  function mount(ctx) {
    unmount();
    ctx.stage.textContent = '';
    var root = el('div', 'arcade arcade-' + ctx.view.game);
    ctx.stage.appendChild(root);
    cur = {
      game: ctx.view.game, table: ctx.view.id, root: root, doc: ctx.stage.ownerDocument,
      ctx: ctx, keys: {}, off: [], raf: 0, deadline: 0
    };
    var g = G[cur.game];
    g.build(cur);
    if (g.key) bindKeys();
    var loop = function () {
      if (!cur || cur.root !== root) return;
      if (g.draw) g.draw(cur);
      cur.raf = requestAnimationFrame(loop);
    };
    cur.raf = requestAnimationFrame(loop);
  }

  function results(view) {
    var old = cur.root.querySelector('.arcade-results');
    if (old) old.remove();
    if (view.phase !== 'over' || !view.result) return;
    var box = el('div', 'arcade-results');
    box.appendChild(el('h3', null, 'Final result'));
    var list = el('ol');
    view.result.standings.forEach(function (s) {
      var li = el('li');
      li.appendChild(el('span', 'ar-place', String(s.place)));
      li.appendChild(el('span', 'ar-name', s.name));
      var p = view.state.players[s.seat];
      li.appendChild(el('span', 'ar-score', p ? G[view.game].note(p, view.state) : ''));
      list.appendChild(li);
    });
    box.appendChild(list);
    cur.root.insertBefore(box, cur.root.firstChild);
  }

  function stamp(state) {
    cur.deadline = state.endsIn ? performance.now() + state.endsIn : 0;
  }

  window.Arcade = {
    has: function (game) { return !!G[game]; },

    /** Register a screen from another file. See arcade-board.js. */
    add: function (id, screen) { G[id] = screen; },

    /* The same building blocks the screens above are made of, so a screen in
       another file looks and behaves like one in this one. */
    kit: {
      el: el, on: on, text: text, show: show, canvas: canvas, pointIn: pointIn,
      clamp: clamp, lerp: lerp, lerpAngle: lerpAngle, INK: INK,
      bigText: bigText, roundRect: roundRect, clock: clock, secondsLeft: secondsLeft,
      pad: pad, DPAD: DPAD, pushFrame: pushFrame, blend: blend,
      timerBar: timerBar, runBar: runBar, tiles: tiles, wordForm: wordForm,
      now: function () { return cur; }
    },

    /** Show the game. Called on every full state; rebuilds only when it has to. */
    render: function (ctx) {
      var stale = !cur || cur.game !== ctx.view.game || cur.table !== ctx.view.id ||
        cur.root.parentNode !== ctx.stage || cur.doc !== ctx.stage.ownerDocument;
      if (stale) mount(ctx); else cur.ctx = ctx;
      stamp(ctx.view.state);
      G[cur.game].update(cur);
      results(ctx.view);
    },

    /** A small update between full states — positions only. */
    frame: function (view) {
      if (!cur || cur.game !== view.game) return;
      stamp(view.state);
      if (G[cur.game].frame) G[cur.game].frame(cur);
    },

    relay: function (msg) {
      if (msg && G.draw.relay) G.draw.relay(msg);
    },

    banner: function (view, mySeat) {
      if (!view.state) return '';
      return G[view.game].banner(view, mySeat);
    },

    /** The short text beside a player's name in the seat strip. */
    note: function (view, seat) {
      var p = view.state && view.state.players[seat];
      return p ? { colour: p.colour, text: G[view.game].note(p, view.state) } : null;
    },

    unmount: unmount
  };
})();
