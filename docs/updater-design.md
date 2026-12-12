# Updates: design

Designed in stage O4 and built in stage O7 (`apps/desktop/src-tauri/src/update/`). An update is a program fetched from the network and run with the person's rights. The design assumes the attacker has read the source and can control the network, the manifest or the release page.

**Release builds are not code-signed** ([ADR 0011](adr/0011-unsigned-releases.md)). The signature below is made with the project's own update key. It says a download is the file the maintainers published for that version; it does not make Windows or macOS recognise anyone.

## Version 1.0: notify only

Because the project has no active maintainer, v1.0 does not install updates itself ([ADR 0012](adr/0012-handoff.md)). `IN_APP_INSTALL` in `update/mod.rs` is `false` and every copy is notify-only: the check, the signature and release-page checks below still run, and the person is told a newer version exists and where to download it. Everything below that talks about installing describes what turning it on again would do. The key is still made, stored and used to sign releases.

## Rules

1. **Opt-in.** Nothing is checked until the person turns it on, on the first-run screen or in Settings, About. With it off, nothing is sent; "Check now" is disabled too.
2. **A separate, free key.** Each installer gets a signature from a Tauri updater (minisign) key made by `tauri signer generate`. It is not code signing. The public half is in `tauri.conf.json`. The private half is a secret of the repository's `release` environment and a private backup; only the signing step of the release workflow can read it.
3. **Signature before anything runs.** The download is held in memory and its signature checked before the installer is written out and started. A failed check installs nothing.
4. **The version is part of the signature.** The release signs each file with `--app-version`, and the app requires it (`requireSignedVersion`). A manifest that pairs a newer version number with an older, genuine installer is refused. Stage O4 proposed a second, signed manifest for this; the updater's own signed version does the same with nothing extra to build or keep.
5. **Only forwards, only from here.** A version that is not higher than the running one is ignored. The stable channel refuses pre-releases. A shipped build downloads only from `https://github.com/Arnav-Shrivastava/notebarn/releases/download/`, over HTTPS, redirects included. Both GitHub hosts are listed in Settings, Online lookups.
6. **Backup first.** Before installing, the app makes a checked backup. The usual backup before a database migration also happens at the new version's first start. No update is installed while a migration runs.
7. **Never silent.** The person sees the version number and chooses to install. Release notes from the manifest are not shown in the app.

## Where it installs

| Copy | A newer version |
|---|---|
| Windows, made by the installer | Downloaded, checked and installed when the person asks |
| Windows portable zip, a build from source, macOS | The app says so and links to the release page |

macOS stays "tell only" until in-place updates have been tried on a Mac.

## Channels

- **Stable** reads `latest.json` from the newest release that is not a pre-release.
- **Beta** reads `beta.json` from a release tagged `update-beta`, which every release (stable or pre-release) with a higher version replaces.

## What a check sends

One request: `GET https://github.com/Arnav-Shrivastava/notebarn/releases/latest/download/latest.json` (beta: `.../releases/download/update-beta/beta.json`), with these headers and no others:

```
User-Agent: Notebarn
Accept: application/json
Host: github.com
```

No version number, platform, identifier or anything about the library. As with any web request, GitHub sees your network address. GitHub redirects to `release-assets.githubusercontent.com`, which serves the file. Checks run a few seconds after the app starts and then once a day while it is open. Downloading an update sends the same headers, asking for `application/octet-stream`. The test `a_check_sends_the_apps_name_and_nothing_about_the_person` fails if this changes.

## If the installer is stopped (Windows)

A new release is a program no antivirus has seen. In testing on 2026-12-11 (Windows 11, Norton 360), one such installer was held for over a minute and then ran, and a rebuilt one was removed before it could run. When the installer cannot be started the app says so, says nothing changed and points to the release page. Nothing is switched off before the installer starts, so the app carries on as before.

## If the new version does not start (Windows)

Before the installer runs, the app copies its program folder to `updates/previous/` in the data folder and starts a copy of itself as a guard. The new version counts as started when its window is up with the library open. The guard puts the old files back and starts the old version when the new one: Two versions of the app share these files, so the new one never rewrites what the old one recorded: its guard keeps working whatever a later release changes.

- cannot open the library,
- stops before its window is up,
- is still not up after ten minutes, or
- was installed but never starts, after the guard has tried to start it once.

An antivirus may keep a program it has never seen from running for some minutes, the installer included. The guard waits for either, for up to ten minutes, instead of undoing a good update. If the installer has still not replaced the program by then, the guard ends it before starting the old version again, so that nothing installs later with no way back.

If the new version had already changed the database's shape, the guard also schedules the restore of the backup made before the update. The person is told what happened. If the computer restarts in the middle, the new version counts its own unfinished starts and gives up after three. Closing the window before it is up is not a failure.

Not covered: the "Installed apps" list may still show the newer version number after a roll back, and macOS has no roll back because it has no in-place update.

## If the update key is lost or stolen

An installed app trusts only the key built into it. A lost or stolen key means a new one in a release that people install by hand, announced on the repository and the website. Keep the private backup offline.

## Tests

`tests/update_tests.rs`: a changed installer, another key, an older signed version, a changed version number, a file that is not an installer, an `http` address, a pre-release on the stable channel and a download from elsewhere are each refused; with checks off, no request is made. `src/update/guard/tests.rs`: the guard's decisions, and a roll back that restores both the files and the library.
