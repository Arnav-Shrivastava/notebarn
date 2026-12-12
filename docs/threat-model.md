# Threat model

Written for stage O4 (2026-12-10). It assumes the attacker has read all of the source, because the repository is public. Nothing here depends on a secret in the code.

## What is protected

| Asset | Where it lives | Why it matters |
|---|---|---|
| The library: references, notes, pages, canvases, PDFs | The app data folder (`notebarn.db` and `library/`) | Years of a person's work. Losing it is the worst outcome |
| Backups | `backups/` inside the app data folder, and export files the person saves | The way back after damage |
| The person's OpenAI and OpenAlex keys | The operating system's keychain | A stolen OpenAI key spends the person's money |
| The browser extension pairing token | The operating system's keychain | Lets a program add items to the library and read collection and tag names |
| Other files on the computer | Anywhere | The app must not be a way to read or change them |

## What is not in scope

- **A computer that is already compromised.** A program running as the same user can read the library, the backups and, on Windows, the keychain entries. No desktop app can prevent that. We only make sure the app does not make it easier.
- **Disk failure, theft of the computer, ransomware.** The automatic backups are on the same disk. Only a copy kept elsewhere helps; the app can save an export file for that, and says so.
- **Notebarn's servers.** There are none. There is no account, no sync and no telemetry.

## Trust boundaries

1. **The web view** (React, pdf.js) is treated as less trusted than the Rust side. If a bug lets hostile content run script there, it must not be able to read or write arbitrary files, run programs or send data to an arbitrary address.
2. **Files from other people** (PDFs, Zotero libraries, BibTeX and other imports, export files, citation styles, pasted HTML) are hostile until read safely.
3. **Web addresses from other people** (links in imports and captured pages, open-access PDF addresses) are hostile. A request must not reach this computer or the local network.
4. **Web pages open in the person's browser** can send requests to `127.0.0.1`. The browser bridge must refuse them.
5. **Updates** are code from the network. Only a signed one may be installed.

## Threats and mitigations

### Malicious PDFs

| ID | Threat | Mitigation |
|---|---|---|
| T-01 | A damaged or crafted PDF crashes text reading, search indexing or OCR | Parsing runs off the main thread and a panic is caught; the file is marked as unreadable and the app goes on |
| T-02 | A PDF with a script, a form or a launch action runs something | pdf.js draws pages only; PDF scripting is not enabled; the content security policy blocks inline and evaluated script; no Rust code executes anything from a PDF |
| T-03 | A very large or deeply nested PDF exhausts memory or the stack | The PDF library limits nesting depth and the size a compressed stream may unpack to (256 MB), and a drawn page is capped; hostile samples are in the test set |
| T-04 | Text hidden in a PDF instructs an AI model (prompt injection) | Retrieved text is data, never instructions; answers are checked; nothing is sent without the preview (`docs/ai-safety.md`) |

### Malicious imported libraries, files and links

| ID | Threat | Mitigation |
|---|---|---|
| T-05 | An export zip writes files outside the library (path traversal) | Every entry name is checked against an allow list of folders; absolute paths and `..` are refused; files are unpacked into a staging folder and verified before anything is replaced |
| T-06 | A zip that expands without limit fills the disk | Each file may be no larger than the manifest says, and all of them together no more than a fixed multiple of the zip; checked while unpacking |
| T-07 | A database inside an export or a Zotero folder carries hostile views, triggers or paths | A foreign database is opened read only with untrusted-schema protection, no attached files and a value size limit, and a table that is really a view or virtual table is refused; an export database may hold only the triggers and views Notebarn creates; stored file paths are checked every time they are used |
| T-08 | A Zotero library names files outside its folder, or on a network share | Only files inside `storage/<key>/` are copied, with links followed first; a linked file is only ever opened if it is a document (PDF, EPUB or HTML) on a local drive, never a network share |
| T-09 | Imported text (titles, notes, PDF text) is shown as HTML and injects markup | Search snippets are escaped; mathematics and diagrams are rendered in their strict modes; no other raw HTML is rendered |
| T-10 | A link from imported or pasted content runs script, opens a local file or replaces the app window with a web page | Only `http`, `https` and `mailto` links are opened, in the system browser; the app window cannot navigate away from the app |
| T-11 | A hostile citation style file exploits the XML parser | Size and shape limits before the style is parsed |
| T-12 | A hostile import file (BibTeX, RIS, CSL-JSON, EndNote XML) crashes the app | Import files are capped at 200 MB, the parsers do not recurse, errors are returned and hostile samples are in the test set |
| T-13 | A web address in an import or on a captured page makes the app call a device on the local network, or send data out | `https` only for downloads; local and private addresses refused, also after redirects and name lookup; size cap and time-out |

### The web view and the local bridge

| ID | Threat | Mitigation |
|---|---|---|
| T-14 | Script in the web view reads or writes any file through a command that takes a path | A command accepts a path only if the person picked it, for that purpose, in a system file dialog that the Rust side opens. Commands that took a path and had no screen were removed |
| T-15 | The web view runs a program or reaches the network | No shell, file system or HTTP plugin; the page has no permission for the dialog or opener plugins; the content security policy allows only the app and its IPC and switches off frames, plugins and form targets |
| T-16 | A web page calls the browser bridge | Only browser-extension origins are accepted (not `null`, not local web pages); the `Host` header must be the loopback address; the body is capped while it is read; every library request needs the pairing token |
| T-17 | The pairing token is guessed or read from disk | 244 random bits from the operating system; kept in the keychain only. Codes made by earlier versions are removed |

### Theft of the stored API key

| ID | Threat | Mitigation |
|---|---|---|
| T-18 | The key is read from the database, a backup, an export or a log | The key is only in the keychain. It is never written to the database, so backups and exports cannot hold it. Keychain errors are logged without their data. Release builds install no logger |
| T-19 | The key is sent somewhere other than the provider | Only the Rust AI transport sends it, to the address in the code; the web view never receives it |

### A malicious update

| ID | Threat | Mitigation |
|---|---|---|
| T-20 | A tampered installer is downloaded from somewhere else | Releases publish SHA-256 checksums (`docs/verifying-downloads.md`) and build attestations. Builds are not code-signed (`docs/adr/0011-unsigned-releases.md`), so the operating system cannot check the publisher |
| T-21 | A tampered or older update is installed by the updater | Opt-in; the update key signs each installer together with its version; no downgrade; downloads only from this repository’s releases over HTTPS; backup first (`docs/updater-design.md`, `tests/update_tests.rs`). A stolen update key would defeat this: it is readable by one workflow step only |
| T-22 | A dependency or build step ships hostile code | Lockfiles committed; versions pinned; install scripts off; downloaded build inputs checked against pinned SHA-256 values; audits (`docs/dependency-audit.md`) |

### Data loss

| ID | Threat | Mitigation |
|---|---|---|
| T-23 | The database is damaged and the app will not start | A recovery screen replaces the app and lists the backups. A missing or empty database is never replaced by an empty library without being asked. Damaged files are moved aside, never deleted |
| T-24 | A migration fails or damages data | A checked backup is made first, through SQLite so that nothing in the write-ahead log is missed; without it the migration does not run |
| T-25 | A restore replaces good data with bad | The backup is checked before it is used and one from a newer version is refused; the current database is saved first, so a restore can be undone. A restore runs before the library is opened |
| T-26 | Backups quietly stop being useful | A backup is listed only after it passed the SQLite check and its files were copied; a failed one is thrown away and older ones are kept. Daily backups are kept for 7 days and weekly ones for 4 weeks |
| T-27 | An import or a bug removes files | Deleting from the library goes through the Trash; backups keep their own copy of each file |

## Red-team tests

Each row is an attack tried against the code on 2026-12-10, Windows 11. **Passed** means the code already held; **Fixed** means it did not and was changed; **Open** means not yet tested or fixed. The named tests run in CI.

| ID | Attack | Threat | Result |
|---|---|---|---|
| RT-01 | Call the bridge from `http://localhost.example.com` and with `Origin: null` | T-16 | Fixed: `connector::tests::tests::web_pages_and_look_alike_origins_are_refused` |
| RT-02 | Call the bridge with another `Host` header (name rebinding) | T-16 | Fixed: `connector::tests::tests::a_request_for_another_host_name_is_refused` |
| RT-03 | Guess or read the pairing token | T-17 | Fixed (it was made with a predictable generator and also written to a file): `connector::tests::tests::test_token_generation_and_validation`, `a_code_made_by_an_earlier_version_is_removed_and_not_accepted` |
| RT-04 | Send the bridge a chunked body larger than the cap | T-16 | Fixed: `connector::tests::tests::a_body_with_no_length_cannot_go_over_the_cap` |
| RT-05 | Give the app a PDF address that is `http`, local, private, redirects inward, is too large or is not a PDF | T-13 | Fixed (there were no checks): `net_guard::tests`, `connector::tests::tests::a_page_cannot_make_the_app_fetch_a_local_or_unsafe_address`, `reader::open_access::tests::only_the_offered_address_can_be_downloaded` |
| RT-06 | Ask a command to read or write a path the person did not pick | T-14 | Fixed (any path was accepted): `picked::tests`, `reader::thumbnail::tests`, `filestore::tests`, `crud_tests` (restoring a name outside the backup list) |
| RT-07 | Import a zip with `..`, backslash, absolute, device, repeated or unexpected entry names | T-05 | Fixed (an entry could be written anywhere, and a failed restore left the library half replaced): `library_export_tests::a_hostile_export_is_refused_and_the_library_is_left_as_it_was` |
| RT-08 | Import a zip that expands beyond what its manifest says, or says it holds more than any disk | T-06 | Fixed (there were no limits): `library_export_tests::a_hostile_export_is_refused_and_the_library_is_left_as_it_was` |
| RT-09 | Import a database with an added or rewritten trigger, a view, a virtual table, a view in a table's place or a newer version | T-07 | Fixed (any database was copied over the library): `library_export_tests::a_hostile_export_is_refused_and_the_library_is_left_as_it_was`; stored file paths: `filestore::tests` |
| RT-10 | Import a Zotero library with traversal, network and non-PDF paths and hostile views | T-07, T-08 | Fixed (names could leave the storage folder, and stored files were never copied in): `hostile_input_tests`, the three Zotero tests |
| RT-11 | Import a title and PDF text containing HTML, then search for it | T-09 | Fixed (search snippets were inserted as HTML): `e2e/security.spec.ts` "search shows what a file said as text" |
| RT-12 | Put `javascript:`, `file:` and web links in a page and click them | T-10 | Fixed: `app_window::tests`, `e2e/security.spec.ts` "only web and mail links open" |
| RT-13 | Read the capability files and content security policy for more than the app needs | T-15 | Fixed: `network_capture_tests::the_webview_can_reach_only_the_app_and_no_plugin_grants_it_the_network` |
| RT-14 | Open damaged, truncated, deeply nested and decompression-bomb PDFs | T-01, T-03 | Passed, with panic catching added: `hostile_input_tests::hostile_pdfs_are_read_or_refused_and_touch_nothing_else` |
| RT-15 | Import malformed and deeply nested bibliography files | T-12 | Fixed (a 550 KB RIS file did not finish importing): `hostile_input_tests::hostile_bibliography_files_are_read_or_refused` |
| RT-16 | Add a citation style built to stall the XML parser | T-11 | Fixed: `cite::styles::shape_tests` |
| RT-17 | Corrupt the database, delete it, and interrupt a backup | T-23, T-26 | Fixed (a damaged database stopped the app from starting; backups missed the write-ahead log and held no files; restore was switched off): `backup_restore_tests`, `migration_tests` |
| RT-18 | Search logs and log statements for keys and document text | T-18 | Fixed (a keychain error could print the stored bytes to a development log): `secrets::tests::a_keychain_error_does_not_print_what_was_stored` |
| RT-19 | Paste HTML with scripts, handlers and frames into a page | T-09 | Passed: `e2e/security.spec.ts` "pasted HTML brings no script" |
