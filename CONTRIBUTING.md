# Contributing to Notebarn

Thank you for helping. This page says how to set up, how to propose a change and what a change needs before it can be merged.

## The rules a change cannot break

1. **Local first.** Everything except AI and online lookups works with the network off. No account, no server of ours.
2. **No data loss.** Never delete or overwrite a person's work without asking. Database migrations are append-only.
3. **Privacy.** No analytics, telemetry or trackers. A new network request needs agreement in an issue first.
4. **Nothing is paid.** Nothing in the app or the site asks anyone for money. AI uses the person's own key, and nothing is sent to a provider without their consent.
5. **Our own look.** Do not copy another product's logo, icons, wording or code.
6. **Accessible.** Keyboard reachable, visible focus, readable contrast, reduced motion respected.
7. **No secrets or personal data** in code, tests, fixtures, docs or commit messages. Test data is made up.

[AGENTS.md](AGENTS.md) says the same in more detail, with the code rules.

## Set up

Follow [Build it](README.md#build-it) in the README, then run the tests listed there. `pnpm install` also installs the git hooks: commit messages are checked, staged files are formatted, and a push runs `pnpm check` and the core tests.

## Pick something to work on

- Issues labelled **good first issue** are small and described. **help wanted** marks larger pieces.
- **Claim an issue** by commenting that you are taking it. If there is no news for 14 days, it is free for someone else; say so earlier if you stop.
- For anything larger than a fix, open an issue before you write code, so you do not build something that cannot be merged.

## Branches and commits

- Fork, and branch from `main`: `fix/<topic>`, `feat/<topic>` or `docs/<topic>`.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): short summary`, in the imperative, lower case, no period. The types and scopes are in `commitlint.config.js`; the scope may be left out.
- One logical change per commit.
- **Sign off every commit** with `git commit -s`. The `Signed-off-by` line certifies the [Developer Certificate of Origin](https://developercertificate.org/): you wrote the change, or have the right to submit it, under this project's license. There is no contributor license agreement, and you keep your copyright.
- Contributions are accepted under GPL-3.0-or-later. A new source file starts with the two SPDX lines other files have (`node tools/license-headers.mjs --write` adds them).

## What a pull request needs

- **Tests** for every change in behaviour, and `pnpm check` passing. A bug fix comes with a test that fails without it.
- **Your own check in the running app**, with the operating system you used. Tests with a mock backend have missed real defects before.
- **Docs** updated where behaviour changes.
- **New dependencies**: avoid them if the platform or an existing package will do. Otherwise give the name, license, maintenance state and reason, add it to `docs/license-audit.md`, pin the version, commit the lockfile and run `pnpm notices`. The license must be compatible with GPL-3.0-or-later.
- Sentence-case interface text; buttons say what they do. New text goes in `apps/desktop/src/locales/en.ts`.

Fill in the pull request template.

## AI-assisted contributions

You may use AI tools. These rules apply to what you send:

- **You are the author.** You understand every line, can explain why it is there, and answer review comments yourself.
- **You tested it.** Run it and try it. Output that only looks right is not enough.
- **You are responsible** for its license and origin. Your sign-off means the same for generated code as for code you typed.
- **Say so** in the pull request template.
- **No unreviewed bulk work.** Do not open many generated pull requests or issues. They will be closed.

Do not paste another person's data, a secret or a private security report into an AI tool.

## Review

- **There is no active maintainer** ([GOVERNANCE.md](GOVERNANCE.md)). A pull request may wait a long time, or never be reviewed. If you need the change soon, a fork is the faster route. Work on a pull request is not wasted: the next maintainer, or another fork, can build on it.
- If someone takes the project over: small pull requests are easier to review, and a review may ask for changes or decline one that does not fit, saying why.
- When there is a maintainer, they merge. Please do not force-push once review has started; add commits instead.

## Reporting problems

Use the issue templates for bugs and ideas. **Security problems are reported privately**, as [SECURITY.md](SECURITY.md) says.

## Conduct

Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md).
