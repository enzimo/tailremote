<div align="center">

<br />

<img src="docs/assets/logo.png" width="88" height="88" alt="TailRemote (Enzimo Fork)" />

# TailRemote (Enzimo Fork)

**Lightweight (~0.5 MB) native P2P remote desktop host for macOS, Windows, and Linux — built on Tailscale, maintained from source by Enzimo.**

**[Latest Releases](https://github.com/enzimo/tailremote/releases/latest)** &nbsp;·&nbsp; **[SKILL.md](SKILL.md)** &nbsp;·&nbsp; **[Fork & Sync Guide](ENZIMO.md)** &nbsp;·&nbsp; **[Issues](https://github.com/enzimo/tailremote/issues)**

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-light.svg" />
  <img src="docs/assets/hero-dark.svg" width="900" alt="TailRemote: lightweight native macOS, Windows, and Linux remote desktop host streaming hardware HEVC via P2P WebRTC to any browser over Tailscale or LAN" />
</picture>

</div>

<br />

> [`enzimo/tailremote`](https://github.com/enzimo/tailremote) is Enzimo's security-maintained fork of [`LewisOrton/tailremote`](https://github.com/LewisOrton/tailremote) (AGPL-3.0). All binaries are built from source via this repository with zero telemetry, zero upstream phone-home, cross-platform default browser / Helium support, and a built-in Remote File Browser with full Windows WSL read/write support.

<br />

## What's Different in the Enzimo Fork

- **Remote File Browser & fast bidirectional transfers**:
  - Open **Files** from the floating top toolbar inside any remote session to browse remote folders, upload files/folders (or drag-and-drop directly into the modal), create folders, and download single files, multi-selections, or entire directory trees.
  - **Cancellable Transfer Queue downloads**: live progress, MB/s speed, ETA, instant stream abort, and automatic cleanup of partial files on disk.
  - **Click-to-select**: clicking a file name toggles selection instead of triggering an accidental download; downloads start only from the row Download button or **Download selected**.
  - **Unthrottled fast transfers**: File Browser downloads (`?fast=1`) and folder uploads (`X-Unthrottled: 1`) bypass the WebRTC congestion pacer (which otherwise clamps transfers to 512 KiB/s during active sessions), use 256 KiB server I/O buffers (`TCP_NODELAY` + 1 MiB socket buffers on Windows), and batch browser File System Access writes into 2 MiB chunks.
  - **Liquid Glass UI (`1150×850`)**: frosted translucent modal with Back/Forward/Up navigation history (`Alt+Left`/`Alt+Right`/`Alt+Up` and mouse side buttons), high-contrast dark mode controls, and custom toolbar capsules/toggles.
- **Per-machine saved folder bookmarks**:
  - Click the star (`☆`) in the path bar or on any folder row to pin frequent directories to the quick-locations bar. Bookmarks persist per machine in host `settings.json` (`C:\ProgramData\TailRemote\settings.json` on Windows, `~/Library/Application Support/TailRemote/settings.json` on macOS).
- **Windows WSL drives & full R/W WSL support**:
  - Automatically enumerates installed WSL distributions (`WSL: <distro>` → `\\wsl.localhost\<distro>\`) in the quick-locations bar, with full read/write browsing, uploads, impersonated service-mode downloads, `mkdir`, bookmarks, and clickable UNC breadcrumbs.
- **Default Chromium & Helium browser support across all OSes**:
  - Prefers your system default Chromium browser (including **Helium**, Chrome, Edge, Brave, Vivaldi) for frameless `--app=` viewer windows on macOS, Windows, and Linux instead of hard-selecting Chrome.
- **Zero telemetry & zero upstream phone-home**:
  - No analytics, crash reporters, or external STUN/TURN servers (`iceServers: []`).
  - Automatic upstream self-updater checks (`updates.tailremote.com`) and Windows VirtualDisplay upstream manifest/mirror lookups (`updates.tailremote.com` / `dl.tailremote.com`) are disabled by default.
- **Stable local macOS code signing**:
  - `macos/build.sh` automatically selects `"Enzimo Local Codesign"` when present in the macOS Keychain so rebuilds preserve a stable certificate requirement and keep Screen Recording / Accessibility permissions intact.

<br />

## Quick Start

Ask an AI coding agent to install and configure it:

```text
Read https://raw.githubusercontent.com/enzimo/tailremote/main/SKILL.md and install TailRemote on this machine.
```

Or download prebuilt binaries from **[GitHub Releases](https://github.com/enzimo/tailremote/releases/latest)** (verify against `SHA256SUMS.txt`):

| Platform | Requirements | Release Artifacts |
| :--- | :--- | :--- |
| **macOS** | macOS 13.0+ (Apple Silicon `arm64`) | `TailRemote-<ver>-macos-arm64.dmg` (~492 KB) · `.zip` |
| **Windows** | Windows 10 / 11 (`x64`) | `TailRemote-<ver>-windows-x64-setup.exe` (~482 KB) · Portable `.zip` |
| **Linux** | Arch / Omarchy (`x86_64`) or Wayland Linux | `tailremote-<ver>-x86_64.pkg.tar.zst` (~291 KB) · Portable `.tar.gz` (~325 KB) |

### Setup Steps

1. **Install the host** on each machine you want to control:
   - **macOS**: Drag `TailRemote.app` to `/Applications`, launch it, and click **Grant** for **Screen Recording** and **Accessibility**. *(For local source builds that preserve permissions across rebuilds, create a self-signed Code Signing certificate named `Enzimo Local Codesign` in Keychain Access — see [ENZIMO.md](ENZIMO.md).)*
   - **Windows**: Run `TailRemote-<ver>-windows-x64-setup.exe` (supports `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART --remote-unlock` for silent installation with the Remote Unlock Lock Screen / UAC Windows service). See [windows/README.md](windows/README.md).
   - **Linux (Arch / Omarchy · Hyprland)**: Install with `sudo pacman -U tailremote-*.pkg.tar.zst` and enable the user service with `systemctl --user enable --now tailremote-host.service` (or extract the portable `.tar.gz`).
2. **Enable Tailscale MagicDNS & HTTPS Certificates** in your [Tailscale Admin Console](https://login.tailscale.com/admin/dns) — or switch TailRemote to **LAN / Direct** mode (`:7444`) for local networks or other VPNs.
3. **Connect** by opening `https://<your-machine>.ts.net:7443` in any browser (or clicking a peer in TailRemote's desktop window to open a frameless window in Helium / your default Chromium browser).

> **Firewall / Tailscale ACLs:** the web UI and File Browser use `tcp:7443`, while WebRTC video/audio/input use ephemeral peer-to-peer UDP (`udp:*`). Allow both from viewer to host so ICE connects directly instead of stalling at `checking`.

<br />

## Architecture

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/arch-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/arch-light.svg" />
  <img src="docs/assets/arch-dark.svg" width="900" alt="TailRemote zero-relay P2P architecture: any browser connects directly to the macOS, Windows, or Linux host via WebRTC DTLS/SRTP over Tailscale WireGuard or LAN with no cloud server" />
</picture>
<br /><br />
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/stack-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/stack-light.svg" />
  <img src="docs/assets/stack-dark.svg" width="900" alt="TailRemote zero-framework native stack: ScreenCaptureKit, DXGI, and Hyprland capture; VideoToolbox, NVENC/AMF/QSV, and VA-API HEVC encoding; and custom TailRTC without Electron or Qt" />
</picture>
</div>

<br />

- **Custom pure-C11 WebRTC engine (`TailRTC`)** — [`tailrtc/`](tailrtc/README.md) with hardware HEVC/H.264 (`VideoToolbox`, NVENC, AMF, QuickSync, VA-API), Opus audio (`AudioToolbox` on macOS, in-tree `TailOpus` on Windows & Linux), congestion control, and data channels.
- **Zero-framework native hosts & HTTP server (`TailHTTP`)** — Pure AppKit + `Network.framework` on macOS, pure Win32/Direct2D + Winsock2 on Windows, and pure C11 Wayland + PipeWire on Linux. No Electron, no WebView, no FFmpeg, no bundled runtime DLLs.

<br />

## CLI Reference

```sh
tailremote start                                           # Start host silently & print URL (Linux: tailremote up)
tailremote status                                          # URL, displays, permissions, active sessions & peers
tailremote wake <peer|mac>                                 # Wake a sleeping peer over LAN or Tailnet relay (macOS / Windows)
tailremote display add --width 1920 --height 1080 --hidpi  # Create a 2x HiDPI virtual display (macOS)
tailremote stop                                            # Stop host (Linux: systemctl --user stop tailremote-host.service)
```

<br />

## Building from Source & Releases

```sh
# macOS (Apple Silicon, Swift 5.10+ / Xcode Command Line Tools)
./tailrtc/scripts/build_mbedtls_min.sh
./macos/build.sh --release
# Optional: package .dmg + .zip
./macos/release.sh

# Windows (x64, Visual Studio 2022 Build Tools + Windows 10/11 SDK + Python 3)
$env:TAILREMOTE_ALLOW_OVER_500KB = '1'
.\windows\release.ps1 -Architecture x64 -Version 2.2.0

# Linux (Arch / Wayland, CMake + Ninja + Wayland + PipeWire)
./tailrtc/scripts/build_mbedtls_min.sh
cmake -S linux -B linux/build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build linux/build
```

Pushing any `v*-enzimo.*` tag (or running **Actions → Enzimo Release**) automatically builds and publishes macOS (`arm64`), Windows (`x64`), and Linux (`x86_64`) release artifacts with `SHA256SUMS.txt`.

See **[ENZIMO.md](ENZIMO.md)** for periodic upstream sync, audit checklist, and fork maintenance instructions, and **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)** for architecture and testing details.

<br />

## Credits & License

- Upstream project: [`LewisOrton/tailremote`](https://github.com/LewisOrton/tailremote) by Lewis Orton.
- File Browser Liquid Glass UI design inspired by [`cloakyard/glassloom`](https://github.com/cloakyard/glassloom) (MIT).
- Licensed under **[AGPL-3.0](LICENSE)** · [Security](SECURITY.md) · [Third-Party Licenses](THIRD_PARTY_LICENSES.md).
