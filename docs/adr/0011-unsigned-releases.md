# 0011 — Releases are not code-signed

> **Status:** accepted on 2026-12-11 by the founder (stage O7). Replaces the open question "which signing route" in ADR 0010 (consequences) and in the roadmap.

## Context

There is no budget for an Apple Developer account ($99 per year) or for a Windows code-signing certificate. Both are what let macOS and Windows tie a download to a named publisher. Without them the operating system cannot say who made a file.

Notebarn is free and open source (ADR 0010) and has no income to pay for either.

## Decision

**Version 1.0 ships unsigned and un-notarised.**

- Windows installers and the portable zip carry no publisher signature.
- macOS builds use Tauri's ad-hoc setting (`"signingIdentity": "-"`). Apple Silicon will not run a downloaded program with no code signature at all, and this setting gives it the minimum it needs. It names no developer, proves nothing about who built the file, and is **not** notarisation. In everything users read, these builds are "not code-signed".
- The update key is a different thing: a free key pair, made with `tauri signer generate`, that the app uses to check an update before installing it. Windows and macOS do not know it and it does not affect their warnings. See `docs/updater-design.md`.

## Consequences

**Warnings and blocks**

- macOS Gatekeeper and Windows SmartScreen warn on first open. People need the install steps (`INSTALL.md`).
- Windows 11 with Smart App Control switched on blocks unsigned programs and offers no per-app way through. Notebarn cannot run there unless the person turns that protection off for the whole computer, and the project does not ask anyone to do that.
- Computers managed by a school or an employer may refuse unsigned programs outright.
- Antivirus products are more likely to flag a new unsigned program by mistake.
- On macOS an ad-hoc build has no stable identity, so after an update the system may ask again before letting Notebarn read the saved API key. Expected, not yet observed.

**Where trust comes from instead**

- The source is public, and anyone can build it themselves.
- Every release publishes `SHA256SUMS` with the installers.
- Release builds carry a GitHub build-provenance attestation, which ties each file to the workflow run, commit and repository that produced it. It is free for public repositories.
- `docs/releasing.md` records the toolchain and how to rebuild a release. Rebuilds are not byte-for-byte identical, and that document says so.

None of these is a substitute for code signing. A checksum from the same page as the download only catches damage. The attestation shows which workflow built a file, not that the code is safe.

**The app itself**

- The first-run screen and Settings, About say plainly that release builds are not code-signed and link to the install steps.
- No text in the repository, the app or the website may call a build signed, notarised or approved by Microsoft or Apple. `tools/check-release-claims.mjs` fails `pnpm check` on the common ways of saying so.
- macOS offers no automatic install of updates until it has been tested on a Mac. It says a new version exists and links to the release page.

## What would change this

Any one of these:

1. A budget for the Apple account, a Windows certificate, or both.
2. A free code-signing program for open source that accepts this project (for Windows, for example the SignPath Foundation; its terms and this project's eligibility have not been checked). Apple has no such program for an individual maintainer that the project knows of.
3. A sponsor who covers the cost or signs on the project's behalf.

## Adding signing later

Signing changes how a build is packaged, not what it stores. The app identifier (`in.notebarn.app`), the data folder, the database, the keychain entry names and the update key all stay as they are, so a signed release installs over an unsigned one and opens the same library. The one visible effect expected on macOS is a single new keychain prompt, because the program's identity changes.
