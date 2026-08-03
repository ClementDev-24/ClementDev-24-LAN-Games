/* Theme catalogue, shared by the board, the settings page and the previews.
   Each theme is applied by setting data attributes on a container; themes.css
   does the rest, so switching a theme never re-renders the board. */
var ChessThemes = (function () {
  'use strict';

  var PIECE_THEMES = [
    { id: 'classic', name: 'Classic',  blurb: 'Solid figurines with a soft drop shadow.' },
    { id: 'coins',   name: 'Coins',    blurb: 'Gold and silver medallions with an embossed piece.' },
    { id: 'wood',    name: 'Wood',     blurb: 'Warm ivory against dark walnut.' },
    { id: 'marble',  name: 'Marble',   blurb: 'Polished stone with a soft sheen.' },
    { id: 'neon',    name: 'Neon',     blurb: 'Glowing edges, built for dark boards.' },
    { id: 'outline', name: 'Outline',  blurb: 'Minimal hollow shapes, maximum clarity.' }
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
      sounds: s.sounds !== undefined ? !!s.sounds : DEFAULTS.sounds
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
    span.textContent = GLYPH[code];
    span.dataset.piece = code;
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
