<p align="center">
  <img src="assets/logo.png" width="72" alt="T3 Peek" />
</p>

<h1 align="center">T3 Peek</h1>

<p align="center">
  A lightweight desktop HUD and taskbar bar for <a href="https://t3.codes">T3 Code</a>.<br />
  See running threads, pending approvals, live tool cadence, and remote VMs from any window.
</p>

<p align="center">
  <img src="docs/screenshots/hero-banner.png" width="100%" alt="T3 Peek floating HUD and thread drawer on desktop wallpaper" />
</p>

## What it shows

T3 Peek reads T3 Code's local `statev2.sqlite` in read-only WAL mode (`SQLITE_OPEN_READ_ONLY`) and optionally polls remote cloud VMs over read-only SSH.

- **RUN**: Active thread count with a per-thread segmented ring or bar. Each segment is one active thread (green = running, amber = waiting on you).
- **NOW**: Active thread title and elapsed time. Cycles through all running threads every 5 seconds (hover to pause), with optional horizontal scrolling for long titles.
- **LIM**: Circular usage and quota rings for each provider configured in T3 Code (Antigravity, Claude, Codex, and custom instances). Click any ring to toggle between its rolling windows (`5h`, `7d`, or provider-specific windows).
- **ACT**: Rolling 2.5-minute waveform of tool calls, file edits, and turn items, paired with actions per minute (`/m`).
- **VM**: One dot per connected cloud VM or T3 Connect peer. Green = connected, pulsing teal = running a thread, yellow = connection issue or waiting, red = error.
- **WAIT** *(optional, off by default)*: Dedicated pending-approval counter you can turn on in Display settings. When hidden, waiting threads still show amber in `RUN` and `NOW`.

Click any pill to open the thread drawer and jump straight into that thread in T3 Code.

<p align="center">
  <img src="docs/screenshots/hud-modes-gallery.png" width="100%" alt="T3 Peek Dark floating, Light floating, and Essential compact modes" />
</p>

## Built for desktop and taskbar

- **Windows taskbar dock**: Auto-fits to available space beside your system tray and shrinks to a slim resting pill when idle.
- **Essential and Standard presets**: Pick a compact taskbar bar or the full desktop HUD, then override any module.
- **5 bundled fonts**: Instrument Sans, DM Sans, Plus Jakarta Sans, Inter, and SF Pro shipped offline with adjustable label and value sizes.
- **Dark and Light themes**: Adjustable opacity, toggleable pill-shaped drop shadow, and click-through lock.
- **Automatic updates**: Checks GitHub Releases in the background and installs new versions in one click.

<p align="center">
  <img src="docs/screenshots/settings-showcase.png" width="100%" alt="T3 Peek Display and Appearance settings" />
</p>

## Shortcuts

| Action | Windows | macOS |
| --- | --- | --- |
| Show or hide HUD | `Ctrl + Shift + M` | `Cmd + Shift + M` |
| Toggle click-through lock | `Ctrl + Shift + L` | `Cmd + Shift + L` |

## Install

Download the latest Windows (`.exe` / `.msi`) or macOS (`.dmg`) installer from [GitHub Releases](https://github.com/saim-x/t3-monitor/releases).

## Build from source

Requires Node.js 22+, pnpm 10+, and Rust (stable).

```bash
pnpm install
pnpm tauri:dev
```

Run checks and build release installers:

```bash
pnpm lint
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri:build
```

### Signed auto-updates

Tagging a release (`git tag v0.1.0 && git push origin v0.1.0`) runs [`.github/workflows/release.yml`](.github/workflows/release.yml) to build Windows and macOS installers plus `latest.json`.

1. Generate a signing key: `pnpm tauri signer generate -w ~/.tauri/t3-peek.key`
2. Add `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to GitHub repository secrets.
3. Put the public key in `plugins.updater.pubkey` inside [`src-tauri/tauri.conf.json`](src-tauri/tauri.conf.json).

## License

MIT. Inspired by the pill HUD design of [Cleanmeter](https://github.com/SupaStellar/Cleanmeter).
