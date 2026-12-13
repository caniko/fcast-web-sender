# Changelog

All notable changes to FCast Web Sender will be documented here.

## [Unreleased]

### Changed

- Chromium and Firefox can cast a public HTTPS link once to an unverified
  FCast v3 receiver after you confirm the address and link.
- Receiver discovery shares the mDNS port with system services.
- Chromium and Firefox show media from the active tab and keep playback
  controls available when you reopen the popup.
- Receiver trust now confirms the discovered fingerprint and persists
  failure-atomically.
- Session controls are validated before FCast side effects.
- Credential forwarding now uses short-lived receiver- and origin-bound leases.
- Bridge limits, upstream events, mDNS handling, and manifest parsing are
  stricter and typed.

## [0.1.0] - 2026-07-28

### Added

- Privacy-preserving browser sender extensions for Chromium and Firefox.
- A statically linked FCast companion binary for Linux x86_64.
- Native-messaging installer templates for the supported desktop platforms.
