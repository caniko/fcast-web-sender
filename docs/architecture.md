# Architecture

The project splits into two strict halves:

- `packages/` holds browser-independent sender logic, content detection, UI,
  and thin Chromium/Firefox adapters.
- `crates/` holds the local companion, discovery, trust, FCast transport,
  FCompanion leases, and bounded media helpers.

Native messaging carries only JSON control envelopes. The trusted receiver
fetches a public media URL directly, including HLS and DASH. The pinned FCast
SDK's FCompanion provider serves ephemeral local file leases, not the dynamic
resource graph adaptive manifests need. The loopback HTTP server in
`crates/fcompanion` is a bounded range/expiry fixture, not a general-purpose proxy.

Resolver preference order:

`direct FCast → FCompanion → element capture → tab mirroring`

The resolver selects one path before `receiver.connect` and returns the
considered paths and why it chose that path. Current popups follow
`user action → detector → bridge → trust gate`, enable only direct FCast and
FCompanion, discard the resolver's extra diagnostic fields, and do not
automatically retry another path when a cast fails. Path selection must not
bypass receiver trust or media safety checks.

For an unverified FCast v3 receiver, the popup offers only **Cast once**.
The user confirms a specific URL and receiver address. `session.castOnce`
opens a direct connection for that session only, outside `receiver.connect`.
