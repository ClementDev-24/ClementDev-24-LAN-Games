/*
 * chess-engine.js — complete rules implementation, shared by server and browser.
 * Board is a 64-entry array, index 0 = a8 ... 63 = h1.
 * A piece is a 2-char string: colour ('w'|'b') + type ('p','n','b','r','q','k').
 */
var ChessEngine = (function () {
  'use strict';

  var WHITE = 'w', BLACK = 'b';

  var DIRS = {
    n: [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]],
    b: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
    r: [[-1, 0], [1, 0], [0, -1], [0, 1]],
    k: [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]]
  };
  DIRS.q = DIRS.k;
  var SLIDING = { b: true, r: true, q: true };

  function rank(sq) { return sq >> 3; }        // 0 = 8th rank
  function file(sq) { return sq & 7; }         // 0 = a-file
  function sq(r, f) { return r * 8 + f; }
  function onBoard(r, f) { return r >= 0 && r < 8 && f >= 0 && f < 8; }
  function other(c) { return c === WHITE ? BLACK : WHITE; }

  function algebraic(s) { return 'abcdefgh'[file(s)] + (8 - rank(s)); }
  function fromAlgebraic(a) {
    var f = 'abcdefgh'.indexOf(a[0]), r = 8 - parseInt(a[1], 10);
    return onBoard(r, f) ? sq(r, f) : -1;
  }

  // ---------------------------------------------------------------- state

  function newGame() {
    var board = new Array(64).fill(null);
    var back = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
    for (var f = 0; f < 8; f++) {
      board[sq(0, f)] = 'b' + back[f];
      board[sq(1, f)] = 'bp';
      board[sq(6, f)] = 'wp';
      board[sq(7, f)] = 'w' + back[f];
    }
    return {
      board: board,
      turn: WHITE,
      castling: { wk: true, wq: true, bk: true, bq: true },
      ep: -1,            // en-passant target square, -1 if none
      halfmove: 0,       // plies since last capture or pawn move (50-move rule)
      fullmove: 1,
      positions: {}      // position key -> occurrence count (threefold)
    };
  }

  function clone(state) {
    return {
      board: state.board.slice(),
      turn: state.turn,
      castling: {
        wk: state.castling.wk, wq: state.castling.wq,
        bk: state.castling.bk, bq: state.castling.bq
      },
      ep: state.ep,
      halfmove: state.halfmove,
      fullmove: state.fullmove,
      positions: Object.assign({}, state.positions)
    };
  }

  // Position identity for repetition detection: pieces + side + rights + ep.
  function positionKey(state) {
    var s = '';
    for (var i = 0; i < 64; i++) s += state.board[i] || '.';
    return s + '|' + state.turn +
      '|' + (state.castling.wk ? 'K' : '') + (state.castling.wq ? 'Q' : '') +
      (state.castling.bk ? 'k' : '') + (state.castling.bq ? 'q' : '') +
      '|' + state.ep;
  }

  function fen(state) {
    var rows = [];
    for (var r = 0; r < 8; r++) {
      var row = '', empty = 0;
      for (var f = 0; f < 8; f++) {
        var p = state.board[sq(r, f)];
        if (!p) { empty++; continue; }
        if (empty) { row += empty; empty = 0; }
        row += p[0] === WHITE ? p[1].toUpperCase() : p[1];
      }
      if (empty) row += empty;
      rows.push(row);
    }
    var rights = (state.castling.wk ? 'K' : '') + (state.castling.wq ? 'Q' : '') +
      (state.castling.bk ? 'k' : '') + (state.castling.bq ? 'q' : '');
    return rows.join('/') + ' ' + state.turn + ' ' + (rights || '-') + ' ' +
      (state.ep >= 0 ? algebraic(state.ep) : '-') + ' ' +
      state.halfmove + ' ' + state.fullmove;
  }

  // ---------------------------------------------------------------- attacks

  function kingSquare(state, colour) {
    var target = colour + 'k';
    for (var i = 0; i < 64; i++) if (state.board[i] === target) return i;
    return -1;
  }

  // Is square `target` attacked by any piece of colour `by`?
  function isAttacked(state, target, by) {
    var r = rank(target), f = file(target), i, d, rr, ff, p;

    // pawns: a white pawn on (r+1,f±1) attacks (r,f)
    var pr = by === WHITE ? r + 1 : r - 1;
    for (i = -1; i <= 1; i += 2) {
      if (onBoard(pr, f + i) && state.board[sq(pr, f + i)] === by + 'p') return true;
    }
    // knights and king
    for (i = 0; i < DIRS.n.length; i++) {
      rr = r + DIRS.n[i][0]; ff = f + DIRS.n[i][1];
      if (onBoard(rr, ff) && state.board[sq(rr, ff)] === by + 'n') return true;
    }
    for (i = 0; i < DIRS.k.length; i++) {
      rr = r + DIRS.k[i][0]; ff = f + DIRS.k[i][1];
      if (onBoard(rr, ff) && state.board[sq(rr, ff)] === by + 'k') return true;
    }
    // sliders
    var rays = [['r', DIRS.r], ['b', DIRS.b]];
    for (var t = 0; t < 2; t++) {
      var type = rays[t][0], dirs = rays[t][1];
      for (i = 0; i < dirs.length; i++) {
        d = dirs[i]; rr = r + d[0]; ff = f + d[1];
        while (onBoard(rr, ff)) {
          p = state.board[sq(rr, ff)];
          if (p) {
            if (p[0] === by && (p[1] === type || p[1] === 'q')) return true;
            break;
          }
          rr += d[0]; ff += d[1];
        }
      }
    }
    return false;
  }

  function inCheck(state, colour) {
    var k = kingSquare(state, colour);
    return k >= 0 && isAttacked(state, k, other(colour));
  }

  // ---------------------------------------------------------------- moves

  // flags: 'n' normal, 'c' capture, 'b' double pawn push, 'e' en passant,
  //        'k' kingside castle, 'q' queenside castle, promotion in .promotion
  function addPawnMoves(state, from, list) {
    var colour = state.turn, dir = colour === WHITE ? -1 : 1;
    var r = rank(from), f = file(from);
    var startRank = colour === WHITE ? 6 : 1;
    var promoRank = colour === WHITE ? 0 : 7;
    var to, i;

    function push(to, flag, captured) {
      if (rank(to) === promoRank) {
        ['q', 'r', 'b', 'n'].forEach(function (pr) {
          list.push({ from: from, to: to, piece: colour + 'p', captured: captured || null, flag: flag, promotion: pr });
        });
      } else {
        list.push({ from: from, to: to, piece: colour + 'p', captured: captured || null, flag: flag, promotion: null });
      }
    }

    if (onBoard(r + dir, f) && !state.board[sq(r + dir, f)]) {
      push(sq(r + dir, f), 'n');
      if (r === startRank && !state.board[sq(r + 2 * dir, f)]) {
        list.push({ from: from, to: sq(r + 2 * dir, f), piece: colour + 'p', captured: null, flag: 'b', promotion: null });
      }
    }
    for (i = -1; i <= 1; i += 2) {
      if (!onBoard(r + dir, f + i)) continue;
      to = sq(r + dir, f + i);
      var victim = state.board[to];
      if (victim && victim[0] !== colour) push(to, 'c', victim);
      else if (!victim && to === state.ep) {
        list.push({
          from: from, to: to, piece: colour + 'p',
          captured: other(colour) + 'p', flag: 'e', promotion: null
        });
      }
    }
  }

  function pseudoMoves(state, onlyFrom) {
    var list = [], colour = state.turn;
    for (var from = 0; from < 64; from++) {
      var piece = state.board[from];
      if (!piece || piece[0] !== colour) continue;
      if (onlyFrom !== undefined && onlyFrom !== from) continue;
      var type = piece[1];
      if (type === 'p') { addPawnMoves(state, from, list); continue; }

      var dirs = DIRS[type], r = rank(from), f = file(from);
      for (var i = 0; i < dirs.length; i++) {
        var rr = r + dirs[i][0], ff = f + dirs[i][1];
        while (onBoard(rr, ff)) {
          var to = sq(rr, ff), victim = state.board[to];
          if (!victim) {
            list.push({ from: from, to: to, piece: piece, captured: null, flag: 'n', promotion: null });
          } else {
            if (victim[0] !== colour) {
              list.push({ from: from, to: to, piece: piece, captured: victim, flag: 'c', promotion: null });
            }
            break;
          }
          if (!SLIDING[type]) break;
          rr += dirs[i][0]; ff += dirs[i][1];
        }
      }
    }

    // castling — king must not start in, pass through, or land on an attacked square
    if (onlyFrom === undefined || state.board[onlyFrom] === colour + 'k') {
      var homeRank = colour === WHITE ? 7 : 0;
      var kFrom = sq(homeRank, 4);
      var enemy = other(colour);
      if (state.board[kFrom] === colour + 'k' && !isAttacked(state, kFrom, enemy)) {
        var canK = colour === WHITE ? state.castling.wk : state.castling.bk;
        var canQ = colour === WHITE ? state.castling.wq : state.castling.bq;
        if (canK && state.board[sq(homeRank, 7)] === colour + 'r' &&
          !state.board[sq(homeRank, 5)] && !state.board[sq(homeRank, 6)] &&
          !isAttacked(state, sq(homeRank, 5), enemy) && !isAttacked(state, sq(homeRank, 6), enemy)) {
          list.push({ from: kFrom, to: sq(homeRank, 6), piece: colour + 'k', captured: null, flag: 'k', promotion: null });
        }
        if (canQ && state.board[sq(homeRank, 0)] === colour + 'r' &&
          !state.board[sq(homeRank, 1)] && !state.board[sq(homeRank, 2)] && !state.board[sq(homeRank, 3)] &&
          !isAttacked(state, sq(homeRank, 3), enemy) && !isAttacked(state, sq(homeRank, 2), enemy)) {
          list.push({ from: kFrom, to: sq(homeRank, 2), piece: colour + 'k', captured: null, flag: 'q', promotion: null });
        }
      }
    }
    return list;
  }

  // Applies a move without legality checking. Returns the new state.
  function apply(state, mv) {
    var next = clone(state);
    var colour = state.turn, b = next.board;

    b[mv.from] = null;
    if (mv.flag === 'e') {
      b[sq(rank(mv.from), file(mv.to))] = null;   // captured pawn is beside the origin
    }
    b[mv.to] = mv.promotion ? colour + mv.promotion : mv.piece;

    if (mv.flag === 'k') {
      var hr = rank(mv.from);
      b[sq(hr, 5)] = b[sq(hr, 7)]; b[sq(hr, 7)] = null;
    } else if (mv.flag === 'q') {
      var hr2 = rank(mv.from);
      b[sq(hr2, 3)] = b[sq(hr2, 0)]; b[sq(hr2, 0)] = null;
    }

    // castling rights
    if (mv.piece[1] === 'k') {
      if (colour === WHITE) { next.castling.wk = next.castling.wq = false; }
      else { next.castling.bk = next.castling.bq = false; }
    }
    var corners = { 56: 'wq', 63: 'wk', 0: 'bq', 7: 'bk' };
    if (corners[mv.from]) next.castling[corners[mv.from]] = false;
    if (corners[mv.to]) next.castling[corners[mv.to]] = false;

    next.ep = mv.flag === 'b' ? sq((rank(mv.from) + rank(mv.to)) / 2, file(mv.from)) : -1;
    next.halfmove = (mv.piece[1] === 'p' || mv.captured) ? 0 : state.halfmove + 1;
    if (colour === BLACK) next.fullmove = state.fullmove + 1;
    next.turn = other(colour);

    var key = positionKey(next);
    next.positions[key] = (next.positions[key] || 0) + 1;
    return next;
  }

  // Legal moves. `onlyFrom` optionally restricts to one origin square.
  function moves(state, onlyFrom) {
    var pseudo = pseudoMoves(state, onlyFrom), legal = [], colour = state.turn;
    for (var i = 0; i < pseudo.length; i++) {
      var next = apply(state, pseudo[i]);
      if (!inCheck(next, colour)) legal.push(pseudo[i]);
    }
    return legal;
  }

  // { "e2": ["e3","e4"], ... } — what the client needs to highlight targets.
  function moveMap(state) {
    var map = {}, list = moves(state);
    for (var i = 0; i < list.length; i++) {
      var f = algebraic(list[i].from), t = algebraic(list[i].to);
      if (!map[f]) map[f] = [];
      if (map[f].indexOf(t) < 0) map[f].push(t);
    }
    return map;
  }

  // ---------------------------------------------------------------- SAN

  function toSAN(state, mv, nextState) {
    var san;
    if (mv.flag === 'k') san = 'O-O';
    else if (mv.flag === 'q') san = 'O-O-O';
    else {
      var type = mv.piece[1];
      if (type === 'p') {
        san = (mv.captured ? 'abcdefgh'[file(mv.from)] + 'x' : '') + algebraic(mv.to);
        if (mv.promotion) san += '=' + mv.promotion.toUpperCase();
      } else {
        // disambiguate against other same-type pieces reaching the same square
        var sameTarget = moves(state).filter(function (m) {
          return m.to === mv.to && m.from !== mv.from && m.piece === mv.piece;
        });
        var hint = '';
        if (sameTarget.length) {
          var sameFile = sameTarget.some(function (m) { return file(m.from) === file(mv.from); });
          var sameRank = sameTarget.some(function (m) { return rank(m.from) === rank(mv.from); });
          if (!sameFile) hint = 'abcdefgh'[file(mv.from)];
          else if (!sameRank) hint = String(8 - rank(mv.from));
          else hint = algebraic(mv.from);
        }
        san = type.toUpperCase() + hint + (mv.captured ? 'x' : '') + algebraic(mv.to);
      }
    }
    if (inCheck(nextState, nextState.turn)) {
      san += moves(nextState).length === 0 ? '#' : '+';
    }
    return san;
  }

  // ---------------------------------------------------------------- outcome

  function insufficientMaterial(state) {
    var pieces = [];
    for (var i = 0; i < 64; i++) {
      var p = state.board[i];
      if (p && p[1] !== 'k') pieces.push({ p: p, sq: i });
    }
    if (pieces.length === 0) return true;                       // K v K
    if (pieces.length === 1 && /[bn]/.test(pieces[0].p[1])) return true;  // K+minor v K
    if (pieces.length === 2 && pieces[0].p[1] === 'b' && pieces[1].p[1] === 'b' &&
      pieces[0].p[0] !== pieces[1].p[0]) {
      // opposite-colour kings' bishops on the same shade cannot mate
      var shade = function (s) { return (rank(s) + file(s)) & 1; };
      if (shade(pieces[0].sq) === shade(pieces[1].sq)) return true;
    }
    return false;
  }

  // { over, result: '1-0'|'0-1'|'1/2-1/2', reason, check }
  function status(state) {
    var check = inCheck(state, state.turn);
    var hasMoves = moves(state).length > 0;
    if (!hasMoves) {
      if (check) {
        return {
          over: true, check: true,
          result: state.turn === WHITE ? '0-1' : '1-0',
          reason: 'checkmate'
        };
      }
      return { over: true, check: false, result: '1/2-1/2', reason: 'stalemate' };
    }
    if (state.halfmove >= 100) return { over: true, check: check, result: '1/2-1/2', reason: 'fifty-move rule' };
    if (insufficientMaterial(state)) return { over: true, check: check, result: '1/2-1/2', reason: 'insufficient material' };
    var key = positionKey(state);
    if ((state.positions[key] || 0) >= 3) {
      return { over: true, check: check, result: '1/2-1/2', reason: 'threefold repetition' };
    }
    return { over: false, check: check, result: null, reason: null };
  }

  // Play a move given "e2","e4" (+ promotion piece). Returns null if illegal.
  function move(state, from, to, promotion) {
    var f = typeof from === 'number' ? from : fromAlgebraic(from);
    var t = typeof to === 'number' ? to : fromAlgebraic(to);
    if (f < 0 || t < 0) return null;
    var candidates = moves(state, f).filter(function (m) { return m.to === t; });
    if (!candidates.length) return null;
    var mv = candidates[0];
    if (candidates.length > 1) {                 // promotion choice
      var pick = candidates.filter(function (m) { return m.promotion === (promotion || 'q'); });
      mv = pick[0] || candidates[0];
    }
    var next = apply(state, mv);
    return {
      state: next,
      move: mv,
      san: toSAN(state, mv, next),
      from: algebraic(mv.from),
      to: algebraic(mv.to)
    };
  }

  return {
    WHITE: WHITE, BLACK: BLACK,
    newGame: newGame, move: move, moves: moves, moveMap: moveMap,
    status: status, inCheck: inCheck, fen: fen, positionKey: positionKey,
    algebraic: algebraic, fromAlgebraic: fromAlgebraic, other: other,
    rank: rank, file: file
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ChessEngine;
