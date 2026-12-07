# Testing

Fast deterministic checks:

```sh
just schema-check
just rust-fmt
just rust-test
just rust-clippy
just rust-doc
just ts-check
```

Rust unit tests cover frame limits, typed controls, trust-file permissions and
failure atomicity, credential-lease scope, mDNS query parsing, manifest
transforms, SSRF policy, and the local resource server. `tests/fixtures/` holds
HLS, DASH, mDNS, and bridge inputs for future integration tests. Unit tests
don't all use these fixtures. No test needs a cloud service or real receiver.

Dependency-policy checks run separately because the advisory database requires
network freshness:

```sh
just security-check
```

Simit CI runs the Rust gates in the rs-harbor Nix shell and builds both
extensions through `nix flake check` from the pinned pnpm workspace without
publishing, using esbuild from Nix instead of an npm-installed native binary.

The tag workflow builds `fcast-companion` through rs-harbor, packages both
extensions, and runs `nix run .#release-smoke -- "$VERSION" release` before
publishing checksummed GitHub assets. The flake cross builds for ARM64 Linux and
Windows are independently buildable; Windows disables its foreign-binary check
phase (`doCheck = false`).
