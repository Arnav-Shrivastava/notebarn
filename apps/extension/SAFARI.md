# Packaging NoteBarn Connector for Safari

Safari Web Extensions (macOS & iOS) are packaged as a native macOS App Extension inside a containing application. This document details the steps required to convert NoteBarn's Manifest V3 WebExtension into a Safari project using Apple's built-in developer tools.

> **Requirements:** Building and running the Safari extension requires macOS (version 12.0 or newer), Xcode 14+, and an Apple Developer account (or a free Personal Team signing certificate for local testing).

---

## 1. Build the Extension Bundle

Ensure the latest Manifest V3 bundle is compiled:

```bash
pnpm --filter @notebarn/extension build
```
Verify that `apps/extension/dist/manifest.json` and bundled assets are present.

---

## 2. Generate the Xcode Safari Web Extension Project

Apple provides the `safari-web-extension-converter` CLI tool bundled with Xcode. Run the following command from the repository root:

```bash
xcrun safari-web-extension-converter apps/extension/dist \
  --project-location apps/extension/safari \
  --app-name "NoteBarn Connector" \
  --bundle-identifier in.notebarn.connector \
  --swift \
  --force
```

This creates an Xcode project in `apps/extension/safari/NoteBarn Connector/` containing:

- A host macOS application (`NoteBarn Connector.app`)
- A Safari Web Extension target (`NoteBarn Connector Extension`)
- A shared resources folder linking to your `apps/extension/dist/` build.

---

## 3. Configure Entitlements & App Sandbox

To allow the Safari Web Extension to connect to NoteBarn's local loopback server (`http://127.0.0.1:23120`), you must enable outbound network client access in the Xcode App Sandbox entitlements:

1. Open `apps/extension/safari/NoteBarn Connector.xcodeproj` in Xcode.
2. Select the **NoteBarn Connector Extension** target in the project navigator.
3. Open the **Signing & Capabilities** tab.
4. Under **App Sandbox**:
   - Ensure **Outgoing Connections (Client)** (`com.apple.security.network.client`) is checked (`YES`).
5. Select the containing **NoteBarn Connector** macOS app target and ensure its Team is set to your Apple Developer ID or Personal Team.

---

## 4. Run and Test Locally in Safari

### Enable Unsigned Extensions in Safari

For local development and testing without a paid Apple Developer certificate:

1. Open **Safari**.
2. Go to **Safari &rarr; Settings &rarr; Advanced** and check **"Show features for web developers"** (or **"Show Develop menu in menu bar"**).
3. In Safari's menu bar, open **Develop &rarr; Allow Unsigned Extensions** (Safari may prompt for your macOS account password).
4. Note: Safari resets this security setting when restarted, so re-check it if needed.

### Build and Launch in Xcode

1. In Xcode, select the **NoteBarn Connector (macOS)** scheme and target device **My Mac**.
2. Press **Command + R** (or click the **Play** button) to build and run.
3. The companion host window will appear with status indicating that the extension is installed.
4. Open Safari:
   - Go to **Safari &rarr; Settings &rarr; Extensions**.
   - Enable the checkbox for **NoteBarn Connector**.
   - Under permissions, select **"Always Allow on Every Website"** (or allow on scholarly domains).
5. The NoteBarn icon will now appear in Safari's toolbar.

---

## 5. Connecting and Capturing in Safari

1. Ensure NoteBarn Desktop is running and paired (see [README.md](./README.md)).
2. In Safari, click the NoteBarn toolbar icon.
3. Navigate to any paper on [arXiv.org](https://arxiv.org) or PubMed.
4. The toolbar badge updates to `DOC`. Click the extension button to capture the reference, attached PDF, or snapshot directly into NoteBarn!
