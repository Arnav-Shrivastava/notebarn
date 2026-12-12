> **ARCHIVED, NOT USED (2026-12-09).** Notebarn is open source and **nothing is paid** (`docs/adr/0010-open-source.md`). It runs no server for the app and has no accounts, plans or hosted AI. This document describes sending transactional email from the hosted service. That code was removed in stage O1 and is recoverable from the tag `archive/hosted-api`. Kept as a record of the decisions; do not follow it as instructions. Moved from `docs/email-deliverability.md`.

# Email: sending, deliverability and swapping the provider

> **Descoped on 2026-12-09 (`docs/adr/0010-open-source.md`):** nothing is paid, so this hosted part of Notebarn (accounts, billing, hosted AI, the admin panel or the API) is removed in stage O1 (see `docs/open-source-tracker.md`). Kept only as a historical record; do not build from it.

All account and billing email goes through one interface, `Mailer` (`apps/api/src/mail/`). This document is the plan for getting those messages into inboxes, and for changing the provider later.

Status: Phase 5, prompt 5.3. The code is built and tested. **Nothing here has been sent from staging yet**: the sending domain does not exist until the founder creates it (F-7). The seed-test results table at the end is empty on purpose.

## What exists

| Piece | Where | Notes |
|---|---|---|
| `Mailer` interface | `src/mail/mailer.ts` | `send({ to, template, data, idempotencyKey })` returns `{ ok: true, messageId }` or `{ ok: false, error }` with a typed error (`suppressed`, `rejected`, `transient`, `unavailable`). It does not throw. |
| `CloudflareEmailMailer` | `src/mail/cloudflare-mailer.ts` | Calls the Workers `send_email` binding `EMAIL`. Maps Cloudflare's error codes to the typed errors. |
| `LocalMailer` | `src/mail/local-mailer.ts` | Keeps messages in memory (tests) and, in local development, prints them so a sign-up can be finished by hand. Refuses to be built in staging or production. |
| `ReliableMailer` | `src/mail/reliable-mailer.ts` | Wraps either: idempotency per key (D1 `mail_message`), suppression (D1 `mail_suppression`), retry with backoff. |
| Templates | `src/mail/templates.ts` | Pure functions, own wording, sentence case, plain-text and HTML parts. Eleven: verify email, reset password, two-step verification on, new sign-in, device signed out, account deletion requested, account deleted, payment receipt, payment failed, subscription cancelled, subscription ended. |
| Factory | `src/mail/index.ts` | Local: `LocalMailer`. Staging and production: `CloudflareEmailMailer` when the `EMAIL` binding and `MAIL_FROM` are set, otherwise "not set up" (logged without any address, and the call reports `unavailable`). |

A test (`test/node/mail-import-guard.test.ts`) fails if any file outside `src/mail/` touches the email binding or a concrete mailer.

### Who sends what

| Message | Sent by |
|---|---|
| verify email, reset password | Better Auth hooks (`src/auth/create-auth.ts`) |
| two-step verification on | a Better Auth after-hook on `/two-factor/verify-totp`, only when a session exists and the account did not have it before (a code used at sign-in sends nothing) |
| new sign-in | the desktop token exchange (`routes/desktop.ts`) |
| device signed out | the device revoke route (`routes/account.ts`) |
| account deletion requested and completed | 5.9 |
| receipt, payment failed, cancelled, ended | 5.11 |

### What it does and does not do

- **Idempotent.** A message is keyed (for example `verify-email:<user>:<minute>`). A retried or double-clicked request with the same key never sends twice, even when requests race (tested with three at once). Failed sends can be retried with the same key.
- **Retries.** A transient failure (service temporarily unavailable, a rate or daily limit, onboarding not finished, or a failed call with no code) is retried up to three times with 0, 250 and 1,000 ms between attempts. A refusal that will not change (validation, recipient or sender problems) is not retried.
- **Suppression.** `ReliableMailer.suppress(address, reason)` records an address that bounced or complained (only a hash is stored). Security notices still reach it; billing notices do not.
- **No content in logs or tables.** A log line holds the template id, status, message id and a salted hash of the recipient. D1 holds the same hash. The address, the link and the message are never stored or logged (tested).
- **No tracking.** No remote images, no pixels, no link rewriting, no `<script>`, no styles loaded from elsewhere. Links in a message are the exact link given, and only `http` or `https` links are inserted.

### Retry later, and bounce intake (built and checked on staging, 2026-11-30 India time)

1. **Retry through a Queue** (5.3 R3). A notice on the allow-list in `src/mail/retry.ts` that still fails with a temporary error after the three quick tries is put on `notebarn-mail-retry-<environment>` and sent again after 1 minute, 5 minutes, 30 minutes and 2 hours, then dropped. The same idempotency key is used, so it never sends twice. Security notices with one-time links, and the student code, are never queued. Details and setup: `docs/ops.md`, "Mail queues". **Seen live:** a notice put on the queue by hand was sent by the consumer; the same message again sent no second email; a `verify-email` job was refused (`invalid`). **Not seen live:** a real temporary Cloudflare failure, which cannot be caused safely, so that step is covered by tests only.
2. **Bounce and complaint intake** (5.3 R3, "if the service reports them"). Cloudflare Email Service publishes sending events to a Queue through an event subscription. The Worker reads them from `notebarn-mail-events-<environment>`: a **hard** bounce (`cf.email.sending.message.bounced`) or a complaint (`...complained`) calls `suppress()`; a soft bounce, a deferral, a delivery and anything unknown are ignored. **Seen live:** events are published for ordinary customer addresses, not only for verified destination addresses (a delivery event for a `+` Gmail address, and a bounce for a Gmail address that does not exist put its hash on the suppression list). The subscription is created in the dashboard, not with `wrangler` (see `docs/ops.md`).
3. **Template snapshots.** The prompt asks for snapshot tests. The tests assert the structure and safety of each message instead (subjects, both parts present, help line, links unchanged and escaped, nothing remote). Exact-text snapshots would be added once the copy is approved.

## What the founder creates (F-7)

Nothing below is done by the agent, and no value goes into the repository.

1. In Cloudflare, turn on Email Service sending for a **sending domain of its own**. Default `mail.example`, separate from `hello@notebarn.in`, which already uses Email Routing (its MX and SPF records stay as they are).
2. Create the records Email Service lists for that domain: SPF (`TXT`), DKIM, and the bounce or return-path record. Use exactly the names and values the dashboard shows; they are not repeated here because they are generated per domain.
3. Add a `_dmarc.notebarn.in` `TXT` record. Start with `v=DMARC1; p=none; rua=mailto:<an address you read>` so reports arrive without any mail being refused. After two weeks of clean reports (all legitimate mail passing SPF or DKIM aligned), move to `p=quarantine`, and later to `p=reject` if you want.
4. Put the sender address on the domain in `apps/api/wrangler.jsonc` as `MAIL_FROM` for staging and production, for example `noreply@mail.example` (a plain variable, not a secret). Optionally restrict the binding with `allowed_sender_addresses`.
5. Deploy to staging and run the seed test below.

Cloudflare's current documentation (pages dated 2026-10-15 and 2026-11-17, read 2026-11-22) describes the `send_email` binding, its restrictions and its error codes. **None of them states whether Email Service is still in beta or generally available, or what it costs.** Check both in the dashboard before relying on it for launch (audit C-3.1).

## DNS status for `mail.example` (checked 2026-11-22)

Looked up in public DNS through 1.1.1.1 and 8.8.8.8 by the agent after the founder created the records. Values are not copied here.

| Record | Name | Result |
|---|---|---|
| DKIM | `cf-bounce._domainkey.mail.example` | present (`v=DKIM1; h=sha256; k=rsa`) |
| SPF | `cf-bounce.mail.example` | present: `v=spf1 include:_spf.mx.cloudflare.net ~all` |
| Bounce MX | `cf-bounce.mail.example` | present: three `*.mx.cloudflare.net` servers |
| DMARC | `_dmarc.mail.example` | present: `v=DMARC1; p=none; rua=mailto:hello@notebarn.in;` |

`cf2024-1._domainkey.notebarn.in` on the main domain belongs to the existing `hello@` Email Routing, not to sending. The DMARC report address is on `notebarn.in` on purpose: a report address on another domain (for example Gmail) needs permission from that domain, so many receivers would send no reports. `MAIL_FROM` for staging is `noreply@mail.example`. Not yet recorded: the Email Service dashboard status for the domain, and any real send.

## Seed test (founder, after F-7)

Send the real messages from staging to at least one Gmail and one Outlook address (use your own). For each message:

1. Open the message's original headers ("Show original" in Gmail, "View message source" in Outlook).
2. Check `Authentication-Results` says `spf=pass`, `dkim=pass` and `dmarc=pass`.
3. Check the message is in the inbox, not spam or promotions, and that both the plain-text and HTML parts read well.
4. Record the result below with the date, mailbox provider, template and the three results.

| Date | Mailbox | Template | SPF | DKIM | DMARC | Lands in | Who |
|---|---|---|---|---|---|---|---|
| 2026-11-22 | Gmail | verify-email (sign-up) | pass (IP 104.30.16.88) | pass (`d=mail.example`) | pass | arrived, folder not stated | founder, staging |
| 2026-11-22 | Gmail | reset-password | pass | pass (`d=mail.example`) | pass | arrived, folder not stated | founder, staging |
| 2026-11-30 | Gmail | production message (template not stated) | pass (IP 104.30.16.88) | pass (`d=mail.example`) | pass | arrived, folder not stated | founder, production |
| | Outlook | | | | | | |

## Local development

Run `pnpm --filter @notebarn/api dev`. In local development the mailer prints each message as a JSON line in the `wrangler dev` output, including the link, so a sign-up or a reset can be finished by hand. That is the only place a link is ever printed, and `LocalMailer` refuses to exist anywhere else. Cloudflare's local simulator for the `send_email` binding also saves message bodies to files when that binding is configured; the local environment here does not configure it.

## Swapping the provider

1. Write a class that implements `Mailer` (one method, `send`, returning a `MailResult` and never throwing) in `src/mail/`. Render with `renderTemplate` so every provider sends the same copy.
2. Map the provider's errors to the four error kinds. Put the mapping next to the class and test it the way `mapSendError` is tested.
3. Add it to the contract test list in `test/workers/mail.test.ts`; the same checks run against every implementation.
4. Change the choice in `createMailer` (`src/mail/index.ts`). Nothing outside `src/mail/` changes, and the import guard keeps it that way.
5. Re-do the DNS records for the new provider and the seed test.
