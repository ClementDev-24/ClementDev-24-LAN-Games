/* chess3d.js — a 3D chess board drawn with three.js.
 *
 * This is a view layer and nothing more. It reads the same `game` fields the
 * 2D board reads (board array, moveMap, lastMove, check) and calls back into
 * app.js's onSquare() for clicks, so the rules, the server protocol and the
 * move list are all untouched. Turning 3D off falls back to the DOM board.
 *
 * Pieces are built procedurally from lathe profiles rather than loaded as
 * models: nothing to download, works offline on a LAN, and the silhouettes
 * stay crisp at any zoom.
 */
(function () {
  'use strict';

  var S = null;           // the ThreeStage module, once it has loaded
  var THREE = null;

  var stage = null;       // current Stage, or null when 3D is off
  var host = null;        // the element we own
  var boardPick = null;   // one invisible plane that resolves clicks to squares
  var overlays = {};      // square name -> highlight quad
  var pieces = {};        // square name -> piece mesh
  var markers = {};       // square name -> legal-move marker
  var geomCache = {};
  var matCache = {};
  var lastState = null;
  var onSquare = null;
  var checkGlow = null;
  var busy = false;       // an animation is playing; hold off reconciling

  var FILES = 'abcdefgh';
  var PIECE_HEIGHT = { p: 0.78, r: 0.92, n: 1.06, b: 1.26, q: 1.46, k: 1.68 };

  /* ----------------------------------------------------------- coordinates */

  function squareName(idx) { return FILES[idx & 7] + (8 - (idx >> 3)); }
  function squareIndex(name) {
    return (8 - parseInt(name[1], 10)) * 8 + FILES.indexOf(name[0]);
  }
  /** Board centre is the origin; white sits on +z so the default camera is
   *  behind white, matching the 2D board's default orientation. */
  function squarePos(name) {
    var f = FILES.indexOf(name[0]);
    var r = 8 - parseInt(name[1], 10);
    return { x: f - 3.5, z: r - 3.5 };
  }

  /* -------------------------------------------------------------- materials */

  function cssVar(name, fallback) {
    try {
      // ChessThemes.apply() sets data-board-theme on <body>, so the custom
      // properties resolve there — reading <html> gets the stylesheet default.
      var v = getComputedStyle(document.body).getPropertyValue(name).trim();
      return v || fallback;
    } catch (e) { return fallback; }
  }

  /* The 3D counterparts of the six piece sets in themes.css. */
  var PIECE_SETS = {
    classic: {
      w: { color: 0xfbfaf6, roughness: 0.32, metalness: 0.0, clearcoat: 0.6, clearcoatRoughness: 0.2 },
      b: { color: 0x34343f, roughness: 0.28, metalness: 0.06, clearcoat: 0.7, clearcoatRoughness: 0.18 }
    },
    coins: {
      w: { color: 0xe9b93a, roughness: 0.28, metalness: 0.9, clearcoat: 0.3, clearcoatRoughness: 0.25 },
      b: { color: 0xaab2bf, roughness: 0.25, metalness: 0.92, clearcoat: 0.3, clearcoatRoughness: 0.25 }
    },
    wood: {
      w: { color: 0xecd2a0, roughness: 0.6, metalness: 0.0, clearcoat: 0.25, clearcoatRoughness: 0.5 },
      b: { color: 0x6e411f, roughness: 0.58, metalness: 0.0, clearcoat: 0.3, clearcoatRoughness: 0.45 }
    },
    marble: {
      w: { color: 0xf4f5f8, roughness: 0.16, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.08 },
      b: { color: 0x4d5360, roughness: 0.16, metalness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.08 }
    },
    neon: {
      w: { color: 0x0a3a44, emissive: 0x24d3ff, emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.1 },
      b: { color: 0x3a0f3f, emissive: 0xd43cc4, emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.1 }
    },
    outline: {
      w: { color: 0xffffff, roughness: 0.75, metalness: 0.0 },
      b: { color: 0x16181d, roughness: 0.75, metalness: 0.0 }
    }
  };

  function materials() {
    if (matCache.built) return matCache;

    // Honour whichever board theme the player picked in Settings.
    var light = new THREE.Color(cssVar('--light-sq', '#f0d9b5'));
    var dark = new THREE.Color(cssVar('--dark-sq', '#b58863'));

    matCache.light = new THREE.MeshPhysicalMaterial({
      color: light, roughness: 0.55, metalness: 0.0,
      clearcoat: 0.35, clearcoatRoughness: 0.35
    });
    matCache.dark = new THREE.MeshPhysicalMaterial({
      color: dark, roughness: 0.5, metalness: 0.0,
      clearcoat: 0.35, clearcoatRoughness: 0.35
    });
    // The rim of the board takes the interface colour theme, so the 3D
    // board sits in the same room as the page around it.
    matCache.frame = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(cssVar('--stage-base', '#2a3566')), roughness: 0.42, metalness: 0.05,
      clearcoat: 0.5, clearcoatRoughness: 0.3
    });
    // The pieces follow the piece set chosen in Settings, the same as the
    // flat board: each set is two materials.
    var set = PIECE_SETS[document.body.dataset.pieceTheme] || PIECE_SETS.classic;
    matCache.w = new THREE.MeshPhysicalMaterial(set.w);
    matCache.b = new THREE.MeshPhysicalMaterial(set.b);
    matCache.built = true;
    return matCache;
  }

  /* --------------------------------------------------------- piece geometry
   * Each profile is a half-silhouette in (radius, height) pairs, revolved
   * around Y by LatheGeometry. Heights are normalised to 0..1 and scaled by
   * PIECE_HEIGHT so the family keeps its proportions.
   */

  function lathe(profile, segments) {
    var pts = profile.map(function (p) {
      return new THREE.Vector2(Math.max(p[0], 0.0001), p[1]);
    });
    var g = new THREE.LatheGeometry(pts, segments || 48);
    g.computeVertexNormals();
    return g;
  }

  /** Foot and collar shared by every piece, so they sit as a matched set. */
  function base(r) {
    return [
      [0.00, 0.000], [r * 0.95, 0.000], [r * 1.00, 0.022],
      [r * 0.97, 0.055], [r * 0.72, 0.075], [r * 0.60, 0.105],
      [r * 0.52, 0.150]
    ];
  }

  function pawnGeom() {
    var p = base(0.32).concat([
      [0.145, 0.30], [0.133, 0.42],                  // stem
      [0.175, 0.470], [0.196, 0.505], [0.164, 0.538], // collar
      [0.134, 0.570],                                 // neck
      [0.212, 0.645], [0.242, 0.720], [0.222, 0.800],
      [0.163, 0.875], [0.085, 0.935], [0.000, 0.955]  // head
    ]);
    return lathe(p);
  }

  function rookGeom() {
    var p = base(0.36).concat([
      [0.255, 0.22], [0.240, 0.58], [0.255, 0.64],
      [0.320, 0.70], [0.330, 0.78], [0.330, 0.86],
      [0.250, 0.86], [0.250, 0.80], [0.000, 0.80]
    ]);
    var body = lathe(p);
    // Crenellations: four notches cut by sitting four blocks on the rim.
    var parts = [body];
    for (var i = 0; i < 4; i++) {
      var b = new THREE.BoxGeometry(0.13, 0.12, 0.13);
      var a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      b.translate(Math.cos(a) * 0.225, 0.905, Math.sin(a) * 0.225);
      parts.push(b);
    }
    return mergeGeoms(parts);
  }

  function bishopGeom() {
    var p = base(0.33).concat([
      [0.150, 0.30], [0.138, 0.44],
      [0.180, 0.490], [0.201, 0.522], [0.166, 0.556], // collar
      [0.140, 0.592],
      [0.206, 0.655], [0.216, 0.720], [0.190, 0.800], // mitre
      [0.140, 0.875], [0.082, 0.925], [0.052, 0.946],
      [0.064, 0.962], [0.032, 0.986], [0.000, 1.000]  // bead finial
    ]);
    return lathe(p);
  }

  function queenGeom() {
    var p = base(0.38).concat([
      [0.215, 0.22], [0.180, 0.44], [0.165, 0.56],
      [0.225, 0.62], [0.205, 0.66],                   // collar
      [0.250, 0.72], [0.300, 0.82], [0.320, 0.88],
      [0.250, 0.90], [0.255, 0.945], [0.000, 0.945]
    ]);
    var parts = [lathe(p)];
    // Coronet: a ring of spheres around the rim, plus a central pearl.
    for (var i = 0; i < 8; i++) {
      var s = new THREE.SphereGeometry(0.052, 14, 10);
      var a = (i / 8) * Math.PI * 2;
      s.translate(Math.cos(a) * 0.275, 0.965, Math.sin(a) * 0.275);
      parts.push(s);
    }
    var pearl = new THREE.SphereGeometry(0.072, 18, 14);
    pearl.translate(0, 1.005, 0);
    parts.push(pearl);
    return mergeGeoms(parts);
  }

  function kingGeom() {
    var p = base(0.39).concat([
      [0.225, 0.22], [0.190, 0.46], [0.175, 0.58],
      [0.235, 0.64], [0.215, 0.68],                   // collar
      [0.260, 0.74], [0.310, 0.84], [0.325, 0.90],
      [0.255, 0.92], [0.230, 0.945], [0.000, 0.945]
    ]);
    var parts = [lathe(p)];
    // Cross finial — the one unmistakable silhouette on the board.
    var v = new THREE.BoxGeometry(0.062, 0.20, 0.062);
    v.translate(0, 1.045, 0);
    var h = new THREE.BoxGeometry(0.15, 0.058, 0.058);
    h.translate(0, 1.075, 0);
    parts.push(v, h);
    return mergeGeoms(parts);
  }

  /** The knight is the one piece a lathe cannot make: it is not a solid of
   *  revolution. Extrude a side-on horse-head silhouette and set it on a
   *  turned base so it still matches the set. The profile has to be bold —
   *  a thin outline reads as a featureless tube at board scale. */
  function knightGeom() {
    var s = new THREE.Shape();
    s.moveTo(-0.24, 0.16);
    s.lineTo(0.22, 0.16);                                   // chest, front
    s.bezierCurveTo(0.20, 0.30, 0.11, 0.36, 0.07, 0.48);    // throat
    s.bezierCurveTo(0.04, 0.56, 0.08, 0.60, 0.14, 0.62);    // under the jaw
    s.lineTo(0.28, 0.645);
    s.bezierCurveTo(0.37, 0.655, 0.43, 0.675, 0.44, 0.715); // muzzle
    s.bezierCurveTo(0.45, 0.75, 0.38, 0.775, 0.30, 0.78);   // nose bridge
    s.bezierCurveTo(0.24, 0.80, 0.20, 0.85, 0.19, 0.90);    // forehead
    s.lineTo(0.25, 1.00);                                   // front ear
    s.lineTo(0.12, 0.93);
    s.lineTo(0.05, 1.02);                                   // back ear
    s.lineTo(-0.02, 0.90);
    s.bezierCurveTo(-0.12, 0.84, -0.19, 0.70, -0.22, 0.54); // mane
    s.bezierCurveTo(-0.25, 0.40, -0.25, 0.26, -0.24, 0.16);

    var head = new THREE.ExtrudeGeometry(s, {
      depth: 0.34, bevelEnabled: true, bevelThickness: 0.04,
      bevelSize: 0.04, bevelSegments: 4, curveSegments: 16
    });
    /* The silhouette lives in the XY plane and is extruded along Z, so a
       player looking down the board already sees it side-on. Rotating it here
       (an earlier mistake) turned the profile edge-to-camera and the piece
       rendered as a featureless slab. Black is mirrored in makePiece() so the
       two knights face each other. */
    head.translate(-0.07, 0, -0.17);   // centre it over the square

    var foot = lathe(base(0.35).concat([
      [0.255, 0.14], [0.230, 0.19], [0.215, 0.24], [0.000, 0.24]
    ]));
    return mergeGeoms([foot, head]);
  }

  /** Minimal non-indexed merge — enough for our static piece parts, and it
   *  avoids vendoring BufferGeometryUtils for one function. */
  function mergeGeoms(list) {
    var pos = [], nor = [];
    list.forEach(function (g) {
      var ng = g.index ? g.toNonIndexed() : g;
      var p = ng.attributes.position.array;
      var n = ng.attributes.normal.array;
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

  var BUILDERS = {
    p: pawnGeom, r: rookGeom, n: knightGeom,
    b: bishopGeom, q: queenGeom, k: kingGeom
  };

  function pieceGeom(kind) {
    if (!geomCache[kind]) {
      var g = BUILDERS[kind]();
      /* Scale to the exact intended height rather than assuming the profile
         is ~0.95 tall: finials and crowns overshoot that, which made the king
         and queen a fifth taller than the set was designed for. */
      g.computeBoundingBox();
      var bb = g.boundingBox;
      var k = PIECE_HEIGHT[kind] / (bb.max.y - bb.min.y);
      g.scale(1, k, 1);
      g.translate(0, -bb.min.y * k, 0);   // stand it on the board, not in it
      g.computeBoundingBox();
      geomCache[kind] = g;
    }
    return geomCache[kind];
  }

  function makePiece(code) {
    var kind = code[1];
    var m = new THREE.Mesh(pieceGeom(kind), materials()[code[0]]);
    m.castShadow = true;
    m.receiveShadow = true;
    // Knights face the opponent, so the two sides mirror each other.
    if (kind === 'n') m.rotation.y = code[0] === 'w' ? 0 : Math.PI;
    m.userData.code = code;
    return m;
  }

  /* ------------------------------------------------------------ board build */

  function buildBoard() {
    var M = materials();
    var group = new THREE.Group();

    // Frame and table: a plinth under the playing surface.
    var frame = new THREE.Mesh(S.slab(9.5, 9.5, 0.42, 0.35, 0.06), M.frame);
    // Sit the plinth directly under the tiles. Flush with the tile *tops*
    // would make the two surfaces coplanar and the squares would vanish.
    frame.position.y = -0.50;
    frame.castShadow = true;
    frame.receiveShadow = true;
    group.add(frame);

    /* The 64 squares are merged into two meshes, one per colour. Building
       them as 64 meshes with a cloned material each cost 64 draw calls and 64
       material slots to draw a static chequerboard, which is most of the
       frame budget on a machine without a GPU. Highlights are separate quads
       laid over the top, so nothing here needs its own material. */
    var lightTiles = [], darkTiles = [];
    for (var idx = 0; idx < 64; idx++) {
      var r = idx >> 3, f = idx & 7;
      var g = new THREE.BoxGeometry(1, 0.08, 1);
      g.translate(f - 3.5, -0.04, r - 3.5);
      ((r + f) % 2 === 0 ? lightTiles : darkTiles).push(g);
    }
    [[lightTiles, M.light], [darkTiles, M.dark]].forEach(function (pair) {
      var mesh = new THREE.Mesh(mergeGeoms(pair[0]), pair[1]);
      mesh.receiveShadow = true;
      group.add(mesh);
    });

    /* Clicks resolve against one invisible plane: `material.visible = false`
       keeps a mesh out of the render but still in the raycast. */
    boardPick = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 8),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    boardPick.rotation.x = -Math.PI / 2;
    boardPick.position.y = 0.001;
    boardPick.userData.isBoard = true;
    group.add(boardPick);

    // Rank and file labels burned into the frame.
    var label = S.canvasTexture(1024, 1024, function (c, w, h) {
      c.clearRect(0, 0, w, h);
      c.fillStyle = '#d8c6ae';
      c.font = 'bold 34px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      var pad = 74, span = w - pad * 2, cell = span / 8;
      for (var i = 0; i < 8; i++) {
        var at = pad + cell * i + cell / 2;
        c.fillText(FILES[i].toUpperCase(), at, h - pad / 2);
        c.fillText(FILES[i].toUpperCase(), at, pad / 2);
        c.fillText(String(8 - i), pad / 2, at);
        c.fillText(String(8 - i), w - pad / 2, at);
      }
    });
    var labelMat = new THREE.MeshBasicMaterial({
      map: label, transparent: true, depthWrite: false
    });
    var plate = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 9.5), labelMat);
    plate.rotation.x = -Math.PI / 2;
    plate.position.y = 0.012;
    group.add(plate);

    return group;
  }

  /* -------------------------------------------------------------- highlights */

  var HL = {
    selected: 0x6ea8fe,
    lastmove: 0xd9c35b,
    check: 0xe5484d
  };

  function drop(map, name) {
    var m = map[name];
    if (!m) return;
    stage.scene.remove(m);
    m.geometry.dispose();
    m.material.dispose();
    delete map[name];
  }

  function clearHighlights() {
    Object.keys(overlays).forEach(function (n) { drop(overlays, n); });
    Object.keys(markers).forEach(function (n) { drop(markers, n); });
    if (checkGlow) { checkGlow.visible = false; }
  }

  /** Lay a tinted quad over a square. Cheaper and more controllable than
   *  recolouring the square itself, now that the squares share a material. */
  function tintTile(name, hex, amount) {
    if (overlays[name]) drop(overlays, name);
    var p = squarePos(name);
    var q = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        color: hex, transparent: true, opacity: amount, depthWrite: false
      })
    );
    q.rotation.x = -Math.PI / 2;
    q.position.set(p.x, 0.006, p.z);
    stage.scene.add(q);
    overlays[name] = q;
  }

  function addMarker(name, isCapture) {
    var p = squarePos(name);
    var mesh;
    if (isCapture) {
      // A ring around the square reads as "take this" without hiding the piece.
      mesh = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.045, 10, 36),
        new THREE.MeshBasicMaterial({ color: 0xe5484d, transparent: true, opacity: 0.9 })
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(p.x, 0.055, p.z);
    } else {
      mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.15, 0.035, 24),
        new THREE.MeshBasicMaterial({ color: 0x3fb950, transparent: true, opacity: 0.85 })
      );
      mesh.position.set(p.x, 0.05, p.z);
    }
    mesh.userData.square = name;
    stage.scene.add(mesh);
    if (markers[name]) drop(markers, name);
    markers[name] = mesh;
  }

  function ensureCheckGlow() {
    if (checkGlow) return checkGlow;
    checkGlow = new THREE.Mesh(
      new THREE.CircleGeometry(0.48, 32),
      new THREE.MeshBasicMaterial({
        color: HL.check, transparent: true, opacity: 0.55, depthWrite: false
      })
    );
    checkGlow.rotation.x = -Math.PI / 2;
    checkGlow.visible = false;
    stage.scene.add(checkGlow);
    return checkGlow;
  }

  /* ---------------------------------------------------------- reconciliation */

  /** Grow a newly added piece into place. Takes the mesh as an argument so
   *  each tween owns its own reference — closing over a loop variable here
   *  would animate one piece repeatedly and leave the rest invisible. */
  function popIn(mesh) {
    mesh.scale.setScalar(0.01);
    stage.tween(220, function (t) { mesh.scale.setScalar(t); }, S.EASE.back);
  }

  /** Sink a captured piece through the board rather than blinking it out. */
  function sinkOut(mesh) {
    mesh.material = mesh.material.clone();
    mesh.material.transparent = true;
    stage.tween(260, function (t) {
      mesh.position.y = -0.5 * t;
      mesh.material.opacity = 1 - t;
      mesh.scale.setScalar(1 - 0.25 * t);
    }).then(function () { stage.scene.remove(mesh); });
  }

  /** Bring the scene in line with `want` (square -> code), animating the move
   *  described by `lastMove` if one of the differences matches it. */
  function reconcile(want, lastMove, animate) {
    var name, mesh;

    // 1. The animated move, if the position changed in exactly that way.
    var moving = null;
    if (animate && lastMove && lastMove.from && lastMove.to) {
      var from = lastMove.from, to = lastMove.to;
      if (pieces[from] && want[to] && !want[from]) {
        moving = { mesh: pieces[from], from: from, to: to };
      }
    }

    // 2. Drop anything that should no longer be there.
    var stale = [];
    for (name in pieces) {
      if (moving && name === moving.from) continue;
      if (pieces[name].userData.code !== want[name]) stale.push(name);
    }
    stale.forEach(function (n) {
      var gone = pieces[n];
      delete pieces[n];
      if (animate) sinkOut(gone);
      else stage.scene.remove(gone);
    });

    // 3. Play the move.
    if (moving) {
      var a = squarePos(moving.from), b = squarePos(moving.to);
      delete pieces[moving.from];
      pieces[moving.to] = moving.mesh;
      moving.mesh.userData.square = moving.to;
      var m = moving.mesh;
      var lift = m.userData.code && m.userData.code[1] === 'n' ? 0.55 : 0.3;
      busy = true;
      stage.tween(320, function (t) {
        m.position.x = a.x + (b.x - a.x) * t;
        m.position.z = a.z + (b.z - a.z) * t;
        m.position.y = Math.sin(Math.PI * t) * lift;   // arc over the board
      }, S.EASE.inOut).then(function () {
        m.position.set(b.x, 0, b.z);
        busy = false;
      });
    }

    // 4. Add whatever is missing.
    for (name in want) {
      if (pieces[name]) continue;
      var p = squarePos(name);
      mesh = makePiece(want[name]);
      mesh.position.set(p.x, 0, p.z);
      mesh.userData.square = name;
      stage.scene.add(mesh);
      pieces[name] = mesh;
      if (animate) popIn(mesh);
    }
  }

  /* ------------------------------------------------------------------ public */

  /** The pick list is the board plane plus whatever pieces are on it. It is
   *  rebuilt when the position changes rather than every frame. */
  function refreshPickables() {
    if (!stage) return;
    var list = boardPick ? [boardPick] : [];
    Object.keys(pieces).forEach(function (n) { list.push(pieces[n]); });
    stage.pickables = list;
  }

  /** Called by app.js in place of building the DOM board.
   *  st = { board, moveMap, lastMove, check, turn, phase, selected, flipped,
   *         myRole, live } */
  function update(st) {
    if (!stage) return;
    lastState = st;

    var want = {};
    for (var i = 0; i < 64; i++) {
      if (st.board[i]) want[squareName(i)] = st.board[i];
    }

    // A position that did not arrive by one move (history nav, rematch) snaps.
    var animate = st.live && !!st.lastMove;
    if (!st.live) stage.clearTweens();
    reconcile(want, st.lastMove, animate);

    clearHighlights();

    if (st.lastMove) {
      tintTile(st.lastMove.from, HL.lastmove, 0.45);
      tintTile(st.lastMove.to, HL.lastmove, 0.55);
    }
    if (st.selected) tintTile(st.selected, HL.selected, 0.6);

    if (st.live && st.check && st.phase === 'active') {
      for (var k = 0; k < 64; k++) {
        if (st.board[k] === st.turn + 'k') {
          var p = squarePos(squareName(k));
          var glow = ensureCheckGlow();
          glow.position.set(p.x, 0.045, p.z);
          glow.visible = true;
          break;
        }
      }
    }

    var myTurn = st.live && st.phase === 'active' && st.myRole === st.turn;
    if (myTurn && st.selected && st.moveMap[st.selected]) {
      st.moveMap[st.selected].forEach(function (t) {
        addMarker(t, !!want[t]);
      });
    }

    orient(st.flipped);
    refreshPickables();
    stage.invalidate();   // the stage only redraws when asked
  }

  /** Swing the camera to the other side of the board on "Flip board". */
  function orient(flipped) {
    if (!stage) return;
    var wantSign = flipped ? -1 : 1;
    if (stage.userData_flip === wantSign) return;
    stage.userData_flip = wantSign;
    var cam = stage.camera;
    var from = cam.position.clone();
    var radius = Math.hypot(from.x, from.z) || 11;
    var to = new THREE.Vector3(0, from.y, wantSign * radius);
    stage.tween(500, function (t) {
      cam.position.lerpVectors(from, to, t);
      cam.lookAt(0, 0, 0);
    }, S.EASE.inOut);
  }

  function pick(hits) {
    if (busy || !onSquare) return;
    for (var i = 0; i < hits.length; i++) {
      var hit = hits[i];
      var o = hit.object;
      // A piece knows its own square; clicking the board works it out from
      // where the ray met the surface.
      if (o.userData.square) { onSquare(o.userData.square); return; }
      if (o.userData.isBoard) {
        var f = Math.floor(hit.point.x + 4);
        var r = Math.floor(hit.point.z + 4);
        if (f < 0 || f > 7 || r < 0 || r > 7) return;
        onSquare(FILES[f] + (8 - r));
        return;
      }
    }
  }

  /** Stand the stage up inside `el`. Returns false if WebGL is unavailable. */
  function mount(el, squareCb) {
    if (!S || !S.supported()) return false;
    if (stage) unmount();
    host = el;
    onSquare = squareCb;
    pieces = {}; markers = {}; overlays = {}; checkGlow = null; boardPick = null;

    stage = S.create(el, {
      fov: 36,
      position: new THREE.Vector3(0, 11.6, 13.2),
      minDistance: 8,
      maxDistance: 28,
      shadowRadius: 9,
      background: null          // let the page background show through
    });
    stage.userData_flip = 1;
    stage.scene.add(buildBoard());
    stage.onPick(pick);
    refreshPickables();

    if (lastState) update(lastState);
    return true;
  }

  function unmount() {
    if (!stage) return;
    stage.dispose();
    stage = null;
    pieces = {}; markers = {}; overlays = {}; checkGlow = null; boardPick = null;
    if (host) host.textContent = '';
    host = null;
  }

  function ready() { return !!S && S.supported(); }

  function onStageReady() {
    S = window.ThreeStage;
    THREE = S.THREE;
    window.dispatchEvent(new Event('chess3d-ready'));
  }

  /* Publish the API *before* wiring the ready signal. If three-stage.js has
     already run, onStageReady() fires `chess3d-ready` synchronously, and any
     listener that reaches for window.Chess3D would otherwise find nothing. */
  window.Chess3D = {
    ready: ready,
    mount: mount,
    unmount: unmount,
    update: update,
    active: function () { return !!stage; },
    themeChanged: function () {
      // Board colours live in CSS; rebuild the cache and remount to pick up
      // a change made in Settings.
      matCache = {};
      if (stage && host) { var h = host, cb = onSquare; unmount(); mount(h, cb); }
    }
  };

  // A new interface colour theme recolours the board's rim.
  window.addEventListener('archon:theme', function () { window.Chess3D.themeChanged(); });

  if (window.ThreeStage) onStageReady();
  else window.addEventListener('three-stage-ready', onStageReady);
}());
