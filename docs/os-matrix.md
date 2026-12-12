# OS matrix: manual pass

One pass through a stranger's first hour on each system. A cell is filled only by someone who did it on that system.

## Results

| Step | Windows 11 | Windows 10 | macOS, current (Apple silicon) | macOS, previous (Apple silicon) | macOS (Intel) |
|---|---|---|---|---|---|
| Install | Pass | Not run | Not run | Not run | Not run |
| First run | Pass, after a fix | Not run | Not run | Not run | Not run |
| Create library | Pass | Not run | Not run | Not run | Not run |
| Import Zotero | Pass | Not run | Not run | Not run | Not run |
| Read a PDF | Pass | Not run | Not run | Not run | Not run |
| Write | Pass, after fixes | Not run | Not run | Not run | Not run |
| Export | Pass, after a fix | Not run | Not run | Not run | Not run |
| Backup | Pass | Not run | Not run | Not run | Not run |
| Restore | Pass | Not run | Not run | Not run | Not run |
| Update | Pass | Not run | Not run | Not run | Not run |
| Uninstall | Pass | Not run | Not run | Not run | Not run |

## Windows 11 record

2026-12-11, Windows 11 Home, build 26300, a Claude Code session. The NSIS installer built from this branch (`pnpm tauri build --bundles nsis`), 0.7.0, then 0.7.1 for the update. The app was driven with Playwright over its debugging port, and system file dialogs were answered by script.

This was not a clean Windows profile. The app ran on its own data and web view folders, the build used different keychain names so that no saved key was read, and the installer reused the folder of an earlier install.

| Step | What was done and seen |
|---|---|
| Install | Silent install in 8 s; Start menu and desktop shortcuts and an entry in installed apps. The installer is not signed, so a downloaded copy should expect a SmartScreen warning (not seen here: the file was built locally). |
| First run | Welcome screen with the three points. Its close button did nothing; removed. |
| Create library | "Start empty". The library, with its two databases, was there. |
| Import Zotero | An invented Zotero folder: 3 references, 1 collection, 1 tag, 1 note, 1 PDF. All arrived. The summary read "1 col / 1 tags"; fixed. |
| Read a PDF | 300 pages; the first page drawn 305 ms after "Open PDF". |
| Write | Headings, a list and a quote from the keyboard. A 10,000-word page: first open 63 ms, reopen 37 to 49 ms, key to frame about 10 ms (including the test tool). Text typed just before leaving the page was kept. |
| Export | The whole library to a 1.2 MB zip, and the references as BibTeX. The dialog's close button lay over a tab; fixed. |
| Backup | "Back up now" made a snapshot; Settings showed the space used. |
| Restore | The app restarted. A page made after the snapshot was gone, the rest was there, and a copy of the replaced library had been saved first. |
| Update | 0.7.1 installed over 0.7.0. Pages, references, attachment, stored files and backups were the same, and the welcome screen did not return. There is no automatic updater: updating is running the newer installer. |
| Uninstall | App, shortcuts, install folder, installed-apps entry and the `notebarn:` link handler removed. The library and the app's data folder were left as they were. |

Keyboard and reduced-motion findings from the same pass are in `docs/accessibility.md`.

## Running it on another system

1. Build: `pnpm install`, then `pnpm tauri build` in `apps/desktop`. The installer is under `src-tauri/target/release/bundle/`.
2. Use a fresh user account, so the run is a real first run.
3. For "Import Zotero", point the import at a Zotero data folder that you do not mind copying from. Zotero's own files are only read.
4. Go through the steps in the table. For "Update", raise the version in `tauri.conf.json`, build again and install over the first one.
5. Write the result in the table, and a dated record like the one above: who, which system and version, what was seen.

Installers are not signed by a registered developer yet, so macOS and Windows warn when one is opened (see `docs/verifying-downloads.md`).
