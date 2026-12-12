# NoteBarn Connector (Browser Extension)

One-click capture for Chrome, Edge, Firefox, and Safari. Directly imports scholarly articles (Highwire meta tags, DOI, arXiv, PubMed) and generic web pages into NoteBarn's local-first library with optional PDFs, single-file HTML snapshots, collection routing, and tags.

---

## 1. Quick Installation & Setup

### Building the Extension

From the repository root:

```bash
pnpm --filter @notebarn/extension build
```
This generates the unpacked Manifest V3 extension in `apps/extension/dist/`.

### Chrome & Microsoft Edge

1. Navigate to `chrome://extensions` (or `edge://extensions`).
2. Toggle on **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select the directory: `<repo-root>/apps/extension/dist/`.
4. The NoteBarn icon will appear in your browser toolbar.

### Mozilla Firefox

1. Navigate to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**.
3. Select `<repo-root>/apps/extension/dist/manifest.json`.

### Apple Safari

Follow the detailed Xcode conversion and notarization walkthrough in [SAFARI.md](./SAFARI.md).

---

## 2. Pairing with NoteBarn Desktop

The connector communicates with the NoteBarn desktop app using a secure local-only loopback bridge (`127.0.0.1`):

1. Open **NoteBarn Desktop**.
2. Go to **Settings &rarr; Connector**.
3. Verify that the loopback bridge status shows **Active on 127.0.0.1:23120**.
4. Click **Generate Token**. The 256-bit pairing token is generated and stored in your OS keychain. Click **Copy Token** (it is shown only once).
5. In your browser, right-click the NoteBarn toolbar icon and choose **Options** (or click the Options link in the popup).
6. Paste your pairing token and click **Save Settings** &rarr; **Test Connection**.
7. You are paired! Clicking the NoteBarn extension button on any paper or web page will now capture it directly into your library in one click.

---

## 3. Features

- **Scholarly Page Detection**: Automatically extracts titles, authors, journals, DOIs, arXiv IDs, PMIDs, publication dates, and abstracts from:
  - **Highwire Press & Google Scholar meta tags** (`citation_*`) across Nature, Springer, Science, IEEE, Elsevier, Wiley, and university repositories.
  - **arXiv.org** pages and preprints (including direct PDF linking).
  - **PubMed & NCBI PMC** entries.
  - **Dublin Core & PRISM** academic metadata.
  - **Generic web & news pages** (OpenGraph, Dublin Core, author bylines, and HTML snapshots).
- **Capture Options**:
  - Save reference metadata only.
  - Automatically attach detected PDF.
  - Capture clean, single-file HTML snapshot (with scripts stripped for safety).
  - Choose target collection and assign comma-separated tags.
- **Offline Queue**:
  - When NoteBarn is closed, captures are automatically queued in browser storage.
  - Displays `"Saved, will import when NoteBarn opens"` and provides a one-click `"Launch NoteBarn"` deep link.
  - Queued captures are automatically synced as soon as NoteBarn starts up.

---

## 4. Privacy & Security Guarantees

In accordance with NoteBarn's core non-negotiable principles (`AGENTS.md`):

1. **Zero External Servers**: The connector does not contact any external servers, cloud APIs, analytics backends, or telemetry endpoints. All communication occurs strictly over `127.0.0.1` directly to your local computer.
2. **Zero Telemetry or Trackers**: No usage analytics, page visits, reading history, or personal identifiers are collected or transmitted.
3. **No Remote Code**: All code is bundled locally. No `eval()`, `new Function()`, or dynamic script downloads from the web.
4. **Minimal Permissions**:
   - `activeTab`: Used solely to inspect page title, citation meta tags, and DOM on the active tab when you click or interact with the extension.
   - `scripting`: With `activeTab`, used by the popup to read the page you clicked it on when that tab was open before the extension was installed. It reaches no other tab and no site on its own.
   - `storage`: Used solely to persist your local pairing token, user preferences, and offline queued captures in `chrome.storage.local`.
   - `alarms`: Used solely to schedule a background sync check to flush offline captures when NoteBarn opens.
5. **CSRF & Origin Protection**: The desktop loopback server verifies the `Origin` header of every incoming request, strictly rejecting public websites attempting to scan or communicate with the loopback bridge.
