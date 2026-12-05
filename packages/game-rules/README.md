# `@archon/game-rules`

Filled in during **Phase 2**.

The five game engines and the chess rules move here as one typed package, so
that the Node game server and the Angular app import the same code instead of
keeping two copies.

This matters most for chess. `public/chess-engine.js` is currently `require`d by
the server (`server.js:13`) *and* loaded as a browser global so the client can
replay historical positions locally (`app.js:245`). One file, two module systems,
no types. That becomes a single TypeScript source here.

Moving in:

| From | What |
|---|---|
| `public/chess-engine.js` | board, legal moves, SAN, checkmate/stalemate/threefold |
| `games/uno.js` | 108-card deck, the only engine with private per-seat state |
| `games/ludo.js` | 52-cell ring and home columns |
| `games/snakes.js` | board, snakes, ladders |
| `games/monopoly.js` | 40 spaces, rent, building, mortgages, bankruptcy |

The four table engines already share one contract — `create`, `act`, `view`,
`status` — which becomes the exported interface. Chess does not yet; it gets an
adapter rather than a rewrite.
