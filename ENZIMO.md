# Enzimo Fork of TailRemote

This repository (`enzimo/tailremote`) is Enzimo's maintained fork of [`LewisOrton/tailremote`](https://github.com/LewisOrton/tailremote) (AGPL-3.0). We build macOS and Windows binaries from source from this vetted copy rather than installing prebuilt upstream binaries directly.

## Enzimo Customizations

Our patchset is intentionally kept minimal so periodic upstream syncs stay clean:

1. **Default Chromium browser preference on macOS (`macos/Sources/TailRemote/App.swift`)**:
   - Adds Helium (`net.imput.helium`) to `chromiumAppModeBundleIDs` (for both `--app=` frameless windows and `focusExistingViewerWindow`).
   - Checks the macOS default browser against `chromiumAppModeBundleIDs` **before** falling back to Google Chrome.
2. **Upstream self-updater disabled by default (`macos/Sources/TailRemote/Updater.swift`, `windows/host/Updater.cpp`)**:
   - Prevents installed hosts from automatically polling `https://updates.tailremote.com/latest.json` or replacing Enzimo-built binaries with unvetted upstream releases (and avoids upstream macOS symlink updater issue #27).
   - Windows `checkForUpdates` retains `manifestUrlOverride` support for unit tests.

## Periodic Upstream Sync & Audit

Before pulling upstream changes into `enzimo/tailremote`:

```bash
git remote add upstream https://github.com/LewisOrton/tailremote.git 2>/dev/null || true
git fetch upstream --tags

# 1. Inspect every incoming upstream commit and diff before merging
git log --stat HEAD..upstream/main
git diff HEAD...upstream/main

# 2. Run RepoBeagle / security review on the upstream target commit or tag

# 3. Merge (or rebase) vetted upstream changes into main and push
git merge upstream/main
git push origin main
```

## Building from Source

### macOS (Apple Silicon)

```bash
./tailrtc/scripts/build_mbedtls_min.sh
./macos/build.sh --release
# Install macos/.build/TailRemote.app to /Applications/TailRemote.app
```

### Windows (x64)

Requires Visual Studio 2022 C++ Build Tools (with bundled CMake), Windows 10/11 SDK, Git, and Python 3:

```powershell
$env:TAILREMOTE_ALLOW_OVER_500KB = '1'
.\windows\release.ps1 -Architecture x64 -Version 2.0.0
# Produces dist\TailRemote-2.0.0-windows-x64-setup.exe
# Install elevated with Remote Unlock:
# .\dist\TailRemote-2.0.0-windows-x64-setup.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART --remote-unlock
```
