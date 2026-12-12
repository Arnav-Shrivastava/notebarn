# How Notebarn is run

**Notebarn has no active maintainer, and its repository is archived.** The founder (`@Arnav-Shrivastava`) built it and owns the repository and the name, but does not review changes, answer anyone or make releases. See [the decision](docs/adr/0012-handoff.md). The code is released under GPL-3.0-or-later, so anyone may fork it and carry on.

## What this means

- **No issues or pull requests.** An archived repository can be read, forked and downloaded from, and nothing else.
- **No releases.** 1.0.0 is the last one. Version 1.0 does not update itself.
- **No security or conduct contact.** See [SECURITY.md](SECURITY.md).
- **Nothing is paid and nobody is on call.** There is no support contract, no account and no server run for the app.

## Carrying it on

Fork it. Change the product name, the icons and the app identifier before you publish ([TRADEMARK.md](TRADEMARK.md): saying "based on Notebarn" is fine; using the name as your own is not). [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) describe how the code was written, and [docs/handoff.md](docs/handoff.md) lists what the app depends on. Installed 1.0.0 copies look for new versions only in this repository, so they will not see a fork's releases.

**The license cannot be changed by one person.** Contributors keep their copyright, so it would need the consent of every one of them.
