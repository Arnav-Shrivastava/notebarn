# How Notebarn is run

Notebarn is a small project with one maintainer, its founder (see [CODEOWNERS](.github/CODEOWNERS)). This page says who decides what, so that nobody has to guess.

## Roles

| Role | What it means |
|---|---|
| User | Uses Notebarn. Reports bugs and suggests changes. |
| Contributor | Has had a change merged. |
| Maintainer | Reviews and merges changes, makes releases, handles security reports and conduct reports. |

## Decisions

- Most decisions are made in the open, in an issue or pull request.
- Maintainers try to agree. Where they cannot, the founder decides and says why.
- A decision that is hard to undo is written down as a decision record in `docs/adr/` or `docs/decisions/`.
- These need agreement in an issue before any code: a new network request, a change to what is sent to an AI provider, a change to the data format that older versions cannot read, and any change to the rules in [CONTRIBUTING.md](CONTRIBUTING.md).
- **The license cannot be changed by a maintainer alone.** Contributors keep their copyright, so it would need the consent of every one of them.

## Becoming a maintainer

A maintainer invites a contributor who has, over at least six months:

- had a good number of changes merged (about ten, or a few large ones), or done comparable work in review, testing, documentation or support;
- shown care for users' data and privacy;
- been kind to other people.

A new maintainer turns on two-factor authentication on GitHub, agrees to the code of conduct, and is added to this page's list and to CODEOWNERS in a pull request. You may also ask to be considered.

## Stepping down

A maintainer may step down at any time. One who has been inactive for twelve months is moved to emeritus, and can return by asking. A maintainer who breaks the code of conduct or puts users at risk can be removed by the others.

## If the project stops

The code is under the GPL, so anyone may continue it under a different name ([TRADEMARK.md](TRADEMARK.md)). If the maintainers stop, they will try to say so in the README.

## Current maintainers

- The founder (`@Arnav-Shrivastava`)
