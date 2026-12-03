<p align="center">
  <img src="assets/icon.svg" width="76" height="76" alt="T3 Monitor icon" />
</p>

<h1 align="center">T3 Monitor</h1>

<p align="center">
  A clean, minimal real-time desktop HUD and taskbar monitor for <a href="https://t3.codes">T3 Code</a>.<br />
  Track working threads, pending approvals, subagents, live activity cadence, and cloud VMs at a glance.
</p>

---

## Features

- **Frosted Pill HUD** — Always-on-top translucent capsule with horizontal, vertical, and compact **Windows Taskbar Dock** layouts (plus live **macOS Menu Bar** status).
- **Five Toggleable Telemetry Modules**
  - **RUN** — Active working thread count with ring gauge and T3 Code server health (`online` / `OFF`).
  - **ATTN** — Pulsing amber alert badge whenever a thread pauses for approval or user input.
  - **SUB** — Live active subagent and durable workflow counters.
  - **ACTIVE** — Active thread ticker showing current task title, cloud VM indicator, and live ticking elapsed timer.
  - **ACT** — Live activity sparkline graphing recent tool/turn cadence per minute.
- **Interactive Thread Drawer + Jump to T3** — Click any pill to inspect active, waiting, and recent threads across Local and Cloud VMs, filter by status, and jump straight into T3 Code. Toggle **Click-Through Lock Mode** (`Ctrl/Cmd+Shift+L`) when you want a purely passive overlay.
- **Zero-Config Local Telemetry** — Watches `~/.t3/userdata/statev2.sqlite` (strictly read-only WAL mode) and `server-runtime.json` with zero overhead or extra daemons.
- **Cloud VM & Linked Environment Support** — Auto-discovers linked T3 environments (e.g. Oracle Cloud OCI `t3-code-connector`) and supports opt-in read-only SSH polling to merge live remote cloud VM threads directly into your HUD.
- **Alerts & Sound Cues** — Subtle pill pulses, synthesized Web Audio chimes (with volume & preview controls), and native Windows/macOS notifications when runs finish, fail, or need input.
- **Customizable Style & Multi-Monitor Placement** — Dark/light frosted themes, pill opacity, backdrop blur, font sizes, 8-point screen anchor grid, Windows taskbar slot/offset fine-tuning, and launch-at-login.

## Tech Stack

- **Desktop Shell**: [Tauri v2](https://v2.tauri.app/) (Rust + native Win32 taskbar positioning + macOS menu bar status)
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Radix UI, Zustand
- **Telemetry**: Bundled read-only SQLite (`rusqlite`) + optional SSH probe for remote cloud VMs
- **Typography**: Instrument Sans, DM Sans, JetBrains Mono (bundled locally via `@fontsource`)

## Global Shortcuts

| Action | Windows | macOS |
| --- | --- | --- |
| Show / Hide HUD | `Ctrl + Shift + M` | `Cmd + Shift + M` |
| Toggle Click-Through Lock | `Ctrl + Shift + L` | `Cmd + Shift + L` |

## Development

### Prerequisites

- Node.js 22+ and `pnpm` 10+
- Rust stable toolchain (`rustup`, `cargo`)
- On Windows: Visual Studio C++ Build Tools & WebView2 (pre-installed on Windows 11)
- On macOS: Xcode Command Line Tools

### Run Locally

```bash
pnpm install
pnpm tauri:dev
```

### Run Checks & Tests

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

## Cloud VM Monitoring (Oracle Cloud OCI / VPS / Tailscale)

1. Open **T3 Monitor → Environments**.
2. Click **Add Cloud VM**, enter your SSH target (for example `ubuntu@<oci-ip>` or an `~/.ssh/config` host alias), optional key path, and remote T3 userdata directory (`~/.t3/userdata`).
3. Click **Test** to verify read-only connectivity and latency, then enable the toggle to merge remote working/waiting threads into the HUD and thread drawer.

## Releases & Auto-Updater

Pushing a version tag (`git tag v0.1.0 && git push origin v0.1.0`) triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) to build draft release installers for:

- Windows x64 (NSIS `.exe` & `.msi`)
- macOS Apple Silicon (`aarch64` `.dmg`)
- macOS Intel (`x86_64` `.dmg`)

To enable signed Tauri auto-updates, generate a signing keypair (`pnpm tauri signer generate -w ~/.tauri/t3-monitor.key`), add `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to GitHub repository secrets, and paste the public key into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.

## License & Inspiration

Licensed under the [MIT License](LICENSE). Clean-room implementation inspired by the minimal frosted pill HUD aesthetic and craft of Cleanmeter.
