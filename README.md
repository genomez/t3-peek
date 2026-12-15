<p align="center">
  <img src="assets/logo.png" width="76" alt="T3 Peek" />
</p>

<h1 align="center">T3 Peek</h1>

<p align="center">
  An always-on-top desktop HUD and Windows taskbar bar for <a href="https://t3.codes">T3 Code</a>.<br />
  Keep an eye on running agents, pending approvals, provider limits, and cloud VMs without switching windows.
</p>

<p align="center">
  <a href="https://github.com/saim-x/t3-peek/releases/latest"><strong>Download Latest Release</strong></a>
  &nbsp;·&nbsp;
  Windows 10/11 &amp; macOS 12+
  &nbsp;·&nbsp;
  4.8 MB installer
</p>

<p align="center">
  <img src="docs/screenshots/hero-banner.png" width="100%" alt="T3 Peek floating HUD and thread drawer" />
</p>

## Download & Install

### Install with your AI agent

Paste this prompt into T3 Code (or any coding agent) to download and install the right build for your machine automatically:

```text
Install T3 Peek from the latest GitHub release at https://github.com/saim-x/t3-peek/releases/latest. Detect my OS and CPU architecture: on Windows x64 download the latest `T3.Peek_*_x64-setup.exe` and launch the installer; on macOS download the matching `.dmg` (`aarch64` for Apple Silicon or `x64` for Intel), copy `T3 Peek.app` to `/Applications`, clear the quarantine attribute with `xattr -cr "/Applications/T3 Peek.app"`, and open it.
```

### Manual download

Grab the installer for your system from [**GitHub Releases**](https://github.com/saim-x/t3-peek/releases/latest):

| Platform | Download | Size |
| --- | --- | --- |
| **Windows (x64)** | `T3.Peek_*_x64-setup.exe` *(recommended)* or `.msi` | **4.8 MB** |
| **macOS (Apple Silicon)** | `T3.Peek_*_aarch64.dmg` | **5.8 MB** |
| **macOS (Intel)** | `T3.Peek_*_x64.dmg` | **6.1 MB** |

Launch **T3 Peek** and it automatically detects your local [T3 Code](https://t3.codes) installation with no extra setup.

- **Windows SmartScreen:** Because T3 Peek is an independent open-source app without a paid EV certificate, Windows may show *"Windows protected your PC"* on first launch. Click **More info → Run anyway**.
- **macOS Gatekeeper:** If macOS blocks the app on first open, right-click **T3 Peek.app → Open** (or run `xattr -cr "/Applications/T3 Peek.app"`).
- **Auto-updates:** T3 Peek checks for new releases automatically on launch and updates in one click.

## What's on the pill

Click any part of the HUD to open the **Threads** drawer and jump straight to any thread in T3 Code.

- **RUN:** Active thread count with a segmented ring or bar (one segment per active thread: green = running, amber = waiting on you).
- **NOW:** Current thread title and elapsed time. Smoothly rotates across all running threads every 5 seconds (hover to pause), with optional horizontal title scrolling.
- **Show usage pace marker:** A white tick marks the share of the quota period elapsed (or time left in Remaining mode). Hover to see time elapsed, usage and whether usage is below, on or above an even pace. Comparisons pause when readings are more than 20 minutes old. Each ring uses its own reset time and duration. Turn the marker off in Display.
- **USED / LEFT:** Quota used or remaining for providers that report limits to T3 Code. Choose a mode in **Display → Quota display** and click a gauge or provider name to open Usage. For providers with multiple quota windows, click the period or percentage to cycle through them.
- **ACT:** Live 2.5-minute activity waveform and actions per minute (`/m`).
- **VM:** One status dot per connected cloud VM or linked T3 machine: green = connected, pulsing teal = running a thread, yellow = issue or waiting, red = offline/error.
- **WAIT** *(optional):* Off by default to keep the pill uncluttered; enable it in **Display** settings if you want a dedicated approval counter.

<p align="center">
  <img src="docs/screenshots/hud-modes-gallery.png" width="100%" alt="T3 Peek Dark floating, Light floating, and Essential compact modes" />
</p>

## Made to stay out of your way

- **Windows taskbar dock:** Sits cleanly beside your system tray, auto-fits to available space, and shrinks when idle.
- **Floating HUD:** Drag the grip to place it within the selected display. Choose a placement preset to reset the position.
- **Essential & Standard presets:** Pick a minimal bar (`RUN`, `NOW`, `VM`) or the full HUD, then toggle individual modules on or off.
- **Dark & Light themes:** Adjustable opacity, ring or bar gauges, toggleable pill shadow, vertical or horizontal layout, and click-through lock.
- **Clean typography:** Choose from bundled fonts with adjustable label and value sizes.
- **Quiet notifications:** Optional desktop banners and subtle chimes when a thread finishes, fails, or needs approval.
- **Private & read-only:** Reads your local T3 Code data in read-only mode. Zero telemetry, zero accounts, zero cloud sync.

Automatic SSH peer discovery is off by default, including when upgrading. With **Track linked peers** on, choose **Discover peers over SSH** in **Settings → Environments** to enable it. T3 Peek then attempts SSH logins to hosts listed in `~/.ssh/config` to match your linked T3 peers and read their thread status. Automatic connections require a trusted host key. VMs you add under **Cloud VMs (SSH)** have their own settings.

<p align="center">
  <img src="docs/screenshots/settings-showcase.png" width="100%" alt="T3 Peek Settings window" />
</p>

## Lightweight footprint

Built with Rust and Tauri v2 using your operating system's built-in webview (no bundled Electron or Chromium browser):

- **Installer size:** 4.8 MB (Windows) / 5.8 MB (macOS Apple Silicon)
- **Installed executable:** 9.5 MB (`t3-monitor.exe`)
- **Memory usage:** ~16 MB for the native Rust process *(plus the OS's shared WebView2 / WebKit runtime)*

## Keyboard shortcuts

| Action | Windows | macOS |
| --- | --- | --- |
| Show or hide HUD | `Ctrl + Shift + M` | `Cmd + Shift + M` |
| Toggle click-through lock | `Ctrl + Shift + L` | `Cmd + Shift + L` |

<details>
<summary><strong>Building from source</strong></summary>

Requires Node.js 22+, pnpm 10+, and Rust (stable).

```bash
pnpm install
pnpm tauri:dev
```

Run checks and build installers:

```bash
pnpm lint
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri:build
```

</details>

## License

[MIT](LICENSE). Inspired by the pill HUD design of [Cleanmeter](https://github.com/SupaStellar/Cleanmeter).
