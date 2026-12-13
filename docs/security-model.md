# Security model

FCast v4 receiver identity is pinned to the SHA-256 fingerprint of the certificate SPKI.
Discovery produces an untrusted receiver record: the user must approve the
displayed fingerprint before connecting, and the approved pin must match the
current discovery record. Forgetting a receiver removes its persistent entry.
The companion writes the trust file atomically with mode `0600` on Unix.

The direct FCast adapter uses the sender SDK pinned in `Cargo.lock`. Its FCast
v4 path upgrades to TLS 1.3 and rejects insecure downgrades when a fingerprint
is present.

**Cast once** is a separate choice for LAN receivers that advertise v3 without
a fingerprint and negotiate v3. It never saves trust or retries a failed v4
connection. The popup asks the user to confirm the address and full URL each
time. Both the URL and playback controls travel unencrypted to an unauthenticated
receiver. A URL path can itself contain a secret. Only send public links.

The sender rejects credentialed and encrypted candidates, non-HTTPS links,
embedded credentials, query strings, fragments, IP literals and hostnames that
resolve to private or local addresses. It sends no page title, cookies or
authorization headers. Relay and mirroring are unavailable for these sessions.

Manifest and relay fetches accept HTTP(S) URLs without embedded credentials,
reject redirects, pin each resolved hostname to a checked public address for
the request, and cap response size. They reject private/local targets by
default. The manifest-rewriter helper rejects HLS encrypted-key declarations and
DASH content protection; `session.load` does not invoke the rewriter—it either
hands the URL directly to the receiver (direct casts are not inspected by the
companion) or fetches a temporary file for relay. The project does not decrypt
DRM, proxy key material, or attempt circumvention.

Credentialed relays require explicit browser permission and a companion-issued
lease. Each in-memory lease carries only Cookie and Authorization headers,
expires within five minutes, and works once for one trusted receiver
fingerprint and exact HTTPS origin. Credentials are never persisted or included
in diagnostics. Authorization-only sites may need another media request after
permission so the extension can observe the header.

For direct casts, the user-approved receiver resolves and fetches the URL.
It is a separate trust boundary: the companion enforces DNS pinning and its
fetch-time SSRF policy only on its own requests.
