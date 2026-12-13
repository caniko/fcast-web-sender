# Native bridge protocol v1

`schemas/bridge-v1.schema.json` defines the request methods.
`tools/generate-bridge.mjs` generates the TypeScript and Rust bindings. Do not
edit generated files by hand.

Browser Native Messaging frames use a four-byte little-endian length prefix.
The bridge rejects frames over 1 MiB. Responses echo the request `id` and
include an `ok` flag plus a result or bounded error object.

The bridge supports hello/status, discovery, receiver trust and lifecycle,
session control, companion registration, mirror negotiation, and diagnostics.
No method accepts media bytes. FCompanion requests carry only control metadata;
the companion gives the pinned SDK an expiring, session-owned local file lease,
and the SDK serves receiver range requests through its FCast provider.

`session.castOnce` requires `receiverId`, `host`, `port` and `url` for a
confirmed public HTTPS cast. The only optional field is `contentType`, either
`application/vnd.apple.mpegurl` or `application/dash+xml` for adaptive streams.
The endpoint must match a discovered FCast v3 receiver without a fingerprint.
This method returns a session ID for
`session.control` and `session.close`, not a reusable receiver connection.

`session.load` does not accept credential headers directly. The extension
first calls `credentialLease.create` with an HTTPS URL, a trusted receiver,
and bounded Cookie or Authorization headers. `session.load` can use the opaque
ID once; `credentialLease.revoke` discards an unused lease.

Events report receiver connection state, playback state, progress, volume,
speed, available tracks, track selections, and bounded warnings.
`session.selectTrack` takes a session ID, a track type, and a numeric track ID
encoded as a string (`none` disables an optional subtitle track).
`diagnostics.snapshot` returns aggregate counters and redacted runtime state,
not URLs, cookies, tokens, or media payloads.
