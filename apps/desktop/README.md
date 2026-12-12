# Notebarn Desktop (`apps/desktop`)

Desktop shell for Notebarn built with [Tauri v2](https://v2.tauri.app/), React 19, TypeScript (strict), Vite, and Tailwind CSS using the `@notebarn/ui` design system preset.

## Features

- **Window Behavior**:
  - Default size 1280×800, minimum size 900×600.
  - macOS: Hidden title bar with traffic-light inset (`Overlay` style).
  - Windows: Custom draggable top bar (`data-tauri-drag-region`) with window controls (minimize, maximize, close).
  - Window size, position, and maximize state persist across restarts via `tauri-plugin-window-state`.
- **Single Instance & Deep Links**:
  - Only one instance runs at a time via `tauri-plugin-single-instance`; subsequent launches focus the primary window.
  - Deep-link scheme `notebarn://` registered via `tauri-plugin-deep-link` (URL parsing and logging in place).
- **Native Menus**:
  - macOS: Native application menu (About Notebarn, Services, Hide, Quit) and standard menus (File, Edit, View, Window).
  - Windows: Standard native menu bar (File, Edit, View, Window).
- **Security & Privacy**:
  - Strict Content Security Policy (CSP) with no remote script execution allowed.
  - Minimal capability permissions (`core:default`, `window-state:default`, `deep-link:default`).
  - No wildcard filesystem permissions.
  - Devtools disabled in release builds.
  - Self-hosted fonts bundled in `@notebarn/ui` (no external network font requests).
- **Branding & Assets**:
  - App icons in all required formats (`.icns`, `.ico`, PNG sizes) generated from the NoteBarn mark.

## Prerequisites

### Windows

- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (Desktop development with C++)
- [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) (pre-installed on Windows 10/11)
- Rust stable toolchain (`rustup default stable`)
- Node.js (LTS) & pnpm (v12)

### macOS

- Xcode Command Line Tools (`xcode-select --install`)
- Rust stable toolchain (`rustup default stable`)
- Node.js (LTS) & pnpm (v12)

## Development

Run the Tauri desktop application with hot module replacement:

```bash
pnpm --filter desktop tauri dev
```

Run Vite webview frontend alone in the browser (for rapid UI styling):

```bash
pnpm --filter desktop dev
```

Typecheck and lint:

```bash
pnpm --filter desktop typecheck
pnpm --filter desktop lint
```

## Production Build

Build the desktop application installer and binaries:

```bash
pnpm --filter desktop tauri build
```

Build a debug binary without packaging installers:

```bash
pnpm --filter desktop tauri build --debug
```

Installers are output to `apps/desktop/src-tauri/target/release/bundle/` (or `target/debug/bundle/` for debug builds):

- Windows: the `.exe` (NSIS) installer and, from a release, a portable `.zip`
- macOS: `.dmg` and `.app` bundles

## Cross-Platform Verification Notes

- **Windows**: Verified debug and production builds run locally with Microsoft Edge WebView2. Window positioning and state persistence verified under `%LOCALAPPDATA%\in.notebarn.app`.
- **macOS Manual Steps**:
  1. On macOS machines, ensure Xcode command line tools are installed: `xcode-select --install`.
  2. Releases are not code-signed or notarised, so no Apple developer account is needed. The macOS build uses the ad-hoc setting `"signingIdentity": "-"` (`docs/adr/0011-unsigned-releases.md`).
  3. A build you made on your own Mac opens without a warning; a downloaded one does not.
