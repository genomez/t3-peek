<p align="center">
  <img src="docs/screenshots/hero-banner.png" width="100%" alt="T3 Hearth — quiet status HUD and taskbar companion for T3 Code" />
</p>

<h1 align="center">T3 Hearth</h1>

<p align="center">
  A quiet status HUD and taskbar companion for <a href="https://t3.codes">T3 Code</a>.<br />
  Watch running threads, pending approvals, subagents, and cloud VMs without breaking flow.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-52525b?style=flat-square" alt="MIT License" />
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-52525b?style=flat-square" alt="Windows and macOS" />
  <img src="https://img.shields.io/badge/stack-Tauri%20v2%20%2B%20Rust%20%2B%20React-52525b?style=flat-square" alt="Tauri v2, Rust, and React" />
</p>

---

## Why T3 Hearth

When you have several coding agents running in **T3 Code** — locally or on a remote cloud VM — constantly switching windows to check whether a thread finished or paused for approval breaks focus.

**T3 Hearth** stays out of the way in a corner of your desktop or tucked neatly inside your Windows taskbar. Chrome stays neutral graphite; only live status dots carry color — sage green when a thread is running, warm amber when it needs your approval or input.

It reads T3 Code's local `statev2.sqlite` strictly in read-only WAL mode (`SQLITE_OPEN_READ_ONLY`), with optional read-only SSH polling for remote cloud VMs such as Oracle Cloud (OCI).

---

## Live HUD Modes

Real captures from **T3 Hearth** watching live T3 Code sessions on Windows 11 — Dark floating HUD (Ring gauge), Light floating HUD (Bar gauge), and compact 36px **Windows Taskbar Dock** mode:

<p align="center">
  <img src="docs/screenshots/hud-modes-gallery.png" width="100%" alt="T3 Hearth Dark, Light, and Windows Taskbar Dock live captures" />
</p>

---

## Interactive Thread Drawer

Click any module on the HUD to expand a clean thread list anchored directly to the bar (opening downward when pinned at top, upward when docked in the Windows taskbar). Filter by **All**, **Active**, **Waiting**, or **Cloud**, and click any row to jump straight into T3 Code.

Press `Ctrl/Cmd + Shift + L` whenever you want **Click-Through Lock** so mouse events pass straight through the HUD.

<p align="center">
  <img src="docs/screenshots/hud-dark-popover.png" width="88%" alt="T3 Hearth interactive thread drawer" />
</p>

---

## Settings

A compact, frameless desktop utility organized into four tabs: **Display**, **Appearance**, **Sources**, and **Preferences**.

### Display
Choose which telemetry modules appear on the HUD (`RUN`, `WAIT`, `SUB`, `NOW`, `ACT` waveform, `VM`) and adjust the local refresh interval.

<p align="center">
  <img src="docs/screenshots/settings-metrics.png" width="76%" alt="T3 Hearth Display settings" />
</p>

### Appearance & Windows Taskbar Dock
Switch between floating placement (3×2 visual screen anchor tiles, Horizontal or Vertical orientation, multi-monitor selector) and **Windows Taskbar Dock** (left of system tray, center right, or left edge with pixel offset), plus Dark/Light theme, Ring/Bar/Plain gauges, opacity, and type scale.

<p align="center">
  <img src="docs/screenshots/settings-style-dock.png" width="76%" alt="T3 Hearth Appearance settings" />
</p>

### Sources (Local + Cloud VMs)
Auto-detects `~/.t3/userdata/statev2.sqlite` and linked T3 environments (such as an Oracle Cloud OCI `t3-code-connector`), and lets you configure read-only SSH Cloud VM monitors with 1-click connection testing.

<p align="center">
  <img src="docs/screenshots/settings-environments.png" width="76%" alt="T3 Hearth Sources settings" />
</p>

---

## Global Shortcuts

| Action | Windows | macOS |
| --- | --- | --- |
| Show or hide HUD | `Ctrl + Shift + M` | `Cmd + Shift + M` |
| Toggle click-through lock | `Ctrl + Shift + L` | `Cmd + Shift + L` |

---

## Development

### Prerequisites

- **Node.js** 22+ and **pnpm** 10+
- **Rust** stable toolchain (`rustup`, `cargo`)
- **Windows**: Visual Studio C++ Build Tools & WebView2
- **macOS**: Xcode Command Line Tools

### Run Locally

```bash
pnpm install
pnpm tauri:dev
```

### Verify & Build

```bash
pnpm lint
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri:build
```

---

## Releases & Auto-Updater

Pushing a version tag (`git tag v0.1.0 && git push origin v0.1.0`) triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) to build draft installers for Windows x64 (NSIS `.exe` & `.msi`), macOS Apple Silicon (`aarch64` `.dmg`), and macOS Intel (`x86_64` `.dmg`).

To enable signed in-app auto-updates:
1. Generate a signing keypair: `pnpm tauri signer generate -w ~/.tauri/t3-hearth.key`
2. Add `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to GitHub repository secrets.
3. Paste the public key into `plugins.updater.pubkey` in [`src-tauri/tauri.conf.json`](src-tauri/tauri.conf.json).

---

## License & Inspiration

Licensed under the [MIT License](LICENSE). Clean-room implementation inspired by the minimal pill HUD design of [Cleanmeter](https://github.com/SupaStellar/Cleanmeter).
