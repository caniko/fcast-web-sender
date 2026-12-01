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

Default path order:

`user action → detector → bridge → trust gate → direct FCast → FCompanion → element capture → tab mirroring`

Each fallback is explicit and observable in diagnostics (the resolver records
considered paths and why it chose one). Current popups enable only direct FCast
and FCompanion. Fallbacks must not bypass receiver trust or media safety checks.
