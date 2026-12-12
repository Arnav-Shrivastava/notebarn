# 0008 — Browser Connector Bridge: Loopback HTTP vs. Native Messaging

## Context

NoteBarn requires a browser connector for Chrome, Edge, Firefox, and Safari allowing users to capture references, preprints, news articles, PDFs, and snapshots into their local library with one click.

To bridge browser extensions to the desktop app running offline on the user's computer, two primary IPC architectural patterns exist:
1. **WebExtension Native Messaging (`runtime.sendNativeMessage`)**
2. **Localhost Loopback HTTP / WebSocket Bridge with Pairing Token Authentication**

## Evaluation

### 1. WebExtension Native Messaging
- **Pros**: Direct process-to-process stdio communication without binding a network port.
- **Cons & Blockers**:
  - Requires writing separate manifest JSON files to browser-specific system locations:
    - macOS: `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/`, `~/Library/Application Support/Mozilla/NativeMessagingHosts/`, etc.
    - Windows: Registry keys in `HKCU\Software\Google\Chrome\NativeMessagingHosts`, `HKCU\Software\Mozilla\NativeMessagingHosts`, etc.
    - Linux: `~/.config/google-chrome/NativeMessagingHosts/`
  - In Safari, Native Messaging works completely differently: it does not use stdio JSON manifests, but instead requires an Xcode App Extension containing a native binary packaged specifically for the Safari App Extension container.
  - Fragile on updates, app uninstalls, portable installations, or permission changes.
  - A crash or lock on stdio pipes can cause silent hang states across the browser extension.

### 2. Localhost Loopback HTTP Bridge (127.0.0.1)
- **Pros**:
  - Universal across all four target browsers (Chrome, Edge, Firefox, and Safari Web Extension).
  - Proven production architecture used by industry leaders (Zotero Connector, 1Password, Bitwarden).
  - Clean stateless REST & WebSocket interface (`/api/v1/ping`, `/api/v1/context`, `/api/v1/capture`).
  - No system registry mutation or browser-specific host manifest files required.
  - Zero permissions overhead for native host execution.
- **Security Mitigations**:
  - **Strict Binding**: Binds exclusively to `127.0.0.1` (loopback only, never `0.0.0.0`).
  - **Pairing Token Authentication**: Requests require a cryptographically strong 256-bit pairing token (`Authorization: Bearer <token>`). The token is stored in the OS keychain (macOS Keychain / Windows Credential Manager) and extension storage.
  - **Origin Validation**: Rejects any non-extension Web origin headers (e.g., standard website origins attempting drive-by localhost CSRF attacks), permitting only `chrome-extension://`, `moz-extension://`, `safari-web-extension://`, or extension requests with matching tokens.
  - **Rate Limiting & Size Caps**: Rate-limited per second and capped at 50 MB to prevent resource exhaustion.
  - **Port Discovery**: Binds by default to preferred port `23120`, scanning `23120..23129` if occupied, and records the active runtime port to `<app_data_dir>/connector/bridge.json`.

## Decision

We adopt the **Localhost Loopback HTTP Bridge** bound to `127.0.0.1` with **Pairing Token Authentication** and **Origin Validation**. We reject Native Messaging as the primary bridge due to platform fragmentation and Safari App Extension constraints.
