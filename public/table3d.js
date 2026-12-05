/* table3d.js — 3D boards for UNO, Ludo, Snakes & Ladders and Monopoly.
 *
 * Same arrangement as chess3d.js: a view layer over the state the 2D
 * renderers already receive (`view.state` from each engine's view()), with no
 * rule, protocol or server change. The engines stay the single source of truth.
 *
 * The 3D canvas shows the *board*. Controls that the 2D renderers draw inside
 * the stage — Ludo's token buttons, Monopoly's build panel, the UNO hand —
 * stay as DOM underneath it, so every interaction keeps working unchanged.
 */
(function () {
  'use strict';

  var S = null, THREE = null;
  var stage = null, host = null;
  var game = null;          // which board is currently built
  var nodes = [];           // everything belonging to the current board
  var tokens = {};          // key -> mesh, for animating between squares
  var shared = {};          // geometry/material caches that outlive a rebuild

  /* ------------------------------------------------------------- utilities */

  function add(obj) { stage.scene.add(obj); nodes.push(obj); return obj; }

  function clearBoard() {
    nodes.forEach(function (o) {
      stage.scene.remove(o);
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material])
          .forEach(function (m) { m.dispose(); });
      }
    });
    nodes = [];
    tokens = {};
  }

  function colourOf(c) { return new THREE.Color(c || '#888888'); }

  /* The slab every board stands on takes the interface colour theme (see
     ui-theme.js), so the 3D table sits in the same room as the page. The
     boards themselves keep their printed colours, as the flat ones do. */
  function themeBase() {
    return (window.ArchonTheme && ArchonTheme.colour('--stage-base', '#2a3566')) || '#2a3566';
  }

  function matt(colour, opts) {
    return new THREE.MeshStandardMaterial(Object.assign({
      color: colourOf(colour), roughness: 0.62, metalness: 0.0
    }, opts || {}));
  }

  /** A playing token: a turned counter that reads clearly from above. */
  function tokenGeom() {
    if (!shared.token) {
      var pts = [
        [0.000, 0.00], [0.300, 0.00], [0.310, 0.03], [0.285, 0.075],
        [0.170, 0.10], [0.135, 0.16], [0.125, 0.26], [0.150, 0.31],
        [0.195, 0.355], [0.205, 0.425], [0.170, 0.485], [0.105, 0.525],
        [0.045, 0.545], [0.000, 0.550]
      ].map(function (p) { return new THREE.Vector2(Math.max(p[0], 0.0001), p[1]); });
      shared.token = new THREE.LatheGeometry(pts, 32);
      shared.token.computeVertexNormals();
    }
    return shared.token;
  }

  function makeToken(colour) {
    var m = new THREE.Mesh(tokenGeom(), matt(colour, {
      roughness: 0.35, metalness: 0.1
    }));
    m.castShadow = true;
    return m;
  }

  /** Six pip faces drawn onto one canvas each — a real die, not a label. */
  function diceMaterials() {
    if (shared.dice) return shared.dice;
    var PIPS = {
      1: [[0.5, 0.5]],
      2: [[0.28, 0.28], [0.72, 0.72]],
      3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
      4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
      5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
      6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]]
    };
    // BoxGeometry face order is +x, -x, +y, -y, +z, -z; opposite faces of a
    // real die sum to seven.
    shared.dice = [1, 6, 2, 5, 3, 4].map(function (n) {
      var tex = S.canvasTexture(128, 128, function (c, w, h) {
        c.fillStyle = '#f7f4ee';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#23262e';
        PIPS[n].forEach(function (p) {
          c.beginPath();
          c.arc(p[0] * w, p[1] * h, w * 0.085, 0, Math.PI * 2);
          c.fill();
        });
      });
      return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 });
    });
    return shared.dice;
  }

  function makeDie() {
    var m = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.62), diceMaterials());
    m.castShadow = true;
    return m;
  }

  /** Show `value` by turning the die so that face points up. */
  function setDie(mesh, value) {
    var R = {
      1: [0, 0, Math.PI / 2], 6: [0, 0, -Math.PI / 2],
      2: [0, 0, 0],           5: [Math.PI, 0, 0],
      3: [-Math.PI / 2, 0, 0], 4: [Math.PI / 2, 0, 0]
    }[value] || [0, 0, 0];
    mesh.rotation.set(R[0], R[1], R[2]);
  }

  /** A bevelled board base, shared by every game here.
   *  `topY` is where its upper face should sit. ExtrudeGeometry puts the bevel
   *  outside the depth it is given, so the slab is depth + 2 * bevel tall —
   *  positioning it by depth alone lifts its top above the tiles and hides
   *  the entire board. */
  function baseSlab(w, h, colour, topY) {
    var DEPTH = 0.5, BEVEL = 0.07;
    var m = new THREE.Mesh(S.slab(w, h, DEPTH, 0.3, BEVEL), matt(colour, { roughness: 0.5 }));
    m.position.y = (topY == null ? -0.1 : topY) - (DEPTH + BEVEL);
    m.receiveShadow = true;
    return m;
  }

  /** Lay text onto a plane the size of the board, so labels cost one draw. */
  function overlayPlate(size, draw, y) {
    var tex = S.canvasTexture(1024, 1024, draw);
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y == null ? 0.045 : y;
    return mesh;
  }

  /* ------------------------------------------------- snakes & ladders board
   * 10x10, numbered 1..100 boustrophedon from the bottom-left.
   */

  var SNAKE_N = 10;

  function snakeCell(n) {
    var row = Math.floor((n - 1) / SNAKE_N);
    var col = (n - 1) % SNAKE_N;
    if (row % 2 === 1) col = SNAKE_N - 1 - col;
    return { x: col - 4.5, z: 4.5 - row };
  }

  function buildSnakes(st) {
    add(baseSlab(11, 11, themeBase(), -0.1));   // tiles run from -0.1 up to 0

    var light = [], dark = [];
    for (var n = 1; n <= 100; n++) {
      var p = snakeCell(n);
      var g = new THREE.BoxGeometry(0.98, 0.1, 0.98);
      g.translate(p.x, -0.05, p.z);
      (n % 2 === 0 ? light : dark).push(g);
    }
    [[light, '#fff6d6'], [dark, '#cfe8f7']].forEach(function (pair) {
      var mesh = new THREE.Mesh(mergeAll(pair[0]), matt(pair[1], { roughness: 0.75 }));
      mesh.receiveShadow = true;
      add(mesh);
    });

    // All 100 numbers in one texture rather than 100 sprites.
    add(overlayPlate(10, function (c, w, h) {
      c.clearRect(0, 0, w, h);
      c.fillStyle = 'rgba(40,34,26,0.72)';
      c.font = 'bold 30px system-ui, sans-serif';
      c.textAlign = 'left';
      c.textBaseline = 'top';
      var cell = w / SNAKE_N;
      for (var n = 1; n <= 100; n++) {
        var row = Math.floor((n - 1) / SNAKE_N);
        var col = (n - 1) % SNAKE_N;
        if (row % 2 === 1) col = SNAKE_N - 1 - col;
        c.fillText(String(n), col * cell + 7, (SNAKE_N - 1 - row) * cell + 6);
      }
    }));

    Object.keys(st.ladders || {}).forEach(function (from) {
      add(ladderMesh(snakeCell(+from), snakeCell(st.ladders[from])));
    });
    Object.keys(st.snakes || {}).forEach(function (from) {
      snakeMesh(snakeCell(+from), snakeCell(st.snakes[from])).forEach(add);
    });
  }

  /** Two rails and a set of rungs, climbing from one square to another.
   *  Every bar is placed in world space and aimed with a quaternion: composing
   *  Euler rotations for this laid the ladders flat on the board instead. */
  function ladderMesh(a, b) {
    var group = new THREE.Group();
    var mat = matt('#d99a45', { roughness: 0.5 });
    var UP = new THREE.Vector3(0, 1, 0);
    var foot = new THREE.Vector3(a.x, 0.12, a.z);
    var top = new THREE.Vector3(b.x, 0.12 + 1.05, b.z);     // ladders climb

    var axis = new THREE.Vector3().subVectors(top, foot);
    // Sideways offset for the two rails: perpendicular to the climb, flat.
    var side = new THREE.Vector3(axis.z, 0, -axis.x).normalize().multiplyScalar(0.18);

    function bar(from, to, r) {
      var dir = new THREE.Vector3().subVectors(to, from);
      var len = dir.length();
      var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
      m.quaternion.setFromUnitVectors(UP, dir.clone().normalize());
      m.position.copy(from).addScaledVector(dir, 0.5);
      m.castShadow = true;
      group.add(m);
    }

    bar(foot.clone().add(side), top.clone().add(side), 0.038);
    bar(foot.clone().sub(side), top.clone().sub(side), 0.038);

    var steps = Math.max(3, Math.round(axis.length() / 0.6));
    for (var i = 1; i < steps; i++) {
      var t = i / steps;
      var mid = foot.clone().addScaledVector(axis, t);
      bar(mid.clone().add(side), mid.clone().sub(side), 0.026);
    }
    return group;
  }

  /** A tube that sags and curves between head and tail, plus a head. */
  function snakeMesh(head, tail) {
    var out = [];
    var mid = { x: (head.x + tail.x) / 2, z: (head.z + tail.z) / 2 };
    var dx = tail.x - head.x, dz = tail.z - head.z;
    var nx = -dz, nz = dx;
    var nl = Math.hypot(nx, nz) || 1;
    var bow = Math.min(1.6, Math.hypot(dx, dz) * 0.28);

    var curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(head.x, 0.22, head.z),
      new THREE.Vector3(mid.x + (nx / nl) * bow, 0.34, mid.z + (nz / nl) * bow),
      new THREE.Vector3(mid.x - (nx / nl) * bow * 0.6, 0.30, mid.z - (nz / nl) * bow * 0.6),
      new THREE.Vector3(tail.x, 0.18, tail.z)
    ]);

    var body = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 48, 0.115, 10, false),
      matt('#4f9d5d', { roughness: 0.35, metalness: 0.05 })
    );
    body.castShadow = true;
    out.push(body);

    var h = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12),
      matt('#3f8a4d', { roughness: 0.3 }));
    h.scale.set(1, 0.8, 1.25);
    h.position.set(head.x, 0.25, head.z);
    h.castShadow = true;
    out.push(h);
    return out;
  }

  function updateSnakes(st) {
    placeTokens(st.players, function (p) {
      return p.square > 0 ? snakeCell(p.square) : { x: -5.9, z: 4.5 - p.seat * 0.8 };
    });
    placeDice(st.dice ? [st.dice] : [], 5.9);
  }

  /* -------------------------------------------------------------- ludo board
   * The engine's ring is 52 cells; the 2D board lays them around a 14x14
   * grid, 13 to a side, and this keeps the same mapping so both views agree.
   */

  function ludoRing(i) {
    var side = Math.floor(i / 13), step = i % 13;
    var r, c;
    if (side === 0) { r = 0; c = step; }
    else if (side === 1) { r = step; c = 13; }
    else if (side === 2) { r = 13; c = 13 - step; }
    else { r = 13 - step; c = 0; }
    return { x: c - 6.5, z: r - 6.5 };
  }

  /* A player's yard belongs beside the side of the ring their start cell is
     on, not at an arbitrary corner, or the run from yard to track reads
     backwards. Start cells are 0, 13, 26 and 39 — one per side. */
  var LUDO_YARD = [
    { x: -3.7, z: -3.7 }, { x: 3.7, z: -3.7 },
    { x: 3.7, z: 3.7 }, { x: -3.7, z: 3.7 }
  ];
  function ludoYard(p) { return LUDO_YARD[Math.floor((p.start % 52) / 13) % 4]; }

  /** The five cells of a player's run from the track in to the middle. */
  function ludoColumn(p, step) {
    var entry = ludoRing(p.start % 52);
    var t = step / 6;                       // step 1..5, 6 would be the centre
    return { x: entry.x * (1 - t), z: entry.z * (1 - t) };
  }

  function buildLudo(st) {
    add(baseSlab(15.4, 15.4, themeBase(), -0.1));

    var plain = [], safe = [];
    for (var i = 0; i < 52; i++) {
      var p = ludoRing(i);
      var g = new THREE.BoxGeometry(0.94, 0.1, 0.94);
      g.translate(p.x, -0.05, p.z);
      ((st.safeCells || []).indexOf(i) >= 0 ? safe : plain).push(g);
    }
    var trackMesh = new THREE.Mesh(mergeAll(plain), matt('#ffffff', { roughness: 0.7 }));
    trackMesh.receiveShadow = true;
    add(trackMesh);
    if (safe.length) {
      var safeMesh = new THREE.Mesh(mergeAll(safe), matt('#f0c969', { roughness: 0.55 }));
      safeMesh.receiveShadow = true;
      add(safeMesh);
    }

    // A yard and a home column per player, both in that player's colour.
    (st.players || []).forEach(function (p) {
      var y = ludoYard(p);
      var parts = [];
      var pad = new THREE.BoxGeometry(2.9, 0.08, 2.9);
      pad.translate(y.x, -0.04, y.z);
      parts.push(pad);
      for (var step = 1; step <= 5; step++) {
        var c = ludoColumn(p, step);
        var cell = new THREE.BoxGeometry(0.82, 0.09, 0.82);
        cell.translate(c.x, -0.045, c.z);
        parts.push(cell);
      }
      var mesh = new THREE.Mesh(mergeAll(parts), matt(p.colour, { roughness: 0.6 }));
      mesh.receiveShadow = true;
      add(mesh);
    });

    var home = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 1.6, 0.16, 36),
      matt('#d9d2c4', { roughness: 0.5 })
    );
    home.position.y = 0.0;
    home.receiveShadow = true;
    add(home);
  }

  /** Yard, ring, home column and home all map to a world position. */
  function ludoTokenPos(p, progress, index) {
    if (progress === -1) {
      var y = ludoYard(p);
      return {
        x: y.x + (index % 2 ? 0.62 : -0.62),
        z: y.z + (index < 2 ? -0.62 : 0.62)
      };
    }
    if (progress >= 56) {
      // Home: ring the middle wide enough to clear the dice sitting there.
      var a = (p.seat / 4) * Math.PI * 2 + (index - 1.5) * 0.3;
      return { x: Math.cos(a) * 1.15, z: Math.sin(a) * 1.15 };
    }
    if (progress > 50) return ludoColumn(p, progress - 50);
    return ludoRing((p.start + progress) % 52);
  }

  function updateLudo(st) {
    var seen = {};
    (st.players || []).forEach(function (p) {
      p.tokens.forEach(function (progress, index) {
        var key = 'l' + p.seat + '-' + index;
        seen[key] = true;
        var pos = ludoTokenPos(p, progress, index);
        moveToken(key, p.colour, pos, 0.0);
      });
    });
    reapTokens(seen);
    placeDice(st.dice ? [st.dice] : [], 0, 0);   // the middle of the ludo board
  }

  /* --------------------------------------------------------- monopoly board
   * 40 spaces around an 11x11 border, matching monoCoords() in table.js.
   */

  var GROUP_COLOUR = {
    brown: '#8b5a2b', lightblue: '#aadcf0', pink: '#d93d8e', orange: '#e8862a',
    red: '#d62f2f', yellow: '#efc93d', green: '#2f9e54', darkblue: '#2a49a8'
  };

  function monoCell(i) {
    var r, c;
    if (i === 0) { r = 10; c = 10; }
    else if (i < 10) { r = 10; c = 10 - i; }
    else if (i === 10) { r = 10; c = 0; }
    else if (i < 20) { r = 10 - (i - 10); c = 0; }
    else if (i === 20) { r = 0; c = 0; }
    else if (i < 30) { r = 0; c = i - 20; }
    else if (i === 30) { r = 0; c = 10; }
    else { r = i - 30; c = 10; }
    return { x: c - 5, z: r - 5 };
  }

  function buildMonopoly(st) {
    add(baseSlab(12, 12, themeBase(), -0.12));

    var plainTiles = [], byGroup = {};
    (st.spaces || []).forEach(function (sp) {
      var p = monoCell(sp.i);
      var g = new THREE.BoxGeometry(0.96, 0.12, 0.96);
      g.translate(p.x, -0.06, p.z);
      plainTiles.push(g);
      if (sp.group) {
        // The colour bar sits on the inner edge of the space, as on the board.
        var inward = { x: -Math.sign(p.x) * 0.0, z: 0 };
        var bar = new THREE.BoxGeometry(0.96, 0.05, 0.26);
        var vertical = Math.abs(p.x) > Math.abs(p.z);
        if (vertical) { bar = new THREE.BoxGeometry(0.26, 0.05, 0.96); }
        bar.translate(
          p.x - (vertical ? Math.sign(p.x) * 0.35 : 0),
          0.035,
          p.z - (vertical ? 0 : Math.sign(p.z) * 0.35)
        );
        (byGroup[sp.group] = byGroup[sp.group] || []).push(bar);
        void inward;
      }
    });

    var tileMesh = new THREE.Mesh(mergeAll(plainTiles), matt('#fbf7ec', { roughness: 0.72 }));
    tileMesh.receiveShadow = true;
    add(tileMesh);

    Object.keys(byGroup).forEach(function (g) {
      add(new THREE.Mesh(mergeAll(byGroup[g]), matt(GROUP_COLOUR[g] || '#888')));
    });

    var centre = new THREE.Mesh(
      new THREE.BoxGeometry(9, 0.08, 9),
      matt('#dff0e3', { roughness: 0.6 })
    );
    centre.position.y = -0.02;
    centre.receiveShadow = true;
    add(centre);

    add(overlayPlate(9, function (c, w, h) {
      c.clearRect(0, 0, w, h);
      c.save();
      c.translate(w / 2, h / 2);
      c.rotate(-Math.PI / 4);
      c.fillStyle = 'rgba(32,64,42,0.75)';
      c.font = 'bold 118px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('MONOPOLY', 0, 0);
      c.restore();
    }, 0.03));

    /* Space names, all 40 in one texture over the board. Without them you can
       see where your token is but not what you have landed on. Each side is
       rotated the way it is printed on a real board, so the names face the
       player sitting on that side. */
    add(overlayPlate(11, function (c, w, h) {
      c.clearRect(0, 0, w, h);
      var unit = w / 11;
      (st.spaces || []).forEach(function (sp) {
        var cell = monoCell(sp.i);
        var px = (cell.x + 5.5) * unit;
        var py = (cell.z + 5.5) * unit;
        var corner = ['go', 'jail', 'parking', 'gotojail'].indexOf(sp.type) >= 0;

        var turn = 0;
        if (Math.abs(cell.x) > Math.abs(cell.z)) turn = cell.x > 0 ? -Math.PI / 2 : Math.PI / 2;
        else if (cell.z < 0) turn = Math.PI;

        c.save();
        c.translate(px, py);
        c.rotate(turn);
        c.fillStyle = corner ? 'rgba(28,46,34,0.95)' : 'rgba(38,42,48,0.92)';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = 'bold ' + (corner ? 17 : 14) + 'px system-ui, sans-serif';

        // Two short lines beat one clipped one at this size.
        var words = String(sp.name).toUpperCase().split(' ');
        var lines = [words.join(' ')];
        if (lines[0].length > 11 && words.length > 1) {
          var half = Math.ceil(words.length / 2);
          lines = [words.slice(0, half).join(' '), words.slice(half).join(' ')];
        }
        var offY = sp.group ? 6 : 0;    // leave room for the colour bar
        lines.forEach(function (ln, i) {
          c.fillText(ln, 0, offY + (i - (lines.length - 1) / 2) * 15);
        });
        if (sp.price) {
          c.font = '12px system-ui, sans-serif';
          c.fillStyle = 'rgba(38,42,48,0.7)';
          c.fillText('$' + sp.price, 0, offY + (lines.length * 15) / 2 + 8);
        }
        c.restore();
      });
    }, 0.05));
  }

  /** Houses as small blocks, a hotel as one long one — read at a glance. */
  function updateMonopolyBuildings(st) {
    if (monoBuildings) {
      stage.scene.remove(monoBuildings);
      monoBuildings.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
      });
      nodes = nodes.filter(function (n) { return n !== monoBuildings; });
    }
    monoBuildings = new THREE.Group();
    var houseMat = matt('#3fae5a', { roughness: 0.45 });
    var hotelMat = matt('#d1403f', { roughness: 0.45 });

    (st.spaces || []).forEach(function (sp) {
      if (!sp.houses) return;
      var p = monoCell(sp.i);
      var vertical = Math.abs(p.x) > Math.abs(p.z);
      if (sp.houses >= 5) {
        var hotel = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.2), hotelMat);
        hotel.position.set(p.x, 0.11, p.z);
        hotel.castShadow = true;
        monoBuildings.add(hotel);
        return;
      }
      for (var i = 0; i < sp.houses; i++) {
        var hs = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.16, 0.15), houseMat);
        var off = (i - (sp.houses - 1) / 2) * 0.2;
        hs.position.set(p.x + (vertical ? 0 : off), 0.08, p.z + (vertical ? off : 0));
        hs.castShadow = true;
        monoBuildings.add(hs);
      }
    });
    add(monoBuildings);
  }
  var monoBuildings = null;

  function updateMonopoly(st) {
    updateMonopolyBuildings(st);
    var perSpace = {};
    placeTokens(st.players, function (p) {
      var c = monoCell(p.pos);
      var n = (perSpace[p.pos] = (perSpace[p.pos] || 0) + 1) - 1;
      return { x: c.x + (n % 2 ? 0.2 : -0.2), z: c.z + (n < 2 ? -0.2 : 0.2) };
    }, function (p) { return !p.bankrupt; });
    placeDice(st.dice || [], 0, 0);
  }

  /* ----------------------------------------------------------- uno "table"
   * The hand stays as clickable DOM below the canvas; what 3D adds here is
   * the table itself: the discard, the deck, and how many cards each player
   * is holding.
   */

  var UNO_COLOUR = { red: '#e23b3b', yellow: '#f2c318', green: '#34a853', blue: '#2f74d0', wild: '#1e1e26' };

  function cardTexture(card) {
    var key = card ? (card.colour + '-' + card.value) : 'back';
    shared.cards = shared.cards || {};
    if (shared.cards[key]) return shared.cards[key];
    var tex = S.canvasTexture(256, 384, function (c, w, h) {
      if (!card) {
        c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#1e1e26'; c.fillRect(14, 14, w - 28, h - 28);
        c.fillStyle = '#e23b3b';
        c.save(); c.translate(w / 2, h / 2); c.rotate(-0.5);
        c.beginPath(); c.ellipse(0, 0, w * 0.34, h * 0.2, 0, 0, Math.PI * 2); c.fill();
        c.restore();
        c.fillStyle = '#f4f1e8';
        c.font = 'bold 54px system-ui, sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('UNO', w / 2, h / 2);
        return;
      }
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
      c.fillStyle = UNO_COLOUR[card.colour] || '#888';
      c.fillRect(14, 14, w - 28, h - 28);
      c.save();
      c.translate(w / 2, h / 2); c.rotate(-0.45);
      c.fillStyle = '#ffffff';
      c.beginPath(); c.ellipse(0, 0, w * 0.33, h * 0.27, 0, 0, Math.PI * 2); c.fill();
      c.restore();
      var ink = UNO_COLOUR[card.colour] || '#333';
      var cx = w / 2, cy = h / 2;
      // Skip and reverse are drawn, matching the flat cards: the font glyphs
      // for them are missing on some machines and rendered as an empty box.
      if (card.value === 'skip') {
        c.strokeStyle = ink; c.lineWidth = 22; c.lineCap = 'round';
        c.beginPath(); c.arc(cx, cy, 52, 0, Math.PI * 2); c.stroke();
        c.beginPath(); c.moveTo(cx - 36, cy + 36); c.lineTo(cx + 36, cy - 36); c.stroke();
      } else if (card.value === 'reverse') {
        c.fillStyle = ink;
        [1, -1].forEach(function (dir) {
          c.save(); c.translate(cx, cy); c.scale(dir, dir);
          c.beginPath();
          c.moveTo(6, -66); c.lineTo(58, -26); c.lineTo(6, 14); c.lineTo(6, -10);
          c.lineTo(-30, -10); c.lineTo(-30, 14); c.lineTo(-58, 14); c.lineTo(-58, -42); c.lineTo(6, -42);
          c.closePath(); c.fill();
          c.restore();
        });
      } else if (card.value === 'wild') {
        ['#e23b3b', '#2f74d0', '#f2c318', '#34a853'].forEach(function (col, q) {
          c.fillStyle = col;
          c.beginPath(); c.moveTo(cx, cy);
          c.arc(cx, cy, 62, -Math.PI / 2 + q * Math.PI / 2, q * Math.PI / 2); c.closePath(); c.fill();
        });
      } else {
        var label = { draw2: '+2', wild4: '+4' }[card.value] || String(card.value);
        c.fillStyle = ink;
        c.font = '800 ' + (label.length > 1 ? 104 : 136) + 'px Ubuntu, system-ui, sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(label, cx, cy + 6);
        // the corner index, as on the flat card
        c.fillStyle = card.colour === 'yellow' ? '#3a2a00' : '#ffffff';
        c.font = '800 40px Ubuntu, system-ui, sans-serif';
        c.fillText(label, 44, 52);
        c.save(); c.translate(w - 44, h - 52); c.rotate(Math.PI); c.fillText(label, 0, 0); c.restore();
      }
    });
    shared.cards[key] = tex;
    return tex;
  }

  function cardMesh(card) {
    var geo = shared.cardGeo || (shared.cardGeo = new THREE.BoxGeometry(1.0, 0.02, 1.5));
    var face = new THREE.MeshStandardMaterial({ map: cardTexture(card), roughness: 0.55 });
    var edge = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.6 });
    // BoxGeometry materials: +x, -x, +y (the face we see), -y, +z, -z
    var m = new THREE.Mesh(geo, [edge, edge, face, edge, edge, edge]);
    m.castShadow = true;
    return m;
  }

  function buildUno() {
    var felt = new THREE.Mesh(
      new THREE.CylinderGeometry(7.2, 7.4, 0.4, 48),
      matt(themeBase(), { roughness: 0.85 })
    );
    felt.position.y = -0.2;
    felt.receiveShadow = true;
    add(felt);
  }

  var unoNodes = [];
  function updateUno(st) {
    unoNodes.forEach(function (o) {
      stage.scene.remove(o);
      nodes = nodes.filter(function (n) { return n !== o; });
      if (o.geometry && o.geometry !== shared.cardGeo) o.geometry.dispose();
    });
    unoNodes = [];

    function push(o) { add(o); unoNodes.push(o); }

    if (st.top) {
      var top = cardMesh(st.top);
      top.position.set(0.9, 0.03, 0);
      top.rotation.y = 0.18;
      push(top);
    }
    // The deck as a stack of backs, so "cards left" is visible as a height.
    var deck = Math.max(1, Math.min(12, Math.round((st.deckCount || 0) / 6)));
    for (var i = 0; i < deck; i++) {
      var b = cardMesh(null);
      b.position.set(-0.9, 0.03 + i * 0.022, 0);
      b.rotation.y = -0.1 + i * 0.004;
      push(b);
    }

    // Current colour, as a ring under the discard.
    var ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.35, 0.09, 10, 40),
      matt(UNO_COLOUR[st.colour] || '#888', { roughness: 0.3, metalness: 0.2 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0.9, 0.02, 0);
    push(ring);

    // Every player's hand, fanned face-down around the table.
    var n = (st.players || []).length || 1;
    (st.players || []).forEach(function (p, idx) {
      var a = (idx / n) * Math.PI * 2 + Math.PI / 2;
      var cx = Math.cos(a) * 4.6, cz = Math.sin(a) * 4.6;
      var show = Math.min(p.cards, 7);
      for (var k = 0; k < show; k++) {
        var card = cardMesh(null);
        var spread = (k - (show - 1) / 2) * 0.34;
        card.position.set(cx + Math.cos(a + Math.PI / 2) * spread, 0.03 + k * 0.004,
          cz + Math.sin(a + Math.PI / 2) * spread);
        card.rotation.y = -a + Math.PI / 2;
        card.scale.setScalar(0.72);
        push(card);
      }
    });
  }

  /* ------------------------------------------------------- shared placement */

  function moveToken(key, colour, pos, y) {
    var m = tokens[key];
    if (!m) {
      m = makeToken(colour);
      m.position.set(pos.x, y, pos.z);
      stage.scene.add(m);
      nodes.push(m);
      tokens[key] = m;
      m.scale.setScalar(0.01);
      stage.tween(240, function (t) { m.scale.setScalar(t); }, S.EASE.back);
      return;
    }
    if (Math.abs(m.position.x - pos.x) < 0.001 && Math.abs(m.position.z - pos.z) < 0.001) return;
    var from = { x: m.position.x, z: m.position.z };
    stage.tween(340, function (t) {
      m.position.x = from.x + (pos.x - from.x) * t;
      m.position.z = from.z + (pos.z - from.z) * t;
      m.position.y = y + Math.sin(Math.PI * t) * 0.45;   // hop, like a real token
    }, S.EASE.inOut).then(function () { m.position.set(pos.x, y, pos.z); });
  }

  function reapTokens(seen) {
    Object.keys(tokens).forEach(function (k) {
      if (seen[k]) return;
      stage.scene.remove(tokens[k]);
      nodes = nodes.filter(function (n) { return n !== tokens[k]; });
      delete tokens[k];
    });
  }

  function placeTokens(players, posFor, filter) {
    var seen = {};
    (players || []).forEach(function (p) {
      if (filter && !filter(p)) return;
      var key = 't' + p.seat;
      seen[key] = true;
      moveToken(key, p.colour, posFor(p), 0.06);
    });
    reapTokens(seen);
  }

  var dice = [];
  function placeDice(values, offsetZ, offsetX) {
    while (dice.length < values.length) {
      var d = makeDie();
      stage.scene.add(d);
      nodes.push(d);
      dice.push(d);
    }
    dice.forEach(function (d, i) {
      d.visible = i < values.length;
      if (!d.visible) return;
      setDie(d, values[i]);
      d.position.set(
        (offsetX == null ? 0 : offsetX) + (i - (values.length - 1) / 2) * 0.9,
        0.33,
        offsetZ || 0
      );
    });
  }

  /** Local merge, same reasoning as chess3d: one draw call for a static grid
   *  instead of one per cell. */
  function mergeAll(list) {
    var pos = [], nor = [];
    list.forEach(function (g) {
      var ng = g.index ? g.toNonIndexed() : g;
      var p = ng.attributes.position.array, n = ng.attributes.normal.array;
      for (var i = 0; i < p.length; i++) pos.push(p[i]);
      for (var j = 0; j < n.length; j++) nor.push(n[j]);
      if (ng !== g) ng.dispose();
      g.dispose();
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    return out;
  }

  /* ------------------------------------------------------------------ public */

  var CAMERA = {
    snakes: { pos: [0, 12.5, 11.5], min: 8, max: 30, shadow: 8 },
    ludo: { pos: [0, 16, 15], min: 10, max: 38, shadow: 11 },
    monopoly: { pos: [0, 14, 13], min: 9, max: 34, shadow: 9 },
    uno: { pos: [0, 11.5, 12.5], min: 8, max: 30, shadow: 9 }
  };

  function mount(el, which) {
    if (!S || !S.supported()) return false;
    if (stage) unmount();
    host = el;
    game = null;
    var cam = CAMERA[which] || CAMERA.snakes;
    stage = S.create(el, {
      fov: 38,
      position: new THREE.Vector3(cam.pos[0], cam.pos[1], cam.pos[2]),
      minDistance: cam.min,
      maxDistance: cam.max,
      shadowRadius: cam.shadow,
      background: null
    });
    return true;
  }

  function unmount() {
    if (!stage) return;
    stage.dispose();
    stage = null;
    nodes = []; tokens = {}; dice = []; unoNodes = []; monoBuildings = null;
    game = null;
    if (host) host.textContent = '';
    host = null;
  }

  /** `v` is the same object the 2D renderers use: { game, state, ... }. */
  function update(v) {
    if (!stage || !v || !v.state) return;
    var st = v.state;

    if (game !== v.game) {
      clearBoard();
      dice = []; unoNodes = []; monoBuildings = null;
      game = v.game;
      if (game === 'snakes') buildSnakes(st);
      else if (game === 'ludo') buildLudo(st);
      else if (game === 'monopoly') buildMonopoly(st);
      else if (game === 'uno') buildUno(st);
      var cam = CAMERA[game] || CAMERA.snakes;
      stage.camera.position.set(cam.pos[0], cam.pos[1], cam.pos[2]);
      stage.controls.minDistance = cam.min;
      stage.controls.maxDistance = cam.max;
      stage.controls.update();
    }

    if (game === 'snakes') updateSnakes(st);
    else if (game === 'ludo') updateLudo(st);
    else if (game === 'monopoly') updateMonopoly(st);
    else if (game === 'uno') updateUno(st);

    stage.invalidate();
  }

  function onStageReady() {
    S = window.ThreeStage;
    THREE = S.THREE;
    window.dispatchEvent(new Event('table3d-ready'));
  }

  // Publish before signalling, so a synchronous listener finds the API.
  window.Table3D = {
    ready: function () { return !!S && S.supported(); },
    mount: mount,
    unmount: unmount,
    update: update,
    active: function () { return !!stage; }
  };

  if (window.ThreeStage) onStageReady();
  else window.addEventListener('three-stage-ready', onStageReady);
}());
