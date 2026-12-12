# Launch day

For the founder, on the day Notebarn 1.0.0 is published. Steps are in order. How a release is cut is in [releasing.md](releasing.md); how the website is published is in [deploy-site.md](deploy-site.md).

**After 1.0.0 (2026-12-12):** the founder is archiving the repository and nobody monitors it. This page stays as the record of the plan; the parts about watching for reports no longer apply.

**The repository is already public** (since 2026-12-12, founder decision in stage O8b). So there is no "make it public" step: the step is to check that it is in the state a public repository should be in, **before** anything is announced.

## Before the day

Do not start until all of these are true.

- [ ] [qa/rc-checklist.md](qa/rc-checklist.md) has no open Blocker.
- [ ] A person has installed the release candidate on a clean Windows account and, if macOS is being released, on a clean Mac, using only [INSTALL.md](../INSTALL.md).
- [ ] The update key is backed up and the backup has been tested ([releasing.md](releasing.md#back-up-the-update-key-once-today)).
- [ ] Every secret on the rotation list of the private repository's secret scan report has been rotated.
- [ ] You can be at a computer for the first 48 hours, or you have moved the day.

## On the day

1. **Check the repository.** `pnpm repo:settings` must report nothing missing (branch protection, read-only workflow permissions, private vulnerability reporting, secret scanning, push protection, Dependabot alerts and updates). Dismiss or fix any open Dependabot alert and write down why.
2. **Merge and freeze.** The release pull request is merged, `main` is green, every version field says `1.0.0`, and `CHANGELOG.md` has the date. From now until the release is checked, merge nothing else.
3. **Create the starter issues**, once, with the commands in [.github/starter-issues/README.md](../.github/starter-issues/README.md).
4. **Publish the release.**
   ```sh
   git switch main && git pull --ff-only
   git tag -a v1.0.0 -m "Notebarn 1.0.0"
   git push <remote> v1.0.0
   ```
   `<remote>` is the one that points at `Arnav-Shrivastava/notebarn`: check with `git remote -v` first, because a checkout can have another remote for an older repository. Approve the `release` environment. A published version number is never reused.
5. **Check the release before telling anyone.** It has the installer, the portable zip, the disk image if macOS is included, `SHA256SUMS` and `latest.json`; its notes are [release-notes/v1.0.0.md](release-notes/v1.0.0.md); `gh attestation verify <file> --repo Arnav-Shrivastava/notebarn` passes. Download it in a browser on a computer that did not build it, and install it from INSTALL.md.
6. **Turn on GitHub Discussions** (Settings, General, Features), if you want questions there and not in issues. Skip it if nobody will read them.
7. **Check Dependabot, secret scanning and push protection are still on** (`pnpm repo:settings`).
8. **Deploy the site.** Remove "No release has been published yet" from INSTALL.md and the same statement from the README, set the README's version and status, run `pnpm build:site` and `pnpm check:site`, and merge. Cloudflare Pages publishes `main` by itself. Open the download page and follow its link to the release.
9. **Announce**, only after step 8 works: r/SideProject first, then r/PKMS and r/Zotero a few days apart. Say in the post that the builds are not code-signed, that the project is not actively developed, and what has not been tested.

## Rolling back

Never delete a tag, rewrite history or reuse a version number.

| What went wrong | Do this |
|---|---|
| The release build fails or files are missing | The workflow publishes a draft only after every file is up. Delete the draft, fix on a branch, and release `1.0.1` |
| A download is broken or unsafe, or the app loses data | Mark the release as a pre-release and put a warning at the top of its notes, so the stable update check stops offering it. Remove the download button from the site (revert the site commit and merge). Say what happened in a pinned issue. Fix and release a higher version |
| A secret was published | Revoke or rotate it first. Removing it from the files does not remove it from history. Then follow [SECURITY.md](../SECURITY.md) |
| The update key may have leaked | [updater-design.md](updater-design.md#if-the-update-key-is-lost-or-stolen). Version 1.0 copies never install an update, so nobody's app is at risk from the key |
| The website is wrong | Redeploy the previous deployment in Cloudflare Pages ([deploy-site.md](deploy-site.md)) |

A library that 1.0.0 has opened cannot be opened by an older build. Anyone going back restores a backup made before.

## The first 48 hours

**The founder watches alone.** There is no other maintainer, and after this window nothing is promised ([GOVERNANCE.md](../GOVERNANCE.md), [SECURITY.md](../SECURITY.md)). Turn on email notifications for the repository first (**Watch, All activity**).

Look at least morning and evening, and more often for the first few hours after each post:

- the repository's **Security** tab (private vulnerability reports),
- new issues and, if on, Discussions,
- replies to the announcements.

In this order: a security report, then lost or damaged data, then "it does not install", then everything else. Acknowledge a security report the same day if you can, without promising a fix or a date.
