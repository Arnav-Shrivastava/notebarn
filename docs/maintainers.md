# For maintainers

Settings and routines for whoever looks after the repository. How decisions are made is in [GOVERNANCE.md](../GOVERNANCE.md).

## Repository settings

Turn these on as soon as the repository is public. Several are free only for public repositories.

**By script.** `pnpm repo:settings` reads every setting below from GitHub (it needs the [GitHub CLI](https://cli.github.com), logged in as an administrator of the repository) and prints which are as this page asks. `node tools/repo-settings.mjs --apply` sets the ones that can safely be set by a script: conversation resolution, the rule that protects release tags, Dependabot alerts and security updates, private vulnerability reporting, the read-only workflow token and approval for first-time contributors. It never changes who may merge and never touches a secret. What it cannot decide is listed as "ASK" or "Decide" below. Run it again after any change to the repository's settings, or after the repository changes hands. The last run for this repository is recorded in [the tracker](open-source-tracker.md) (O8b-REQ-05).

### Branch protection for `main`

Settings, Rules, Rulesets (or Branches), for `main`:

- Require a pull request before merging, with **one approval** and review from Code Owners. While there is only one maintainer, nobody else can approve your own pull request: leave the approval count at 0 until there is a second one.
- Require status checks to pass, and require the branch to be up to date. Add the jobs of `.github/workflows/ci.yml` by name after they have run once.
- Require conversation resolution.
- **Block force pushes** and block deletion.
- Do not allow bypassing these rules. **Decide:** with `enforce_admins` off, the repository owner can merge without review. With it on and "review from Code Owners" required, a sole maintainer cannot merge their own pull request, because nobody else can approve it. While there is one maintainer, the owner may bypass; turn `enforce_admins` on when there is a second code owner.

Release tags (`v*`) are protected by a ruleset ("Release tags": no moves, no deletion, administrators may still create them), which the script sets.

### Discussions

Discussions are **off**. Turn them on (Settings, General, Features) only when someone will read them: an unanswered Discussions tab is worse than none. Questions go to issues (blank issues are allowed).

### Security

Settings, Code security:

- Dependency graph, **Dependabot alerts** and Dependabot security updates.
- **Secret scanning** and **push protection**.
- Private vulnerability reporting (SECURITY.md points people to it).

Settings, Actions, General:

- Require approval for workflows from first-time contributors.
- Give the workflow token read access only.
- Keep secrets in environments that need a maintainer's approval; a pull request from a fork must never get one. The only secrets are the update key and its password, in the `release` environment ([releasing.md](releasing.md)); `gh secret list` must show none at repository level.

Require two-factor authentication for every maintainer.

### Dependabot version updates

`.github/dependabot.yml` has version-update pull requests switched off (`open-pull-requests-limit: 0`). Raise the limit when CI can check them, and review each for license and maintenance before merging. Security updates are not affected by that limit.

### Continuous integration

`ci.yml` runs on every pull request. The slower workflows are started by hand ([ci-and-launch.md](ci-and-launch.md) says how to put full CI back). Standard runners are free for public repositories.

## Before every push

`pnpm check` runs the repository checks. Also scan for secrets:

```bash
gitleaks git . --config .gitleaks.toml
trufflehog git file://. --no-update --fail
```

`pnpm check:public` fails on a home folder, a personal mail address or a private host name. If it flags something real, replace it with a made-up value. If it was a secret, rotate it first: removing it from the code does not remove it from history.

## The first public repository

The public repository starts from a fresh history ([ADR 0010](adr/0010-open-source.md), decision 8). The earlier repository stays private as the archive and is not rewritten.

1. Merge everything meant for the public into `main`, and check that it is clean.
2. Rename the private repository (for example by adding `-private` to its name), then create a new **empty** repository named `notebarn`. Do not add a README or license on GitHub.
3. Make the one-commit export. Use your GitHub noreply address (GitHub, Settings, Emails):

   ```bash
   node tools/export-public.mjs --to ../notebarn-public.git --email "<id+login@users.noreply.github.com>"
   ```

   It changes nothing in this repository, and scans the result with gitleaks and trufflehog if they are installed.
4. From the new folder, push `main` to the new repository.
5. Turn on the settings above, then create the issues from `.github/starter-issues/`.
6. Never copy local files that git ignores (`.env*`, database exports) into the new repository.

## Releases

Cutting a release, the update key and what to do when GitHub is unreachable are in [releasing.md](releasing.md). Releases are not code-signed ([ADR 0011](adr/0011-unsigned-releases.md)). How people check a download is in [verifying-downloads.md](verifying-downloads.md).
