/* Screens for the real-time games: air hockey, car football, sumo push,
   paddle battle, space dogfight, bomb arena, paint splat, hill climb — and
   bingo, which runs on a clock too.

   Each of these redraws every animation frame and smooths movement between
   the frames the server sends, the same way the racing screens do. */
(function () {
  'use strict';
  var K = window.Arcade.kit;
  var el = K.el, on = K.on, text = K.text, show = K.show, canvas = K.canvas,
    pointIn = K.pointIn, clamp = K.clamp, lerp = K.lerp, lerpAngle = K.lerpAngle,
    bigText = K.bigText, roundRect = K.roundRect, clock = K.clock, INK = K.INK,
    pad = K.pad, DPAD = K.DPAD, pushFrame = K.pushFrame, blend = K.blend;

  var FIRE = DPAD.concat([{ k: 'fire', label: 'Action' }]);

  function hud(c) {
    c.hud = el('div', 'arcade-hud');
    c.root.appendChild(c.hud);
    return c.hud;
  }
  function disc(g, x, y, r, fill, line) {
    g.beginPath(); g.arc(x, y, r, 0, 6.2832);
    g.fillStyle = fill; g.fill();
    if (line !== false) { g.lineWidth = 2; g.strokeStyle = INK; g.stroke(); }
  }
  function label(g, str, x, y, size, colour, weight) {
    g.save();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = (weight || 700) + ' ' + size + 'px system-ui, sans-serif';
    g.fillStyle = colour || '#fff';
    g.fillText(str, x, y);
    g.restore();
  }
  var colourOf = function (v, seat) {
    var p = v.state.players[seat];
    return p ? p.colour : '#888';
  };
  /** Where a body is now, interpolated between the last two frames. */
  function tween(c, pick, tickMs) {
    var t = blend(tickMs || 50);
    var nowList = c.now ? c.now.list : [], wasList = c.was ? c.was.list : [];
    return nowList.map(function (item, i) {
      var old = wasList[i] && wasList[i].seat === item.seat ? wasList[i] : item;
      return pick(item, old, t);
    });
  }
  function keysToInput(c) {
    var k = c.keys;
    c.ctx.input({ u: !!k.u, d: !!k.d, l: !!k.l, r: !!k.r, fire: !!k.fire });
  }
  function countdown(c, g, w, h, text2) {
    var v = c.ctx.view, st = v.state;
    if (st.phase === 'countdown') bigText(g, w, h, String(K.secondsLeft() || 'Go'), text2);
    else if (v.phase === 'over') bigText(g, w, h, 'Game over');
    else if (st.phase === 'roundEnd') bigText(g, w, h, 'Round over');
  }

  // =================================================================
  // Air Hockey
  // =================================================================
  window.Arcade.add('air', {
    build: function (c) {
      var st = c.ctx.view.state;
      hud(c);
      c.cv = canvas(st.w, st.h);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(DPAD));
      c.marks = [];
      pushFrame(st.mallets.concat([{ seat: 99, x: st.puck.x, y: st.puck.y }]));
    },
    update: function (c) { this.frame(c); },
    frame: function (c) {
      var st = c.ctx.view.state;
      pushFrame(st.mallets.concat([{ seat: 99, x: st.puck.x, y: st.puck.y }]));
      if (st.hit) c.marks.push({ x: st.hit.x, y: st.hit.y, at: performance.now(), seat: st.hit.seat });
    },
    key: keysToInput,
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, W = st.w, H = st.h, WALL = st.wall;
      text(c.hud, (st.phase === 'play' ? clock(c.deadline - performance.now()) + ' left — ' : '') +
        'first to ' + st.target + ' · ' + (st.goals || []).join(' : '));

      g.fillStyle = '#eef3f8'; g.fillRect(0, 0, W, H);
      g.strokeStyle = '#c3d3e2'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(W / 2, WALL); g.lineTo(W / 2, H - WALL); g.stroke();
      g.beginPath(); g.arc(W / 2, H / 2, 70, 0, 6.2832); g.stroke();
      [0, 1].forEach(function (side) {
        g.beginPath();
        g.arc(side ? W - WALL : WALL, H / 2, 90, -1.5708, 1.5708, !!side);
        g.stroke();
      });

      // walls, with the goal mouths left open
      g.fillStyle = '#44516b';
      g.fillRect(0, 0, W, WALL); g.fillRect(0, H - WALL, W, WALL);
      var openTop = (H - st.goal) / 2;
      [0, W - WALL].forEach(function (x) {
        g.fillRect(x, 0, WALL, openTop);
        g.fillRect(x, openTop + st.goal, WALL, openTop);
      });
      [0, 1].forEach(function (side) {
        g.fillStyle = colourOf(v, side === 0 ? 1 : 0);
        g.globalAlpha = 0.35;
        g.fillRect(side ? W - WALL : 0, openTop, WALL, st.goal);
        g.globalAlpha = 1;
      });

      c.marks = c.marks.filter(function (m) { return performance.now() - m.at < 300; });
      c.marks.forEach(function (m) {
        var age = (performance.now() - m.at) / 300;
        g.globalAlpha = 1 - age;
        disc(g, m.x, m.y, 18 + age * 22, colourOf(v, m.seat), false);
        g.globalAlpha = 1;
      });

      var bodies = tween(c, function (a, b, t) {
        return { seat: a.seat, x: lerp(b.x, a.x, t), y: lerp(b.y, a.y, t) };
      });
      bodies.forEach(function (body) {
        if (body.seat === 99) {
          disc(g, body.x, body.y + 3, st.puckR, 'rgba(0,0,0,.2)', false);
          disc(g, body.x, body.y, st.puckR, '#2a2f3a');
          disc(g, body.x, body.y, st.puckR * 0.55, '#3d4454', false);
        } else {
          var col = colourOf(v, body.seat);
          disc(g, body.x, body.y + 4, st.mallet, 'rgba(0,0,0,.2)', false);
          disc(g, body.x, body.y, st.mallet, col);
          disc(g, body.x, body.y, st.mallet * 0.55, '#f6f3ea');
        }
      });
      countdown(c, g, W, H, 'Arrow keys move your mallet');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (mine === null) return 'You are watching.';
      return st.phase === 'countdown' ? 'Get ready…' : 'Slide your mallet with the arrow keys.';
    },
    note: function (p) { return p.goals + ' goal' + (p.goals === 1 ? '' : 's'); }
  });

  // =================================================================
  // Car Football
  // =================================================================
  window.Arcade.add('football', {
    build: function (c) {
      var st = c.ctx.view.state;
      hud(c);
      c.cv = canvas(st.w, st.h);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(FIRE));
      pushFrame(st.cars.concat([{ seat: 99, x: st.ball.x, y: st.ball.y, a: 0 }]));
    },
    update: function (c) { this.frame(c); },
    frame: function (c) {
      var st = c.ctx.view.state;
      pushFrame(st.cars.concat([{ seat: 99, x: st.ball.x, y: st.ball.y, a: 0 }]));
    },
    key: keysToInput,
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, W = st.w, H = st.h;
      var mine = st.cars.find(function (car) { return car.seat === c.ctx.mySeat; });
      text(c.hud, (st.phase === 'play' ? clock(c.deadline - performance.now()) + ' — ' : '') +
        'Red ' + st.goals[0] + ' : ' + st.goals[1] + ' Blue — first to ' + st.target +
        (mine ? (mine.boost ? ' · boosting' : mine.cool ? ' · boost in ' + Math.ceil(mine.cool / 1000) + 's' : ' · boost ready') : ''));

      g.fillStyle = '#2d7a3f'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#31833f';
      for (var x = 0; x < W; x += 80) g.fillRect(x, 0, 40, H);
      g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = 3;
      g.strokeRect(st.wall, st.wall, W - st.wall * 2, H - st.wall * 2);
      g.beginPath(); g.moveTo(W / 2, st.wall); g.lineTo(W / 2, H - st.wall); g.stroke();
      g.beginPath(); g.arc(W / 2, H / 2, 72, 0, 6.2832); g.stroke();
      var openTop = (H - st.goal) / 2;
      st.teams.forEach(function (team, i) {
        g.fillStyle = team.colour;
        g.globalAlpha = 0.5;
        g.fillRect(i === 0 ? 0 : W - st.wall, openTop, st.wall, st.goal);
        g.globalAlpha = 1;
        g.strokeStyle = team.colour; g.lineWidth = 4;
        g.beginPath();
        g.arc(i === 0 ? st.wall : W - st.wall, H / 2, st.goal * 0.6, -1.5708, 1.5708, i === 1);
        g.stroke();
      });

      var bodies = tween(c, function (a, b, t) {
        return {
          seat: a.seat, x: lerp(b.x, a.x, t), y: lerp(b.y, a.y, t),
          a: lerpAngle(b.a || 0, a.a || 0, t), boost: a.boost
        };
      });
      bodies.forEach(function (body) {
        if (body.seat === 99) return;
        var col = colourOf(v, body.seat);
        g.save();
        g.translate(body.x, body.y);
        g.rotate(body.a);
        if (body.boost) {
          g.fillStyle = 'rgba(255,190,60,.8)';
          g.beginPath(); g.moveTo(-st.carR, -6); g.lineTo(-st.carR - 22, 0); g.lineTo(-st.carR, 6); g.closePath(); g.fill();
        }
        g.fillStyle = col; g.strokeStyle = INK; g.lineWidth = 2;
        roundRect(g, -st.carR, -st.carR * 0.72, st.carR * 2, st.carR * 1.44, 5);
        g.fill(); g.stroke();
        g.fillStyle = 'rgba(255,255,255,.75)';
        roundRect(g, -2, -st.carR * 0.5, 9, st.carR, 2); g.fill();
        g.restore();
        if (body.seat === c.ctx.mySeat) {
          g.strokeStyle = '#fff'; g.lineWidth = 2;
          g.beginPath(); g.arc(body.x, body.y, st.carR + 7, 0, 6.2832); g.stroke();
        }
      });
      var ball = bodies.find(function (b) { return b.seat === 99; });
      if (ball) {
        disc(g, ball.x, ball.y + 4, st.ballR, 'rgba(0,0,0,.25)', false);
        disc(g, ball.x, ball.y, st.ballR, '#f6f3ea');
        g.strokeStyle = '#2a2318'; g.lineWidth = 2;
        for (var i = 0; i < 5; i++) {
          var a = i / 5 * 6.2832;
          g.beginPath();
          g.moveTo(ball.x + Math.cos(a) * st.ballR * 0.35, ball.y + Math.sin(a) * st.ballR * 0.35);
          g.lineTo(ball.x + Math.cos(a) * st.ballR * 0.9, ball.y + Math.sin(a) * st.ballR * 0.9);
          g.stroke();
        }
      }
      countdown(c, g, W, H, 'Arrows drive · space boosts');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (mine === null) return 'You are watching.';
      var team = st.players[mine];
      return (team ? st.teams[team.team].name + ' team — ' : '') +
        (st.phase === 'countdown' ? 'kick-off coming' : 'drive the ball into their goal');
    },
    note: function (p, st) { return st.teams[p.team].name + ' · ' + p.touches + ' touches'; }
  });

  // =================================================================
  // Sumo Push
  // =================================================================
  window.Arcade.add('sumo', {
    build: function (c) {
      var st = c.ctx.view.state;
      hud(c);
      c.cv = canvas(st.w, st.h);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(FIRE));
      pushFrame(st.fighters);
    },
    update: function (c) { pushFrame(c.ctx.view.state.fighters); },
    frame: function (c) { pushFrame(c.ctx.view.state.fighters); },
    key: keysToInput,
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, W = st.w, H = st.h;
      var mine = st.fighters.find(function (f) { return f.seat === c.ctx.mySeat; });
      text(c.hud, 'Round ' + st.round + ' — first to ' + st.target +
        (mine && mine.cool ? ' · charge in ' + Math.ceil(mine.cool / 1000) + 's' : ' · charge ready'));

      g.fillStyle = '#17202e'; g.fillRect(0, 0, W, H);
      disc(g, st.cx, st.cy, st.radius + 14, '#6b4a2a', false);
      disc(g, st.cx, st.cy, st.radius, '#d8b98a', false);
      g.strokeStyle = '#b6956a'; g.lineWidth = 3;
      g.beginPath(); g.arc(st.cx, st.cy, st.radius * 0.6, 0, 6.2832); g.stroke();
      g.beginPath(); g.arc(st.cx, st.cy, st.radius * 0.25, 0, 6.2832); g.stroke();

      var bodies = tween(c, function (a, b, t) {
        return {
          seat: a.seat, alive: a.alive, charge: a.charge,
          x: lerp(b.x, a.x, t), y: lerp(b.y, a.y, t)
        };
      });
      bodies.forEach(function (body) {
        if (!body.alive) return;
        var col = colourOf(v, body.seat);
        disc(g, body.x, body.y + 4, st.body, 'rgba(0,0,0,.3)', false);
        if (body.charge) disc(g, body.x, body.y, st.body + 8, 'rgba(255,220,120,.55)', false);
        disc(g, body.x, body.y, st.body, col);
        disc(g, body.x, body.y, st.body * 0.5, '#f6f3ea', false);
        if (body.seat === c.ctx.mySeat) {
          g.strokeStyle = '#fff'; g.lineWidth = 2;
          g.beginPath(); g.arc(body.x, body.y, st.body + 10, 0, 6.2832); g.stroke();
        }
      });
      countdown(c, g, W, H, 'Arrows move · space charges');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (mine === null) return 'You are watching.';
      var me = st.fighters[mine];
      if (me && !me.alive && st.phase === 'play') return 'Off the platform — watch the rest of the round.';
      return st.phase === 'countdown' ? 'Get ready…' : 'Shove the others off the edge.';
    },
    note: function (p) { return p.rounds + ' round' + (p.rounds === 1 ? '' : 's') + ' · ' + p.pushes + ' pushes'; }
  });

  // =================================================================
  // Paddle Battle
  // =================================================================
  window.Arcade.add('paddle', {
    build: function (c) {
      var st = c.ctx.view.state;
      hud(c);
      c.cv = canvas(st.s, st.s);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(DPAD));
      pushFrame(st.paddles.concat([{ seat: 99, x: st.ball.x, y: st.ball.y }]));
    },
    update: function (c) { this.frame(c); },
    frame: function (c) {
      var st = c.ctx.view.state;
      pushFrame(st.paddles.map(function (p) { return { seat: p.seat, x: p.at, y: 0 }; })
        .concat([{ seat: 99, x: st.ball.x, y: st.ball.y }]));
    },
    key: keysToInput,
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, S = st.s, E = st.edge, L = st.padLen;
      text(c.hud, 'Lives: ' + st.players.map(function (p) { return p.name + ' ' + p.lives; }).join(' · '));

      g.fillStyle = '#141a26'; g.fillRect(0, 0, S, S);
      g.strokeStyle = '#223049'; g.lineWidth = 2;
      for (var i = 1; i < 8; i++) {
        g.beginPath(); g.moveTo(i * S / 8, 0); g.lineTo(i * S / 8, S); g.stroke();
        g.beginPath(); g.moveTo(0, i * S / 8); g.lineTo(S, i * S / 8); g.stroke();
      }
      // a boarded-up side for anyone not playing
      st.sides.forEach(function (side) {
        var player = st.players.find(function (p) { return p.side === side; });
        if (player && !player.out) return;
        g.fillStyle = '#4a556b';
        if (side === 'l') g.fillRect(0, 0, E, S);
        else if (side === 'r') g.fillRect(S - E, 0, E, S);
        else if (side === 't') g.fillRect(0, 0, S, E);
        else g.fillRect(0, S - E, S, E);
      });

      var bodies = tween(c, function (a, b, t) {
        return { seat: a.seat, x: lerp(b.x, a.x, t), y: lerp(b.y, a.y, t) };
      });
      st.paddles.forEach(function (p) {
        var player = st.players[p.seat];
        if (player.out) return;
        var moved = bodies.find(function (b) { return b.seat === p.seat; });
        var at = moved ? moved.x : p.at;
        var col = colourOf(v, p.seat);
        g.fillStyle = col; g.strokeStyle = INK; g.lineWidth = 2;
        if (p.side === 'l') roundRect(g, 4, at - L / 2, st.padThick, L, 5);
        else if (p.side === 'r') roundRect(g, S - 4 - st.padThick, at - L / 2, st.padThick, L, 5);
        else if (p.side === 't') roundRect(g, at - L / 2, 4, L, st.padThick, 5);
        else roundRect(g, at - L / 2, S - 4 - st.padThick, L, st.padThick, 5);
        g.fill(); g.stroke();
        if (p.seat === c.ctx.mySeat) {
          g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
        }
      });
      var ball = bodies.find(function (b) { return b.seat === 99; });
      if (ball) {
        disc(g, ball.x, ball.y, st.ballR + 4, 'rgba(255,255,255,.18)', false);
        disc(g, ball.x, ball.y, st.ballR, '#f6f3ea');
      }
      countdown(c, g, S, S, 'Arrow keys slide your paddle');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (mine === null) return 'You are watching.';
      var me = st.players[mine];
      if (!me) return '';
      if (me.out) return 'You are out — watch the rest.';
      var where = { l: 'the left', r: 'the right', t: 'the top', b: 'the bottom' }[me.side];
      return 'You guard ' + where + ' — ' + me.lives + ' live' + (me.lives === 1 ? '' : 's') + ' left.';
    },
    note: function (p) { return p.out ? 'out' : p.lives + ' lives · ' + p.saves + ' saves'; }
  });

  // =================================================================
  // Space Dogfight
  // =================================================================
  window.Arcade.add('dogfight', {
    build: function (c) {
      var st = c.ctx.view.state;
      hud(c);
      c.cv = canvas(st.w, st.h);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(FIRE.map(function (b) { return b.k === 'fire' ? { k: 'fire', label: 'Fire' } : b; })));
      c.stars = [];
      for (var i = 0; i < 90; i++) {
        c.stars.push([Math.random() * st.w, Math.random() * st.h, Math.random() * 1.6 + 0.4]);
      }
      c.booms = [];
      pushFrame(st.ships);
    },
    update: function (c) { this.frame(c); },
    frame: function (c) {
      var st = c.ctx.view.state;
      pushFrame(st.ships);
      (st.boom || []).forEach(function (b) { c.booms.push({ x: b.x, y: b.y, at: performance.now() }); });
    },
    key: keysToInput,
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, W = st.w, H = st.h;
      text(c.hud, (st.phase === 'play' ? clock(c.deadline - performance.now()) + ' left — ' : '') +
        'first to ' + st.target + ' kills');

      g.fillStyle = '#080c18'; g.fillRect(0, 0, W, H);
      c.stars.forEach(function (s) {
        g.fillStyle = 'rgba(255,255,255,' + (0.25 + s[2] * 0.3) + ')';
        g.fillRect(s[0], s[1], s[2], s[2]);
      });

      (st.rocks || []).forEach(function (rock) {
        g.save();
        g.translate(rock.x, rock.y);
        g.rotate(rock.a);
        g.beginPath();
        for (var i = 0; i < 9; i++) {
          var a = i / 9 * 6.2832, rr = rock.r * (0.78 + ((i * 37) % 11) / 40);
          g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
        }
        g.closePath();
        g.fillStyle = '#4b4f5c'; g.fill();
        g.lineWidth = 2; g.strokeStyle = '#2b2f3a'; g.stroke();
        g.restore();
      });

      (st.shots || []).forEach(function (shot) {
        disc(g, shot.x, shot.y, 3.4, colourOf(v, shot.seat), false);
      });

      var ships = tween(c, function (a, b, t) {
        return {
          seat: a.seat, alive: a.alive, thrust: a.thrust, shield: a.shield,
          x: Math.abs(a.x - b.x) > W / 2 ? a.x : lerp(b.x, a.x, t),
          y: Math.abs(a.y - b.y) > H / 2 ? a.y : lerp(b.y, a.y, t),
          a: lerpAngle(b.a, a.a, t)
        };
      });
      ships.forEach(function (ship) {
        if (!ship.alive) return;
        var col = colourOf(v, ship.seat), R = st.ship;
        g.save();
        g.translate(ship.x, ship.y);
        g.rotate(ship.a);
        if (ship.thrust) {
          g.fillStyle = 'rgba(255,190,70,.85)';
          g.beginPath(); g.moveTo(-R, -4); g.lineTo(-R - 12, 0); g.lineTo(-R, 4); g.closePath(); g.fill();
        }
        g.beginPath();
        g.moveTo(R + 4, 0); g.lineTo(-R, -R * 0.8); g.lineTo(-R * 0.4, 0); g.lineTo(-R, R * 0.8);
        g.closePath();
        g.fillStyle = col; g.fill();
        g.lineWidth = 2; g.strokeStyle = INK; g.stroke();
        g.restore();
        if (ship.shield) {
          g.strokeStyle = 'rgba(150,220,255,.8)'; g.lineWidth = 2;
          g.beginPath(); g.arc(ship.x, ship.y, R + 7, 0, 6.2832); g.stroke();
        }
        if (ship.seat === c.ctx.mySeat) {
          g.fillStyle = '#fff';
          g.fillRect(ship.x - 1, ship.y - R - 16, 2, 7);
        }
      });

      c.booms = c.booms.filter(function (b) { return performance.now() - b.at < 420; });
      c.booms.forEach(function (b) {
        var age = (performance.now() - b.at) / 420;
        g.globalAlpha = 1 - age;
        disc(g, b.x, b.y, 10 + age * 40, 'rgba(255,170,60,.8)', false);
        g.globalAlpha = 1;
      });
      countdown(c, g, W, H, 'Arrows fly · space fires');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (mine === null) return 'You are watching.';
      var me = st.ships[mine];
      if (me && !me.alive) return 'Shot down — back in a moment.';
      if (me && me.shield) return 'Shield up until you fire.';
      return 'Left and right turn, up thrusts, space fires.';
    },
    note: function (p) { return p.kills + ' kills · ' + p.deaths + ' lost'; }
  });

  // =================================================================
  // Bomb Arena
  // =================================================================
  var DROP_GLYPH = { range: '✸', bomb: '●', speed: '»' };
  window.Arcade.add('bomb', {
    build: function (c) {
      var st = c.ctx.view.state;
      c.cell = 46;
      hud(c);
      c.cv = canvas(st.w * c.cell, st.h * c.cell);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(FIRE.map(function (b) { return b.k === 'fire' ? { k: 'fire', label: 'Bomb', text: 'Bomb' } : b; })));
      pushFrame(st.walkers);
    },
    update: function (c) { pushFrame(c.ctx.view.state.walkers); },
    frame: function (c) { pushFrame(c.ctx.view.state.walkers); },
    key: keysToInput,
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, S = c.cell;
      var me = st.walkers[c.ctx.mySeat];
      text(c.hud, 'Round ' + st.round + ' — first to ' + st.target +
        (me ? ' · blast ' + me.range + ' · bombs ' + me.bombs + (me.quick ? ' · quick' : '') : ''));

      for (var y = 0; y < st.h; y++) {
        for (var x = 0; x < st.w; x++) {
          var what = st.grid[y * st.w + x];
          if (what === 1) {
            g.fillStyle = '#5b6372';
            g.fillRect(x * S, y * S, S, S);
            g.fillStyle = '#6e7889';
            g.fillRect(x * S + 3, y * S + 3, S - 6, S - 6);
          } else if (what === 2) {
            g.fillStyle = '#9a6a3c';
            roundRect(g, x * S + 2, y * S + 2, S - 4, S - 4, 4); g.fill();
            g.strokeStyle = '#7a5027'; g.lineWidth = 2; g.stroke();
            g.beginPath();
            g.moveTo(x * S + 4, y * S + S / 2); g.lineTo(x * S + S - 4, y * S + S / 2); g.stroke();
          } else {
            g.fillStyle = (x + y) % 2 ? '#3f7a46' : '#43804a';
            g.fillRect(x * S, y * S, S, S);
          }
        }
      }

      (st.drops || []).forEach(function (d) {
        g.fillStyle = '#f0d070';
        roundRect(g, d.x * S + 8, d.y * S + 8, S - 16, S - 16, 6); g.fill();
        g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
        label(g, DROP_GLYPH[d.kind] || '?', d.x * S + S / 2, d.y * S + S / 2 + 1, S * 0.45, '#5a3c10');
      });

      (st.bombs || []).forEach(function (b) {
        var pulse = 1 + Math.sin(performance.now() / 90) * 0.08 * (1 - b.fuse / st.fuse);
        disc(g, b.x * S + S / 2, b.y * S + S / 2, S * 0.33 * pulse, '#23262e');
        g.strokeStyle = '#d8a33c'; g.lineWidth = 3;
        g.beginPath();
        g.moveTo(b.x * S + S / 2 + 4, b.y * S + S / 2 - S * 0.3);
        g.lineTo(b.x * S + S / 2 + 11, b.y * S + S / 2 - S * 0.42);
        g.stroke();
      });

      (st.flames || []).forEach(function (f) {
        g.fillStyle = 'rgba(255,150,40,.92)';
        roundRect(g, f.x * S + 2, f.y * S + 2, S - 4, S - 4, 8); g.fill();
        g.fillStyle = 'rgba(255,230,140,.95)';
        roundRect(g, f.x * S + 8, f.y * S + 8, S - 16, S - 16, 6); g.fill();
      });

      var walkers = tween(c, function (a, b, t) {
        return { seat: a.seat, alive: a.alive, x: lerp(b.x, a.x, t), y: lerp(b.y, a.y, t) };
      }, 60);
      walkers.forEach(function (w) {
        if (!w.alive) return;
        var col = colourOf(v, w.seat), cx = w.x * S + S / 2, cy = w.y * S + S / 2;
        disc(g, cx, cy + S * 0.3, S * 0.3, 'rgba(0,0,0,.25)', false);
        disc(g, cx, cy, S * 0.33, col);
        disc(g, cx - S * 0.1, cy - S * 0.06, S * 0.06, '#fff', false);
        disc(g, cx + S * 0.1, cy - S * 0.06, S * 0.06, '#fff', false);
        if (w.seat === c.ctx.mySeat) {
          g.strokeStyle = '#fff'; g.lineWidth = 2;
          g.beginPath(); g.arc(cx, cy, S * 0.42, 0, 6.2832); g.stroke();
        }
      });
      countdown(c, g, c.cv.w, c.cv.h, 'Arrows walk · space drops a bomb');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (mine === null) return 'You are watching.';
      var me = st.walkers[mine];
      if (me && !me.alive && st.phase === 'play') return 'Caught in a blast — wait for the next round.';
      return st.phase === 'countdown' ? 'Get ready…' : 'Blow up crates for pick-ups, and corner the others.';
    },
    note: function (p) { return p.rounds + ' round' + (p.rounds === 1 ? '' : 's') + ' · ' + p.kills + ' kills'; }
  });

  // =================================================================
  // Paint Splat
  // =================================================================
  window.Arcade.add('splat', {
    build: function (c) {
      var st = c.ctx.view.state;
      c.cell = 18;
      hud(c);
      c.cv = canvas(st.w * c.cell, st.h * c.cell);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(FIRE.map(function (b) { return b.k === 'fire' ? { k: 'fire', label: 'Dash', text: 'Dash' } : b; })));
      c.painted = null;
      pushFrame(st.rollers);
    },
    update: function (c) { c.painted = null; pushFrame(c.ctx.view.state.rollers); },
    frame: function (c) {
      var st = c.ctx.view.state;
      (st.fresh || []).forEach(function (cell) { if (c.painted) c.painted[cell[1] * st.w + cell[0]] = cell[2]; });
      pushFrame(st.rollers);
    },
    key: keysToInput,
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, S = c.cell;
      var total = st.w * st.h;
      var me = st.rollers[c.ctx.mySeat];
      text(c.hud, (st.phase === 'play' ? clock(c.deadline - performance.now()) + ' left — ' : '') +
        st.players.map(function (p) {
          var cells = st.cells && st.cells[p.seat] != null ? st.cells[p.seat] : (p.cells || 0);
          return p.name + ' ' + Math.round(cells / total * 100) + '%';
        }).join(' · ') + (me && me.cool ? ' · dash in ' + Math.ceil(me.cool / 1000) + 's' : ''));

      if (!c.painted) c.painted = (st.grid || []).slice();
      g.fillStyle = '#20242e'; g.fillRect(0, 0, c.cv.w, c.cv.h);
      for (var i = 0; i < c.painted.length; i++) {
        var who = c.painted[i];
        if (who === null || who === undefined) continue;
        g.fillStyle = colourOf(v, who);
        g.fillRect((i % st.w) * S, Math.floor(i / st.w) * S, S, S);
      }
      g.strokeStyle = 'rgba(255,255,255,.05)'; g.lineWidth = 1;
      for (var x = 0; x <= st.w; x++) { g.beginPath(); g.moveTo(x * S, 0); g.lineTo(x * S, c.cv.h); g.stroke(); }
      for (var y = 0; y <= st.h; y++) { g.beginPath(); g.moveTo(0, y * S); g.lineTo(c.cv.w, y * S); g.stroke(); }

      var rollers = tween(c, function (a, b, t) {
        return { seat: a.seat, dash: a.dash, x: lerp(b.x, a.x, t), y: lerp(b.y, a.y, t) };
      }, 60);
      rollers.forEach(function (r) {
        var col = colourOf(v, r.seat), cx = r.x * S + S / 2, cy = r.y * S + S / 2;
        if (r.dash) disc(g, cx, cy, S * 1.1, 'rgba(255,255,255,.3)', false);
        disc(g, cx, cy, S * 0.62, col);
        disc(g, cx, cy, S * 0.26, '#fff', false);
        if (r.seat === c.ctx.mySeat) {
          g.strokeStyle = '#fff'; g.lineWidth = 2;
          g.beginPath(); g.arc(cx, cy, S * 0.95, 0, 6.2832); g.stroke();
        }
      });
      countdown(c, g, c.cv.w, c.cv.h, 'Arrows roll · space dashes');
    },
    banner: function (v, mine) {
      if (mine === null) return 'You are watching.';
      return v.state.phase === 'countdown' ? 'Get ready…' : 'Cover as much floor as you can — painting over theirs takes it off them.';
    },
    note: function (p) { return p.cells + ' squares'; }
  });

  // =================================================================
  // Hill Climb
  // =================================================================
  window.Arcade.add('hill', {
    build: function (c) {
      hud(c);
      c.cv = canvas(900, 460);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(DPAD));
      pushFrame(c.ctx.view.state.cars);
    },
    update: function (c) { pushFrame(c.ctx.view.state.cars); },
    frame: function (c) { pushFrame(c.ctx.view.state.cars); },
    key: keysToInput,
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, W = c.cv.w, H = c.cv.h;
      var mine = st.cars.find(function (car) { return car.seat === c.ctx.mySeat; }) || st.cars[0];
      text(c.hud, Math.round(mine ? mine.x : 0) + ' m of ' + st.finish +
        ' · ' + (mine ? mine.speed : 0) + ' km/h' +
        (st.phase === 'play' ? ' · ' + clock(c.deadline - performance.now()) + ' left' : ''));

      var cars = tween(c, function (a, b, t) {
        return {
          seat: a.seat, air: a.air, crash: a.crash, done: a.done,
          x: lerp(b.x, a.x, t), y: lerp(b.y, a.y, t), a: lerpAngle(b.a, a.a, t)
        };
      });
      var hero = cars.find(function (car) { return car.seat === c.ctx.mySeat; }) || cars[0] || { x: 0, y: 0 };
      var scale = 2.2;                               // pixels per metre
      var camX = hero.x - 160 / scale * 1.4;
      var camY = hero.y;

      var sky = g.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#7db7e8'); sky.addColorStop(1, '#cfe6f5');
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(255,255,255,.75)';
      for (var i = 0; i < 5; i++) {
        var cx = ((i * 220 - camX * 0.25) % (W + 200) + W + 200) % (W + 200) - 100;
        disc(g, cx, 60 + (i % 3) * 26, 26, 'rgba(255,255,255,.8)', false);
        disc(g, cx + 24, 66 + (i % 3) * 26, 20, 'rgba(255,255,255,.8)', false);
      }

      // the ground, from the samples the server sent
      var toX = function (m) { return (m - camX) * scale; };
      var toY = function (h) { return H * 0.6 + (h - camY) * scale; };
      var step = st.step, hills = st.hills || [];
      g.beginPath();
      g.moveTo(0, H);
      for (var n = 0; n < hills.length; n++) {
        var mx = n * step, px = toX(mx);
        if (px < -40) continue;
        if (px > W + 40) break;
        g.lineTo(px, toY(hills[n]));
      }
      g.lineTo(W, H);
      g.closePath();
      g.fillStyle = '#6b8f3c'; g.fill();
      g.lineWidth = 4; g.strokeStyle = '#4e6b2a'; g.stroke();

      // finish flag
      var fx = toX(st.finish);
      if (fx > -40 && fx < W + 40) {
        var fy = toY(hills[Math.round(st.finish / step)] || 0);
        g.strokeStyle = '#2a2318'; g.lineWidth = 4;
        g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx, fy - 70); g.stroke();
        g.fillStyle = '#fff';
        for (var r = 0; r < 4; r++) {
          for (var cc = 0; cc < 2; cc++) {
            g.fillStyle = (r + cc) % 2 ? '#fff' : '#2a2318';
            g.fillRect(fx + cc * 14, fy - 70 + r * 11, 14, 11);
          }
        }
      }

      cars.forEach(function (car) {
        var col = colourOf(v, car.seat);
        var x = toX(car.x), y = toY(car.y);
        if (x < -60 || x > W + 60) return;
        g.save();
        g.translate(x, y);
        g.rotate(car.a);
        g.fillStyle = col; g.strokeStyle = INK; g.lineWidth = 2;
        roundRect(g, -22, -26, 44, 20, 5); g.fill(); g.stroke();
        g.fillStyle = 'rgba(255,255,255,.8)';
        roundRect(g, -8, -23, 16, 11, 3); g.fill();
        [-13, 13].forEach(function (wx) {
          disc(g, wx, -4, 9, '#23262e');
          disc(g, wx, -4, 4, '#6c7382', false);
        });
        g.restore();
        if (car.crash) {
          label(g, '✸', x, y - 46, 26, '#e0453a');
        }
        if (car.seat === c.ctx.mySeat) {
          g.fillStyle = '#fff';
          g.fillRect(x - 1, y - 60, 2, 10);
        }
        label(g, (v.seats[car.seat] || {}).name || '', x, y - 70, 13, col === '#e8b020' ? '#6b5200' : col);
      });
      countdown(c, g, W, H, 'Up is the throttle · in the air, left and right lean');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (mine === null) return 'You are watching.';
      var me = st.cars[mine];
      if (me && me.done) return 'Home — waiting for the rest.';
      if (me && me.crash) return 'Upside down — getting back on the wheels.';
      if (me && me.air) return 'In the air — left and right lean the bike.';
      return 'Up for the throttle, down to brake.';
    },
    note: function (p) { return p.pos ? 'home, place ' + p.pos : p.metres + ' m' + (p.flips ? ' · ' + p.flips + ' crashes' : ''); }
  });

  // =================================================================
  // Bingo
  // =================================================================
  window.Arcade.add('bingo', {
    build: function (c) {
      var head = el('div', 'party-head');
      c.count = el('div', 'party-meta');
      c.status = el('div', 'party-meta');
      head.appendChild(c.count); head.appendChild(c.status);
      c.root.appendChild(head);
      c.root.appendChild(K.timerBar(c));
      c.ball = el('div', 'bg-ball');
      c.root.appendChild(c.ball);
      c.card = el('div', 'bg-card');
      c.root.appendChild(c.card);
      c.drawn = el('div', 'bg-drawn');
      c.root.appendChild(c.drawn);
      c.cells = [];
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state;
      text(c.count, 'Call ' + st.drawn.length + ' of ' + st.calls);
      text(c.status, st.yourLines + ' line' + (st.yourLines === 1 ? '' : 's') + ' so far');
      c.ball.textContent = '';
      if (st.called) {
        var head = st.heads[Math.floor((st.called - 1) / 15)];
        var ball = el('div', 'bg-ball-face');
        ball.appendChild(el('span', 'bg-ball-head', head));
        ball.appendChild(el('span', 'bg-ball-num', String(st.called)));
        c.ball.appendChild(ball);
      }

      if (!st.card) {
        text(c.card, 'Spectators have no card.');
      } else {
        if (c.cells.length !== 25) {
          c.card.textContent = '';
          c.cells = [];
          st.heads.forEach(function (h) { c.card.appendChild(el('div', 'bg-head', h)); });
          for (var i = 0; i < 25; i++) {
            var b = el('button', 'bg-cell');
            b.type = 'button';
            (function (at) {
              b.addEventListener('click', function () {
                var num = c.ctx.view.state.card[at];
                if (num) c.ctx.act({ type: 'mark', n: num });
              });
            }(i));
            c.card.appendChild(b);
            c.cells.push(b);
          }
        }
        st.card.forEach(function (num, i) {
          var b = c.cells[i];
          text(b, num ? String(num) : '★');
          var marked = st.marked[i];
          b.classList.toggle('is-marked', !!marked);
          b.classList.toggle('is-free', num === 0);
          b.disabled = !!marked || v.phase !== 'active' || st.drawn.indexOf(num) < 0;
        });
      }

      c.drawn.textContent = '';
      st.drawn.slice().reverse().slice(0, 24).forEach(function (n) {
        c.drawn.appendChild(el('span', 'bg-chip' + (n === st.called ? ' is-new' : ''), String(n)));
      });
    },
    draw: function (c) {
      var v = c.ctx.view;
      K.runBar(c, v.state.drawMs, v.phase === 'active' && v.state.phase === 'play');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return st.players.some(function (p) { return p.house; }) ? 'A full card — that is bingo.' : 'That was the last call.';
      if (mine === null) return 'You are watching.';
      if (st.phase !== 'play') return 'The first number is on its way.';
      return 'Tap any called number on your card.';
    },
    note: function (p) { return p.score + ' pts' + (p.lines ? ' · ' + p.lines + ' lines' : '') + (p.house ? ' · full card' : ''); }
  });
})();
