# Hand-off: what Notebarn depends on, and what to do if it lapses

For whoever takes the project over, and for the founder to keep honest. The project is not actively developed ([ADR 0012](adr/0012-handoff.md), [GOVERNANCE.md](../GOVERNANCE.md)). This page lists every thing outside the repository that something depends on, what happens if it lapses, and the steps to take it over or replace it. **It holds no passwords, keys, account numbers or private addresses** and must not: it is public. Where a fact is private (who holds a login, where a backup is), the maintainer records it somewhere private and tells the successor directly.

## The short version

- **The app runs without any of this.** Notebarn is offline, has no account and runs no server. Nothing below can stop an installed copy from working or reach anyone's library.
- **What can lapse is the project's front door:** the website, the security mailbox, the download address and the ability to publish a release.
- **The one thing that can never be recovered is the update key**, and v1.0 does not depend on it ([ADR 0012](adr/0012-handoff.md)).

## Assets

| Asset | What uses it | If it lapses | Taking it over or replacing it |
|---|---|---|---|
| **GitHub repository** `Arnav-Shrivastava/notebarn` (a personal account, not an organization) | The code, issues, downloads (GitHub Releases), the update-check address inside installed apps, the build workflows, private vulnerability reports | If the account is deleted or locked, the repository and every download go with it. Installed apps keep working; they can no longer see new versions | [Transfer](#transfer-the-repository) it to a person or organization while the owner can still reach the account. Keep a clone and the last release's files elsewhere ([releasing.md](releasing.md#if-github-cannot-be-reached)) |
| **The update key** (private half in the repository's `release` environment and in the owner's encrypted offline backup; public half in `tauri.conf.json`) | Signing releases; checking an update, if installing is ever turned back on | With the backup lost, nobody can sign a release that installed apps would accept. v1.0 copies never install an update, so nothing breaks today | [releasing.md](releasing.md#back-up-the-update-key-once-today) is the backup procedure. A successor who has no backup makes a new key ([updater design](updater-design.md#if-the-update-key-is-lost-or-stolen)) and releases it by hand. Never publish a key; if one may have leaked, treat it as lost |
| **The `release` environment** and the rule that only `v*` tags can use it | Releasing | A release cannot be signed or published | A new owner sets it up again with the steps in [releasing.md](releasing.md#set-up-once) and runs `pnpm repo:settings` ([maintainers.md](maintainers.md)) |
| **The domain `notebarn.in`** | The website, the security mailbox, two addresses the app sends to third parties (a contact address for Unpaywall) | After it expires, the site and the mailboxes stop, and somebody else can register the name. Installed apps keep working; the privacy page, the guide and the security address are gone from the web. The repository's own README and `docs/` still read on GitHub | Find the registrar and the renewal date with `whois notebarn.in`; the owner records them privately. A successor renews it, or transfers the domain to their own registrar account, or lets it go and follows [the survival setup](#the-simplest-survival-setup) |
| **Cloudflare account**: DNS for `notebarn.in`, the Pages project `notebarn` (the website), Email Routing | Website hosting and the forwarding mailboxes (`hello@`, `security@`, `unpaywall@`, inbound only) | The site goes dark and mail to those addresses bounces. The DNS zone still points at Cloudflare's name servers until the domain is moved | The site is static files in `apps/landing`: any host can serve them. To move it: add the domain to the new account, create a Pages project from the repository (see [deploy-site.md](deploy-site.md)), move the three mail rules to the new owner's inbox, then change the name servers at the registrar |
| **The security mailbox route** (`security@notebarn.in`, forwarding to the owner's personal inbox) | Reports sent by email ([SECURITY.md](../SECURITY.md)) | If the owner stops reading that inbox, or the route breaks, reports are lost without a bounce | GitHub's private vulnerability reporting does not depend on any of this. A successor edits the route in Cloudflare Email Routing to their own address, then sends a test message from another account and checks it arrived |
| **GitHub private vulnerability reporting** | The other reporting route | Goes with the repository | Settings, Code security. `pnpm repo:settings` checks it is on |
| **GitHub Releases** | Every download, `SHA256SUMS`, the update manifest | Goes with the repository. Users who still have a copy of the installer can check it against a copy of the checksum | After each release, keep its files and `SHA256SUMS` somewhere else |
| **Fonts, the search model, citation styles and other third-party files** | Shipped inside the app and the repository | Nothing: they are copies, with their licenses in `THIRD_PARTY_LICENSES` | Nothing to do |

## Not here, because they do not exist

No server, database, user accounts, payment service, analytics or error reporting, and no AI service run by the project. The app's only network use is the optional lookups, the AI provider the person chose (with their own key) and the optional update check ([privacy page](https://notebarn.in/privacy), generated from the code).

## Transfer the repository

For the owner and the person taking over. A transfer keeps the issues, pull requests, stars, releases and settings, and **GitHub redirects the old address to the new one** (GitHub documents this for web and git addresses; open one release download link after the transfer to be sure it still works). That matters: the address of the releases page is written into every installed copy of the app.

1. **Agree it in an issue** or privately, and say what the new owner is taking on (this page).
2. The new owner creates an organization if they want one (free), and turns on two-factor authentication.
3. The owner opens Settings, General, Danger zone, **Transfer ownership**, and names the new owner.
4. **Never create a new repository named `notebarn` under the old owner afterwards.** That would end the redirect and break update checks and download links already printed in the wild.
5. The new owner: update `tools/repository.mjs` (owner and name) if the owner changed, run `pnpm check:addresses` and fix what it lists (links stay correct through the redirect, but should point at the new address), and release a new version so that installed apps learn the new address.
6. Re-create the `release` environment and its two secrets, run `node tools/repo-settings.mjs --apply`, and check the settings by hand ([maintainers.md](maintainers.md)).
7. Update `CODEOWNERS` and the maintainer list in [GOVERNANCE.md](../GOVERNANCE.md).

## The simplest survival setup

If the domain or the Cloudflare account ever goes away and nobody takes it over, the project can live on GitHub alone. It costs nothing and has nothing to renew.

1. **Downloads stay on GitHub Releases.** Nothing to do. The README and `INSTALL.md` already link there.
2. **Docs on GitHub, read in place.** The README, [INSTALL.md](../INSTALL.md), [SECURITY.md](../SECURITY.md), [GOVERNANCE.md](../GOVERNANCE.md) and everything in `docs/` are readable on GitHub with no site. For a first version, point the project's description (Settings, About) and any links at these.
3. **A website on GitHub Pages**, if you want one. The site in `apps/landing` is generated and committed, so it needs no build. Its links start with `/`, so it must be served from the top of a domain: either a custom domain, or a repository named `<owner>.github.io` that holds a copy of the folder. (As a project page at `<owner>.github.io/notebarn/` the links would break.) In Settings, Pages, choose **GitHub Actions** as the source and add a workflow like this one:

   ```yaml
   name: Publish the site
   on:
     workflow_dispatch:
   permissions:
     contents: read
     pages: write
     id-token: write
   jobs:
     publish:
       runs-on: ubuntu-latest
       environment: github-pages
       steps:
         - uses: actions/checkout@<pin to a commit>
         - uses: actions/upload-pages-artifact@<pin to a commit>
           with:
             path: apps/landing
         - uses: actions/deploy-pages@<pin to a commit>
   ```

   Pin each action to a commit, like the other workflows. The privacy page names `notebarn.in` addresses in a few places: after a move, change `SITE_URL` in `tools/site/config.mjs`, run `pnpm build:site` and `pnpm check:site`, and commit.
4. **Security reports** go through GitHub's private reporting only. Edit [SECURITY.md](../SECURITY.md) to remove the email address once the mailbox is gone.
5. **Say it in the README**: one line, with the date, that the website has moved or ended.

## For the founder

- **Today:** write down privately, and tell whoever you trust: where the encrypted key backup is, who knows its passphrase, which registrar holds the domain and when it renews, and which inbox the three mail rules forward to. None of that belongs in this repository.
- **Once a year:** check the renewal date, that the security route still arrives, and that `pnpm repo:settings` shows nothing missing.
- **When you stop looking:** archive the repository on GitHub (Settings, General, Danger zone), keep the domain until it expires, and say so in the README. An archived repository stays readable and its releases stay downloadable.
