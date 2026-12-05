/* Theme catalogue, shared by the board, the settings page and the previews.
   Each theme is applied by setting data attributes on a container; themes.css
   does the rest, so switching a theme never re-renders the board. */
var ChessThemes = (function () {
  'use strict';

  var PIECE_THEMES = [
    { id: 'classic', name: 'Classic',  blurb: 'White and charcoal with a bold outline.' },
    { id: 'coins',   name: 'Coins',    blurb: 'Gold and silver discs stamped with the piece.' },
    { id: 'wood',    name: 'Wood',     blurb: 'Boxwood against dark walnut.' },
    { id: 'marble',  name: 'Marble',   blurb: 'Pale stone against slate.' },
    { id: 'neon',    name: 'Neon',     blurb: 'Glowing outlines, built for dark boards.' },
    { id: 'outline', name: 'Outline',  blurb: 'Fine-lined shapes, maximum clarity.' }
  ];

  var BOARD_THEMES = [
    { id: 'green',    name: 'Tournament Green', light: '#ebecd0', dark: '#779556' },
    { id: 'walnut',   name: 'Walnut',           light: '#f0d9b5', dark: '#b58863' },
    { id: 'ocean',    name: 'Ocean',            light: '#dee3e6', dark: '#6f8faf' },
    { id: 'slate',    name: 'Slate',            light: '#d8dbe0', dark: '#7e8794' },
    { id: 'midnight', name: 'Midnight',         light: '#5a6b8c', dark: '#2b3550' },
    { id: 'rose',     name: 'Rose',             light: '#f4e0e4', dark: '#c07f8e' },
    { id: 'contrast', name: 'High Contrast',    light: '#ffffff', dark: '#3d3d3d' }
  ];

  var DEFAULTS = {
    pieceTheme: 'classic',
    boardTheme: 'green',
    showCoords: true,
    showLegalMoves: true,
    autoQueen: false,
    sounds: true
  };

  /* The pieces, drawn as shapes on a 40x40 grid rather than taken from a
     font: font glyphs differ on every machine and cannot be outlined or
     recoloured cleanly. Each piece is a few overlapping primitives. They are
     emitted twice — once as a fat outline, once as the fill on top — so the
     overlaps never show as lines inside the piece. `d` is detail drawn in
     the outline colour (an eye, a mitre's cut). */
  var SHAPES = {
    p: { s: '<path d="M20 5.5a5.2 5.2 0 0 1 3.4 9.1c2.9 1.6 5.1 6.2 5.6 12.4h2.5v8H8.5v-8H11c.5-6.2 2.7-10.8 5.6-12.4A5.2 5.2 0 0 1 20 5.5z"/>' },
    r: { s: '<path d="M9 6h5v4h3.5V6h5v4H26V6h5v9l-3 3v8l3 3v2.5h2V35H7v-3.5h2V29l3-3v-8l-3-3z"/>',
         d: '<path d="M12.5 18h15M12.5 26h15" fill="none" stroke-width="1.6"/>' },
    n: { s: '<path d="M12 35v-3.5h2c0-5 2.5-7.5 5-10.5l-5.5 2.2-3 3.3-3.5-2.2 1-4.5L14 12l1.5-6.5 4 4C26 9 31 14 31 23v8.5h2V35z"/>',
         d: '<circle cx="14.6" cy="16.6" r="1.3"/>' },
    b: { s: '<path d="M20 3.5a2.4 2.4 0 0 1 1.6 4.2c3.6 2.6 6 6 6 9.6 0 2.6-1.3 4.6-3.2 5.9l1.8 5.3H29V32h3v3H8v-3h3v-3.5h2.8l1.8-5.3c-1.9-1.3-3.2-3.3-3.2-5.9 0-3.6 2.4-7 6-9.6A2.4 2.4 0 0 1 20 3.5z"/>',
         d: '<path d="M22 11l-3.4 5.8" fill="none" stroke-width="1.9" stroke-linecap="round"/>' },
    q: { s: '<path d="M6.5 13l5 8.5L14 10l4 10.5L20 8l2 12.5L26 10l2.5 11.5 5-8.5-3 16h-21z"/>' +
            '<path d="M8.5 28h23v3.2H30V35H10v-3.8H8.5z"/>' +
            '<circle cx="6.5" cy="12" r="2.3"/><circle cx="14" cy="9" r="2.3"/><circle cx="20" cy="7" r="2.3"/>' +
            '<circle cx="26" cy="9" r="2.3"/><circle cx="33.5" cy="12" r="2.3"/>' },
    k: { s: '<path d="M18.4 2.5h3.2v3h3v3.2h-3V13h-3.2V8.7h-3V5.5h3z"/>' +
            '<path d="M20 12c3 0 5 2 5 4.5 2-1.5 8-2 8 3.5 0 4-3 6-4 9.5H11c-1-3.5-4-5.5-4-9.5 0-5.5 6-5 8-3.5 0-2.5 2-4.5 5-4.5z"/>' +
            '<path d="M9.5 28.5h21v3H29V35H11v-3.5H9.5z"/>' }
  };

  function pieceSvg(type) {
    var sh = SHAPES[type];
    return '<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">' +
      '<g class="pc-o">' + sh.s + '</g><g class="pc-f">' + sh.s + '</g>' +
      (sh.d ? '<g class="pc-d">' + sh.d + '</g>' : '') + '</svg>';
  }

  var PIECE_NAME = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };

  var GLYPH = {
    wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
    bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟'
  };

  function valid(list, id, fallback) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return id;
    return fallback;
  }

  /** Normalise whatever came from the server or localStorage into a full settings object. */
  function normalise(s) {
    s = s || {};
    return {
      pieceTheme: valid(PIECE_THEMES, s.pieceTheme, DEFAULTS.pieceTheme),
      boardTheme: valid(BOARD_THEMES, s.boardTheme, DEFAULTS.boardTheme),
      showCoords: s.showCoords !== undefined ? !!s.showCoords : DEFAULTS.showCoords,
      showLegalMoves: s.showLegalMoves !== undefined ? !!s.showLegalMoves : DEFAULTS.showLegalMoves,
      autoQueen: s.autoQueen !== undefined ? !!s.autoQueen : DEFAULTS.autoQueen,
      sounds: s.sounds !== undefined ? !!s.sounds : DEFAULTS.sounds,
      // The interface colour theme. Its catalogue lives in ui-theme.js; a
      // value that is not a theme there is dropped, never passed through.
      uiTheme: (typeof ArchonTheme !== 'undefined' && ArchonTheme.known(s.uiTheme)) ? s.uiTheme : undefined
    };
  }

  /** Apply to any element that contains a board (or a preview of one). */
  function apply(el, settings) {
    var s = normalise(settings);
    el.dataset.pieceTheme = s.pieceTheme;
    el.dataset.boardTheme = s.boardTheme;
    el.dataset.coords = s.showCoords ? 'on' : 'off';
    el.dataset.hints = s.showLegalMoves ? 'on' : 'off';
    return s;
  }

  /** Build the span the board uses for one piece, e.g. 'wq'. */
  function pieceEl(code) {
    var span = document.createElement('span');
    span.className = 'piece ' + code[0] + ' p-' + code[1];
    span.innerHTML = pieceSvg(code[1]);      // static markup from SHAPES above, never user data
    span.dataset.piece = code;
    span.setAttribute('role', 'img');
    span.setAttribute('aria-label', (code[0] === 'w' ? 'White ' : 'Black ') + PIECE_NAME[code[1]]);
    return span;
  }

  /** A small non-interactive board used for previews on the settings page. */
  function previewBoard(settings, rows) {
    rows = rows || [
      ['br', 'bq', 'bk', 'bn'],
      ['bp', 'bp', 'bp', 'bp'],
      ['wp', 'wp', 'wp', 'wp'],
      ['wr', 'wq', 'wk', 'wn']
    ];
    var wrap = document.createElement('div');
    wrap.className = 'preview-board';
    wrap.style.gridTemplateColumns = 'repeat(' + rows[0].length + ', 1fr)';
    apply(wrap, settings);
    rows.forEach(function (row, r) {
      row.forEach(function (code, f) {
        var cell = document.createElement('div');
        cell.className = 'sq ' + ((r + f) % 2 === 0 ? 'light' : 'dark');
        if (code) cell.appendChild(pieceEl(code));
        wrap.appendChild(cell);
      });
    });
    return wrap;
  }

  return {
    PIECE_THEMES: PIECE_THEMES,
    BOARD_THEMES: BOARD_THEMES,
    DEFAULTS: DEFAULTS,
    GLYPH: GLYPH,
    normalise: normalise,
    apply: apply,
    pieceEl: pieceEl,
    previewBoard: previewBoard
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ChessThemes;
