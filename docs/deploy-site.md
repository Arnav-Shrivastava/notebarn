# Deploying the website

The website is static files in `apps/landing`, published by **Cloudflare Pages**. It replaces the older runbook, [deploy-landing.md](deploy-landing.md), which is kept only as history. This page was written in stage O8 from what the Cloudflare project and the GitHub repository really were on **2026-12-12**; the checks were read-only.

For the person who has to deploy or roll back, the [maintainer checklist](#maintainer-checklist) at the end is one page.

## How the site is deployed today

| | |
|---|---|
| Hosting | Cloudflare Pages, project **`notebarn`** (the old runbook calls it `notebarn-landing`; that name is not used) |
| Addresses | `notebarn.in` (the custom domain, active) and the project's default `<project>.pages.dev` address |
| Source | Git integration with the GitHub repository of this project |
| Production branch | `main` |
| Build command | none: the files in the repository are published as they are |
| Build output directory | `apps/landing` |
| Environment variables | none, in production or in preview |
| Analytics | none (web analytics is off) |
| Preview deployments | on, for every branch of the connected repository; a comment is added to pull requests |
| Email | Cloudflare Email Routing on `notebarn.in`, inbound only. The rule `hello@` exists. `security@` is [still to be created](#security-address) |
| Workers, routes, queues, databases | none for Notebarn. The account has one Worker that is not part of this project and is not touched here |

Nothing in the repository holds a Cloudflare token, an account identifier or a project identifier, and nothing here should.

## What is published

The site is **generated, and the generated files are committed**. That is why Pages needs no build command: a deployment is a copy of `apps/landing`.

| Command | What it does |
|---|---|
| `pnpm guide:screenshots --target app --exe <notebarn.exe>` | Takes the real screenshots (see [guide-screenshots.md](guide-screenshots.md)) |
| `pnpm build:site-images` | Makes the small AVIF, WebP and PNG pictures in `apps/landing/assets/guide` from the screenshots |
| `pnpm build:site` | Writes the pages, the search index, the sitemap and [legal/privacy-claims.md](legal/privacy-claims.md) |
| `pnpm check:site` | Fails if a committed page is out of date, a link or picture is broken, a page loads anything from another site, a picture has no alt text, a page mentions a price or asks for an email address, or a page is over the picture budget |
| `pnpm check:site-weight` | Opens the pages at a phone size in a browser and measures what is downloaded |
| `pnpm dev:landing` | Serves the folder on this computer to look at it |

Where the words come from: the guide from `packages/guide-content` (the same files the Help window of the app reads), the download page from `README.md` and `INSTALL.md`, the security page from `SECURITY.md`, the trademark text from `TRADEMARK.md`, and the privacy page from the app's own host list and `tools/site/privacy-claims.mjs`. A page never repeats a sentence from another file by hand.

### Picture budget

- Pictures are AVIF with a WebP and a PNG fallback, 640 and 1200 pixels wide, with width and height set, lazy below the first picture of a page.
- A guide page may load at most **400 KB of pictures on a phone** and **1000 KB on a wide screen** (the light picture; the dark picture is not fetched unless the visitor's theme is dark). The limits are `IMAGE_BUDGET_PHONE_KB` and `IMAGE_BUDGET_DESKTOP_KB` in `tools/site/config.mjs`, and `pnpm check:site` enforces them from the file sizes.
- `pnpm check:site-weight` measures the real transfer on a 390-pixel-wide screen and fails over the same budget plus a fixed allowance for the page, style and script.
- The pictures are committed files. They add to the repository's size on each regeneration; regenerate them only when the app's screens change.

## Who may deploy, and from where

### Production only from `main`

1. In Pages, **Settings, Builds, Production branch** is `main` (it is today).
2. `main` must only change by a pull request that the maintainer merges. When the repository is public, set this once with the GitHub CLI, as the maintainer:

   ```
   gh api -X PUT repos/<owner>/<repo>/branches/main/protection --input - <<'JSON'
   {
     "required_status_checks": null,
     "enforce_admins": false,
     "required_pull_request_reviews": { "required_approving_review_count": 0, "require_code_owner_reviews": true },
     "restrictions": null,
     "allow_force_pushes": false,
     "allow_deletions": false
   }
   JSON
   ```

   `.github/CODEOWNERS` names the maintainer for every file, so a pull request needs the maintainer's review. The repository's Actions minutes are limited, so the checks are not required status checks; the maintainer runs `pnpm check` locally (see [CONTRIBUTING.md](../CONTRIBUTING.md)). On 2026-12-12 the old private repository had no branch protection and no rulesets; GitHub does not offer protection on a private repository of this kind. The command above was run on the public repository the same day, and a read-back showed `main` protected (pull request with code-owner review, no force pushes, no deletion). The maintainer can still merge as an administrator.
3. Do not give anyone else write access. Contributors work from forks.

### Previews, and fork pull requests

- Pages builds a preview for each branch **of the connected repository**. It does **not** build one for a pull request from a fork, and it never runs code from a fork. A fork's change to the site is only seen after the maintainer pushes it to a branch of the repository, or merges it.
- Preview addresses (`<branch>.<project>.pages.dev`) are public to anyone who knows them. They hold only the same public files as the repository, so nothing secret is exposed. If you would rather keep them private, protect them with Cloudflare Access: **Zero Trust, Access, Applications, Add, Self-hosted**, domain `*.<project>.pages.dev`, policy "emails: the maintainer". Do not protect `notebarn.in` itself. Access is not set up today.
- To restrict previews to chosen branches: **Settings, Builds, Branch control** for previews, set to "Custom branches". Today it is "All".

### No secrets in the repository or the build

- There is no build step on Cloudflare, so there is no build secret.
- Nothing in the repository contains a token, an account id or a project id. `gitleaks` runs before every push ([secret-scan-report.md](secret-scan-report.md)).
- The site needs no GitHub Action to deploy: the Git integration does it. If an Action is ever added, its Cloudflare token must be a **Pages: Edit** token for one project only, stored as an environment secret on an environment limited to `main` and to tags, and the workflow must never run on `pull_request` events from forks (which cannot read secrets anyway), nor `pull_request_target` with a checkout of the fork.

## When the repository becomes public

- **Making the existing repository public** does not disconnect Cloudflare. Nothing needs to be done on the Pages side. Then protect `main` as above.
- **Publishing a fresh-history repository instead** (a new repository with a cleaned history) needs the project reconnected:
  1. In Pages, **Settings, Builds, Git repository**: disconnect the old repository and connect the new one, then select it. (If the dashboard offers no "change", create a second Pages project from the new repository with the same output directory, deploy it, then move the `notebarn.in` custom domain to it.)
  2. Confirm **Production branch** `main`, **Build command** empty, **Build output directory** `apps/landing`, no environment variables.
  3. Run one deployment from the new repository: push a commit to `main`, or **Deployments, Retry**.
  4. Open the project's default `pages.dev` address, check the home page, the guide and the privacy page.
  5. Only then archive or delete the old repository. Until step 3 has worked, rollback is available (see the checklist).
  6. Update `REPO_URL` in `tools/site/config.mjs` if the owner or name changed, then run `pnpm build:site`. The address appears on every page, and in the README and `INSTALL.md`.

  **Done on 2026-12-12** (the earlier private repository was renamed, a new public `notebarn` got a one-commit history, and the Pages project was reconnected to it). The owner and name of the public repository are the ones the site already used, so `REPO_URL` did not change. Read-only check afterwards (the list of Pages deployments): a Production deployment from `main` of the new repository, and `notebarn.in` serving it. The three earlier deployments after the rename, made while the project was still connected to the old repository, show "Failure"; they are history and are not served.

  **Checked again in stage O8b (2026-12-12, `wrangler pages deployment list` and the live site).** There is one Pages project, `notebarn`, so there was no second project to keep or delete: it was reconnected, not copied. Its newest Production deployment is from `main` at `00a019a`, the tip of this repository at that time, and its newest Preview deployment is for the branch `docs/close-out-o8` of this repository. A Pages project has one Git source, so deployments from this repository show that the earlier repository is no longer connected. The last deployments that came from the earlier repository are marked "Failure" and are not served. The live site answers 200 for `/`, `/download`, `/privacy`, `/notice`, `/security`, `/guide/`, `/guide/faq` and the search index, 404 for an unknown address, sends the content security policy and `X-Frame-Options: DENY`, and every repository link on the download page names this repository. **Not read by a script:** the project's Git settings page (a script that reads the stored Cloudflare login was refused, rightly), so the production branch and build settings in the table above are as recorded on 2026-12-12 morning. The maintainer should look at Settings, Builds, once and confirm: Git repository this one, production branch `main`, no build command, output `apps/landing`. Then, on GitHub (Settings, Applications, the Cloudflare app, Configure), limit the app's repository access to this repository only.

  **Email address obfuscation:** on the live domain Cloudflare rewrites every email address in the HTML into a small script that decodes it in the browser (the setting is under the zone's Scrape Shield). The preview addresses (`pages.dev`) are not rewritten. The page still works, but a visitor with scripts off sees "[email protected]" instead of the address. Switch the setting off if the addresses should always be readable; the content security policy already allows the script because it is served from the same address.

## Leftovers of the app's old server side

The app has no server now ([ADR 0010](adr/0010-open-source.md), [infra-teardown.md](infra-teardown.md)). The website project is separate, and on 2026-12-12 it was already clean:

- [x] The Pages project has **no environment variables, secrets or bindings**.
- [x] The only Pages custom domain is `notebarn.in`; there is **no `account.` or `account-staging.`** hostname on Pages or on Workers.
- [x] There are no Notebarn Workers or routes in the account.
- [x] **DNS records.** The access used for the read-only checks could not read DNS, so the maintainer checked the `notebarn.in` zone by hand on 2026-12-12: no record for `account`, `account-staging`, `api`, `admin` or `releases` exists. Keep the records for the site itself and for Email Routing (infra-teardown step 12).
- [ ] Keep the domain and Email Routing. Do not delete them in the teardown.

The `account.` Workers, queues, databases and storage in the other checklist belong to the old service, not to the website; follow [infra-teardown.md](infra-teardown.md) for them.

### Security address

The security page and `SECURITY.md` say to write to `security@notebarn.in`. The maintainer created the `security@` rule on 2026-12-12 (Email, Email Routing, Routing rules, Create address, action "Send to an email", a verified address), next to the existing `hello@` rule. Email Routing is inbound only, so nobody can send mail as either address. Test it after any change to the destination: send a message from another account and check that it arrives.

## Maintainer checklist

**Who can deploy the site?** Only whoever can push to `main` of the repository (the maintainer) and whoever can log in to the Cloudflare account. Pull requests from forks cannot deploy anything.

**To change the site**
1. Edit the source (`packages/guide-content`, `tools/site`, `README.md`, `INSTALL.md`, `SECURITY.md`, `TRADEMARK.md`, or the app's host list).
2. `pnpm build:site`, then `pnpm check:site` (and `pnpm build:site-images` if pictures changed).
3. Commit the source **and** the generated files in `apps/landing`. Open a pull request.
4. Look at the preview for the branch. Merge to `main`: Cloudflare publishes it within a minute or two.

**To roll back**
1. Cloudflare dashboard, **Workers & Pages, notebarn, Deployments**.
2. Find the last good **Production** deployment, open its menu and choose **Rollback to this deployment**.
3. Then fix the problem on a branch. A rollback does not change the repository; the next merge to `main` deploys again.

**If the site shows something it should not**: roll back first, then work out why. If private information was published, treat it as a leak: remove it, rotate anything secret, and see [SECURITY.md](../SECURITY.md).

**Never**: put a token or id in the repository; add an analytics script, font service or any other third-party request to a page (`pnpm check:site` fails on it); show a price, or ask for an email address in a form.
