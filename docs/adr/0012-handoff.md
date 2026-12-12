# 0012 — Hand-off mode: not actively developed, no in-app updates in v1.0

> **Status:** accepted on 2026-12-12 by the founder (option B below), in the O8b stage. Builds on [0010](0010-open-source.md) (open source, nothing paid) and [0011](0011-unsigned-releases.md) (unsigned releases).

## Context

The founder will not maintain the code after v1.0. The project is public, GPL-3.0-or-later, and anyone may fork it or take it over, but nobody is promised to review pull requests, answer reports or cut releases.

One thing in the design needs a person to keep working: the **update key**. An installed copy trusts what that key signs ([updater-design.md](../updater-design.md)). Whoever holds the key can push a program to every user who turned updates on, and if the key is lost nobody can. In a project with no active maintainer, either the key has a named custodian with a written procedure, or the app should not depend on it.

## Options

- **A. Updates stay as built, the key gets a custodian.** The opt-in update check and in-app install remain. The key's custody passes to a named person or organization, with a written procedure. Cost: someone must exist, hold an encrypted backup, and approve every release. If they vanish, updates stop working silently, and a stolen key is a way to harm every opted-in user.
- **B. v1.0 ships without in-app updates.** No copy installs an update itself. The app can still, if the person turns the check on (it is off by default), say that a newer version exists; it always links to the releases page. The key is kept, so updates can be switched on later by someone who takes the project over.

## Decision

**B.**

1. **No copy of v1.0 installs an update itself.** `IN_APP_INSTALL` in `apps/desktop/src-tauri/src/update/mod.rs` is `false`; every copy, installed or portable, is notify-only. A test (`version_one_only_says_that_a_new_version_exists`) fails if that changes without this record being updated.
2. **The opt-in check stays** and stays off by default: it sends only the name "Notebarn" and the person's network address to GitHub ([updater-design.md](../updater-design.md#what-a-check-sends)). Settings, About links to the releases page.
3. **The key is kept.** It was generated on 2026-12-12, nothing was released with an earlier one, its public half is in `tauri.conf.json`, and its private half is only in the `release` environment of the repository and in the founder's encrypted offline backup ([releasing.md](../releasing.md#back-up-the-update-key-once-today)). Releases are still signed with it, so a future maintainer can turn installing on without re-signing history.
4. **Honest documentation.** The README says the project is not actively developed; [GOVERNANCE.md](../../GOVERNANCE.md) says there is no active maintainer and what that means for pull requests; [SECURITY.md](../../SECURITY.md) promises no response time; [handoff.md](../handoff.md) lists every asset and what happens when it lapses.

## Consequences

- A user who never opens the releases page may run an old version for years, including one with a known security problem. Nothing in the app can fix that after v1.0. The README, the install page and the in-app note say so.
- The installed v1.0 copies cannot be updated by a later release. If someone later turns installing on, people must download that first new version by hand once.
- The key backup is still a duty: if it is lost, a successor who wants to turn updates on must generate a new key and ship it in a release that is installed by hand (see [the updater design](../updater-design.md#if-the-update-key-is-lost-or-stolen)). That is annoying, not catastrophic.
- Nobody is on call. The project may go quiet. That is the point of this record.

## What would make us revisit

A named person or organization offers to hold the update key under the written procedure that option A needs. Then change `IN_APP_INSTALL`, update this record, and release.

## Update, 2026-12-12

The founder will not work on Notebarn again after 1.0.0: they are archiving the repository and will not read mail to the project. The security and contact addresses are removed from the documents, the website and the guide, and no private reporting route is offered. This replaces point 4's mention of a response time and of GOVERNANCE.md's way to become a maintainer: the way on is a fork.
