> **ARCHIVED, NOT USED (2026-12-09).** Notebarn is open source and **nothing is paid** (`docs/adr/0010-open-source.md`). It runs no server for the app and has no accounts, plans or hosted AI. This document describes account export and deletion of the hosted service. That code was removed in stage O1 and is recoverable from the tag `archive/hosted-api`. Kept as a record of the decisions; do not follow it as instructions. Moved from `docs/account-data.md`.

# Account data: deletion and export

> **Descoped on 2026-12-09 (`docs/adr/0010-open-source.md`):** nothing is paid, so this hosted part of Notebarn (accounts, billing, hosted AI, the admin panel or the API) is removed in stage O1 (see `docs/open-source-tracker.md`). Kept only as a historical record; do not build from it.

Prompt 5.9. A person can delete their Notebarn account and download everything the server holds about them, from the account page and from the desktop settings. **The server never holds library content** (ADR 0009, ADR 0010): it holds account, sign-in, device, plan, billing and AI-usage data only, so deleting an account never touches the library on any computer, and the export file does not contain the library either (the app's own export under Settings, Import & export covers that).

**This is not legal advice.** What is kept after deletion, and for how long, is a legal question (F-11, which moves to Phase 9). This document records the defaults of proposals P-16 and P-17 and says so wherever it matters. The legal review stays open until Phase 9 records it.

## What is stored where

All server data is in one D1 database per environment. There is no R2, no Durable Object and no file store. The registry (`apps/api/src/account/registry.ts`) is the single list: one entry for each table, giving how rows are tied to a person, what deletion does, and what the export includes. A test lists the live tables (`sqlite_master`) and fails if one has no entry, so a table added by a later prompt (billing in 5.11 adds subscription, payment, webhook, student-verification and AI-usage tables) cannot ship without a deletion rule and an export rule.

| Table | Tied to a person by | After deletion | Why | In the export as |
|---|---|---|---|---|
| `user` | `id` | deleted (last) | the account | `account` (address, name, verified, 2FA on, created) |
| `session` | `user_id` | deleted | sign-in sessions | `sessions` (dates, computer id, address and browser of the sign-in; never the token) |
| `device` | `user_id` | deleted | signed-in computers | `devices` |
| `desktop_login_code` | `user_id` | deleted | one-time sign-in hand-offs | `desktopSignIns` (computer name and times; never the code or challenge) |
| `account` | `user_id` | deleted | ways to sign in | `signInMethods` (names and dates; never a password hash or provider token) |
| `passkey` | `user_id` | deleted | passkeys | `passkeys` (names and dates; never the keys) |
| `two_factor` | `user_id` | deleted | two-step verification | `twoFactor` (whether it is on; never the secret or backup codes) |
| `verification` | `value` (user id) or `identifier` (address) | deleted | pending one-time tokens | `pendingEmailRequests` (a count only) |
| `entitlement` | `user_id` | deleted | the plan and its dates | `plan` |
| `subscription` | `user_id` | deleted | the Razorpay subscription | `subscriptions` (plan, interval, status, dates) |
| `billing_event` | `user_id`, `razorpay_subscription_id` | deleted | the record that makes a replayed webhook a no-op; ids, times and a hash, never the body | `billingEvents` (type, time, outcome) |
| `payment` | `user_id` | **anonymised** (the row stays, `user_id` becomes `deleted`, the subscription link is cleared) | accounting (P-16) | `payments` (id, amount, status, dates) |
| `student_verification` | `user_id` | deleted (with the code emails to a school address) | the student check; only the domain is stored | `studentChecks` (domain, status, dates) |
| `billing_profile` | `user_id` | deleted | a place for a GSTIN later; nothing writes it | `billingProfile` |
| `ai_usage_period` | `user_id` | deleted | hosted AI spend against the cap (written from Phase 6) | `aiUsageByMonth` (totals only) |
| `ai_usage_ledger` | `user_id` | deleted | one row per hosted call: feature, model, tokens, cost, time, request id and outcome (`ok`, or `expired` for a call charged unseen); never a prompt or an answer (written from Phase 6) | `aiUsage` |
| `ai_reservation` | `user_id` | deleted | the money held for one hosted call while it runs, then settled, refunded or expired; no prompt or answer (6.2) | `aiReservationsByMonth` (counts per month and state) |
| `ai_control` | `user_id` | deleted (the person's own block; the global switch row is not about a person and stays) | the AI kill switch: a global on/off row and one row per blocked person; only `src/ai/control.ts` touches it (`docs/admin.md`) | `aiAccess` (blocked or not, and the reason) |
| `workspace` | `owner_user_id` | deleted | an unused placeholder for the dropped sync hub (P-21) | `workspaces` |
| `mail_message` | `recipient_hash` | deleted | the record that stops an email being sent twice | `emailsSent` (template, status and time) |
| `mail_suppression` | `recipient_hash` | deleted | an address that bounced | `emailSuppression` |
| `account_export` | `user_id` | deleted | emailed download links | `exportRequests` |
| `account_deletion` | `user_id` | deleted (with the user) | the deletion request itself | `deletionRequests` |
| `audit_event` | `actor`, `target` | **kept** | append-only security log (P-17) | `securityEvents` |
| `rate_limit` | none | exempt | hashed network address and route with a counter that expires within a minute; no account, email or user id | not included |

`mail_message` and `mail_suppression` keep a salted hash of the address, not the address. The hash uses `LOG_HASH_SALT`: **if that secret is ever changed, rows written under the old salt can no longer be found by a deletion or an export.** Do not change it without moving those rows first.

### What stays after deletion, and for how long

- **The security log (`audit_event`).** Rows hold opaque ids (a user id, a computer id, a deletion id) and never an email address or a name; a test checks the log for the address and name after a deletion. Once the user row is gone the id points at no one. Kept without a time limit as the default of P-17. Alternative if the lawyer prefers: delete the rows for the user, which weakens the log.
- **Payment records (`payment`).** Billing (5.11) writes them. As P-16 says, a deleted account's payment rows stay for accounting with the person removed: `user_id` becomes `deleted` and the link to the subscription is cleared, so what remains is a Razorpay payment id, an amount, a currency, a status and dates, with no name, email or account. **How long they are kept is not decided here.** The founder confirms it with a lawyer or accountant in Phase 9 (F-11). Deleting an account first cancels its Razorpay subscriptions at once and never refunds automatically (`docs/billing.md`).
- **Backups.** The daily D1 export (5.14, `docs/ops.md`) holds every table as it was when it was taken, so it holds account and billing data. It is stored in a private R2 bucket as `backups/d1/<environment>/<date>.sql`: 30 daily copies and 12 monthly ones (the 1st of each of the last twelve months). Under P-16 a deleted account therefore leaves the backups **after at most 12 months**, when the last monthly copy that held it is removed. A deletion does not rewrite old backups. Restoring an old backup brings deleted people back, so the restore procedure lists every account deleted since the backup and requires each deletion to be applied again before the restored database is used (it never replays them silently).
- **The deletion notice.** The "your account was deleted" email is sent to the address read before the user row is removed. The address is held in memory for that step only, **except when the send fails for a temporary reason**: then the notice (the address and the plain message, no link) is put on the mail retry queue and kept there for at most about two and a half hours (waits of 1 minute, 5 minutes, 30 minutes and 2 hours), after which it is sent or dropped. This is the one case where an address outlives the account, and only for those hours. The same holds for the other notices on the allow-list in `src/mail/retry.ts` (receipts and billing notices), whose person is still an account. The one mail row that sending creates is deleted straight afterwards, and the daily job removes any that a crashed run left behind.

Not deleted by us, because we do not hold it: the library on each computer, any file the person exported (including the data file from this site), and anything at OpenAI under the person's own key.

## Deleting an account

1. **Request** (`POST /v1/account/deletion`, from `/delete-account`). The page says what is deleted, what we keep and what is not touched. The request needs: a session made by a sign-in in the **last 5 minutes** (otherwise `fresh_sign_in_required`, and the page offers "Sign in again"); the person **typing their email address**; and, if the account has two-step verification, a **code** from the authenticator app or a backup code (checked by Better Auth, so its lockout and secret handling apply; a backup code that is used is spent). A signed-in browser session is required; the desktop app opens the page in the browser and runs no deletion logic.
2. **Schedule.** A row in `account_deletion` with state `scheduled` and `execute_after` seven days later. The cancel token (32 random bytes) is stored only as a SHA-256 hash. The "deletion requested" email carries the cancel link. A person has at most one request that is not cancelled (a partial unique index), and asking twice returns the same request without another email. During the grace period the account works normally and `/account` and the desktop show a banner with the date and a Cancel button.
3. **Cancel.** The emailed link (`/cancel-deletion?token=...`) or the button on `/account` and `/delete-account`. The link works once, needs no sign-in (it went to the verified address), stops working when the grace period ends, and opens a page with a button: the cancel happens when the button is pressed, so a mail scanner that opens the link cancels nothing. A cancelled request sends the "deletion cancelled" email and leaves the row as `cancelled`.
4. **Execute.** A daily Cron Trigger (03:17 UTC, staging and production only) runs `runDueDeletions`. For each request that is due (`scheduled` and past `execute_after`; `failed`; or `running` and not touched for 15 minutes) it claims the request with one conditional update and then:
   1. cancels the subscription through the `SubscriptionCanceller` interface (a no-op now; 5.11 replaces it with Razorpay). If this fails the request becomes `failed`, nothing is deleted, and the next daily run tries again. Deletion is postponed, never skipped;
   2. runs the registry's erase steps as one D1 batch per group, in this order: `sessions` (sessions, devices, one-time sign-in codes), `sign-in` (sign-in methods, passkeys, 2FA, pending tokens), `plan` (plan, subscriptions, billing events, payments (anonymised, not deleted), student checks, billing profile, AI usage, workspaces), `mail` (mail rows), `requests` (export links), and last `account` (the user row, the deletion requests, and one `audit_event` with action `account_deleted`, written once);
   3. sends "deletion completed" to the saved address and removes the mail row that sending left.

   Each batch is atomic and only deletes rows for that person, so a run that stops half-way (a crash, a deploy) is finished by the next run without error and without touching anyone else. If the user row is already gone the request is simply removed. The only thing a crash after the last batch can lose is the "deletion completed" email, because the address is never stored.
5. After the run the next request from the browser or from the desktop is refused (`unauthorized`). The desktop then signs out, deletes its token and shows "Your account was deleted. Your library is still on this computer."

**Shortening the grace period for a test.** `DELETION_GRACE_SECONDS` (not a secret) is honoured in `local` and `staging` only; production ignores it and always waits seven days. It is not in `wrangler.jsonc` (a test checks that). For a staging run, deploy with a short grace period and a frequent schedule, then deploy again without them:

```sh
pnpm --filter @notebarn/api exec wrangler deploy --env staging --var DELETION_GRACE_SECONDS:120 --triggers "*/5 * * * *"
# ... request the deletion, wait about 7 minutes, check D1, then restore the normal settings:
pnpm --filter @notebarn/api exec wrangler deploy --env staging
```

Locally, `wrangler dev --test-scheduled` and `curl "http://localhost:8787/__scheduled"` run the job once.

## Exporting the data

1. `POST /v1/account/export` (signed in; a fresh sign-in is not needed) emails a link, `/export?token=...`, to the verified address and answers with the expiry. **Three a day** per person: the count and the insert are one statement, so two requests at once cannot both take the last place. The limit is counted in D1 because the Workers rate-limit binding only counts in 10 or 60 second windows. If the email cannot be sent the person is told so and no link is kept.
2. The link works for **7 days**. Only its SHA-256 hash is stored (`account_export`). Opening it needs a signed-in session **as the account the link was made for**; the page then calls `POST /v1/account/export/download`, which builds the archive from D1 **at that moment** (so it is always current and nothing is stored in R2, P-15) and returns one JSON file, `notebarn-account-<date>.json`, as a download that is never cached. A link made for someone else, an expired link and a link that never existed all give the same message. The link may be used again until it expires.
3. The file starts with `format`, `version`, `generatedAt` and an `about` sentence saying what it is and is not, followed by one section per non-exempt registry entry (the names are in the table above). The entries choose their columns by name and never select a secret. Tests check that the file has no secret column name, none of the values planted in the secret columns, and nothing about another person, and that a new column whose name looks secret must be added to a list that keeps it out.

## Where it lives

| What | Where |
|---|---|
| Registry, deletion, export | `apps/api/src/account/` (`registry.ts`, `deletion.ts`, `export.ts`, `scheduled.ts`, `subscription.ts`) |
| Routes | `apps/api/src/routes/account-deletion.ts`, `account-export.ts`; `GET /v1/account` also reports `deletion` |
| Tables | `account_deletion`, `account_export` (migration `0003_account_data.sql`) |
| Emails | `account-deletion-requested`, `account-deletion-cancelled`, `account-deleted`, `export-ready` (`src/mail/templates.ts`) |
| Pages | `/delete-account`, `/cancel-deletion`, `/export`, and the "Your account data" section and banner on `/account` (`apps/api/web/`) |
| Desktop | Settings, Account: "Download my account data" and "Delete my account" (`open_account_page`), the scheduled-deletion notice, and the "account was deleted" message (`apps/desktop/src-tauri/src/account/`) |
| Tests | `apps/api/test/workers/account-*.test.ts`, `apps/api/e2e/account-data.spec.ts`, `apps/desktop/src-tauri/tests/account_tests.rs`, `apps/desktop/e2e/account.spec.ts` |

## For the next prompt that adds a table

Add one entry to `ACCOUNT_DATA_REGISTRY` (and a row to the table above) in the same pull request: how rows are tied to a person, an erase step in a deletion group, and an export part, or an `exempt` entry with the reason. Also add a rule to `ROWS_FOR` in `test/workers/account-helpers.ts` and a seeded row in `seedPerson`, so the isolation test covers it. Billing rows use the `anonymise` class, not `delete`, if the law requires keeping them.
