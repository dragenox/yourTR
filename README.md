<p align="center">
  <img src="assets/yourtr-logo.svg" alt="YourTR logo" width="128" height="128" />
</p>

<h1 align="center">YourTR</h1>

<p align="center">Local First ITR Filing Assistant.</p>

<p align="center"><a href="https://github.com/dragenox/yourTR">Comming Soon</a></p>

## Descritption
**Disclaimer: AI-assisted, human-directed open-source development.**

YourTR is a local-first Indian Income Tax Return (ITR) preparation assistant that simplifies tax filing through a guided, step-by-step experience. It helps individuals organise financial documents, import bank statements, categorise transactions, reconcile income, identify deductions, determine applicable ITR forms, compare tax regimes, and calculate taxes. All personal financial data and processing remain securely on the user's device.

It runs as a desktop app, or as a local Node.js service with a browser interface on `127.0.0.1`. It does not create an account, ask for PAN, connect to a bank or submit a return.

## Start the app in a browser

Requirements: Node.js 24 or newer and npm.

```sh
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. The service uses port `4174`. For a production-style local run:

```sh
npm run build
npm start
```

Then open `http://127.0.0.1:4174`.

## What works in this first build

- Anonymous saved workspace or a synthetic sample workspace.
- AY 2026–27 profile and return eligibility questionnaire.
- Salary, bank-interest and domestic-dividend inputs.
- Old and new regime estimates, including the standard deduction, limited manual 80C claim, section 87A rebate and 4% cess.
- Local CSV staging for common bank statement columns. Original row values remain alongside corrected values.
- Narration-based category suggestions that never change taxable income by themselves.
- Transaction edits, review status, duplicate-file detection, import undo and restore.
- Review summary and browser print-to-PDF handoff.
- SQLite persistence on this computer: `~/.yourtr/yourtr.sqlite` in the browser version, or the app data folder in the desktop app (see below).

The service uses Node.js `node:sqlite` through Drizzle ORM. The browser sends data only to the local YourTR service during ordinary use.

## Desktop app

The desktop app uses [Tauri 2](https://v2.tauri.app/). It includes the built interface, the YourTR service and its own copy of Node.js, so people who install it do not need Node.js.

### Prerequisites (for building only)

All systems need Node.js 24 or newer, npm, and a current stable [Rust toolchain](https://rustup.rs/). Then:

- **Ubuntu / Debian:**
  ```sh
  sudo apt update
  sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf
  ```
  For other distributions, see the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).
- **macOS:** Xcode Command Line Tools (`xcode-select --install`).
- **Windows:** Microsoft C++ Build Tools with "Desktop development with C++", and the WebView2 runtime (already present on current Windows).

### Run in development

```sh
npm install
npm run desktop:dev
```

Interface changes reload immediately. After changing code in `src/server/`, stop and start the command again, because the desktop app runs a built copy of the service. Development runs use the same app data folder as the installed app, so avoid testing with real records.

### Build installers

```sh
npm install
npm run desktop:build
```

Installers are written to `src-tauri/target/release/bundle/`. To build only one kind, add it after `--`, for example `npm run desktop:build -- --bundles deb`.

The first build downloads the pinned Node.js 24 runtime from the npm registry and checks its SHA-512 checksum. The version and checksums are in `scripts/node-runtime.json`; update them together. Node.js's license is shipped with the app.

Build each system's installer on that system. This project does not set up cross-compiling.

### Supported targets

| Target | Status |
| --- | --- |
| Linux x86_64 (`.deb`, `.rpm`, AppImage) | Built on Ubuntu 24.04. The `.deb` and AppImage were run under a virtual display. The `.rpm` was not installed. |
| Linux arm64 | Configured, not built or tested |
| macOS (Apple silicon and Intel) | Configured, not built or tested |
| Windows (x64 and arm64) | Configured, not built or tested |

Linux packages built on Ubuntu 24.04 may not run on older distributions. macOS and Windows installers are not code-signed, so those systems will warn people who download them.

### Size

The Tauri program itself is about 8 MB. The bundled Node.js runtime is about 127 MB and accounts for most of the installed size (about 133 MB for the `.deb`). Measured downloads: `.deb` and `.rpm` about 48 MiB; AppImage about 118 MiB, because it also carries the webview libraries.

### How it works

- The app starts the service on `127.0.0.1` with a port chosen by the operating system, and waits until the service reports ready.
- The interface does not connect to the port itself. It asks the app's Rust code, which adds a secret created for that launch. Requests without it are refused.
- The interface has no permission to run programs or read files. Its only extra permission is to show a confirmation box. A content security policy blocks outside connections.
- The service stops when the app closes, including when the app is force-closed.
- Opening the app a second time brings the existing window forward.

### Where desktop data is kept

| System | Folder |
| --- | --- |
| Linux | `~/.local/share/com.dragenox.yourtr/` |
| macOS | `~/Library/Application Support/com.dragenox.yourtr/` |
| Windows | `%APPDATA%\com.dragenox.yourtr\` |

If this folder has no database yet and `~/.yourtr/yourtr.sqlite` exists, the desktop app copies it on first start. The original is not changed or deleted. If the copy fails, the app shows an error instead of starting with empty data.

The copy happens once. **After that, the browser version and desktop app keep separate data; changes in one do not appear in the other.** Deleting a workspace in the desktop app does not delete the older copy in `~/.yourtr/`. Remove that folder yourself if you no longer want it.

The database is not encrypted in either version.

### Desktop checks

```sh
npm run typecheck
npm test
npm run build
npm run desktop:prepare
cargo test --manifest-path src-tauri/Cargo.toml
```

## Future iOS and Android work

**The desktop app is not ready for mobile.** It depends on running Node.js as a separate program (a "sidecar"), which Tauri documents for desktop only. No mobile project files are included.

Can be reused:

- The React interface and styles (layouts still need testing on real phones).
- `src/shared/` tax rules, types and formatting, and the CSV parser in `src/server/csv.ts`. They do not use Tauri or Node.js APIs.
- The database tables and existing data rules.
- The single API connection point in `src/client/platform/api.ts`.

Must change:

- **Storage and service:** implement the `api_request` routes as native Rust commands using SQLite through `rusqlite` with its bundled SQLite. This keeps the current schema and allows an import to be saved in one transaction. Tauri's SQL plugin also supports iOS and Android, but it gives the interface direct SQL access and would move data rules into the web page.
- **Shared logic:** the request checks and workflows now in `src/server/index.ts` must be moved or rewritten, with tests confirming the same results. Tax rules can stay in TypeScript if the calculation runs in the interface.
- **Data location and upgrades:** use each app's private data folder and add numbered schema migrations. Phones cannot read `~/.yourtr`, so moving data from a computer needs an export and import feature.
- **App code:** split `main.rs` into a library with a mobile entry point, and keep the sidecar and single-instance code desktop-only.
- **Platform features:** check file picking, confirmation, printing or PDF saving, and device backup behaviour on each system.

## Current limits

This build supports a restricted estimate for AY 2026–27 only. It does not calculate house property, capital gains, foreign income, business or presumptive income, family pension, special-rate income, most deductions, advance-tax interest or late-filing fees. Return-form routing remains a preparation aid. Confirm the applicable form and final values with current official guidance before filing.

The SQLite database is stored locally but is not encrypted by this build. The app does not claim protection against another person who can access the same computer or its files. Use a device account you control and enable the operating system’s storage protection. Database encryption and supported backup/restore are planned before a broader public release.

## Development checks

```sh
npm run typecheck
npm test
npm run build
```

The test suite uses synthetic tax cases and CSV rows only.
