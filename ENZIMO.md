# Enzimo Fork of TailRemote

This repository (`enzimo/tailremote`) is Enzimo's maintained fork of [`LewisOrton/tailremote`](https://github.com/LewisOrton/tailremote) (AGPL-3.0). We build macOS and Windows binaries from source from this vetted copy rather than installing prebuilt upstream binaries directly.

## Enzimo Customizations

Our patchset is intentionally kept minimal so periodic upstream syncs stay clean:

1. **Default Chromium & Helium browser support across all OSes**:
   - **macOS (`macos/Sources/TailRemote/App.swift`)**: Adds Helium (`net.imput.helium`) and Vivaldi (`com.vivaldi.Vivaldi`) to `chromiumAppModeBundleIDs`, prefers the system default Chromium browser first, and prefers Helium before Chrome when falling back.
   - **Windows (`windows/panel/PanelActions.cpp`)**: Checks the system default HTTPS browser (`AssocQueryStringW`) first for Chromium `--app=` mode (covering Helium at `imput\Helium\Application\chrome.exe`, `helium.exe`, Chrome, Edge, Brave, Vivaldi) instead of unconditionally overriding with Google Chrome; falls back to installed Helium then Chrome when the default browser is non-Chromium.
   - **Linux (`linux/src/tr_panel_wayland.c`)**: Checks the user's default browser (`$BROWSER` / `xdg-settings get default-web-browser`) first when Chromium-based (including `helium-browser`/`helium`), and adds Helium, Edge, and Vivaldi to the Chromium fallback list.
2. **Zero upstream phone-home / telemetry hardening (`macos/Sources/TailRemote/Updater.swift`, `windows/host/updater/Updater.cpp`, `windows/host/VirtualDisplayPackage.cpp`, `linux/src/host/tr_update.c`, `linux/src/host/tr_host.c`, `web/i18n.js`)**:
   - TailRemote has no third-party analytics, crash-reporting SDKs, or external STUN/TURN servers (`iceServers: []`).
   - All automatic and remote self-update checks/installs (`updates.tailremote.com` / `dl.tailremote.com`) are disabled by default on macOS, Windows, and Linux (explicit `manifestUrlOverride` on Windows and `TAILREMOTE_UPDATE_URL` on Linux remain functional for local unit tests only).
   - Windows `VirtualDisplayPackage.cpp` (`pinnedSpec()` / `resolveDriverSpec()`) no longer fetches `https://updates.tailremote.com/latest.json` or falls back to `dl.tailremote.com` — only the pinned GitHub Virtual-Display-Driver URL + hardcoded SHA256 is kept if the user explicitly installs a virtual display.
   - Web viewer `web/i18n.js` never fetches non-English locale packs from `https://dl.tailremote.com/i18n` by default (`__TAILREMOTE_I18N_BASE__` override remains functional for local unit tests).
   - Upstream crash-dump email addresses and TestFlight promotional links are omitted from fork docs and issue templates.
3. **Remote File Browser & bidirectional copy (`web/files.js`, `web/transfer.js`, `macos/Sources/TailRemote/PlatformTransfer.swift`, `windows/host/Transfer.cpp`)**:
   - Adds a **Files** button and file browser modal in the viewer toolbar with quick roots (Home, Desktop, Downloads, Documents, Drives/Volumes), breadcrumbs, path navigation, filter, hidden-files toggle, New Folder (`POST /api/files/mkdir`), single/multi-file and recursive folder downloads (`GET /api/files/list` + `POST /api/files/prepare-download` → streaming `GET /api/files/download`), and file/folder/drag-and-drop uploads directly into the currently browsed folder.
   - Clicking a file toggles row selection instead of auto-starting a download (downloads start only via the row Download button or Download selected).
   - Streams all downloads through the Transfer Queue with live progress/speed/ETA, instant cancellation (aborting the HTTP stream and cleaning up partial files), larger 256 KiB server I/O buffers (`TCP_NODELAY` + 1 MiB socket buffers on Windows, 2 MiB batched File System Access writes in the viewer), and an unthrottled transfer mode (`?fast=1` / `X-Unthrottled: 1`) so explicit File Browser transfers are not clamped to 512 KiB/s by the WebRTC congestion pacer during active remote sessions.
   - Supports per-machine saved folder bookmarks (`GET`/`POST`/`DELETE /api/files/bookmarks`, persisted in each host's `settings.json` with `localStorage` fallback) shown as quick-jump star pills right alongside system roots, with 1-click bookmarking from the path bar or any folder row.
   - Enumerates installed Windows WSL distributions (`WSL: <distro>` → `\\wsl.localhost\<distro>\`) in the quick-roots bar (via the impersonated user's `Lxss` registry hive, skipping `docker-desktop*`), enables full read/write browsing, uploads, downloads (impersonated file handle open in service mode), mkdir, and clickable UNC breadcrumbs for `\\wsl.localhost\...` and `\\wsl$\...`.
   - `macos/build.sh` automatically selects `"Enzimo Local Codesign"` when present in the macOS Keychain so rebuilds preserve a stable designated requirement and keep macOS TCC permissions intact.
   - Glassloom-inspired Liquid Glass File Browser UI (`1150×850` modal — 25% larger — with frosted glass surfaces, specular top rims, shared glass toolbar capsules for Back/Forward/Up navigation with `Alt+Left`/`Alt+Right`/`Alt+Up` and mouse-button history, Liquid Glass `Hidden` toggle switch, custom checkboxes, icon-labeled root/WSL/bookmark pills, and recessed glass breadcrumb & search bars).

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

### Automated GitHub Releases (macOS, Windows, Linux)

Pushing any `v*-enzimo.*` tag (or running **Actions → Enzimo Release → Run workflow**) automatically builds and publishes:
- **macOS (`arm64`)**: `TailRemote-<ver>-macos-arm64.dmg` and `.zip`
- **Windows (`x64`)**: `TailRemote-<ver>-windows-x64-setup.exe` and portable `.zip`
- **Linux (`x86_64`)**: Arch/Omarchy `tailremote-*.pkg.tar.zst` and portable `TailRemote-<ver>-linux-x86_64.tar.gz`
- **`SHA256SUMS.txt`** checksums for all artifacts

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
.\windows\release.ps1 -Architecture x64 -Version 2.2.0
# Produces dist\TailRemote-2.2.0-windows-x64-setup.exe
# Install elevated with Remote Unlock:
# .\dist\TailRemote-2.2.0-windows-x64-setup.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART --remote-unlock
```
