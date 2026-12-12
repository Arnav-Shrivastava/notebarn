# Security policy

## Reporting a vulnerability

**Please do not open a public issue for a security problem.** Report it privately:

- Email **security@notebarn.in**. It is a forwarding address (Cloudflare Email Routing, inbound only) that reaches the maintainer; nobody can send mail from it. Or
- on GitHub, open the repository's **Security** tab and choose **Report a vulnerability**, if that button is there.

Please include what an attacker could do, the steps or a file that shows it, the Notebarn version and your operating system. Do not send your own library, your API key or other people's data. A small made-up example is best.

## What happens next

Notebarn is maintained by one person, so these are the times that can really be kept:

| Step | Within |
|---|---|
| We confirm we received your report | 14 days |
| We say what we found and how serious it is | 30 days |
| A fix, or a published workaround | we aim for 90 days |

If a fix needs longer, we will say so and why. Please give us those 90 days before publishing details. We will credit you in the release notes unless you prefer not. There is no paid bug bounty.

## Supported versions

Only the **latest release** gets security fixes. Until 1.0.0 is released, only the current `main` branch is supported.

## Scope

In scope: the desktop app, the browser extension and its local connection to the app, the files the app reads (PDFs, imports, export files, citation styles) and the way releases are built and published.

Out of scope: problems that need an attacker who already runs programs as you on your computer; the third-party services you choose to use (report those to them); and the static website, unless it can be used to give someone a tampered download.

## How Notebarn is designed

[docs/security.md](docs/security.md) says what is stored where and what leaves your computer. [docs/threat-model.md](docs/threat-model.md) lists the threats and how each is handled.
