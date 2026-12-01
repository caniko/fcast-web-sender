# Packaging

`pnpm package` builds `dist/extensions/chromium` and `dist/extensions/firefox`.
Cargo/Nix builds `fcast-companion`. Installers render the templates under
`installers/` with the installed companion path; the repository never embeds
developer machine paths.

The flake exposes rs-harbor cross outputs `fcast-companion-aarch64-linux` and
`fcast-companion-windows`; macOS outputs remain gated on a realized Apple SDK.

Default-branch CI publishes to Attic and uploads a flake input manifest.
Signed unprefixed semver tags (e.g. `0.2.0`, not `v*`) run the Simit release
workflow, which builds the rs-harbor Linux archive and extension ZIPs, runs
`nix run .#release-smoke`, and publishes them with `SHA256SUMS.txt` (no SBOMs)
on GitHub. Artifact signing and browser-store submission remain follow-up work.

On Linux, `homeManagerModules.default` installs the companion and registers the
native-messaging host for Chromium, Brave, and Firefox:

```nix
programs.fcast-web-sender.enable = true;
```

`package` defaults to a source build; set `fcast-companion-prebuilt` on x86_64
Linux for release assets. `chromiumExtension` and `firefoxExtension` inherit
from `package` when available, default to source builds otherwise, and can be
overridden independently. Unpacked extensions land in
`$XDG_DATA_HOME/fcast-web-sender/extensions`.
