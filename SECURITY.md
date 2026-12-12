# Security policy

**Notebarn is not actively developed and nobody is on call.** Read this before you report, so that your expectations match what can really be done ([GOVERNANCE.md](GOVERNANCE.md), [ADR 0012](docs/adr/0012-handoff.md)).

## Reporting a vulnerability

**Please do not open a public issue for a security problem.** Report it privately, in either way:

- On GitHub, open the repository's **Security** tab and choose **Report a vulnerability**. This is private to the maintainers and is the better route: it stays with the repository if it changes hands.
- Email **security@notebarn.in**. It is a forwarding address (Cloudflare Email Routing, inbound only) that reaches the owner of the repository; nobody can send mail from it. It works only while the website's domain is paid for ([docs/handoff.md](docs/handoff.md)).

Please include what an attacker could do, the steps or a file that shows it, the Notebarn version and your operating system. Do not send your own library, your API key or other people's data. A small made-up example is best.

## What to expect

- **This is best effort.** A report may be read within days, or not for weeks or months. There is **no promised time** to reply, to fix, or to release, because nobody can keep such a promise.
- **A fix may never come.** If no maintainer is active, the answer to a real problem may be only a published warning.
- **If you hear nothing for 30 days,** you may publish what you found, so that people can protect themselves. Please give notice in the report that you will, say what users should do, and do not publish other people's data. We would rather have a late report than a public one with no warning, and a published problem than a hidden one.
- We will credit you unless you prefer not. There is no paid bug bounty.

## Supported versions

There is no supported version. If a maintainer is active, a fix goes into the next release only. Version 1.0 does not update itself, so people have to look at the [release page](https://github.com/Arnav-Shrivastava/notebarn/releases) for newer versions ([INSTALL.md](INSTALL.md#update)).

## Scope

In scope: the desktop app, the browser extension and its local connection to the app, the files the app reads (PDFs, imports, export files, citation styles) and the way releases are built and published.

Out of scope: problems that need an attacker who already runs programs as you on your computer; the third-party services you choose to use (report those to them); and the static website, unless it can be used to give someone a tampered download.

## How Notebarn is designed

[docs/security.md](docs/security.md) says what is stored where and what leaves your computer. [docs/threat-model.md](docs/threat-model.md) lists the threats and how each is handled.
