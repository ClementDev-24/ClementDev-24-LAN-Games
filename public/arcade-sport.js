/* Screens for the third set: mini golf, curling, blob arena and Go.

   Each field is painted from its real material: mown turf and timber rails,
   pebbled ice and granite, a lit pond under a microscope, a kaya board with
   slate and shell. Static parts are painted once into an offscreen canvas;
   each animation frame only adds what moves. Decorative motion stops when
   the system asks for reduced motion. They register with arcade.js through
   Arcade.add, like arcade-live.js. */
(function () {
  'use strict';
  var K = window.Arcade.kit;
  var el = K.el, on = K.on, text = K.text, show = K.show, canvas = K.canvas, pointIn = K.pointIn,
    clamp = K.clamp, lerp = K.lerp, INK = K.INK, roundRect = K.roundRect, pad = K.pad, DPAD = K.DPAD;

  var STILL = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var TAU = Math.PI * 2;

  // ------------------------------------------------------------ helpers
  var nameOf = function (v, seat) { return (v.seats[seat] || {}).name || ''; };
  var sfx = function (name) { if (window.Sfx) { try { window.Sfx.play(name); } catch (e) { /* quiet */ } } };

  /** An offscreen canvas painted at `scale` device pixels per unit. */
  function off(w, h, scale) {
    var node = document.createElement('canvas');
    node.width = Math.ceil(w * scale); node.height = Math.ceil(h * scale);
    var g = node.getContext('2d');
    g.scale(scale, scale);
    return { node: node, g: g, w: w, h: h };
  }
  /** Small seeded random numbers, so a texture looks the same on every screen and every redraw. */
  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function rgb(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mix(a, b, t) {
    var x = rgb(a), y = rgb(b);
    return 'rgb(' + Math.round(lerp(x[0], y[0], t)) + ',' + Math.round(lerp(x[1], y[1], t)) + ',' + Math.round(lerp(x[2], y[2], t)) + ')';
  }
  var shade = function (hex, t) { return t >= 0 ? mix(hex, '#ffffff', t) : mix(hex, '#000000', -t); };
  function alpha(hex, a) { var c = rgb(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function path(g, pts) {
    g.beginPath();
    pts.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
    g.closePath();
  }
  function head(c) {
    var h = el('div', 'party-head');
    c.left = el('div', 'party-meta');
    c.right = el('div', 'party-meta');
    h.appendChild(c.left); h.appendChild(c.right);
    c.root.appendChild(h);
  }
  /** Text with a dark edge, readable on any field. */
  function label(g, str, x, y, size, colour, align) {
    g.font = '800 ' + size + 'px system-ui, sans-serif';
    g.textAlign = align || 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = Math.max(2.5, size / 4.5); g.strokeStyle = 'rgba(14,16,22,.85)';
    g.strokeText(str, x, y);
    g.fillStyle = colour || '#fff'; g.fillText(str, x, y);
  }

  // ---------------------------------------------------------- particles
  /* One small system for every screen: sparks, droplets, rings and words. */
  function burst(list, x, y, n, opts) {
    for (var i = 0; i < n; i++) {
      var a = (opts.angle !== undefined ? opts.angle : 0) + (opts.spread !== undefined ? (Math.random() - 0.5) * opts.spread : Math.random() * TAU);
      var sp = opts.speed * (0.45 + Math.random() * 0.75);
      list.push({
        kind: opts.kind || 'dot', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        grav: opts.grav || 0, drag: opts.drag || 2.2, life: opts.life * (0.7 + Math.random() * 0.5), age: 0,
        size: opts.size * (0.6 + Math.random() * 0.7), colour: opts.colours[i % opts.colours.length]
      });
    }
  }
  function ring(list, x, y, colour, to, life, width) {
    list.push({ kind: 'ring', x: x, y: y, vx: 0, vy: 0, grav: 0, drag: 0, life: life, age: 0, size: to, colour: colour, width: width || 2.5 });
  }
  function words(list, x, y, str, colour, size) {
    list.push({ kind: 'text', x: x, y: y, vx: 0, vy: -26, grav: 0, drag: 0.6, life: 1.6, age: 0, size: size || 18, colour: colour, str: str });
  }
  function drawFx(g, list, dt) {
    for (var i = list.length - 1; i >= 0; i--) {
      var p = list[i];
      p.age += dt;
      if (p.age >= p.life) { list.splice(i, 1); continue; }
      var k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k + p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      var t = p.age / p.life;
      g.globalAlpha = 1 - t * t;
      if (p.kind === 'ring') {
        g.strokeStyle = p.colour; g.lineWidth = p.width * (1 - t);
        g.beginPath(); g.arc(p.x, p.y, p.size * Math.sqrt(t), 0, TAU); g.stroke();
      } else if (p.kind === 'text') {
        label(g, p.str, p.x, p.y, p.size * (t < 0.15 ? 0.7 + t * 2 : 1), p.colour);
      } else if (p.kind === 'spark') {
        g.strokeStyle = p.colour; g.lineWidth = p.size * (1 - t) + 0.4; g.lineCap = 'round';
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); g.stroke();
      } else {
        g.fillStyle = p.colour;
        g.beginPath(); g.arc(p.x, p.y, Math.max(0.3, p.size * (1 - t * 0.6)), 0, TAU); g.fill();
      }
    }
    g.globalAlpha = 1; g.lineCap = 'butt';
  }
  /** Seconds since the last call for this screen, capped so a hidden tab does not jump. */
  function tickOf(c) {
    var now = performance.now(), dt = c.lastT ? (now - c.lastT) / 1000 : 0;
    c.lastT = now;
    return Math.min(dt, 0.05);
  }

  // =================================================================
  // Mini Golf
  // =================================================================
  var GOLF = {
    turf: '#4aa257', turfDark: '#3f9149', rough: '#1d3a24', timber: '#8a5a33', timberDark: '#5b3a20',
    sand: '#e4c987', water: '#2f86c9', waterDeep: '#1c5a96', flag: '#e0453a'
  };
  var SCORE_NAMES = { '-3': 'Albatross!', '-2': 'Eagle!', '-1': 'Birdie!', 0: 'Par', 1: 'Bogey', 2: 'Double bogey' };
  var golfName = function (strokes, par) { return strokes === 1 ? 'Hole in one!' : SCORE_NAMES[strokes - par] || strokes + ' strokes'; };

  function insidePoly(poly, x, y) {
    var hit = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }

  /** Wood with grain and a lit top edge: rails and the blocks inside the course. */
  function timberFill(g, pts, R) {
    g.save();
    path(g, pts); g.fillStyle = GOLF.timber; g.fill();
    g.clip();
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    pts.forEach(function (p) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); });
    var vertical = maxY - minY > maxX - minX;
    g.strokeStyle = 'rgba(60,34,14,.35)'; g.lineWidth = 0.9;
    for (var k = 0; k < 26; k++) {
      var off0 = R() * (vertical ? maxX - minX : maxY - minY);
      g.beginPath();
      for (var s = 0; s <= 1.0001; s += 0.05) {
        var a = (vertical ? minY : minX) + s * (vertical ? maxY - minY : maxX - minX);
        var b = (vertical ? minX : minY) + off0 + Math.sin(s * 9 + k) * 1.4;
        if (vertical) { if (s) g.lineTo(b, a); else g.moveTo(b, a); } else if (s) g.lineTo(a, b); else g.moveTo(a, b);
      }
      g.stroke();
    }
    g.strokeStyle = 'rgba(255,214,160,.45)'; g.lineWidth = 3;
    g.translate(-1.2, -1.2); path(g, pts); g.stroke();
    g.restore();
    path(g, pts); g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke();
  }

  /** Everything on the hole that never moves, painted once. */
  function paintHole(v) {
    var st = v.state, cs = st.course, W = st.w, H = st.h;
    var o = off(W, H, 2), g = o.g, R = rng(1013 + st.hole * 7919);

    // the garden around the course
    var bg = g.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, W * 0.7);
    bg.addColorStop(0, '#2a4d31'); bg.addColorStop(1, '#152b1b');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    for (var i = 0; i < 1600; i++) {
      g.fillStyle = R() < 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.09)';
      g.fillRect(R() * W, R() * H, 1, 2.2 + R() * 1.5);
    }
    for (var s = 0; s < 40; s++) {                   // shrubs and a few flowers where the course is not
      var sx = R() * W, sy = R() * H, sr = 9 + R() * 16;
      if (insidePoly(cs.course, sx, sy) || cs.course.some(function (p, j) {
        var q = cs.course[(j + 1) % cs.course.length];
        var dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy;
        var t = l2 ? clamp(((sx - p[0]) * dx + (sy - p[1]) * dy) / l2, 0, 1) : 0;
        return Math.hypot(sx - p[0] - dx * t, sy - p[1] - dy * t) < sr + 14;
      })) continue;
      g.fillStyle = 'rgba(0,0,0,.28)';
      g.beginPath(); g.ellipse(sx + 4, sy + 5, sr, sr * 0.8, 0, 0, TAU); g.fill();
      for (var lobe = 0; lobe < 5; lobe++) {
        var la = lobe / 5 * TAU + R(), lx = sx + Math.cos(la) * sr * 0.45, ly = sy + Math.sin(la) * sr * 0.45;
        var lg = g.createRadialGradient(lx - sr * 0.2, ly - sr * 0.25, 1, lx, ly, sr * 0.7);
        lg.addColorStop(0, '#4f8f45'); lg.addColorStop(1, '#244d27');
        g.fillStyle = lg; g.beginPath(); g.arc(lx, ly, sr * 0.62, 0, TAU); g.fill();
      }
      if (R() < 0.5) {
        var fc = ['#f6d45a', '#ff8fbf', '#ffffff', '#c58cff'][Math.floor(R() * 4)];
        for (var f = 0; f < 6; f++) {
          g.fillStyle = fc;
          g.beginPath(); g.arc(sx + (R() - 0.5) * sr * 1.3, sy + (R() - 0.5) * sr * 1.1, 1.6, 0, TAU); g.fill();
        }
      }
    }

    // timber rail: drawn wide on the edge, then the turf covers its inner half
    g.save();
    g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 14; g.shadowOffsetY = 5;
    path(g, cs.course); g.lineJoin = 'round';
    g.strokeStyle = INK; g.lineWidth = 31; g.stroke();
    g.restore();
    path(g, cs.course); g.lineJoin = 'round';
    g.strokeStyle = GOLF.timberDark; g.lineWidth = 28; g.stroke();
    g.strokeStyle = GOLF.timber; g.lineWidth = 22; g.stroke();
    g.strokeStyle = 'rgba(255,214,160,.2)'; g.lineWidth = 11; g.stroke();          // the lit top, next to the grass
    g.setLineDash([22, 7, 6, 11]); g.strokeStyle = 'rgba(55,30,12,.4)'; g.lineWidth = 1.2; path(g, cs.course); g.stroke();
    g.setLineDash([]);

    // turf with mowing stripes
    g.save();
    path(g, cs.course); g.clip();
    g.fillStyle = GOLF.turf; g.fillRect(0, 0, W, H);
    g.save(); g.translate(W / 2, H / 2); g.rotate(-0.52);
    for (var band = -30; band < 30; band++) {
      if (band % 2) continue;
      g.fillStyle = GOLF.turfDark; g.fillRect(band * 38, -H * 1.2, 38, H * 2.4);
    }
    g.restore();
    for (i = 0; i < 4200; i++) {
      var gx = R() * W, gy = R() * H;
      g.strokeStyle = R() < 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(10,40,10,.09)';
      g.lineWidth = 0.7;
      g.beginPath(); g.moveTo(gx, gy); g.lineTo(gx + (R() - 0.5) * 1.6, gy - 2 - R() * 2); g.stroke();
    }
    // slopes: lighter uphill, darker downhill
    cs.slopes.forEach(function (sl) {
      var b = sl.box, len = Math.hypot(sl.ax, sl.ay) || 1, ux = sl.ax / len, uy = sl.ay / len;
      var cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, half = Math.abs(ux) * (b[2] - b[0]) / 2 + Math.abs(uy) * (b[3] - b[1]) / 2;
      var lg = g.createLinearGradient(cx - ux * half, cy - uy * half, cx + ux * half, cy + uy * half);
      lg.addColorStop(0, 'rgba(255,255,220,.13)'); lg.addColorStop(1, 'rgba(0,30,0,.2)');
      g.fillStyle = lg; g.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
    });
    // the rail's shadow on the grass
    path(g, cs.course); g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 16; g.stroke();
    path(g, cs.course); g.strokeStyle = 'rgba(0,0,0,.14)'; g.lineWidth = 7; g.stroke();
    g.restore();

    // sand
    cs.sand.forEach(function (pts) {
      g.save();
      path(g, pts); g.fillStyle = GOLF.sand; g.fill(); g.clip();
      for (var d = 0; d < 520; d++) {
        g.fillStyle = R() < 0.55 ? 'rgba(150,112,48,.35)' : 'rgba(255,246,214,.7)';
        g.fillRect(R() * W, R() * H, 1.1, 1.1);
      }
      path(g, pts); g.strokeStyle = 'rgba(110,80,30,.38)'; g.lineWidth = 9; g.stroke();
      g.restore();
      path(g, pts); g.strokeStyle = 'rgba(60,42,14,.55)'; g.lineWidth = 1.3; g.stroke();
    });

    // water: deep in the middle, a stone coping round the edge
    cs.water.forEach(function (pts) {
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      pts.forEach(function (p) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); });
      g.save();
      path(g, pts);
      var wg = g.createLinearGradient(minX, minY, maxX, maxY);
      wg.addColorStop(0, '#3a96d6'); wg.addColorStop(1, GOLF.waterDeep);
      g.fillStyle = wg; g.fill(); g.clip();
      path(g, pts); g.strokeStyle = 'rgba(6,30,66,.5)'; g.lineWidth = 16; g.stroke();
      if ((maxX - minX) * (maxY - minY) > 9000) {                // a lily pad or two
        for (var lp = 0; lp < 2; lp++) {
          var px = minX + 24 + R() * (maxX - minX - 48), py = minY + 24 + R() * (maxY - minY - 48), pr = 9 + R() * 5, pa = R() * TAU;
          g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.arc(px + 2, py + 3, pr, 0, TAU); g.fill();
          g.fillStyle = '#4c9a46'; g.beginPath(); g.moveTo(px, py); g.arc(px, py, pr, pa + 0.35, pa + TAU - 0.35); g.closePath(); g.fill();
          g.strokeStyle = 'rgba(20,60,20,.6)'; g.lineWidth = 0.8; g.stroke();
          if (lp === 0) { g.fillStyle = '#ff9fc8'; g.beginPath(); g.arc(px + pr * 0.3, py - pr * 0.2, 2.6, 0, TAU); g.fill(); }
        }
      }
      g.restore();
      path(g, pts); g.lineJoin = 'round';
      g.strokeStyle = INK; g.lineWidth = 7; g.stroke();
      g.strokeStyle = '#cfc6ae'; g.lineWidth = 5; g.setLineDash([9, 2.5]); g.stroke(); g.setLineDash([]);
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.stroke();
    });

    // blocks inside the course
    cs.walls.forEach(function (pts) {
      g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 8; g.shadowOffsetX = 3; g.shadowOffsetY = 5;
      path(g, pts); g.fillStyle = GOLF.timberDark; g.fill(); g.restore();
      timberFill(g, pts, R);
    });

    // tee mat
    var tx = cs.tee[0], ty = cs.tee[1];
    g.save(); g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 4; g.shadowOffsetY = 2;
    roundRect(g, tx - 20, ty - 14, 40, 28, 6); g.fillStyle = '#2b6c34'; g.fill(); g.restore();
    roundRect(g, tx - 20, ty - 14, 40, 28, 6); g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 1.2; g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1;
    for (var tl = -16; tl <= 16; tl += 4) { g.beginPath(); g.moveTo(tx + tl, ty - 12); g.lineTo(tx + tl, ty + 12); g.stroke(); }
    [[-14, 0], [14, 0]].forEach(function (d) {
      g.fillStyle = '#f4f1e8'; g.strokeStyle = INK; g.lineWidth = 1;
      g.beginPath(); g.arc(tx + d[0], ty + d[1] - 9, 2.6, 0, TAU); g.fill(); g.stroke();
    });

    // the green fringe and the cup
    var cx = cs.cup[0], cy = cs.cup[1], cr = st.cupR;
    var fringe = g.createRadialGradient(cx, cy, cr, cx, cy, cr * 4);
    fringe.addColorStop(0, 'rgba(120,200,110,.35)'); fringe.addColorStop(1, 'rgba(120,200,110,0)');
    g.fillStyle = fringe; g.beginPath(); g.arc(cx, cy, cr * 4, 0, TAU); g.fill();
    var hole = g.createRadialGradient(cx - 2, cy - 3, 1, cx, cy, cr + 1);
    hole.addColorStop(0, '#000'); hole.addColorStop(0.75, '#14170f'); hole.addColorStop(1, '#2a3022');
    g.fillStyle = hole; g.beginPath(); g.arc(cx, cy, cr + 0.5, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(cx, cy, cr - 1, Math.PI * 0.05, Math.PI * 0.95); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 1.2; g.beginPath(); g.arc(cx, cy, cr + 0.5, 0, TAU); g.stroke();
    return o;
  }

  function drawBumper(g, b, glow) {
    var x = b[0], y = b[1], r = b[2];
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(x + 3, y + 5, r * 1.02, r * 0.88, 0, 0, TAU); g.fill();
    g.fillStyle = INK; g.beginPath(); g.arc(x, y, r + 1.2, 0, TAU); g.fill();
    g.fillStyle = '#8c1f1a'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    var top = g.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r * 0.82);
    top.addColorStop(0, glow ? '#fff0b0' : '#ff8a7a'); top.addColorStop(0.55, glow ? '#ffbf3d' : '#e0453a'); top.addColorStop(1, '#a3241c');
    g.fillStyle = top; g.beginPath(); g.arc(x, y - 1.5, r * 0.8, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = 1.6;
    g.beginPath(); g.arc(x, y - 1.5, r * 0.55, Math.PI * 1.1, Math.PI * 1.55); g.stroke();
    if (glow) {
      g.strokeStyle = alpha('#ffd34d', glow); g.lineWidth = 3;
      g.beginPath(); g.arc(x, y, r + 4 + (1 - glow) * 8, 0, TAU); g.stroke();
    }
  }

  function drawFlag(g, cx, cy, num, t, fade) {
    var pole = 54, top = cy - pole;
    g.save();
    g.globalAlpha = fade;
    g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 2.4; g.lineCap = 'round';   // its shadow on the grass
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + 30, cy + 16); g.stroke();
    g.fillStyle = 'rgba(0,0,0,.2)';
    g.beginPath(); g.moveTo(cx + 30, cy + 16); g.lineTo(cx + 48, cy + 22); g.lineTo(cx + 40, cy + 30); g.lineTo(cx + 24, cy + 24); g.closePath(); g.fill();
    g.strokeStyle = INK; g.lineWidth = 3.6;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, top); g.stroke();
    g.strokeStyle = '#f4f1e8'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, top); g.stroke();
    var L = 30, Hh = 20, pts = [];
    for (var i = 0; i <= 10; i++) {
      var u = i / 10, wave = STILL ? 0 : Math.sin(t * 5.5 - u * 4.2) * 3.2 * u;
      pts.push([cx + u * L, top + wave + u * 1.5]);
    }
    g.beginPath();
    pts.forEach(function (p, j) { if (j) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
    for (i = pts.length - 1; i >= 0; i--) g.lineTo(pts[i][0], pts[i][1] + Hh - i * 0.35);
    g.closePath();
    var fg = g.createLinearGradient(cx, top, cx + L, top);
    fg.addColorStop(0, '#c7342b'); fg.addColorStop(0.5, GOLF.flag); fg.addColorStop(1, '#ff6a58');
    g.fillStyle = fg; g.fill();
    g.strokeStyle = INK; g.lineWidth = 1.4; g.lineJoin = 'round'; g.stroke();
    var mid = pts[5];
    g.font = '900 12px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    g.fillText(String(num), mid[0], mid[1] + Hh / 2 - 1);
    g.fillStyle = '#f2c318'; g.strokeStyle = INK; g.lineWidth = 1;
    g.beginPath(); g.arc(cx, top - 2, 2.6, 0, TAU); g.fill(); g.stroke();
    g.restore();
  }

  function drawBall(g, x, y, r, colour, opts) {
    opts = opts || {};
    var s = opts.scale === undefined ? 1 : opts.scale;
    if (s <= 0) return;
    var rr = r * s;
    g.globalAlpha = opts.alpha === undefined ? 1 : opts.alpha;
    if (!opts.noShadow) {
      g.fillStyle = 'rgba(0,0,0,.33)';
      g.beginPath(); g.ellipse(x + 2.2 * s, y + 3 * s, rr * 1.05, rr * 0.8, 0, 0, TAU); g.fill();
    }
    var body = g.createRadialGradient(x - rr * 0.38, y - rr * 0.42, rr * 0.08, x, y, rr * 1.08);
    body.addColorStop(0, shade(colour, 0.65)); body.addColorStop(0.45, shade(colour, 0.12)); body.addColorStop(1, shade(colour, -0.4));
    g.fillStyle = body; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
    g.strokeStyle = INK; g.lineWidth = 1.3; g.stroke();
    g.fillStyle = 'rgba(255,255,255,.85)';
    g.beginPath(); g.ellipse(x - rr * 0.36, y - rr * 0.42, rr * 0.3, rr * 0.2, -0.6, 0, TAU); g.fill();
    g.globalAlpha = 1;
  }

  function golfMine(c) {
    var v = c.ctx.view, st = v.state, me = c.ctx.mySeat;
    return me !== null && st.balls ? st.balls[me] : null;
  }
  function golfCanShoot(c) {
    var v = c.ctx.view, st = v.state, b = golfMine(c);
    return !!(b && v.phase === 'active' && st.phase === 'play' && !b.done && !c.anims[b.seat] && !c.pending);
  }
  /** The shot a drag describes: pull back from where you pressed, like a catapult. */
  function golfAim(c) {
    if (!c.drag) return null;
    var dx = c.drag.x0 - c.drag.x, dy = c.drag.y0 - c.drag.y, d = Math.hypot(dx, dy);
    if (d < 6) return null;
    return { angle: Math.atan2(dy, dx), power: clamp(d / 170, 0.03, 1) };
  }

  window.Arcade.add('golf', {
    build: function (c) {
      var st = c.ctx.view.state;
      head(c);
      c.cv = canvas(st.w, st.h, 'golf-field');
      c.root.appendChild(c.cv.node);
      c.card = el('table', 'golf-card');
      c.root.appendChild(c.card);
      c.anims = {}; c.seen = {}; c.trails = {}; c.fx = []; c.flash = {}; c.layer = null; c.layerHole = -1;
      (st.balls || []).forEach(function (b) { if (b.shot) c.seen[b.seat] = b.shot.n; });
      c.drag = null;

      var node = c.cv.node;
      on(node, 'pointerdown', function (e) {
        if (!golfCanShoot(c) || e.button > 0) return;
        var p = pointIn(c.cv, e);
        c.drag = { x0: p.x, y0: p.y, x: p.x, y: p.y };
        try { node.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
        e.preventDefault();
      });
      on(node, 'pointermove', function (e) {
        if (!c.drag) return;
        var p = pointIn(c.cv, e);
        c.drag.x = p.x; c.drag.y = p.y;
      });
      on(node, 'pointerup', function (e) {
        if (!c.drag) return;
        var p = pointIn(c.cv, e);
        c.drag.x = p.x; c.drag.y = p.y;
        var shot = golfAim(c);
        c.drag = null;
        if (shot && golfCanShoot(c)) {
          c.pending = true;
          setTimeout(function () { c.pending = false; }, 1500);
          c.ctx.act({ type: 'shoot', angle: shot.angle, power: shot.power });
        }
      });
      on(node, 'pointercancel', function () { c.drag = null; });
      on(c.doc, 'keydown', function (e) { if (e.key === 'Escape') c.drag = null; });
    },

    update: function (c) {
      var v = c.ctx.view, st = v.state;
      c.pending = false;
      (st.balls || []).forEach(function (b) {
        if (b.shot && b.shot.n !== c.seen[b.seat]) {
          c.seen[b.seat] = b.shot.n;
          c.anims[b.seat] = { shot: b.shot, at: performance.now(), fired: 0, strokes: b.strokes };
          c.trails[b.seat] = [];
          if (b.seat === c.ctx.mySeat || st.balls.length <= 4) sfx('putt');
        }
      });
      if (c.layerHole !== st.hole) { c.layer = paintHole(v); c.layerHole = st.hole; c.anims = {}; c.trails = {}; }

      var cs = st.course;
      text(c.left, 'Hole ' + (st.hole + 1) + ' of ' + st.holes + ' · ' + cs.name + ' · par ' + cs.par);
      golfCard(c, v);
    },

    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, W = c.cv.w, H = c.cv.h, cs = st.course;
      if (!c.layer) return;
      var dt = tickOf(c), t = performance.now() / 1000, now = performance.now(), mineB = golfMine(c);
      text(c.right, (st.phase === 'play' ? K.clock(c.deadline - now) + ' left' : '') +
        (mineB ? (st.phase === 'play' ? ' · ' : '') + 'you: ' + mineB.strokes + (mineB.strokes === 1 ? ' stroke' : ' strokes') : ''));
      c.right.classList.toggle('golf-low', v.phase === 'active' && st.phase === 'play' && c.deadline - now < 15000);
      g.drawImage(c.layer.node, 0, 0, W, H);

      // water shimmer and sliding chevrons on the slopes
      if (!STILL) {
        cs.water.forEach(function (pts) {
          g.save(); path(g, pts); g.clip();
          g.strokeStyle = 'rgba(200,236,255,.22)'; g.lineWidth = 1.4;
          var minY = Math.min.apply(null, pts.map(function (p) { return p[1]; })), maxY = Math.max.apply(null, pts.map(function (p) { return p[1]; }));
          var minX = Math.min.apply(null, pts.map(function (p) { return p[0]; })), maxX = Math.max.apply(null, pts.map(function (p) { return p[0]; }));
          for (var y = minY + 8; y < maxY; y += 14) {
            g.beginPath();
            for (var x = minX; x <= maxX; x += 8) {
              var yy = y + Math.sin(x * 0.05 + t * 1.6 + y) * 2.2;
              if (x === minX) g.moveTo(x, yy); else g.lineTo(x, yy);
            }
            g.setLineDash([10, 22]); g.lineDashOffset = -t * 14 + y; g.stroke();
          }
          g.setLineDash([]); g.restore();
        });
      }
      cs.slopes.forEach(function (sl) {
        var b = sl.box, len = Math.hypot(sl.ax, sl.ay) || 1, ux = sl.ax / len, uy = sl.ay / len, ang = Math.atan2(uy, ux);
        g.save(); path(g, cs.course); g.clip(); g.beginPath(); g.rect(b[0], b[1], b[2] - b[0], b[3] - b[1]); g.clip();
        g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
        var shift = STILL ? 0 : (t * 18) % 44;
        for (var gx = b[0] + 22; gx < b[2]; gx += 44) {
          for (var gy = b[1] - 44; gy < b[3] + 44; gy += 44) {
            var px = gx + ux * shift, py = gy + uy * shift;
            g.save(); g.translate(px, py); g.rotate(ang);
            g.beginPath(); g.moveTo(-6, -8); g.lineTo(3, 0); g.lineTo(-6, 8); g.stroke();
            g.restore();
          }
        }
        g.restore();
      });

      cs.bumpers.forEach(function (b, i) {
        var f = c.flash[i] ? 1 - (now - c.flash[i]) / 350 : 0;
        drawBumper(g, b, f > 0 ? f : 0);
      });

      // balls: where each one is right now
      var R = st.r, me = c.ctx.mySeat, near = false;
      var balls = (st.balls || []).map(function (b) {
        var a = c.anims[b.seat], pos = [b.x, b.y], scale = 1, moving = false, hidden = b.holed;
        if (a) {
          var fr = a.shot.frames, f = (now - a.at) / (1000 / st.fps);
          var hit = function (ev) {
            var p = fr[Math.min(fr.length - 1, Math.max(0, ev.f - 1))];
            if (ev.type === 'splash') {
              burst(c.fx, p[0], p[1], 16, { speed: 120, life: 0.7, size: 2.4, grav: 260, drag: 1.5, colours: ['#d8f1ff', '#8fd0f5', '#ffffff'] });
              ring(c.fx, p[0], p[1], 'rgba(220,245,255,.9)', 30, 0.9); ring(c.fx, p[0], p[1], 'rgba(220,245,255,.6)', 46, 1.3);
              sfx('splash');
            } else if (ev.type === 'cup') {
              burst(c.fx, cs.cup[0], cs.cup[1], 22, { kind: 'spark', speed: 170, life: 0.8, size: 2.2, drag: 3, colours: ['#ffd34d', '#ffffff', '#ffe9a0'] });
              ring(c.fx, cs.cup[0], cs.cup[1], 'rgba(255,224,120,.95)', 40, 0.8, 3);
              words(c.fx, cs.cup[0], cs.cup[1] - 30, golfName(a.strokes, cs.par), b.seat === me ? '#ffe36b' : '#fff', b.seat === me ? 22 : 15);
              sfx('cup');
            } else if (ev.type === 'bump') {
              var bi = -1, bd = Infinity;
              cs.bumpers.forEach(function (bb, k) { var d = Math.hypot(bb[0] - p[0], bb[1] - p[1]) - bb[2]; if (d < bd) { bd = d; bi = k; } });
              if (bi >= 0) c.flash[bi] = now;
              if (b.seat === me) sfx('bump');
            } else if (ev.type === 'sand') {
              burst(c.fx, p[0], p[1], 9, { speed: 60, life: 0.6, size: 1.8, grav: 120, colours: ['#f3dfa6', '#c9a85f'] });
            }
          };
          while (a.fired < a.shot.events.length && a.shot.events[a.fired].f <= f + 1) hit(a.shot.events[a.fired++]);
          if (f >= fr.length - 1) {
            delete c.anims[b.seat];
            if (a.shot.result === 'water') { ring(c.fx, b.x, b.y, 'rgba(255,255,255,.9)', 18, 0.5); sfx('pop'); }
          } else {
            var i0 = Math.floor(f), u = f - i0, p0 = fr[i0], p1 = fr[i0 + 1];
            pos = [lerp(p0[0], p1[0], u), lerp(p0[1], p1[1], u)];
            moving = true; hidden = false;
            if (a.shot.result === 'holed' && f > fr.length - 3) scale = clamp((fr.length - 1 - f) / 2, 0, 1);
            if (a.shot.result === 'water' && f > fr.length - 2) scale = clamp(fr.length - 1 - f, 0, 1);
            var tr = c.trails[b.seat] || (c.trails[b.seat] = []);
            tr.push(pos); if (tr.length > 18) tr.shift();
          }
        }
        if (!moving && c.trails[b.seat] && c.trails[b.seat].length) c.trails[b.seat].shift();
        if (b.seat === me && Math.hypot(pos[0] - cs.cup[0], pos[1] - cs.cup[1] + 25) < 40) near = true;
        return { b: b, pos: pos, scale: scale, moving: moving, hidden: hidden };
      });

      // trails first, so balls sit on top
      balls.forEach(function (o) {
        var tr = c.trails[o.b.seat];
        if (!tr || tr.length < 2) return;
        var col = st.players[o.b.seat].colour;
        for (var i = 1; i < tr.length; i++) {
          g.strokeStyle = alpha(col.indexOf('#') === 0 ? col : '#ffffff', (i / tr.length) * 0.4);
          g.lineWidth = R * 1.4 * (i / tr.length); g.lineCap = 'round';
          g.beginPath(); g.moveTo(tr[i - 1][0], tr[i - 1][1]); g.lineTo(tr[i][0], tr[i][1]); g.stroke();
        }
        g.lineCap = 'butt';
      });

      var aim = golfCanShoot(c) ? golfAim(c) : null, mine = golfMine(c);
      // aiming: a dotted line in the shot's direction and a power ring round the ball
      if (aim && mine) {
        var bx = mine.x, by = mine.y, len = 40 + aim.power * 210;
        var hue = aim.power < 0.5 ? mix('#7be495', '#ffd34d', aim.power * 2) : mix('#ffd34d', '#ff5a4a', (aim.power - 0.5) * 2);
        for (var d = 16; d < len; d += 11) {
          var k = 1 - d / len;
          g.fillStyle = 'rgba(255,255,255,' + (0.25 + 0.7 * k) + ')';
          g.beginPath(); g.arc(bx + Math.cos(aim.angle) * d, by + Math.sin(aim.angle) * d, 1.6 + 1.6 * k, 0, TAU); g.fill();
        }
        g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 6;
        g.beginPath(); g.arc(bx, by, R + 9, -Math.PI / 2, -Math.PI / 2 + aim.power * TAU); g.stroke();
        g.strokeStyle = hue; g.lineWidth = 4; g.stroke();
        // the pull, shown faintly from where you pressed
        g.strokeStyle = 'rgba(255,255,255,.35)'; g.setLineDash([4, 5]); g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(c.drag.x0, c.drag.y0); g.lineTo(c.drag.x, c.drag.y); g.stroke(); g.setLineDash([]);
        label(g, Math.round(aim.power * 100) + '%', bx, by - R - 22, 12, hue);
      }

      balls.slice().sort(function (a, b) { return (a.b.seat === me) - (b.b.seat === me); }).forEach(function (o) {
        if (o.hidden) return;
        var col = st.players[o.b.seat].colour;
        drawBall(g, o.pos[0], o.pos[1], R, col, { scale: o.scale });
        if (o.b.seat === me && golfCanShoot(c) && !c.drag && !STILL) {
          var pulse = 0.5 + 0.5 * Math.sin(t * 4);
          g.strokeStyle = 'rgba(255,255,255,' + (0.35 + 0.4 * pulse) + ')'; g.lineWidth = 2;
          g.beginPath(); g.arc(o.pos[0], o.pos[1], R + 5 + pulse * 3, 0, TAU); g.stroke();
        }
        if (!o.moving && o.scale === 1 && o.b.seat !== me) {
          var n = nameOf(v, o.b.seat);
          g.font = '700 10px system-ui, sans-serif';
          var w = g.measureText(n).width + 10;
          roundRect(g, o.pos[0] - w / 2, o.pos[1] - R - 20, w, 14, 7); g.fillStyle = 'rgba(14,16,22,.62)'; g.fill();
          g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, o.pos[0], o.pos[1] - R - 13);
        }
      });

      drawFlag(g, cs.cup[0], cs.cup[1], st.hole + 1, t, near ? 0.45 : 1);
      drawFx(g, c.fx, dt);

      // the hole card between holes, and at the start of each one
      if (v.phase === 'active' && (st.phase === 'countdown' || st.phase === 'holeEnd')) {
        var intro = st.phase === 'countdown';
        g.save();
        g.fillStyle = 'rgba(10,14,12,.55)'; g.fillRect(0, H / 2 - 62, W, 124);
        g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, H / 2 - 62, W, 2); g.fillRect(0, H / 2 + 60, W, 2);
        if (intro) {
          label(g, 'Hole ' + (st.hole + 1) + ' · ' + cs.name, W / 2, H / 2 - 16, 34, '#fff');
          label(g, 'Par ' + cs.par + ' — drag back from anywhere, let go to putt', W / 2, H / 2 + 28, 15, '#cfe9c9');
        } else {
          var best = Math.min.apply(null, st.balls.map(function (b) { return b.strokes; }));
          var who = st.balls.filter(function (b) { return b.strokes === best; }).map(function (b) { return nameOf(v, b.seat); });
          label(g, 'Hole ' + (st.hole + 1) + ' done', W / 2, H / 2 - 16, 32, '#fff');
          label(g, who.join(' & ') + ' — ' + best + ' (par ' + cs.par + ')', W / 2, H / 2 + 28, 16, '#ffe36b');
        }
        g.restore();
      }
    },

    banner: function (v, mine) {
      var st = v.state, b = mine !== null && st.balls ? st.balls[mine] : null;
      if (st.phase === 'countdown') return 'Hole ' + (st.hole + 1) + ' is about to start.';
      if (st.phase === 'holeEnd') return 'Next hole coming up.';
      if (!b) return 'Everyone putts at once — fewest strokes over six holes wins.';
      if (b.done) return b.holed ? 'In the hole in ' + b.strokes + '. Waiting for the others.' : 'Picked up. Waiting for the others.';
      return 'Press anywhere on the course and drag back — further back hits harder — then let go.';
    },
    note: function (p) { return p.score + (p.score === 1 ? ' stroke' : ' strokes'); }
  });

  /** The scorecard: circled under par, boxed over, like the real thing. */
  function golfCard(c, v) {
    var st = v.state, key = JSON.stringify([st.hole, st.phase, st.players.map(function (p) { return p.cards; }), st.balls.map(function (b) { return b.strokes; })]);
    if (c.cardKey === key) return;
    c.cardKey = key;
    var tbl = c.card;
    tbl.textContent = '';
    var cap = el('caption', null, 'Scorecard');
    tbl.appendChild(cap);
    var head = el('tr');
    head.appendChild(el('th', 'gc-name', 'Hole'));
    st.pars.forEach(function (_p, i) { var th = el('th', i === st.hole ? 'is-now' : null, String(i + 1)); head.appendChild(th); });
    head.appendChild(el('th', 'gc-total', 'Total'));
    var thead = el('thead'); thead.appendChild(head);
    var par = el('tr', 'gc-par');
    par.appendChild(el('th', 'gc-name', 'Par'));
    st.pars.forEach(function (p, i) { par.appendChild(el('td', i === st.hole ? 'is-now' : null, String(p))); });
    par.appendChild(el('td', 'gc-total', String(st.pars.reduce(function (a, n) { return a + n; }, 0))));
    thead.appendChild(par);
    tbl.appendChild(thead);
    var body = el('tbody');
    st.players.slice().sort(function (a, b) { return a.score - b.score || a.seat - b.seat; }).forEach(function (p) {
      var tr = el('tr', p.seat === c.ctx.mySeat ? 'is-me' : null);
      var name = el('th', 'gc-name');
      var dot = el('i', 'gc-dot'); dot.style.background = p.colour;
      name.appendChild(dot); name.appendChild(document.createTextNode(nameOf(v, p.seat)));
      tr.appendChild(name);
      st.pars.forEach(function (par0, i) {
        var n = p.cards[i], live = i === st.hole && (n === undefined || n === null) && st.balls[p.seat];
        var td = el('td', i === st.hole ? 'is-now' : null);
        if (n !== undefined && n !== null) {
          var mark = el('span', 'gc-score ' + (n - par0 <= -2 ? 'gc-eagle' : n - par0 === -1 ? 'gc-birdie' : n - par0 === 1 ? 'gc-bogey' : n - par0 >= 2 ? 'gc-double' : 'gc-par'), String(n));
          td.appendChild(mark);
        } else if (live && st.balls[p.seat].strokes) {
          td.appendChild(el('span', 'gc-live', String(st.balls[p.seat].strokes)));
        }
        tr.appendChild(td);
      });
      tr.appendChild(el('td', 'gc-total', String(p.score)));
      body.appendChild(tr);
    });
    tbl.appendChild(body);
  }

  // =================================================================
  // Curling
  // =================================================================
  var CU = { W: 960, H: 600, X0: 10, OY0: 10, MY0: 139, VIEW_W: 940, VIEW_H: 451 };

  /** Pebbled ice: a tile painted once and repeated under the camera. */
  function iceTile() {
    var o = off(200, 200, 2), g = o.g, R = rng(77);
    g.fillStyle = '#eef5fa'; g.fillRect(0, 0, 200, 200);
    for (var i = 0; i < 1500; i++) {
      g.fillStyle = R() < 0.55 ? 'rgba(255,255,255,' + (0.5 + R() * 0.5) + ')' : 'rgba(150,178,202,' + (0.15 + R() * 0.25) + ')';
      g.beginPath(); g.arc(R() * 200, R() * 200, 0.35 + R() * 0.8, 0, TAU); g.fill();
    }
    g.strokeStyle = 'rgba(140,170,195,.12)'; g.lineWidth = 0.6;
    for (i = 0; i < 6; i++) {                      // the scrape of earlier stones
      var y = R() * 200;
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(70, y + (R() - 0.5) * 20, 130, y + (R() - 0.5) * 20, 200, y); g.stroke();
    }
    return o;
  }
  /** A granite stone seen from above, painted once per team: running band, speckle, lit edge. */
  function stoneSprite(r) {
    var o = off(r * 2 + 4, r * 2 + 4, 4), g = o.g, c = r + 2, R = rng(31);
    var body = g.createRadialGradient(c - r * 0.3, c - r * 0.35, r * 0.1, c, c, r);
    body.addColorStop(0, '#b9bcc4'); body.addColorStop(0.7, '#8b8f99'); body.addColorStop(1, '#5d616b');
    g.fillStyle = body; g.beginPath(); g.arc(c, c, r, 0, TAU); g.fill();
    for (var i = 0; i < 260; i++) {
      var a = R() * TAU, d = Math.sqrt(R()) * r * 0.96;
      g.fillStyle = R() < 0.5 ? 'rgba(40,42,50,.45)' : 'rgba(235,236,240,.45)';
      g.fillRect(c + Math.cos(a) * d, c + Math.sin(a) * d, 0.45, 0.45);
    }
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = r * 0.08;
    g.beginPath(); g.arc(c, c, r * 0.84, 0, TAU); g.stroke();
    g.strokeStyle = 'rgba(30,32,40,.35)'; g.lineWidth = r * 0.05;
    g.beginPath(); g.arc(c, c, r * 0.76, 0, TAU); g.stroke();
    g.strokeStyle = INK; g.lineWidth = 0.9; g.beginPath(); g.arc(c, c, r, 0, TAU); g.stroke();
    return o;
  }
  function drawStone(g, sprite, x, y, r, rot, colour, lift) {
    g.fillStyle = 'rgba(20,40,70,.28)';
    g.beginPath(); g.ellipse(x + r * 0.18, y + r * 0.26 + (lift || 0), r * 1.04, r * 0.96, 0, 0, TAU); g.fill();
    g.save(); g.translate(x, y); g.rotate(rot);
    g.drawImage(sprite.node, -sprite.w / 2, -sprite.h / 2, sprite.w, sprite.h);
    var cap = g.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.05, 0, 0, r * 0.62);
    cap.addColorStop(0, shade(colour, 0.45)); cap.addColorStop(1, shade(colour, -0.2));
    g.fillStyle = cap; g.beginPath(); g.arc(0, 0, r * 0.58, 0, TAU); g.fill();
    g.strokeStyle = INK; g.lineWidth = 0.9; g.stroke();
    roundRect(g, -r * 0.95, -r * 0.2, r * 1.3, r * 0.4, r * 0.2);
    g.fillStyle = shade(colour, -0.3); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.45)'; roundRect(g, -r * 0.85, -r * 0.16, r * 1.05, r * 0.12, r * 0.06); g.fill();
    g.restore();
  }

  /** Which stones count if the end finished now, nearest first. */
  function curlingCount(st) {
    var tee = st.sheet.tee, house = st.sheet.rings[0], r = st.sheet.stone;
    var list = (st.stones || []).map(function (s) { return { id: s[0], team: s[1], x: s[2], y: s[3], d: Math.hypot(s[2] - tee, s[3]) }; })
      .filter(function (s) { return s.d <= house + r; }).sort(function (a, b) { return a.d - b.d; });
    if (!list.length) return { team: null, stones: [] };
    var team = list[0].team, theirs = list.filter(function (s) { return s.team !== team; })[0];
    return { team: team, stones: list.filter(function (s) { return s.team === team && (!theirs || s.d < theirs.d); }) };
  }

  /** The sheet as drawn: from behind the hack at the throwing end. The engine's
      `hack` is the near tee line; the hack itself sits behind that house. */
  function curlingStart(sh) { return sh.hack - sh.rings[0] - 60; }
  function teamColour(st, team) { var p = st.players[team]; return p ? p.colour : (team ? '#2f7fd6' : '#e0453a'); }
  function teamLabel(v, team) {
    return v.state.players.filter(function (p) { return p.team === team; }).map(function (p) { return nameOf(v, p.seat); }).join(' & ');
  }

  window.Arcade.add('curling', {
    build: function (c) {
      var st = c.ctx.view.state, sh = st.sheet;
      c.board = el('table', 'cu-board');
      c.root.appendChild(c.board);
      c.cv = canvas(CU.W, CU.H, 'curling-ice');
      c.root.appendChild(c.cv.node);
      c.so = CU.VIEW_W / (sh.back + 120 - curlingStart(sh));
      c.sm = CU.VIEW_H / (sh.half * 2);
      c.span = CU.VIEW_W / c.sm;
      c.camHouse = sh.back + 120 - c.span;
      c.cam = c.camHouse;
      c.ice = iceTile();
      c.sprite = stoneSprite(sh.stone * c.sm);
      c.fx = []; c.track = []; c.last = {};
      c.aim = { broom: 0, weight: 0.45, spin: 1 };
      c.aimKey = null;

      // controls for the thrower
      c.controls = el('div', 'cu-controls');
      var turn = el('div', 'cu-turn');
      turn.appendChild(el('span', 'cu-label', 'Turn'));
      c.spinBtns = [-1, 1].map(function (sp) {
        var b = el('button', 'btn cu-spin', sp < 0 ? '↺ Curl up' : '↻ Curl down');
        b.type = 'button';
        b.addEventListener('click', function () { c.aim.spin = sp; curlingSendAim(c); curlingControls(c); });
        turn.appendChild(b);
        return b;
      });
      var weight = el('label', 'cu-weight');
      weight.appendChild(el('span', 'cu-label', 'Weight'));
      var track = el('div', 'cu-track');
      c.zones = el('div', 'cu-zones');
      track.appendChild(c.zones);
      c.slider = el('input');
      c.slider.type = 'range'; c.slider.min = '0'; c.slider.max = '1'; c.slider.step = '0.005';
      c.slider.addEventListener('input', function () { c.aim.weight = Number(c.slider.value); curlingSendAim(c); curlingControls(c); });
      track.appendChild(c.slider);
      c.zoneText = el('div', 'cu-zone-names');
      track.appendChild(c.zoneText);
      weight.appendChild(track);
      c.throwBtn = el('button', 'btn btn-primary cu-throw', 'Throw');
      c.throwBtn.type = 'button';
      c.throwBtn.addEventListener('click', function () {
        c.myWeight = c.aim.weight;
        c.ctx.act({ type: 'throw', broom: Math.round(c.aim.broom), weight: c.aim.weight, spin: c.aim.spin });
      });
      c.controls.appendChild(turn); c.controls.appendChild(weight); c.controls.appendChild(c.throwBtn);
      c.root.appendChild(c.controls);
      curlingZones(c, st);

      // sweeping, for the throwing team while a stone runs
      c.sweepBtn = el('button', 'btn cu-sweep', 'Hold to sweep — or hold space');
      c.sweepBtn.type = 'button';
      var sweep = function (down) {
        return function (e) {
          e.preventDefault();
          if (c.sweeping === down) return;
          c.sweeping = down; c.ctx.input({ fire: down }); curlingControls(c);
        };
      };
      c.sweepBtn.addEventListener('pointerdown', sweep(true));
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) { c.sweepBtn.addEventListener(t, sweep(false)); });
      c.root.appendChild(c.sweepBtn);

      // the thrower moves the broom by pointing at the ice
      var aimAt = function (e) {
        if (!curlingMyThrow(c)) return;
        var p = pointIn(c.cv, e);
        if (p.y < CU.MY0) return;
        c.aim.broom = clamp((p.y - CU.MY0) / c.sm - sh.half, -200, 200);
        curlingSendAim(c);
      };
      on(c.cv.node, 'pointerdown', function (e) { c.dragAim = true; aimAt(e); });
      on(c.cv.node, 'pointermove', function (e) { if (c.dragAim || e.pointerType === 'mouse' && e.buttons) aimAt(e); });
      on(c.cv.node, 'pointerup', function () { c.dragAim = false; });
    },

    update: function (c) {
      var v = c.ctx.view, st = v.state, key = st.end + ':' + st.thrown.join() + ':' + st.phase;
      if (st.phase === 'aim' && c.aimKey !== key) {
        c.aimKey = key;
        c.aim = { broom: st.aim ? st.aim.broom : 0, weight: c.myWeight === undefined ? 0.45 : c.myWeight, spin: st.aim ? st.aim.spin : 1 };
        c.track = [];
        if (curlingMyThrow(c)) sfx('turn');
      }
      if (st.phase === 'run' && c.runKey !== key) { c.runKey = key; c.track = []; }
      if (st.phase === 'endScore' && c.scoreKey !== key) {
        c.scoreKey = key;
        if (st.lastEnd && st.lastEnd.team !== null) sfx(st.lastEnd.team === (c.ctx.mySeat === null ? -1 : c.ctx.mySeat % 2) ? 'win' : 'turn');
      }
      curlingControls(c);
      curlingBoard(c, v);
    },

    frame: function (c) { c.frameAt = performance.now(); },

    key: function (c, k, down) {
      var st = c.ctx.view.state;
      if (k === 'fire' && st.phase === 'run') { c.sweeping = down; c.ctx.input({ fire: down }); curlingControls(c); return; }
      if (!down || !curlingMyThrow(c)) return;
      if (k === 'u' || k === 'd') { c.aim.broom = clamp(c.aim.broom + (k === 'u' ? -10 : 10), -200, 200); curlingSendAim(c); }
      if (k === 'l' || k === 'r') { c.aim.weight = clamp(c.aim.weight + (k === 'l' ? -0.02 : 0.02), 0, 1); curlingSendAim(c); curlingControls(c); }
    },

    draw: function (c) {
      var v = c.ctx.view, st = v.state, sh = st.sheet, g = c.cv.g, dt = tickOf(c), t = performance.now() / 1000;
      var so = c.so, sm = c.sm, X0 = CU.X0;
      var stones = st.stones || [];
      var live = stones.filter(function (s) { return s[0] === st.live; })[0];

      // smooth motion between frames
      var now = performance.now();
      c.pos = c.pos || {};
      stones.forEach(function (s) {
        var p = c.pos[s[0]];
        if (!p) { c.pos[s[0]] = { x: s[2], y: s[3], rot: s[4] }; return; }
        var k = STILL ? 1 : 1 - Math.exp(-dt * 18);
        p.x += (s[2] - p.x) * k; p.y += (s[3] - p.y) * k; p.rot += (s[4] - p.rot) * k;
      });
      Object.keys(c.pos).forEach(function (id) { if (!stones.some(function (s) { return String(s[0]) === id; })) delete c.pos[id]; });

      // a struck stone starting to move: a clack and a spray of ice
      stones.forEach(function (s) {
        var was = c.last[s[0]];
        if (was && s[0] !== st.live && Math.hypot(s[2] - was[0], s[3] - was[1]) > 0.6 && !was[2]) {
          sfx('clack');
          burst(c.fx, s[2] - (s[2] - was[0]) * 3, s[3], 10, { kind: 'spark', speed: 90, life: 0.5, size: 2, drag: 3, colours: ['#ffffff', '#cfe6f5'] });
        }
        c.last[s[0]] = [s[2], s[3], was ? Math.hypot(s[2] - was[0], s[3] - was[1]) > 0.6 : false];
      });

      // camera: the house while aiming, the running stone while it moves
      var target = c.camHouse;
      if (st.phase === 'run' && live) target = clamp(c.pos[live[0]].x - c.span * 0.3, curlingStart(sh), c.camHouse);
      c.cam += (target - c.cam) * (STILL ? 1 : 1 - Math.exp(-dt * (st.phase === 'run' ? 3.2 : 2)));
      var MX = function (x) { return X0 + (x - c.cam) * sm; }, MY = function (y) { return CU.MY0 + (y + sh.half) * sm; };
      var OX = function (x) { return X0 + (x - (curlingStart(sh))) * so; }, OY = function (y) { return CU.OY0 + (y + sh.half) * so; };

      if (live) { c.track.push([c.pos[live[0]].x, c.pos[live[0]].y]); if (c.track.length > 600) c.track.shift(); }

      g.fillStyle = '#16202c'; g.fillRect(0, 0, CU.W, CU.H);

      // ---- the whole sheet, small
      var ow = (sh.back + 120 - (curlingStart(sh))) * so, oh = sh.half * 2 * so;
      g.save();
      roundRect(g, X0, CU.OY0, ow, oh, 6); g.clip();
      g.fillStyle = '#e9f2f8'; g.fillRect(X0, CU.OY0, ow, oh);
      var drawHouse = function (cx, cy, k) {
        [['#2a6fc9', sh.rings[0]], ['#fbfdff', sh.rings[1]], ['#d0393b', sh.rings[2]], ['#fbfdff', sh.rings[3]]].forEach(function (rr) {
          g.fillStyle = rr[0]; g.beginPath(); g.arc(cx, cy, rr[1] * k, 0, TAU); g.fill();
        });
      };
      drawHouse(OX(sh.tee), OY(0), so);
      drawHouse(OX(sh.hack), OY(0), so);                     // the house at the throwing end
      g.fillStyle = '#c4373a';
      [0, sh.hogFar].forEach(function (x) { g.fillRect(OX(x) - 1, CU.OY0, 2, oh); });
      g.fillStyle = 'rgba(40,50,66,.5)'; g.fillRect(X0, OY(0) - 0.4, ow, 0.8);
      [sh.tee, sh.back, sh.hack].forEach(function (x) { g.fillRect(OX(x) - 0.4, CU.OY0, 0.8, oh); });
      if (st.phase === 'aim') {
        var a0 = curlingAimOf(c);
        g.strokeStyle = alpha(teamColour(st, st.next), 0.9); g.lineWidth = 1.5; g.setLineDash([5, 4]);
        g.beginPath(); g.moveTo(OX(0), OY(0)); g.lineTo(OX(sh.tee), OY(a0.broom)); g.stroke(); g.setLineDash([]);
      }
      if (c.track.length > 1) {
        g.strokeStyle = 'rgba(40,60,90,.45)'; g.lineWidth = 1;
        g.beginPath(); c.track.forEach(function (p, i) { if (i) g.lineTo(OX(p[0]), OY(p[1])); else g.moveTo(OX(p[0]), OY(p[1])); }); g.stroke();
      }
      stones.forEach(function (s) {
        var p = c.pos[s[0]];
        g.fillStyle = teamColour(st, s[1]); g.strokeStyle = INK; g.lineWidth = 0.8;
        g.beginPath(); g.arc(OX(p.x), OY(p.y), Math.max(2.6, sh.stone * so), 0, TAU); g.fill(); g.stroke();
      });
      // which part the close-up shows
      g.strokeStyle = 'rgba(20,30,45,.55)'; g.lineWidth = 1.5;
      g.strokeRect(OX(c.cam), CU.OY0 + 1, c.span * so, oh - 2);
      g.restore();
      roundRect(g, X0, CU.OY0, ow, oh, 6); g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 1; g.stroke();

      // ---- the close-up
      g.save();
      roundRect(g, X0, CU.MY0, CU.VIEW_W, CU.VIEW_H, 10); g.clip();
      var shift = -((c.cam * sm) % 200);
      g.save(); g.translate(X0 + shift, CU.MY0);
      g.fillStyle = g.createPattern(c.ice.node, 'repeat');
      if (g.fillStyle.setTransform) g.fillStyle.setTransform(new DOMMatrix().scale(0.5));
      g.fillRect(-shift - 1, 0, CU.VIEW_W + 2, CU.VIEW_H);
      g.restore();

      // paint under the ice
      g.globalAlpha = 1;
      [sh.tee, sh.hack].forEach(function (hx) {
        if (MX(hx) < -200 || MX(hx) > CU.W + 200) return;
        [['#2a6fc9', sh.rings[0]], ['#f7fbfe', sh.rings[1]], ['#d0393b', sh.rings[2]], ['#f7fbfe', sh.rings[3]]].forEach(function (rr) {
          g.fillStyle = rr[0]; g.beginPath(); g.arc(MX(hx), MY(0), rr[1] * sm, 0, TAU); g.fill();
        });
      });
      g.fillStyle = '#c4373a';
      [0, sh.hogFar].forEach(function (x) { g.fillRect(MX(x) - 5 * sm, CU.MY0, 10 * sm, CU.VIEW_H); });
      g.fillStyle = '#2b3446';
      g.fillRect(X0, MY(0) - 0.6, CU.VIEW_W, 1.2);
      [sh.tee, sh.back, sh.hack, sh.hack - sh.rings[0]].forEach(function (x) { g.fillRect(MX(x) - 0.8, CU.MY0, 1.6, CU.VIEW_H); });
      g.globalAlpha = 1;
      // the hack: two rubber footholds
      [-1, 1].forEach(function (s) {
        roundRect(g, MX(sh.hack - sh.rings[0] - 20) - 10 * sm, MY(s * 15) - 9 * sm, 20 * sm, 18 * sm, 3);
        g.fillStyle = '#1b1d24'; g.fill();
      });
      // frost over the paint, and a cold sheen
      g.globalAlpha = 0.16;
      g.save(); g.translate(X0 + shift, CU.MY0);
      g.fillStyle = g.createPattern(c.ice.node, 'repeat');
      if (g.fillStyle.setTransform) g.fillStyle.setTransform(new DOMMatrix().scale(0.5));
      g.fillRect(-shift - 1, 0, CU.VIEW_W + 2, CU.VIEW_H);
      g.restore();
      g.globalAlpha = 1;
      var sheen = g.createLinearGradient(X0, CU.MY0, X0 + CU.VIEW_W * 0.6, CU.MY0 + CU.VIEW_H);
      sheen.addColorStop(0, 'rgba(255,255,255,.16)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(120,160,200,.1)');
      g.fillStyle = sheen; g.fillRect(X0, CU.MY0, CU.VIEW_W, CU.VIEW_H);
      // the boards at the sides
      var board = function (y, dir) {
        var bg = g.createLinearGradient(0, y, 0, y + dir * 16);
        bg.addColorStop(0, 'rgba(20,32,50,.4)'); bg.addColorStop(1, 'rgba(20,32,50,0)');
        g.fillStyle = bg; g.fillRect(X0, Math.min(y, y + dir * 16), CU.VIEW_W, 16);
      };
      board(CU.MY0, 1); board(CU.MY0 + CU.VIEW_H, -1);
      if (MX(sh.back + 120) < X0 + CU.VIEW_W) { g.fillStyle = '#26364d'; g.fillRect(MX(sh.back + 120), CU.MY0, 40, CU.VIEW_H); }

      // the path the running stone took, scratched into the frost
      if (c.track.length > 1) {
        g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = sh.stone * sm * 0.4; g.lineCap = 'round';
        g.beginPath(); c.track.forEach(function (p, i) { if (i) g.lineTo(MX(p[0]), MY(p[1])); else g.moveTo(MX(p[0]), MY(p[1])); }); g.stroke();
        g.lineCap = 'butt';
      }

      // shot rock and, at the end, the measure
      var count = curlingCount(st);
      if (st.phase === 'endScore' || st.phase === 'settle' || st.phase === 'aim') {
        count.stones.forEach(function (s, i) {
          if (st.phase !== 'endScore' && i) return;
          var p = c.pos[s.id] || s;
          g.strokeStyle = alpha(teamColour(st, s.team), 0.9); g.lineWidth = 3;
          var pulse = STILL ? 0 : Math.sin(t * 4 + i) * 2;
          g.beginPath(); g.arc(MX(p.x), MY(p.y), sh.stone * sm + 6 + pulse, 0, TAU); g.stroke();
          if (st.phase === 'endScore') {
            g.strokeStyle = 'rgba(20,30,45,.7)'; g.lineWidth = 1.4; g.setLineDash([5, 4]);
            g.beginPath(); g.moveTo(MX(sh.tee), MY(0)); g.lineTo(MX(p.x), MY(p.y)); g.stroke(); g.setLineDash([]);
            label(g, String(i + 1), MX(p.x) + sh.stone * sm + 10, MY(p.y) - sh.stone * sm - 4, 14, '#fff');
          }
        });
      }

      // the broom the thrower is aiming at
      if (st.phase === 'aim') {
        var a = curlingAimOf(c), bx = MX(sh.tee), by = MY(a.broom), col = teamColour(st, st.next);
        g.strokeStyle = alpha(col, 0.9); g.lineWidth = 2.5; g.setLineDash([7, 5]);
        g.beginPath(); g.arc(bx, by, 30, 0, TAU); g.stroke(); g.setLineDash([]);
        g.save(); g.translate(bx, by); g.rotate(0.45);
        g.strokeStyle = INK; g.lineWidth = 5.5; g.beginPath(); g.moveTo(0, 0); g.lineTo(95, -95); g.stroke();
        g.strokeStyle = '#5b6170'; g.lineWidth = 3.5; g.stroke();
        g.fillStyle = 'rgba(20,40,70,.25)'; roundRect(g, -19, -6, 40, 18, 6); g.fill();
        roundRect(g, -20, -9, 40, 18, 6); g.fillStyle = shade(col, -0.1); g.fill(); g.strokeStyle = INK; g.lineWidth = 1.4; g.stroke();
        g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 0.9;
        for (var bb = -16; bb <= 16; bb += 3.2) { g.beginPath(); g.moveTo(bb, -6); g.lineTo(bb, 6); g.stroke(); }
        g.restore();
        // which way it will curl from here
        var dir = a.spin > 0 ? 1 : -1;
        g.strokeStyle = 'rgba(20,30,45,.8)'; g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(bx - 150, by); g.quadraticCurveTo(bx - 50, by, bx - 18, by + dir * 34); g.stroke();
        g.fillStyle = 'rgba(20,30,45,.8)';
        g.beginPath(); g.moveTo(bx - 18, by + dir * 34); g.lineTo(bx - 30, by + dir * 22); g.lineTo(bx - 14, by + dir * 20); g.closePath(); g.fill();
        var below = dir < 0 ? a.broom < 140 : a.broom < -140;
        label(g, (a.spin > 0 ? '↻' : '↺') + ' ' + curlingZoneName(st, a.weight), bx + 20, by + (below ? 52 : -52), 15, '#fff');
      }

      // stones
      stones.forEach(function (s) {
        var p = c.pos[s[0]], x = MX(p.x), y = MY(p.y);
        if (x < -40 || x > CU.W + 40) return;
        drawStone(g, c.sprite, x, y, sh.stone * sm, p.rot, teamColour(st, s[1]));
      });

      // sweepers' brooms in front of the running stone
      if (live && st.sweeping && live[2] < sh.tee) {
        var lp = c.pos[live[0]], sx = MX(lp.x + sh.stone + 22), sy = MY(lp.y);
        [-1, 1].forEach(function (side) {
          var wob = STILL ? 0 : Math.sin(t * 32 + side) * 10;
          g.save(); g.translate(sx + wob * 0.3, sy + side * 16 + wob);
          g.strokeStyle = '#3a3f4b'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(-40, side * 60); g.stroke();
          roundRect(g, -5, -13, 10, 26, 4); g.fillStyle = shade(teamColour(st, live[1]), -0.2); g.fill(); g.strokeStyle = INK; g.lineWidth = 1; g.stroke();
          g.restore();
        });
        if (!STILL && Math.random() < 0.6) burst(c.fx, lp.x + sh.stone + 30, lp.y, 2, { speed: 40, life: 0.4, size: 2.2, drag: 2, colours: ['rgba(255,255,255,.9)'] });
      }

      g.save(); g.translate(X0 - c.cam * sm, MY(0)); g.scale(sm, sm);
      drawFx(g, c.fx, dt);
      g.restore();
      g.restore();
      roundRect(g, X0, CU.MY0, CU.VIEW_W, CU.VIEW_H, 10); g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 1; g.stroke();

      // the end's result
      if (st.phase === 'endScore' && st.lastEnd) {
        var le = st.lastEnd, several = le.team !== null && v.state.players.filter(function (p) { return p.team === le.team; }).length > 1;
        var msg = le.team === null ? 'Blank end — nobody scores' : teamLabel(v, le.team) + (several ? ' score ' : ' scores ') + le.points;
        var bw = Math.min(CU.VIEW_W - 40, 120 + msg.length * 14), bx0 = CU.W / 2 - bw / 2, by0 = CU.MY0 + 14;
        roundRect(g, bx0, by0, bw, 70, 14); g.fillStyle = 'rgba(14,20,30,.72)'; g.fill();
        g.strokeStyle = le.team === null ? 'rgba(255,255,255,.3)' : alpha(teamColour(st, le.team), 0.9); g.lineWidth = 2; g.stroke();
        label(g, 'End ' + le.end, CU.W / 2, by0 + 20, 16, '#cfe0ef');
        label(g, msg, CU.W / 2, by0 + 47, 26, le.team === null ? '#fff' : shade(teamColour(st, le.team), 0.35));
      }
      if (st.phase === 'aim' && st.endsIn && curlingMyThrow(c)) {
        var left = Math.max(0, c.deadline - performance.now());
        if (left < 10000) label(g, Math.ceil(left / 1000) + 's', X0 + CU.VIEW_W - 30, CU.MY0 + 24, 18, left < 5000 ? '#ff6b5e' : '#fff');
      }
    },

    banner: function (v, mine) {
      var st = v.state, myTeam = mine === null ? null : mine % 2;
      if (st.phase === 'aim') {
        if (st.thrower === mine) return 'Your throw. Click the ice to place the broom, pick a turn and a weight, then throw.';
        return nameOf(v, st.thrower) + ' is lining up a throw.';
      }
      if (st.phase === 'run') return st.next === myTeam ? 'Sweep! Hold space (or the button) to carry it further and straighter.' : 'Stone running…';
      if (st.phase === 'endScore') return 'End ' + st.end + ' scored.';
      return 'End ' + st.end + ' of ' + st.ends + '.';
    },
    note: function (p, st) { return (p.team ? 'team 2' : 'team 1') + ' · ' + st.teams[p.team].points; }
  });

  function curlingMyThrow(c) {
    var v = c.ctx.view, st = v.state;
    return v.phase === 'active' && st.phase === 'aim' && st.thrower === c.ctx.mySeat;
  }
  function curlingAimOf(c) { return curlingMyThrow(c) ? c.aim : (c.ctx.view.state.aim || { broom: 0, weight: 0.45, spin: 1 }); }
  function curlingSendAim(c) {
    var now = performance.now();
    if (c.aimSentAt && now - c.aimSentAt < 110) {
      clearTimeout(c.aimTimer);
      c.aimTimer = setTimeout(function () { curlingSendAim(c); }, 120);
      return;
    }
    c.aimSentAt = now;
    c.ctx.input({ aim: { broom: Math.round(c.aim.broom), weight: c.aim.weight, spin: c.aim.spin } });
  }
  /** Where a weight would stop on untouched ice. */
  function curlingStopAt(st, w) {
    var s = st.slider;
    return w <= s.drawShare ? s.drawMin + w / s.drawShare * (s.drawMax - s.drawMin) : Infinity;
  }
  function curlingZoneName(st, w) {
    var d = curlingStopAt(st, w), sh = st.sheet;
    if (d === Infinity) return 'takeout';
    if (d < sh.hogFar) return 'short of the hog';
    if (d < sh.tee - sh.rings[0]) return 'guard';
    if (d <= sh.back) return 'draw to the house';
    return 'through the house';
  }
  /** The coloured strip behind the weight slider: short, guard, house, through, takeout. */
  function curlingZones(c, st) {
    var s = st.slider, sh = st.sheet;
    var at = function (d) { return (d - s.drawMin) / (s.drawMax - s.drawMin) * s.drawShare * 100; };
    var hog = at(sh.hogFar), front = at(sh.tee - sh.rings[0]), back = at(sh.back), take = s.drawShare * 100;
    c.zones.style.background = 'linear-gradient(90deg, var(--line) 0 ' + hog + '%, #7fb3e6 ' + hog + '% ' + front + '%, #e86a5e ' + front + '% ' + back + '%, #b9c2cf ' + back + '% ' + take + '%, #f2c318 ' + take + '% 100%)';
    c.zoneText.textContent = '';
    [['Guard', (hog + front) / 2], ['House', (front + back) / 2], ['Takeout', (take + 100) / 2]].forEach(function (z) {
      var sp = el('span', null, z[0]); sp.style.left = z[1] + '%'; c.zoneText.appendChild(sp);
    });
  }
  function curlingControls(c) {
    var v = c.ctx.view, st = v.state, mine = curlingMyThrow(c);
    show(c.controls, mine);
    var myTeam = c.ctx.mySeat === null ? null : c.ctx.mySeat % 2;
    var sweeper = v.phase === 'active' && st.phase === 'run' && st.next === myTeam;
    show(c.sweepBtn, sweeper);
    c.sweepBtn.classList.toggle('is-on', !!(sweeper && c.sweeping));
    if (!sweeper && c.sweeping) { c.sweeping = false; }
    if (!mine) return;
    if (document.activeElement !== c.slider) c.slider.value = String(c.aim.weight);
    c.spinBtns[0].classList.toggle('is-on', c.aim.spin < 0);
    c.spinBtns[1].classList.toggle('is-on', c.aim.spin > 0);
    c.spinBtns[0].setAttribute('aria-pressed', String(c.aim.spin < 0));
    c.spinBtns[1].setAttribute('aria-pressed', String(c.aim.spin > 0));
    c.throwBtn.textContent = 'Throw — ' + curlingZoneName(st, c.aim.weight);
  }
  /** The scoreboard: one row a team, a column an end, the hammer marked. */
  function curlingBoard(c, v) {
    var st = v.state, key = JSON.stringify([st.teams, st.end, st.thrown, st.first, st.phase]);
    if (c.boardKey === key) return;
    c.boardKey = key;
    var tbl = c.board, ends = Math.max(st.ends, st.end);
    tbl.textContent = '';
    var hr = el('tr');
    hr.appendChild(el('th', 'cu-team', 'Team'));
    for (var e = 1; e <= ends; e++) hr.appendChild(el('th', e === st.end ? 'is-now' : null, e > st.ends ? 'X' : String(e)));
    hr.appendChild(el('th', 'cu-total', 'Total'));
    hr.appendChild(el('th', 'cu-left', 'Stones'));
    var thead = el('thead'); thead.appendChild(hr); tbl.appendChild(thead);
    var body = el('tbody');
    [0, 1].forEach(function (team) {
      var tr = el('tr');
      var th = el('th', 'cu-team');
      var dot = el('i', 'cu-dot'); dot.style.background = teamColour(st, team);
      th.appendChild(dot);
      th.appendChild(document.createTextNode(teamLabel(v, team)));
      if (team !== st.first && !st.over) th.appendChild(el('span', 'cu-hammer', 'hammer'));
      tr.appendChild(th);
      for (var e2 = 1; e2 <= ends; e2++) {
        var pts = st.teams[team].ends[e2 - 1];
        tr.appendChild(el('td', e2 === st.end ? 'is-now' : null, pts === undefined ? '' : String(pts)));
      }
      tr.appendChild(el('td', 'cu-total', String(st.teams[team].points)));
      var left = el('td', 'cu-left');
      for (var k = 0; k < st.perEnd; k++) {
        var ic = el('i', 'cu-stone' + (k < st.thrown[team] ? ' is-used' : ''));
        ic.style.background = teamColour(st, team);
        left.appendChild(ic);
      }
      tr.appendChild(left);
      body.appendChild(tr);
    });
    tbl.appendChild(body);
  }

  // =================================================================
  // Blob Arena
  // =================================================================
  var BL = { W: 900, H: 600, FOOD: ['#5ef2d0', '#f6d45a', '#ff8fd8', '#8fb8ff', '#b4ff6a', '#ffb36b'] };

  /** The engine's slot hash, so each screen puts the food exactly where the server does. */
  function blobHash(seed, i, g) {
    var h = (seed ^ Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(g + 7, 0x85ebca6b)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }
  function blobFoodAt(seed, size, i, g) {
    var a = blobHash(seed, i, g), b = blobHash(seed ^ 0x5bd1e995, i, g);
    return [20 + (a % 100000) / 100000 * (size - 40), 20 + (b % 100000) / 100000 * (size - 40), a % BL.FOOD.length];
  }
  /** A glowing dot, painted once per colour. */
  function glowSprite(colour) {
    var o = off(24, 24, 3), g = o.g;
    var gr = g.createRadialGradient(12, 12, 0, 12, 12, 12);
    gr.addColorStop(0, alpha(colour, 0.55)); gr.addColorStop(1, alpha(colour, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 24, 24);
    var core = g.createRadialGradient(10.5, 10.5, 0.5, 12, 12, 5);
    core.addColorStop(0, '#ffffff'); core.addColorStop(0.4, shade(colour, 0.3)); core.addColorStop(1, colour);
    g.fillStyle = core; g.beginPath(); g.arc(12, 12, 4.6, 0, TAU); g.fill();
    return o;
  }
  /** Light through a rippled surface: the bright seams between cells (the gap
      between the nearest and second-nearest of a few tiling points). Painted
      once; two copies drift across each other to make it move. */
  function causticTile() {
    var N = 192, node = document.createElement('canvas');
    node.width = node.height = N;
    var g = node.getContext('2d'), img = g.createImageData(N, N), R = rng(4242), pts = [];
    for (var i = 0; i < 16; i++) {
      var px = R() * N, py = R() * N;
      for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) pts.push(px + dx * N, py + dy * N);
    }
    for (var y = 0; y < N; y++) {
      for (var x = 0; x < N; x++) {
        var f1 = 1e9, f2 = 1e9;
        for (var k = 0; k < pts.length; k += 2) {
          var ddx = x - pts[k], ddy = y - pts[k + 1], d = ddx * ddx + ddy * ddy;
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
        }
        var edge = Math.sqrt(f2) - Math.sqrt(f1), v = Math.max(0, 1 - edge / 9);
        var o = (y * N + x) * 4;
        img.data[o] = 150; img.data[o + 1] = 255; img.data[o + 2] = 232; img.data[o + 3] = Math.round(v * v * v * 150);
      }
    }
    g.putImageData(img, 0, 0);
    return { node: node, w: N, h: N };
  }

  function blobRows(c) { return (c.ctx.view.state.blobs || []); }
  function blobMine(c) {
    var me = c.ctx.mySeat;
    return me === null ? null : blobRows(c).filter(function (r) { return r[0] === me; })[0] || null;
  }

  /** New positions arrived (a frame or a full state): keep two for smoothing and note what changed. */
  function blobsTake(c) {
    var st = c.ctx.view.state, now = performance.now();
    c.prev = c.cur || { at: now, rows: st.blobs };
    c.cur = { at: now, rows: st.blobs };
    // somebody vanished: eaten. somebody appeared: back again.
    (st.blobs || []).forEach(function (r) {
      var was = c.alive[r[0]];
      if (was === 1 && !r[4]) {
        var old = (c.prev.rows || []).filter(function (q) { return q[0] === r[0]; })[0] || r;
        var col = st.players[r[0]].colour, rad = 5 * Math.sqrt(old[3]);
        burst(c.fx, old[1], old[2], 26, { speed: rad * 4 + 90, life: 0.9, size: Math.max(3, rad * 0.16), drag: 2.4, colours: [col, shade(col, 0.4), '#ffffff'] });
        ring(c.fx, old[1], old[2], alpha(col, 0.9), rad * 2.2, 0.7, 6);
        if (r[0] === c.ctx.mySeat) sfx('gulp');
      } else if (was === 0 && r[4]) {
        ring(c.fx, r[1], r[2], 'rgba(255,255,255,.9)', 70, 0.6, 4);
        if (r[0] === c.ctx.mySeat) sfx('pop');
      }
      c.alive[r[0]] = r[4];
    });
    // food that was eaten pops where it was; the new piece fades in where it lands
    if (typeof st.food === 'string' && st.food !== c.foodText) {
      var first = !c.foodText;
      for (var i = 0; i < st.food.length; i++) {
        if (!first && c.foodText[i] === st.food[i]) continue;
        var old2 = c.food[i];
        if (!first && old2) burst(c.fx, old2[0], old2[1], 4, { kind: 'spark', speed: 60, life: 0.35, size: 1.6, drag: 4, colours: [BL.FOOD[old2[2]]] });
        var f = blobFoodAt(st.seed, st.size, i, parseInt(st.food[i], 36));
        f.push(first ? 0 : now);
        c.food[i] = f;
      }
      c.foodText = st.food;
    }
  }

  function blobPath(g, x, y, r, t, seat, vx, vy, size, z, camx, camy, W, H) {
    var n = 34, sp = Math.hypot(vx, vy), va = Math.atan2(vy, vx), stretch = Math.min(0.13, sp / 1400);
    g.beginPath();
    for (var i = 0; i <= n; i++) {
      var a = i / n * TAU;
      var wob = STILL ? 0 : 0.032 * Math.sin(3 * a + t * 2.3 + seat * 1.7) + 0.022 * Math.sin(5 * a - t * 3.1 + seat * 2.9);
      var rr = r * (1 + wob + stretch * Math.cos(2 * (a - va)));
      var wx = clamp(x + Math.cos(a) * rr, 0, size), wy = clamp(y + Math.sin(a) * rr, 0, size);   // squashed against the walls
      var sx = (wx - camx) * z + W / 2, sy = (wy - camy) * z + H / 2;
      if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy);
    }
    g.closePath();
  }

  window.Arcade.add('blobs', {
    build: function (c) {
      c.cv = canvas(BL.W, BL.H, 'blob-pond');
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(DPAD.concat([{ k: 'fire', label: 'Dash', text: 'Dash' }])));
      c.fx = []; c.food = []; c.foodText = ''; c.alive = {}; c.eyes = {};
      c.sprites = BL.FOOD.map(glowSprite);
      c.caustic = causticTile();
      var R = rng(99);
      c.motes = []; for (var i = 0; i < 140; i++) c.motes.push([R(), R(), 0.4 + R() * 1.2, R()]);
      c.cam = null;
      c.steer = { ax: 0, ay: 0 };
      var steerTo = function (e) {
        var mine = blobMine(c);
        if (!mine || !c.screenMe) return;
        var p = pointIn(c.cv, e), dx = p.x - c.screenMe[0], dy = p.y - c.screenMe[1], d = Math.hypot(dx, dy);
        c.pointerMode = true;
        if (d < 6) blobSend(c, 0, 0, false);
        else { var k = Math.min(1, d / 150) / d; blobSend(c, dx * k, dy * k, false); }
      };
      on(c.cv.node, 'pointermove', steerTo);
      on(c.cv.node, 'pointerdown', function (e) { steerTo(e); e.preventDefault(); });
      on(c.cv.node, 'pointerleave', function (e) { if (e.pointerType !== 'mouse') blobSend(c, 0, 0, false); });
      blobsTake(c);
    },
    update: function (c) { blobsTake(c); },
    frame: function (c) { blobsTake(c); },
    key: function (c, k, down) {
      if (k === 'fire') { if (down) blobSend(c, c.steer.ax, c.steer.ay, true); return; }
      var kk = c.keys, ax = (kk.r ? 1 : 0) - (kk.l ? 1 : 0), ay = (kk.d ? 1 : 0) - (kk.u ? 1 : 0);
      c.pointerMode = false;
      var l = Math.hypot(ax, ay) || 1;
      blobSend(c, ax / l, ay / l, false);
    },

    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, W = BL.W, H = BL.H, dt = tickOf(c), t = performance.now() / 1000;
      var size = st.size, now = performance.now();
      var k = c.cur && c.prev ? clamp((now - c.cur.at) / 50, 0, 1) : 1;
      var rows = (c.cur ? c.cur.rows : st.blobs) || [];
      var pos = {};
      rows.forEach(function (r) {
        var p = (c.prev && c.prev.rows || []).filter(function (q) { return q[0] === r[0]; })[0];
        var jump = !p || !p[4] || Math.hypot(p[1] - r[1], p[2] - r[2]) > 300;
        var x = jump ? r[1] : lerp(p[1], r[1], k), y = jump ? r[2] : lerp(p[2], r[2], k), m = jump ? r[3] : lerp(p[3], r[3], k);
        pos[r[0]] = { seat: r[0], x: x, y: y, m: m, r: 5 * Math.sqrt(m), alive: r[4], dash: r[5], shield: r[6], back: r[7],
          vx: p && !jump ? (r[1] - p[1]) * 20 : 0, vy: p && !jump ? (r[2] - p[2]) * 20 : 0 };
      });
      var me = c.ctx.mySeat !== null ? pos[c.ctx.mySeat] : null;

      // camera
      var tz, tx, ty;
      if (me && me.alive) { tz = clamp(1.25 * Math.pow(22 / me.r, 0.45), 0.4, 1.25); tx = me.x; ty = me.y; }
      else if (me && c.cam) { tz = Math.max(0.35, c.cam.z * 0.995); tx = c.cam.x; ty = c.cam.y; }
      else { tz = Math.min(W, H) / size * 0.96; tx = size / 2; ty = size / 2; }
      if (!c.cam) c.cam = { x: tx, y: ty, z: tz };
      var ease = STILL ? 1 : 1 - Math.exp(-dt * 6);
      c.cam.x += (tx - c.cam.x) * ease; c.cam.y += (ty - c.cam.y) * ease; c.cam.z += (tz - c.cam.z) * (STILL ? 1 : 1 - Math.exp(-dt * 2));
      var z = c.cam.z, cx = c.cam.x, cy = c.cam.y;
      var SX = function (x) { return (x - cx) * z + W / 2; }, SY = function (y) { return (y - cy) * z + H / 2; };

      // deep water, drifting motes, light through the surface
      var bg = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.75);
      bg.addColorStop(0, '#0d4150'); bg.addColorStop(1, '#04151c');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(160,255,235,.16)';
      c.motes.forEach(function (m) {
        var mx = ((m[0] * W * 2 - cx * z * 0.35 + (STILL ? 0 : t * 6 * m[3])) % W + W) % W;
        var my = ((m[1] * H * 2 - cy * z * 0.35) % H + H) % H;
        g.beginPath(); g.arc(mx, my, m[2], 0, TAU); g.fill();
      });
      g.save();
      g.globalCompositeOperation = 'lighter';
      [[1, 7, 0.42, 1.7], [1, -5, 0.3, 2.3]].forEach(function (layer) {
        var pat = g.createPattern(c.caustic.node, 'repeat');
        var ox = -cx * z * layer[0] + (STILL ? 0 : t * layer[1]), oy = -cy * z * layer[0] + (STILL ? 0 : t * layer[1] * 0.6);
        if (pat.setTransform) pat.setTransform(new DOMMatrix().translate(ox, oy).scale(layer[3] * z));
        g.globalAlpha = layer[2];
        g.fillStyle = pat; g.fillRect(0, 0, W, H);
      });
      g.restore();

      // the dish: a faint lattice inside, darker beyond the membrane
      var step = 80, x0 = Math.floor((cx - W / 2 / z) / step) * step, y0 = Math.floor((cy - H / 2 / z) / step) * step;
      g.fillStyle = 'rgba(150,255,230,.08)';
      for (var gx = Math.max(0, x0); gx <= Math.min(size, cx + W / 2 / z); gx += step) {
        for (var gy = Math.max(0, y0); gy <= Math.min(size, cy + H / 2 / z); gy += step) {
          g.beginPath(); g.arc(SX(gx), SY(gy), Math.max(1, 1.6 * z), 0, TAU); g.fill();
        }
      }
      g.save();
      g.fillStyle = 'rgba(0,6,10,.55)';
      g.beginPath(); g.rect(0, 0, W, H); g.rect(SX(0), SY(0), size * z, size * z); g.fill('evenodd');
      g.shadowColor = '#5ef2d0'; g.shadowBlur = 14; g.strokeStyle = 'rgba(94,242,208,.75)'; g.lineWidth = 2.5;
      g.strokeRect(SX(0), SY(0), size * z, size * z);
      g.restore();

      // food
      var half = 12 * Math.max(0.6, z);
      c.food.forEach(function (f, i) {
        var fx = SX(f[0]), fy = SY(f[1]);
        if (fx < -20 || fy < -20 || fx > W + 20 || fy > H + 20) return;
        var grow = f[3] ? clamp((now - f[3]) / 400, 0, 1) : 1;
        var s = half * (STILL ? 1 : 1 + 0.12 * Math.sin(t * 3 + i)) * grow;
        g.drawImage(c.sprites[f[2]].node, fx - s, fy - s, s * 2, s * 2);
      });
      // dropped mass
      var cr = st.crumbs || [];
      for (var ci = 0; ci < cr.length; ci += 3) {
        var rr = (3 * Math.sqrt(cr[ci + 2]) + 3) * z, ox = SX(cr[ci]), oy = SY(cr[ci + 1]);
        if (ox < -30 || oy < -30 || ox > W + 30 || oy > H + 30) continue;
        var jg = g.createRadialGradient(ox - rr * 0.3, oy - rr * 0.3, rr * 0.1, ox, oy, rr);
        jg.addColorStop(0, '#ffe2b8'); jg.addColorStop(1, '#ff9a5c');
        g.fillStyle = jg; g.beginPath(); g.arc(ox, oy, rr, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(14,16,22,.6)'; g.lineWidth = 1; g.stroke();
      }

      // blobs smallest first; mines go over the small ones (they hide underneath) and under the big
      var list = Object.keys(pos).map(function (s) { return pos[s]; }).filter(function (b) { return b.alive; }).sort(function (a, b) { return a.m - b.m; });
      var mines = st.mines || [], minesDrawn = false, myBig = me && me.alive && me.m >= st.mineMass;
      var drawMines = function () {
        for (var mi = 0; mi < mines.length; mi += 2) {
          var mx = SX(mines[mi]), my = SY(mines[mi + 1]), mr = st.mineR * z;
          if (mx < -mr * 2 || my < -mr * 2 || mx > W + mr * 2 || my > H + mr * 2) continue;
          g.save(); g.translate(mx, my); g.rotate(STILL ? 0 : t * 0.35 + mi);
          if (myBig) {
            g.fillStyle = 'rgba(255,80,70,' + (0.18 + (STILL ? 0 : 0.12 * Math.sin(t * 6))) + ')';
            g.beginPath(); g.arc(0, 0, mr * 1.6, 0, TAU); g.fill();
          }
          g.beginPath();
          for (var sp = 0; sp < 32; sp++) {
            var ra = sp / 32 * TAU, rad = sp % 2 ? mr * 0.86 : mr * 1.22;
            if (sp) g.lineTo(Math.cos(ra) * rad, Math.sin(ra) * rad); else g.moveTo(rad, 0);
          }
          g.closePath();
          var mg = g.createRadialGradient(-mr * 0.3, -mr * 0.3, mr * 0.1, 0, 0, mr * 1.2);
          mg.addColorStop(0, '#9dffc0'); mg.addColorStop(0.6, '#3cc775'); mg.addColorStop(1, '#1b7a44');
          g.fillStyle = mg; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.6; g.lineJoin = 'round'; g.stroke();
          g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(-mr * 0.25, -mr * 0.28, mr * 0.22, 0, TAU); g.fill();
          g.restore();
        }
      };
      list.forEach(function (b) {
        if (!minesDrawn && b.m >= st.mineMass) { drawMines(); minesDrawn = true; }
        var col = st.players[b.seat].colour, R0 = b.r, sr = R0 * z, bx = SX(b.x), by = SY(b.y);
        if (bx < -sr * 1.5 || by < -sr * 1.5 || bx > W + sr * 1.5 || by > H + sr * 1.5) return;
        if (b.dash && !STILL) {
          for (var gh = 3; gh >= 1; gh--) {
            g.fillStyle = alpha(col, 0.12 * (4 - gh));
            g.beginPath(); g.arc(bx - b.vx * 0.03 * gh * z, by - b.vy * 0.03 * gh * z, sr * (1 - gh * 0.06), 0, TAU); g.fill();
          }
        }
        // glow, body, membrane
        g.save();
        g.shadowColor = alpha(col, 0.65); g.shadowBlur = Math.min(30, 10 + sr * 0.25);
        blobPath(g, b.x, b.y, R0, t, b.seat, b.vx, b.vy, size, z, cx, cy, W, H);
        var body = g.createRadialGradient(bx - sr * 0.35, by - sr * 0.4, sr * 0.08, bx, by, sr * 1.1);
        body.addColorStop(0, shade(col, 0.55)); body.addColorStop(0.55, shade(col, 0.05)); body.addColorStop(1, shade(col, -0.35));
        g.fillStyle = body; g.fill();
        g.restore();
        blobPath(g, b.x, b.y, R0, t, b.seat, b.vx, b.vy, size, z, cx, cy, W, H);
        g.lineWidth = Math.max(2, sr * 0.07); g.strokeStyle = shade(col, -0.45); g.stroke();
        g.lineWidth = 1.4; g.strokeStyle = INK; g.stroke();
        // what floats inside
        g.save(); g.clip();
        for (var o = 0; o < 5; o++) {
          var oa = b.seat * 2.1 + o * 1.3 + (STILL ? 0 : t * (0.25 + o * 0.07)), od = sr * (0.25 + 0.12 * o);
          g.fillStyle = 'rgba(255,255,255,' + (0.07 + o * 0.015) + ')';
          g.beginPath(); g.arc(bx + Math.cos(oa) * od, by + Math.sin(oa * 1.3) * od, sr * (0.12 + 0.03 * (o % 3)), 0, TAU); g.fill();
        }
        g.fillStyle = 'rgba(255,255,255,.3)';
        g.beginPath(); g.ellipse(bx - sr * 0.38, by - sr * 0.45, sr * 0.32, sr * 0.17, -0.7, 0, TAU); g.fill();
        g.restore();
        // eyes that look where it is going
        var e = c.eyes[b.seat] || (c.eyes[b.seat] = { a: 0, blinkAt: t + 2 + b.seat });
        if (Math.hypot(b.vx, b.vy) > 8) e.a = Math.atan2(b.vy, b.vx);
        if (t > e.blinkAt + 0.14) e.blinkAt = t + 2.5 + ((b.seat * 7919 + Math.floor(t)) % 30) / 10;
        var blink = t > e.blinkAt && t < e.blinkAt + 0.14 && !STILL;
        var er = Math.max(2.6, sr * 0.17), ex = Math.cos(e.a), ey = Math.sin(e.a);
        [-1, 1].forEach(function (side) {
          var px = bx + ex * sr * 0.2 + side * sr * 0.27, py = by + ey * sr * 0.16 - sr * 0.12;
          g.fillStyle = '#fff'; g.strokeStyle = INK; g.lineWidth = 1.1;
          g.beginPath(); g.ellipse(px, py, er, blink ? er * 0.15 : er * 1.1, 0, 0, TAU); g.fill(); g.stroke();
          if (!blink) {
            g.fillStyle = '#111318';
            g.beginPath(); g.arc(px + ex * er * 0.38, py + ey * er * 0.38, er * 0.5, 0, TAU); g.fill();
            g.fillStyle = '#fff'; g.beginPath(); g.arc(px + ex * er * 0.38 - er * 0.18, py + ey * er * 0.38 - er * 0.2, er * 0.15, 0, TAU); g.fill();
          }
        });
        if (b.shield) {
          g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2; g.setLineDash([6, 6]); g.lineDashOffset = -t * 30;
          g.beginPath(); g.arc(bx, by, sr + 8, 0, TAU); g.stroke(); g.setLineDash([]);
        }
        var fs = clamp(sr * 0.3, 12, 22);
        if (sr > 70) {                                     // big enough to wear its name
          label(g, nameOf(v, b.seat), bx, by + sr * 0.42, fs, '#fff');
          label(g, String(Math.round(b.m)), bx, by + sr * 0.42 + fs * 0.95, Math.max(10, fs * 0.62), 'rgba(255,255,255,.85)');
        } else {
          label(g, nameOf(v, b.seat) + '  ' + Math.round(b.m), bx, by + sr + 14, 12, '#fff');
        }
        if (me && b.seat !== me.seat && me.alive) {          // who you can eat, and who can eat you
          var can = me.m >= b.m * st.eatRatio, risk = b.m >= me.m * st.eatRatio;
          if (can || risk) {
            g.strokeStyle = can ? 'rgba(123,228,149,.8)' : 'rgba(255,96,86,.85)'; g.lineWidth = 2.5;
            g.beginPath(); g.arc(bx, by, sr + 4, -Math.PI * 0.75, -Math.PI * 0.25); g.stroke();
          }
        }
        if (me && b.seat === me.seat) c.screenMe = [bx, by];
      });
      if (!minesDrawn) drawMines();

      g.save(); g.translate(W / 2 - cx * z, H / 2 - cy * z); g.scale(z, z);
      drawFx(g, c.fx, dt);
      g.restore();

      // the board of who is heaviest
      var ranked = rows.slice().sort(function (a, b) { return (b[4] ? b[3] : 0) - (a[4] ? a[3] : 0); });
      var lbH = 22 + Math.min(5, ranked.length) * 18;
      roundRect(g, W - 190, 12, 178, lbH, 10); g.fillStyle = 'rgba(4,18,24,.6)'; g.fill();
      g.strokeStyle = 'rgba(94,242,208,.3)'; g.lineWidth = 1; g.stroke();
      g.font = '800 12px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#9ff5df';
      g.fillText('Heaviest', W - 178, 26);
      ranked.slice(0, 5).forEach(function (r, i) {
        var y = 44 + i * 18, mine = r[0] === c.ctx.mySeat;
        g.fillStyle = st.players[r[0]].colour; g.beginPath(); g.arc(W - 172, y, 4.5, 0, TAU); g.fill();
        g.font = (mine ? '800 ' : '600 ') + '12px system-ui, sans-serif'; g.fillStyle = mine ? '#fff' : 'rgba(255,255,255,.82)';
        g.textAlign = 'left'; g.fillText((i + 1) + '. ' + nameOf(v, r[0]).slice(0, 14), W - 162, y);
        g.textAlign = 'right'; g.fillText(r[4] ? String(Math.round(r[3])) : '—', W - 22, y);
      });
      // the minimap
      var mm = 110, mx0 = W - mm - 12, my0 = H - mm - 12, ms = mm / size;
      roundRect(g, mx0, my0, mm, mm, 8); g.fillStyle = 'rgba(4,18,24,.6)'; g.fill(); g.strokeStyle = 'rgba(94,242,208,.35)'; g.stroke();
      g.fillStyle = 'rgba(80,220,140,.8)';
      for (var q = 0; q < mines.length; q += 2) { g.fillRect(mx0 + mines[q] * ms - 1.5, my0 + mines[q + 1] * ms - 1.5, 3, 3); }
      rows.forEach(function (r) {
        if (!r[4]) return;
        g.fillStyle = st.players[r[0]].colour;
        g.beginPath(); g.arc(mx0 + r[1] * ms, my0 + r[2] * ms, Math.max(2, 5 * Math.sqrt(r[3]) * ms), 0, TAU); g.fill();
        if (r[0] === c.ctx.mySeat) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }
      });
      g.save(); roundRect(g, mx0, my0, mm, mm, 8); g.clip();
      g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 1;
      g.strokeRect(mx0 + (cx - W / 2 / z) * ms, my0 + (cy - H / 2 / z) * ms, W / z * ms, H / z * ms);
      g.restore();

      // time and your own numbers
      if (st.phase === 'play') {
        var left = Math.max(0, c.deadline - now);
        label(g, K.clock(left), 60, 30, 24, left < 20000 ? '#ff7a6e' : '#fff');
        if (me) {
          var rank = ranked.findIndex(function (r) { return r[0] === me.seat; }) + 1;
          label(g, 'mass ' + Math.round(me.m) + ' · #' + rank + ' of ' + rows.length, 22, 58, 13, '#c9fff1', 'left');
        }
      }
      if (me && !me.alive && v.phase === 'active' && st.phase === 'play') {
        g.fillStyle = 'rgba(4,10,14,.5)'; g.fillRect(0, H / 2 - 50, W, 100);
        label(g, 'Swallowed!', W / 2, H / 2 - 12, 34, '#ff8f84');
        label(g, 'Back in ' + Math.max(1, Math.ceil(me.back / 1000)) + '…', W / 2, H / 2 + 24, 18, '#fff');
      }
      if (v.phase === 'active' && st.phase === 'countdown') K.bigText(g, W, H, String(Math.max(1, K.secondsLeft())), 'Eat what is smaller than you. Run from what is bigger.');
    },

    banner: function (v, mine) {
      if (mine === null) return 'Three minutes. Heaviest blob at the bell wins.';
      return 'Steer with the mouse or arrow keys. Space dashes (costs a little mass). A green arc means you can eat them; red means run.';
    },
    note: function (p) { return p.score + ' mass'; }
  });

  /** Steering goes to the server only when it changes enough to matter, at most
      about twenty times a second; the latest direction always gets through. */
  function blobSend(c, ax, ay, fire) {
    c.want = { ax: ax, ay: ay };
    var moved = Math.abs(ax - c.steer.ax) > 0.04 || Math.abs(ay - c.steer.ay) > 0.04;
    if (!fire && !moved) return;
    var flush = function () {
      c.steerTimer = 0;
      c.sentAt = performance.now();
      c.steer = { ax: c.want.ax, ay: c.want.ay };
      c.ctx.input({ ax: Math.round(c.steer.ax * 100) / 100, ay: Math.round(c.steer.ay * 100) / 100, fire: !!fire });
    };
    var wait = c.sentAt ? 45 - (performance.now() - c.sentAt) : 0;
    if (fire || wait <= 0) { clearTimeout(c.steerTimer); flush(); return; }
    if (!c.steerTimer) c.steerTimer = setTimeout(flush, wait);
  }

  // =================================================================
  // Go
  // =================================================================
  var GO = { S: 560, PAD: 64, LETTERS: 'ABCDEFGHJ' };

  function goBoard(n) {
    var S = GO.S, P = GO.PAD, cell = (S - 2 * P) / (n - 1);
    var o = off(S, S, 2), g = o.g, R = rng(9091);
    g.save();
    g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 16; g.shadowOffsetY = 6;
    roundRect(g, 10, 8, S - 20, S - 20, 10); g.fillStyle = '#c99a52'; g.fill();
    g.restore();
    g.save();
    roundRect(g, 10, 8, S - 20, S - 20, 10); g.clip();
    var wood = g.createLinearGradient(0, 0, S, S);
    wood.addColorStop(0, '#e6bd73'); wood.addColorStop(0.5, '#dcae62'); wood.addColorStop(1, '#cf9c50');
    g.fillStyle = wood; g.fillRect(0, 0, S, S);
    // straight grain, with a slow wander
    for (var k = 0; k < 140; k++) {
      var y0 = R() * S, amp = 2 + R() * 7, f = 0.004 + R() * 0.01, ph = R() * TAU;
      g.strokeStyle = R() < 0.5 ? 'rgba(150,96,34,' + (0.05 + R() * 0.12) + ')' : 'rgba(255,232,180,' + (0.05 + R() * 0.1) + ')';
      g.lineWidth = 0.5 + R() * 1.6;
      g.beginPath();
      for (var x = 0; x <= S; x += 8) { var y = y0 + Math.sin(x * f + ph) * amp + Math.sin(x * f * 3.1) * amp * 0.25; if (x) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
    }
    g.restore();
    roundRect(g, 10.5, 8.5, S - 21, S - 21, 10); g.strokeStyle = 'rgba(255,240,205,.5)'; g.lineWidth = 1.5; g.stroke();
    roundRect(g, 10, 8, S - 20, S - 20, 10); g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke();

    // the grid, a touch heavier at the edge
    g.strokeStyle = 'rgba(40,26,10,.85)'; g.lineCap = 'square';
    for (var i = 0; i < n; i++) {
      g.lineWidth = i === 0 || i === n - 1 ? 1.8 : 1.1;
      g.beginPath(); g.moveTo(P, P + i * cell); g.lineTo(P + (n - 1) * cell, P + i * cell); g.stroke();
      g.beginPath(); g.moveTo(P + i * cell, P); g.lineTo(P + i * cell, P + (n - 1) * cell); g.stroke();
    }
    g.fillStyle = 'rgba(40,26,10,.9)';
    (n === 9 ? [[2, 2], [6, 2], [4, 4], [2, 6], [6, 6]] : []).forEach(function (d) {
      g.beginPath(); g.arc(P + d[0] * cell, P + d[1] * cell, 3.8, 0, TAU); g.fill();
    });
    g.font = '700 13px system-ui, sans-serif'; g.fillStyle = 'rgba(70,44,16,.8)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (i = 0; i < n; i++) {
      g.fillText(GO.LETTERS[i], P + i * cell, P - 30); g.fillText(GO.LETTERS[i], P + i * cell, P + (n - 1) * cell + 30);
      g.fillText(String(n - i), P - 32, P + i * cell); g.fillText(String(n - i), P + (n - 1) * cell + 32, P + i * cell);
    }
    return { layer: o, cell: cell };
  }
  /** Slate and shell, painted once. */
  function goStone(r, white) {
    var o = off(r * 2 + 2, r * 2 + 2, 3), g = o.g, c = r + 1;
    var gr = g.createRadialGradient(c - r * 0.35, c - r * 0.4, r * 0.05, c, c, r);
    if (white) { gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.6, '#f1ede2'); gr.addColorStop(1, '#cfc7b4'); }
    else { gr.addColorStop(0, '#6b707b'); gr.addColorStop(0.35, '#2a2d34'); gr.addColorStop(1, '#0b0c0f'); }
    g.fillStyle = gr; g.beginPath(); g.arc(c, c, r, 0, TAU); g.fill();
    if (white) {                                    // the growth lines of a clam shell
      g.save(); g.beginPath(); g.arc(c, c, r, 0, TAU); g.clip();
      g.strokeStyle = 'rgba(150,140,118,.13)'; g.lineWidth = 0.6;
      for (var k = -6; k <= 6; k++) { g.beginPath(); g.ellipse(c + r * 0.9, c + k * r * 0.16, r * 1.6, r * 0.5, 0.25, 0, TAU); g.stroke(); }
      g.restore();
      g.strokeStyle = 'rgba(90,80,60,.45)'; g.lineWidth = 0.8; g.beginPath(); g.arc(c, c, r - 0.3, 0, TAU); g.stroke();
    } else {
      g.fillStyle = 'rgba(255,255,255,.22)';
      g.beginPath(); g.ellipse(c - r * 0.32, c - r * 0.38, r * 0.34, r * 0.2, -0.7, 0, TAU); g.fill();
    }
    return o;
  }
  var goJitter = function (i) { return [((i * 7919) % 7 - 3) * 0.28, ((i * 104729) % 7 - 3) * 0.28]; };

  function goMyTurn(c) {
    var v = c.ctx.view, st = v.state;
    return v.phase === 'active' && !st.over && st.turn === c.ctx.mySeat;
  }

  window.Arcade.add('go', {
    build: function (c) {
      var st = c.ctx.view.state, n = st.n;
      c.cv = canvas(GO.S, GO.S, 'go-board');
      c.root.appendChild(c.cv.node);
      var b = goBoard(n);
      c.layer = b.layer; c.cell = b.cell;
      c.stones = [goStone(c.cell * 0.47, false), goStone(c.cell * 0.47, true)];
      c.drops = {}; c.lifts = []; c.fx = []; c.prev = st.board.slice(); c.hover = null;
      var at = function (e) {
        var p = pointIn(c.cv, e);
        var x = Math.round((p.x - GO.PAD) / c.cell), y = Math.round((p.y - GO.PAD) / c.cell);
        return x >= 0 && y >= 0 && x < n && y < n ? [x, y] : null;
      };
      on(c.cv.node, 'pointermove', function (e) { c.hover = at(e); });
      on(c.cv.node, 'pointerleave', function () { c.hover = null; });
      on(c.cv.node, 'click', function (e) {
        var p = at(e);
        if (p && goMyTurn(c)) c.ctx.act({ type: 'place', x: p[0], y: p[1] });
      });

      var bar = el('div', 'go-bar');
      c.info = el('div', 'go-info');
      c.passBtn = el('button', 'btn', 'Pass');
      c.passBtn.type = 'button';
      c.passBtn.addEventListener('click', function () { c.ctx.act({ type: 'pass' }); });
      c.resignBtn = el('button', 'btn go-resign', 'Resign');
      c.resignBtn.type = 'button';
      c.resignBtn.addEventListener('click', function () {
        if (!c.resignArmed) {
          c.resignArmed = true; c.resignBtn.textContent = 'Resign — sure?'; c.resignBtn.classList.add('is-armed');
          clearTimeout(c.resignTimer);
          c.resignTimer = setTimeout(function () { c.resignArmed = false; c.resignBtn.textContent = 'Resign'; c.resignBtn.classList.remove('is-armed'); }, 4000);
          return;
        }
        c.ctx.act({ type: 'resign' });
      });
      bar.appendChild(c.info); bar.appendChild(c.passBtn); bar.appendChild(c.resignBtn);
      c.root.appendChild(bar);
    },

    update: function (c) {
      var v = c.ctx.view, st = v.state, now = performance.now(), placed = false;
      st.board.forEach(function (who, i) {
        var was = c.prev[i];
        if (was === -1 && who !== -1) { c.drops[i] = now; placed = true; }
        if (was !== -1 && who === -1) {
          c.lifts.push({ i: i, who: was, at: now });
          var x = GO.PAD + (i % st.n) * c.cell, y = GO.PAD + Math.floor(i / st.n) * c.cell;
          burst(c.fx, x, y, 6, { speed: 50, life: 0.5, size: 1.6, drag: 3, colours: ['rgba(120,80,30,.6)', 'rgba(255,240,210,.8)'] });
        }
      });
      if (placed) sfx('stone');
      if (c.lifts.length && c.lifts[c.lifts.length - 1].at === now) setTimeout(function () { sfx('capture'); }, 120);
      c.prev = st.board.slice();

      var me = c.ctx.mySeat, playing = v.phase === 'active' && !st.over && (me === 0 || me === 1);
      show(c.passBtn, playing); show(c.resignBtn, playing);
      c.passBtn.disabled = !goMyTurn(c);
      var parts = ['Captured — black ' + st.captures[0] + ', white ' + st.captures[1], 'komi ' + st.komi];
      if (st.passes === 1 && !st.over) parts.push(nameOf(v, 1 - st.turn) + ' passed');
      if (st.estimate && st.moves >= 30) parts.push('if counted now: black ' + st.estimate[0] + ', white ' + st.estimate[1]);
      text(c.info, parts.join(' · '));
    },

    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, S = GO.S, P = GO.PAD, cell = c.cell, n = st.n, dt = tickOf(c), now = performance.now();
      g.clearRect(0, 0, S, S);
      g.drawImage(c.layer.node, 0, 0, S, S);
      var r = cell * 0.47;
      var put = function (i, who, scale, alphaV, lift) {
        var j = goJitter(i), x = P + (i % n) * cell + j[0], y = P + Math.floor(i / n) * cell + j[1] - (lift || 0);
        g.globalAlpha = alphaV === undefined ? 1 : alphaV;
        var sh = 1 + (lift || 0) / 10;
        g.fillStyle = 'rgba(40,20,0,.32)';
        g.beginPath(); g.ellipse(x + 2.2 * sh, y + 3 * sh + (lift || 0), r * 1.02 * scale, r * 0.96 * scale, 0, 0, TAU); g.fill();
        var sp = c.stones[who];
        g.drawImage(sp.node, x - sp.w / 2 * scale, y - sp.h / 2 * scale, sp.w * scale, sp.h * scale);
        g.globalAlpha = 1;
      };
      // territory at the end: a small square of the owner's colour on each point it holds
      var owner = st.result && st.result.owner;
      st.board.forEach(function (who, i) {
        if (who === -1) {
          if (owner && owner[i] !== -1) {
            var x = P + (i % n) * cell, y = P + Math.floor(i / n) * cell;
            g.fillStyle = owner[i] === 0 ? 'rgba(20,22,28,.85)' : 'rgba(250,248,240,.95)';
            g.strokeStyle = INK; g.lineWidth = 0.8;
            g.fillRect(x - 6, y - 6, 12, 12); g.strokeRect(x - 6, y - 6, 12, 12);
          }
          return;
        }
        var d = c.drops[i], k = d ? clamp((now - d) / 170, 0, 1) : 1;
        if (STILL) k = 1;
        put(i, who, 1 + (1 - k) * 0.18, 1, (1 - k) * 8);
      });
      // captured stones lift and fade
      c.lifts = c.lifts.filter(function (l) {
        var k = (now - l.at) / 380;
        if (k >= 1 || STILL) return false;
        put(l.i, l.who, 1 + k * 0.15, 1 - k, k * 14);
        return true;
      });
      if (st.last) {
        var li = st.last[1] * n + st.last[0], jj = goJitter(li);
        g.strokeStyle = st.board[li] === 0 ? 'rgba(255,255,255,.9)' : 'rgba(20,22,28,.85)'; g.lineWidth = 2;
        g.beginPath(); g.arc(P + st.last[0] * cell + jj[0], P + st.last[1] * cell + jj[1], r * 0.42, 0, TAU); g.stroke();
      }
      if (goMyTurn(c) && c.hover && st.board[c.hover[1] * n + c.hover[0]] === -1) {
        var hi = c.hover[1] * n + c.hover[0];
        put(hi, c.ctx.mySeat, 1, 0.45);
      }
      drawFx(g, c.fx, dt);
      // the result, then out of the way so the counted board can be read
      if (st.over && !c.overAt) c.overAt = now;
      if (!st.over) c.overAt = 0;
      var shown = c.overAt ? (STILL ? (now - c.overAt < 5000 ? 1 : 0) : clamp(1 - (now - c.overAt - 4000) / 600, 0, 1)) : 0;
      if (st.over && st.result && shown > 0) {
        g.globalAlpha = shown;
        var res = st.result, tot = res.totals;
        var msg = res.how === 'resign' ? nameOf(v, st.winner) + ' wins by resignation'
          : (tot[0] > tot[1] ? 'Black' : 'White') + ' wins by ' + Math.abs(tot[0] - tot[1]);
        roundRect(g, S / 2 - 190, S / 2 - 40, 380, 80, 14); g.fillStyle = 'rgba(20,16,10,.72)'; g.fill();
        label(g, msg, S / 2, S / 2 - 12, 24, '#fff');
        if (res.how !== 'resign') label(g, 'Black ' + tot[0] + '  ·  White ' + tot[1] + ' (incl. ' + st.komi + ' komi)', S / 2, S / 2 + 18, 14, '#f1e3c4');
        g.globalAlpha = 1;
      }
    },

    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Area scoring: stones on the board plus the empty points only you surround.';
      if (mine !== null && st.turn === mine) return 'Your move — ' + (mine === 0 ? 'black' : 'white') + '. Capture what is dead before you pass; two passes end the game.';
      return v.seats[st.turn] ? 'Waiting for ' + v.seats[st.turn].name + '…' : '';
    },
    note: function (p) { return (p.seat === 0 ? 'black' : 'white') + ' · ' + p.captures + ' captured'; }
  });
})();
