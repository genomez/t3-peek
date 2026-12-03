<p align="center">
  <img src="docs/screenshots/hero-banner.png" width="100%" alt="T3 Hearth — cozy, minimal status HUD and taskbar companion for T3 Code" />
</p>

<h1 align="center">T3 Hearth</h1>

<p align="center">
  <strong>A cozy, minimal status HUD &amp; taskbar companion for <a href="https://t3.codes">T3 Code</a>.</strong><br />
  Keep your coding threads in quiet view — floating softly on your desktop, tucked inside your Windows taskbar, or glowing in your macOS menu bar.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-34d399?style=flat-square" alt="MIT License" />
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-fbbf24?style=flat-square" alt="Windows and macOS" />
  <img src="https://img.shields.io/badge/built%20with-Tauri%20v2%20%2B%20Rust%20%2B%20React-38bdf8?style=flat-square" alt="Built with Tauri v2, Rust, and React" />
</p>

---

## Why T3 Hearth?

When you have two or three coding agents humming away in **T3 Code** — some locally, some on a cloud VM — constantly alt-tabbing back to check *"is it still running? did it finish? is it waiting for my approval?"* breaks your flow.

**T3 Hearth** sits peacefully in the corner of your workspace (or right inside your Windows taskbar) like a warm desk lamp:
- **Glowing sage emerald** while threads are actively working
- **Warm honey amber** the instant a thread pauses for approval or input
- **Quiet and unobtrusive** when everything has settled

No heavy Electron chrome. No background daemons to configure. Strictly read-only against T3 Code's local WAL SQLite database, with optional SSH monitoring for your cloud VMs.

---

## HUD Modes & Live Captures

Real captures from **T3 Hearth** watching live T3 Code sessions on Windows 11 — including Dark Frosted glass, Paper Light glass, and the compact 36px **Windows Taskbar Dock** capsule:

<p align="center">
  <img src="docs/screenshots/hud-modes-gallery.png" width="100%" alt="T3 Hearth Dark Frosted, Paper Light, and Windows Taskbar Dock live captures" />
</p>

---

## Interactive Thread Drawer

Click any pill on the HUD to unfold a frosted glass drawer right above (when docked to the taskbar) or below (when floating at top). Filter by **All**, **Working**, **Input**, or **Cloud**, inspect branches, models, subagents, and elapsed timers, and jump straight into any thread in T3 Code with a single click.

Need a purely passive overlay while gaming or presenting? Hit `Ctrl/Cmd + Shift + L` to engage **Click-Through Lock Mode**.

<p align="center">
  <img src="docs/screenshots/hud-dark-popover.png" width="92%" alt="T3 Hearth interactive thread drawer popover" />
</p>

---

## Control Center

T3 Hearth ships with a clean, frameless desktop control center featuring a live interactive preview stage across Dark, Light, and Taskbar backdrops.

### Metrics & Live Preview
Toggle any of the six telemetry pills (**RUN**, **ATTN**, **SUB**, **ACTIVE**, **ACT** waveform, **VM**) and dial in your refresh cadence.

<p align="center">
  <img src="docs/screenshots/settings-metrics.png" width="84%" alt="T3 Hearth Settings — Metrics tab and live HUD preview" />
</p>

### Style, Placement & Windows Taskbar Dock
Switch effortlessly between **Floating Overlay** (8-point screen anchor grid, horizontal/vertical layouts, multi-monitor picker) and **Windows Taskbar Dock** (tucked neatly left of the system tray with pixel-level horizontal offset), choose **Progress Ring**, **Progress Bar**, or **Numbers Only** gauges, and tune translucency and font sizes.

<p align="center">
  <img src="docs/screenshots/settings-style-dock.png" width="84%" alt="T3 Hearth Settings — Style & Dock tab with taskbar preview" />
</p>

### Local + Cloud VM Monitoring (Oracle Cloud OCI / VPS / Tailscale)
Auto-detects your local `~/.t3/userdata/statev2.sqlite` and linked T3 environments (such as an Oracle Cloud OCI `t3-code-connector`), and lets you add read-only SSH Cloud VM monitors with 1-click connection testing to merge remote threads right into your HUD.

<p align="center">
  <img src="docs/screenshots/settings-environments.png" width="84%" alt="T3 Hearth Settings — Local and Cloud VM Environments tab" />
</p>

---

## Highlights

- **Six Toggleable Telemetry Pills**
  - `RUN` — Active working threads with Ring, Bar, or Minimal gauge + server online/offline status.
  - `ATTN` — Pulsing honey-amber highlight whenever a thread awaits approval or user input.
  - `SUB` — Live active subagent and durable workflow counters.
  - `ACTIVE` — Live project & thread ticker with `+N` multi-thread badge and ticking elapsed clock.
  - `ACT` — Cleanmeter-inspired faded-edge waveform graphing live tool/turn cadence per minute.
  - `VM` — Live status of linked T3 environments and remote cloud VMs.
- **Windows Taskbar Dock & macOS Menu Bar**
  - **Windows 10/11**: Auto-detects `Shell_TrayWnd` and `TrayNotifyWnd` to tuck a compact 36px frosted capsule neatly beside the system tray, expanding the thread drawer upward.
  - **macOS**: Displays live compact counts directly inside the native macOS menu bar alongside the floating HUD.
- **Gentle Alerts & Sound Cues**
  - Optional synthesized Web Audio chimes (with volume slider and live previews) plus native Windows/macOS notifications when runs finish, fail, or ask for input.
- **Zero-Config & Privacy-First**
  - Opens `statev2.sqlite` strictly in read-only WAL mode (`SQLITE_OPEN_READ_ONLY`). Never writes to T3 Code state or interrupts running threads.

---

## Global Shortcuts

| Action | Windows | macOS |
| --- | --- | --- |
| Show / Hide HUD | `Ctrl + Shift + M` | `Cmd + Shift + M` |
| Toggle Click-Through Lock | `Ctrl + Shift + L` | `Cmd + Shift + L` |

---

## Development

### Prerequisites

- **Node.js** 22+ and **pnpm** 10+
- **Rust** stable toolchain (`rustup`, `cargo`)
- **Windows**: Visual Studio C++ Build Tools & WebView2 (pre-installed on Windows 11)
- **macOS**: Xcode Command Line Tools

### Run Locally

```bash
pnpm install
pnpm tauri:dev
```

### Run Lint, Tests & Builds

```bash
pnpm lint
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
```

### Build Desktop Installers

```bash
pnpm tauri:build
```

---

## Releases & Auto-Updater

Pushing a semver tag (`git tag v0.1.0 && git push origin v0.1.0`) triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) to build draft release installers for:

- **Windows x64** — NSIS `.exe` & `.msi`
- **macOS Apple Silicon** — `aarch64` `.dmg`
- **macOS Intel** — `x86_64` `.dmg`

To enable signed in-app auto-updates:
1. Generate a signing keypair: `pnpm tauri signer generate -w ~/.tauri/t3-hearth.key`
2. Add `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to GitHub repository secrets.
3. Paste the generated public key into `plugins.updater.pubkey` in [`src-tauri/tauri.conf.json`](src-tauri/tauri.conf.json).

---

## License & Inspiration

Licensed under the [MIT License](LICENSE).

Clean-room implementation built from scratch in Tauri v2, Rust, React, and TypeScript — warmly inspired by the minimal frosted pill HUD philosophy and craft of [Cleanmeter](https://github.com/SupaStellar/Cleanmeter).
