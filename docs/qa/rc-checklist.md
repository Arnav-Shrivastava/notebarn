# Release candidate checklist

The end-to-end script a release candidate goes through before it is published (stage O9, from workstream 9.7 of the Phase 9 outline). Run every row on each system that is released, and write who ran it, the system and what happened. A row nobody ran says **Not run** and why.

## Run of v1.0.0-rc.1, 2026-12-12

**Who:** a Claude Code session working for the founder ("agent" below). **Where:**

- **Windows 11 Home, build 26300** (agent): a copy of the release build whose keychain names and app identifier were changed, so that it could not reach the founder's real keys. Each run used its own new data folders, **on the founder's existing Windows account, not a clean profile**. Imports used the repository's Zotero fixtures and public papers. A logging proxy recorded the hosts the app contacted; "network off" means the app was pointed at a closed port.
- **Clean GitHub runners** (automated, [`tools/rc-smoke.mjs`](../../tools/rc-smoke.mjs)): Windows Server 2025 and macOS. A script is not a person following INSTALL.md: a file built on the machine that runs it has no "from the internet" mark, so SmartScreen never asks.

**Results:** Pass, Fail, Partly, Not run.

| # | Step | Result | System and who | Evidence and notes |
|---|---|---|---|---|
| 1 | Download the files and check the SHA-256 as INSTALL.md says | Partly | Windows 11, agent; runners, automated | `certutil` and `shasum` matched `SHA256SUMS` for locally and runner-built files. **Not run from a release page:** nothing has been published |
| 2 | Install on a clean Windows account, following only INSTALL.md, through SmartScreen | **Not run** | Needs a person | No clean profile is available to the agent, and SmartScreen asks only about a downloaded file. A silent install on a clean runner passed (automated) |
| 3 | Install on a clean Mac, following only INSTALL.md | **Not run** | Needs a person with a Mac | The macOS steps in INSTALL.md are marked untested. An automated start on Apple Silicon and Intel runners passed; Gatekeeper rejected a copy marked as downloaded, as expected for an unsigned app |
| 4 | First start and onboarding | Pass | Windows 11, agent | Welcome screen with no account and the unsigned-build notice; update check off; "Start empty"; tour offer with Start, Skip, Remind me later |
| 5 | Create a library | Pass | Windows 11, agent | The first start makes the library; a page was made and written in |
| 6 | Import a Zotero library | Pass | Windows 11, agent | 26 references, 25 authors, 6 collections, 10 tags, 3 annotations, attachments; the item in Zotero's trash arrives in Trash (the summary counts it as added). Found: imported pages showed an icon name; fixed |
| 7 | Import PDFs | Pass | Windows 11, agent | Two PDFs, with their references |
| 8 | Read a PDF | Pass | Windows 11, agent | Pages and text layer render |
| 9 | Highlight | Pass | Windows 11, agent | A highlight survived a restart and is listed under Highlights |
| 10 | Write a manuscript | Pass | Windows 11, agent | Two sections and two citations; the manuscript panel counted both |
| 11 | Cite | Pass | Windows 11, agent | `@` citations, APA and IEEE |
| 12 | Export the manuscript to DOCX, PDF and Markdown | Pass | Windows 11, agent | Correct bibliography in each file. Not opened in Word by a person |
| 13 | Back up | Pass | Windows 11, agent | "Back up now" added a backup |
| 14 | Restore | Pass | Windows 11, agent | A page made after the backup was gone, earlier work was there, and a backup from before the restore was made |
| 15 | Export the whole library and import it elsewhere | Pass | Windows 11, agent | Same counts of references, pages, annotations and files in both, database integrity "ok". The export said one linked file was not found (a path in the fixture that does not exist) |
| 16 | First-launch tour: skip | Pass | Windows 11, agent | Skipped in one click |
| 17 | First-launch tour: finish | Pass | Windows 11, agent | Found: the end card came back at every start; fixed, and checked in the rebuilt app |
| 18 | Tour: resume from Help | Pass | Windows 11, agent | Paused at step 3 of 8, resumed there. "You already have work" is shown even straight after "Start empty" (wording) |
| 19 | Tour on a computer that already has a library | Pass | Windows 11, agent | No welcome and no offer; Help asks before making a separate sample workspace; the library was not changed |
| 20 | Help and the guide with the network off | Pass | Windows 11, agent | All 17 articles open and search finds results. The guide inside the app has no pictures |
| 21 | Verify references | Pass | Windows 11, agent | What would be sent is stated first. Only Crossref, OpenAlex, PubMed, arXiv and doi.org were contacted. 22 of 27 fixture entries were flagged, each worded as a flag |
| 22 | Discovery and follow | Pass | Windows 11, agent | Related works, a follow of new citations and one check (20 papers). Only OpenAlex was contacted |
| 23 | AI with your own key, network on | Partly | Windows 11, agent | With a made-up key: stored in the OS keychain, refused by OpenAI with a clear message; "what will be sent" shown first; Cancel sent nothing. **A real answer with a real key was not run** (founder) |
| 24 | AI with your own key, network off | Pass | Windows 11, agent | "The AI service could not be reached..."; nothing else affected; earlier feed results still readable |
| 25 | Update from rc.1 to a test rc.2 over the same library | Pass (automated) | Windows Server 2025 and macOS (Apple Silicon and Intel) runners | rc.2 installed over rc.1: the same library, the earlier page still there, no welcome again, About showed rc.2. Not done by a person. Version 1.0 does not update itself, so this is installing over the old copy |
| 26 | Uninstall | Pass (automated) | Windows Server 2025 and macOS runners | The uninstaller removed the program on Windows, and deleting the app on macOS; the library stayed in both. Not done by a person |

## Found during the run

| Finding | State |
|---|---|
| Imported pages showed "sticky-note" and "clipboard-check" in the sidebar | Fixed, including pages already imported (migration 0027) |
| The end of the tour came back at every start | Fixed |
| A long Help article could not be scrolled with the keyboard | Fixed |
| Dark-theme dropdowns failed contrast on Linux | Fixed |
| A Windows network path was not refused on Linux and macOS (nothing was sent) | Fixed |
| Norton 360 opens an unknown build in a sandbox window for about 27 seconds at every start, including after a restore | Documented in INSTALL.md and the release notes; it is the antivirus, not the app. With an exclusion the window appears in under half a second |

## Founder's decision, 2026-12-12

The founder chose to release **1.0.0 directly, without a test release first, for Windows and macOS**, after being told what that leaves unchecked: B1, B2 and B3 below. The founder reports having tested the app several times. The Mac download is marked as untested in INSTALL.md and the release notes. The version was set to 1.0.0 after the runs above; the code differs from rc.1 only in the version number.

## The 1.0.0 release, 2026-12-12

The founder asked for the release and approved the `release` environment. The release workflow built and published `v1.0.0` from `main`. Checked afterwards by the agent on Windows 11: the installer, portable zip and disk image downloaded from the release (with the GitHub command line, not a browser) match `SHA256SUMS`; `gh attestation verify` passes for all three; `latest.json` names 1.0.0 for Windows and both Mac architectures; the portable copy starts, About shows 1.0.0, update checks start off, and "Check now" answers "You have the newest version (1.0.0)". **B3 is closed. B1 and B2 are still open.**

## Open items

### Blockers (open, and accepted by the founder for this release)

| # | Item | What closes it | Who |
|---|---|---|---|
| B1 | Nobody has installed the release candidate on a clean Windows account using only INSTALL.md, through the SmartScreen warning | A person runs rows 1 and 2 on a clean account, with a file downloaded in a browser | Founder |
| B2 | macOS: nobody has installed a downloaded build; the steps in INSTALL.md are untested | A person with a Mac runs row 3 and corrects the steps | Founder |
| B3 | ~~The release workflow has never run~~ | **Closed 2026-12-12:** it published `v1.0.0` | |

### Should fix before 1.0.0

| Item | Note |
|---|---|
| AI with a real key was not run on this candidate | Row 23 |
| The update key backup is not made or tested | [releasing.md](../releasing.md#back-up-the-update-key-once-today). A loss is recoverable but awkward (ADR 0012) |
| The secrets rotation list of the private repository is not confirmed done | Tracker O9-GO-01 |
| ~~`security@notebarn.in` has no dated test message~~ | **Closed 2026-12-12:** the address is removed; there is no security contact |
| The guide's screenshots say 0.7.0 (`pnpm check:guide-images` fails) | Retake them once the version is 1.0.0 |
| One open Dependabot alert (`glib`, Linux only, not shipped) | Dismiss it with that reason |
| INSTALL.md says the SmartScreen steps were not checked on a clean profile | Remove the note after B1 |
| Some panels name a theme colour that does not exist (`bg-background`) and are transparent | Cosmetic; no contrast failure found |

### Known limitations (in the release notes)

- Release builds are not code-signed; some computers will not run them.
- Norton 360 (and perhaps other antivirus programs) opens an unknown build in a sandbox first.
- Version 1.0 never installs an update, and there is no active maintainer.
- Windows 10 and screen readers have not been tried by a person.
- The canvas speed gate (5,000 cards, 58 fps) depends on a quiet machine: 59.7 fps on 2026-12-11, 55.1 fps on 2026-12-12 with other programs running.
- Ten `cargo audit` warnings for unmaintained or Linux-only crates, none a known vulnerability in what is shipped.
