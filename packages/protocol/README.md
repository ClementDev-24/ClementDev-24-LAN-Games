# `@archon/protocol`

Filled in during **Phase 2**.

Typed definitions for every socket.io event and REST payload, imported by the
Node game server, the Angular app, and anything else that joins later.

Today the protocol is agreed only by convention across `server.js`, `tables.js`,
`rtc.js`, `dm.js`, `presence.js` and seven browser scripts. Two consequences
worth fixing as it moves here:

- **Errors are not correlated with requests.** `game:move`, `game:draw`,
  `table:action` and `table:start` are fire-and-forget; a rejection arrives
  later as a separate `game:error` / `table:error` carrying a bare string, so a
  client cannot tell which of its requests failed. These get acks.
- **`game:invite` means two different things** depending on direction, with a
  different payload each way.

Both old and new forms are emitted in parallel until the Angular app is cut
over, so the existing pages keep working throughout.
