# How Notebarn is run

**Notebarn has no active maintainer.** The founder (`@Arnav-Shrivastava`) built it, owns the repository and the name, and is not reviewing changes, answering issues or making releases. See [the decision](docs/adr/0012-handoff.md). The code is released under GPL-3.0-or-later, so anyone may fork it and carry on. This page says what that means, so that nobody has to guess.

## What to expect

- **Issues** may never be answered. Opening one is still useful to others who hit the same thing.
- **Pull requests** may never be reviewed or merged. If there is no maintainer when you open one, it stays open. A fork is the faster route if you need the change.
- **Releases** are not promised. The last one is the last one until a maintainer makes another. Version 1.0 does not update itself: [INSTALL.md](INSTALL.md#update) says how to look for a newer version.
- **Security reports** are best effort: [SECURITY.md](SECURITY.md).
- **Nothing is paid and nobody is on call.** There is no support contract, no account and no server run for the app.

## Roles

| Role | What it means |
|---|---|
| User | Uses Notebarn. Reports bugs and suggests changes. |
| Contributor | Has had a change merged. |
| Maintainer | Can merge changes and make releases, and takes on handling security and conduct reports. There is none at the moment. |
| Owner | Owns the GitHub repository, the website domain and the update key. Today the founder; see [docs/handoff.md](docs/handoff.md) for how that passes on. |

## Becoming a maintainer

Nobody is waiting to invite you, so you ask:

1. Do the work first. Over a few months, get changes merged (to your own fork is fine, and keep them small), or do comparable work in testing, documentation or helping other users. Care for people's data and privacy is the main thing we look for.
2. Open an issue titled **Maintainer request**. Say what you did, link it, and say what you would look after. Say whether you want to be one of several or to take over the project.
3. The owner may add you as a maintainer, or transfer the repository to you or to an organization you set up. [docs/handoff.md](docs/handoff.md) has the steps for both and what you are taking on (the website, the domain, the security mailbox and the update key). The owner decides, and decides case by case. Silence does not mean no.
4. A new maintainer turns on two-factor authentication on GitHub, agrees to the [code of conduct](CODE_OF_CONDUCT.md), and is added here and to [CODEOWNERS](.github/CODEOWNERS) in a pull request.

If the owner cannot be reached for a long time, the answer is a fork under a different name ([TRADEMARK.md](TRADEMARK.md): saying "based on Notebarn" is fine; using the name as your own is not).

## Decisions

- Decisions are made in the open, in an issue or pull request.
- These need agreement in an issue before any code: a new network request, a change to what is sent to an AI provider, a change to the data format that older versions cannot read, and any change to the rules in [CONTRIBUTING.md](CONTRIBUTING.md) or [AGENTS.md](AGENTS.md).
- A decision that is hard to undo is written down as a decision record in `docs/adr/` or `docs/decisions/`.
- **The license cannot be changed by a maintainer alone.** Contributors keep their copyright, so it would need the consent of every one of them.

## Unmaintained pull requests

- A maintainer, when there is one, may review a pull request that has waited, and may merge it if it follows [CONTRIBUTING.md](CONTRIBUTING.md) and its checks pass.
- A pull request that its author has not answered for 90 days after a review may be closed with thanks. Closing is never a judgement of the work, and a closed pull request can be reopened.
- A pull request nobody has reviewed is **not** closed for that reason. It stays open, so that the next maintainer finds it.
- Anyone may build on an open pull request in their own fork, with credit, under the license of the project.

## Stepping down

A maintainer may step down at any time and should say so in an issue. One who has been inactive for twelve months is moved to emeritus and can return by asking. A maintainer who breaks the code of conduct or puts users at risk can be removed by the others, or by the owner.

## If the project stops for good

Say so in the README, archive the repository on GitHub (it stays readable, and releases stay downloadable), and keep the last release's files and checksums somewhere else ([docs/handoff.md](docs/handoff.md) says how). Because the code is open, someone else can continue it.

## Current maintainers

None are active. The owner is the founder (`@Arnav-Shrivastava`).
