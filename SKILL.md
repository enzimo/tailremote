---
name: tailremote
description: Autonomously install, build, configure networking, start, inspect, and troubleshoot Enzimo's TailRemote fork via CLI.
---

# TailRemote Agent Skill (Enzimo Fork)

This skill installs and manages **`enzimo/tailremote`** (`https://github.com/enzimo/tailremote`), Enzimo's security-maintained fork of `LewisOrton/tailremote` (AGPL-3.0): a lightweight (~0.5 MB), zero-relay, zero-telemetry P2P remote desktop host for **macOS** (Apple Silicon, 13.0+), **Windows** (`x64`, 10/11), and **Linux** (Arch / Omarchy / Hyprland `x86_64`).

### Key Enzimo Fork Differences
- **Zero telemetry / zero upstream phone-home**: Automatic upstream self-update checks (`updates.tailremote.com`) and Windows VirtualDisplay manifest/mirror lookups (`updates.tailremote.com` / `dl.tailremote.com`) are disabled. Never pull binaries from `dl.tailremote.com` or upstream releases unless the user explicitly asks.
- **Default Chromium & Helium browser support**: Prefers the user's system default Chromium browser (including **Helium**, Chrome, Edge, Brave, Vivaldi) for frameless `--app=` windows on macOS, Windows, and Linux.
- **Remote File Browser**: Built-in Liquid Glass File Browser (`Files` button in the viewer's top floating toolbar) with Back/Forward/Up navigation, click-to-select files, cancellable Transfer Queue downloads, unthrottled fast transfers (`?fast=1` / `X-Unthrottled: 1`), per-machine saved folder bookmarks (`settings.json`), and full read/write Windows **WSL** support (`WSL: <distro>` → `\\wsl.localhost\<distro>\`).
- **Releases**: Prebuilt binaries and `SHA256SUMS.txt` are published at `https://github.com/enzimo/tailremote/releases/latest` (unsigned / locally signed source builds — always verify SHA256 against `SHA256SUMS.txt` from the same release, or build directly from source).

## Principles
- **Reply in the user's language.** Fail fast on unsupported OS/arch (supports macOS Apple Silicon 13.0+, Windows x64 10/11, and Wayland/Hyprland Linux x86_64; WSL2 guests are not supported hosts — install on the Windows host instead).
- **Be fully agentic**: Install, configure, verify, and troubleshoot autonomously. Ask the user only for account login, OS permission/UAC prompts, signing cert setup, or network choice.
- **Verify integrity**: Always verify downloaded release artifacts against `SHA256SUMS.txt` from `https://github.com/enzimo/tailremote/releases/latest` before running them, and clean up temporary staging/build files afterward.

## 1. Network Choice
- Reuse any active VPN/mesh (Tailscale -> Tailscale mode; others -> Direct Network).
- Otherwise, **ask the user to choose** before finishing setup:
  1. **Local LAN / Intranet only**: No VPN — use Direct Network (`:7444`) on the same Wi-Fi/intranet.
  2. **Remote access via Tailscale**: Free personal tier with automatic MagicDNS + HTTPS (`:7443`).
- Set up the host yourself and remind the user to join their viewing device to the same network.

## 2. Install & Configure

### Option A: Prebuilt Enzimo GitHub Release (fastest)
Fetch the latest release metadata and `SHA256SUMS.txt` from `https://github.com/enzimo/tailremote/releases/latest` (or via `gh release download -R enzimo/tailremote`), verify SHA256 before installing, and install:
- **macOS (`TailRemote-<ver>-macos-arm64.dmg` or `.zip`)**:
  - Copy `TailRemote.app` to `/Applications/TailRemote.app` and symlink `/Applications/TailRemote.app/Contents/MacOS/TailRemote` onto `PATH` (e.g. `/usr/local/bin/tailremote` or `/opt/homebrew/bin/tailremote`).
  - Note: Release `.dmg`/`.zip` builds are not Apple-notarized; on a new Mac you may need to remove quarantine (`xattr -dr com.apple.quarantine /Applications/TailRemote.app`) or re-sign locally with a trusted self-signed Code Signing certificate (e.g. `Enzimo Local Codesign`).
- **Windows (`TailRemote-<ver>-windows-x64-setup.exe` or portable `.zip`)**:
  - Silent elevated install with Remote Unlock (Lock Screen / UAC service):
    `.\TailRemote-<ver>-windows-x64-setup.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART --remote-unlock`
  - Installer adds `tailremote` to `PATH` and creates the Windows Firewall rules (`TailRemote (TCP)` & `TailRemote (UDP)`).
- **Linux (`tailremote-<ver>-x86_64.pkg.tar.zst` or `TailRemote-<ver>-linux-x86_64.tar.gz`)**:
  - Arch / Omarchy: `sudo pacman -U tailremote-*.pkg.tar.zst` then `systemctl --user enable --now tailremote-host.service`.
  - Portable tarball: extract `tailremote` + `web/` and run `tailremote up`.

### Option B: Build from Source (`https://github.com/enzimo/tailremote`)
- **macOS (Apple Silicon)**:
  - `./tailrtc/scripts/build_mbedtls_min.sh && ./macos/build.sh --release`
  - `macos/build.sh` automatically detects and reuses `"Enzimo Local Codesign"` (or an installed app's existing signing identity) from Keychain so macOS Screen Recording & Accessibility TCC permissions survive rebuilds. If switching from ad-hoc signing to a real cert for the first time, run `tccutil reset ScreenCapture com.reddawn.tailremote && tccutil reset Accessibility com.reddawn.tailremote` and relaunch so one grant binds permanently to the cert leaf.
- **Windows (x64)** (requires Visual Studio 2022 C++ Build Tools + CMake, Windows 10/11 SDK, Git, Python 3):
  - Set `$env:TAILREMOTE_ALLOW_OVER_500KB = '1'` and run `.\windows\release.ps1 -Architecture x64 -Version 2.0.0` (if running under Windows PowerShell 5.1, note PS 5.1 can strip double-quotes inside multiline `python -c` strings; use PowerShell 7 `pwsh` or stage `.py` helper scripts if needed).
- **Linux (Wayland / Hyprland)**:
  - `./tailrtc/scripts/build_mbedtls_min.sh && cmake -S linux -B linux/build -G Ninja -DCMAKE_BUILD_TYPE=Release && cmake --build linux/build`.

### Post-Install Configuration
- Discover commands via `tailremote --help` and verify `tailremote status` (`Ready`, `service=installed` on Windows).
- Never run `tailremote update` expecting upstream binaries — updates are performed by syncing/rebuilding from `enzimo/tailremote` or installing a new `enzimo/tailremote` release.
- Enable `direct` mode if not using Tailscale; add a HiDPI virtual display on headless macOS if `Displays` is `0` (or pass `--headless` on Hyprland).
- **Wake-on-LAN**: Run `tailremote wake <peer|mac>` (optional `--broadcast <ip>`) on macOS/Windows; TailRemote automatically relays `POST /api/wake` over Tailscale HTTPS via any online peer on the target's LAN.

## 3. Handoff (Never Stop at "Installed")
- **Open the desktop window** (`open -a /Applications/TailRemote.app` on macOS; `TailRemote.exe` on Windows; `tailremote` on Linux) so the user sees peers, status, QR code, and built-in **Grant** buttons.
- Share the ready URL (`https://<host>.ts.net:7443` in Tailscale mode, or `http://<ip>:7444` in Direct mode) and verify peer reachability (`HTTP 200` on `/api/status` and `/files.js`).
- Remind the user:
  - In the viewer window, click the thin top-center grab-handle (`━━━`) to reveal the floating toolbar (`Pin`, `Display`, `Stream`, `Sound`, `Files`, `Full screen`).
  - Open **Files** to browse/copy files bidirectionally (including **WSL: `<distro>`** drives on Windows and per-machine starred bookmarks).
  - Launch-at-login is automatic, and **Remote Unlock** enables Lock Screen & UAC control on Windows/macOS.

## 4. Troubleshooting (Diagnostics / Permissions / Lag / Relay)
- **Read `tailremote status` first (macOS, Windows, Linux)**:
  - `Host:` shows OS/arch and codecs (Windows also shows `service=installed|none`, `vdd`, `lastChildExit`).
  - `Sessions:` shows capture backend (`wgc`/`dda`/`gdi_sw` on Windows; `dmabuf`/`shm` on Linux), `ice=<state>`, and `frames=<N>`.
  - `LastError:` / `DisplayErr:` surface exact host-side session or display errors.
- **macOS permissions stuck on "Setup needed" even though System Settings looks enabled**:
  - Happens when `/Applications/TailRemote.app` was ad-hoc signed and rebuilt with a new `cdhash`. Run `codesign -d -r- /Applications/TailRemote.app` to verify whether it uses a certificate leaf (`Enzimo Local Codesign`) or a bare `cdhash`. Reset stale entries with `tccutil reset ScreenCapture com.reddawn.tailremote && tccutil reset Accessibility com.reddawn.tailremote`, sign with a stable local cert if available, relaunch, and re-grant once.
- **Tailscale latency / relay**:
  - Note that the ms figure shown in **My Devices** is a full HTTPS `GET /api/device` round-trip through `tailscale serve` (not raw ICMP ping); live remote-desktop streaming uses direct UDP WebRTC (check the bottom-left Stats HUD inside a viewer window).
  - A relay dot (`━━━ • ━━━`) on the top grab-handle or `DERP (<region>)` means relayed traffic. Check `tailscale status` and `tailscale netcheck` (`direct` vs `relay:`, IPv6, `MappingVariesByDestIP`).
- **Page loads but ICE stalls at `checking`**: Allow both `tcp:7443` and ephemeral `udp:*` between viewer and host in Tailscale ACLs/grants and local firewalls.
- **WSL paths on Windows**: WSL distros appear as `WSL: <distro>` (`\\wsl.localhost\<distro>\`) via the active user's `Lxss` registry hive. In `--remote-unlock` Windows service mode, file browsing/uploads/downloads impersonate the active console user session, so the user must be signed into Windows (not at the Lock Screen) to browse/transfer WSL files.
- **Stale web UI after upgrading**: Hard-refresh open viewer windows with `Cmd+Shift+R` / `Ctrl+Shift+R` so the browser drops cached JS/CSS.

## 5. Fork Maintenance & Reporting Issues
- Report issues or submit patches directly to `https://github.com/enzimo/tailremote/issues` (always redact private/LAN/public IPs, Tailnet DNS names, emails, and Direct Network tokens).
- For upstream syncing (`LewisOrton/tailremote`) and security review steps, follow `ENZIMO.md` in the repository root.
