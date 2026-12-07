# Decision 0001: local control plane

Status: accepted

Discovery, trust, FCast transport, and optional media fetching stay in a local
Rust companion. The extension sends bounded native-messaging JSON, never
media bytes. This keeps browser permissions narrow and centralizes
enforcement of receiver identity and SSRF policy.
