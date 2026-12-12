> **ARCHIVED, NOT USED (2026-12-09).** Notebarn is open source and **nothing is paid** (`docs/adr/0010-open-source.md`). It runs no server for the app and has no accounts, plans or hosted AI. This document describes the Razorpay billing, plans and webhooks of the hosted service. That code was removed in stage O1 and is recoverable from the tag `archive/hosted-api`. Kept as a record of the decisions; do not follow it as instructions. Moved from `docs/billing.md`.

# Billing for the AI plans and the entitlement token

> **Descoped on 2026-12-09 (`docs/adr/0010-open-source.md`):** nothing is paid, so this hosted part of Notebarn (accounts, billing, hosted AI, the admin panel or the API) is removed in stage O1 (see `docs/open-source-tracker.md`). Kept only as a historical record; do not build from it.

Written for prompt 5.11 (Phase 5, Stage E). Billing sells the AI plans in `docs/pricing.md` through Razorpay Subscriptions, keeps one entitlement per person, and gives the desktop a signed token it can check offline. **A plan only ever switches AI on or off. Nothing else in the app depends on it.** The free app, and an app with no plan, is exactly the same program: it reads, edits, searches, exports and backs up with the network off.

**Test mode only.** The Worker refuses to run billing if `RAZORPAY_KEY_ID` does not start with `rzp_test_` (a live key, any other prefix, or none). This holds in every environment, production included. Live keys wait for Phase 9 and the legal pages. **GST invoicing is not built.** Prices are what the person pays, no GSTIN is collected (`billing_profile.gstin` exists, nothing writes it), and no page or email says an invoice is sent. A test fails if a page, a script or an email says otherwise.

## Plans

The one source in code is `apps/api/src/billing/plans.ts`. A test (`test/node/plans.test.ts`) reads the Plans table in `docs/pricing.md` and fails if a price or a hosted cap differs.

| Plan | Id | Monthly | Yearly | Hosted AI | Hosted cap (provider cost) |
|---|---|---:|---:|---|---:|
| Free | `free` | ₹0 | ₹0 | no AI at all | none |
| AI Key | `ai_key` | ₹149 | ₹1,490 | no (your own OpenAI key) | none |
| AI Plus | `ai_plus` | ₹449 | ₹4,490 | yes | ₹180 = 1,894,736 micro-dollars |
| AI Plus Student | `ai_plus_student` | ₹299 | ₹2,990 | yes | ₹120 = 1,263,157 micro-dollars |

Prices in paise are 14900, 44900 and 29900 a month and 149000, 449000 and 299000 a year. Caps are rupees converted at the fixed ₹95 per dollar and rounded down. Free has no entitlement row. `pro` and `team` are not plan names any more: a stored `pro`, `team` or unknown plan is read as Free and logged once (`legacy_plan_read_as_free`). `pnpm --filter @notebarn/api legacy:plans -- --env staging` lists such rows so they can be re-granted by hand; nothing is rewritten automatically.

## What is stored

Migrations are additive. Nothing is dropped and no row changes.

| Migration | Adds |
|---|---|
| `0004_ai_plans.sql` | `entitlement.hosted_ai`, `hosted_cap_micro_usd`, `period_start`, `period_end`, `billing_interval` (the prompt called this `0003`; that number was taken by account data) |
| `0005_billing_tables.sql` | `subscription`, `billing_event`, `payment`, `student_verification`, `billing_profile`, and, schema only until Phase 6, `ai_usage_period` and `ai_usage_ledger` |
| `0006_subscription_change.sql` | `subscription.pending_plan`, `pending_interval` (a plan change waiting for the next renewal) |

The old `entitlement` columns `sync_enabled`, `storage_limit_bytes`, `history_days` and `ai_credits` stay in the table (SQLite cannot cheaply drop a NOT NULL column, and dropping is destructive). Nothing reads them; the Drizzle schema gives them runtime defaults of 0 so an insert need not name them. **A contract migration that drops those four columns and the unused `workspace` table is not part of Phase 5.** It belongs to Phase 9, needs the founder's approval and a D1 export first.

Every table has a registry entry (`docs/account-data.md`). Payments are `anonymise`: the row stays for accounting (P-16) with `user_id` set to `deleted` and the subscription link cleared. The rest are deleted. `billing_event` holds Razorpay's event id, type, time, an outcome, ids and a SHA-256 of the body; **never the body.**

## The states

```
checkout starts            created (our row, nothing paid yet)
subscription.activated  -> active      entitlement written
subscription.charged    -> active      renewal: period moved forward, payment row, receipt email
subscription.pending    -> pending     payment failed, Razorpay is retrying: AI stays on
subscription.halted     -> halted      retries over: period end := the day it halted, then 7 days of grace
subscription.cancelled  -> cancelled
subscription.completed  -> completed
subscription.updated    -> (plan change took effect)
subscription.resumed    -> active (only if Razorpay resumes it; there is no resume button)
```

An entitlement is **active** inside the paid period, in **grace** for 7 days after it, and **lapsed** after that. A lapsed plan is read as Free: `plan: free`, `hosted: false`, cap 0, with the plan on record kept so the screen can say "Your AI Plus plan ended". The state is computed from dates every time, so a plan lapses on time even if the daily job does not run. The daily job only sends the "your plan has ended" email.

For a halted subscription the entitlement's `period_end` becomes the day it halted (never earlier than the period end Razorpay gave), so the one rule below, "period end plus 7 days", also means "7 days after the payment finally failed" when the paid period had already run out, and "7 days after the end of what was paid for" when it had not. The period end Razorpay sends on a failing renewal is the end of the cycle that was never paid, so it is not used for grace (seen on staging, 2026-11-28). In production the grace is always 7 days; staging may shorten it with `BILLING_GRACE_SECONDS` to watch a lapse (production ignores it).

## Checkout

`/plans` (signed in) lists the plans, with prices shown only here, never on the public site until billing is live. Choosing one goes to `/checkout?plan=…&interval=…`, which calls `POST /v1/billing/checkout`.

- The subscription is created **on the server** with `fetch` (no Razorpay SDK) using the test key from Wrangler secrets. `total_count` is 120 for monthly and 10 for yearly.
- **A retried click returns the same subscription.** A person has at most one `created` subscription per plan and interval (a partial unique index). A second request returns it; two racing requests end with one row and the loser's Razorpay subscription is cancelled again. An unpaid one older than 23 hours is closed and replaced. A person with a live (active, pending or halted) subscription gets `409 conflict`: no second subscription, no double charge.
- The Student plan needs an approved, unexpired student check.
- Razorpay Checkout (`https://checkout.razorpay.com/v1/checkout.js`) is the **only third-party script**, loaded only on `/checkout` and only when the person presses Pay. The Content Security Policy for that route allows `checkout.razorpay.com` for scripts and frames and `api.razorpay.com`, `lumberjack.razorpay.com` for connections; every other page keeps the strict policy with no external host. The checkout policy also needs `style-src 'unsafe-inline'` for Checkout's own styling. **Unverified:** the exact host list was written from Razorpay's documentation and a stubbed browser test; the first real test-mode checkout on staging may show another host in the console, which should be added deliberately.
- After paying, Checkout hands the page three values. `POST /v1/billing/checkout/verify` checks `HMAC-SHA256(payment id + "|" + subscription id, key secret)` against the signature in constant time, and that the subscription belongs to this person, before the page says the payment went through. **That call does not switch the plan on: only the webhook does,** so there is one writer and nothing to double.

## Webhooks

`POST /webhooks/razorpay`. In order:

1. Read the **raw bytes**. Check `X-Razorpay-Signature` = HMAC-SHA256(raw body, webhook secret) with a constant-time compare. Missing, wrong or no `X-Razorpay-Event-Id`: 401. Only then parse. A body that is not JSON of the expected shape, an event older than 7 days or more than 10 minutes in the future: 400. Logged: the kind of problem, never the body, signature or secret.
2. Insert the event id into `billing_event` first (primary key). If it exists and finished, answer `duplicate` and stop. If it exists but never finished (a crash), process it again; every step is safe to repeat.
3. Find the subscription by Razorpay id. Unknown: `ignored`. **Ordering uses Razorpay's own event time (`created_at`), never arrival order:** an event older than the newest one applied to that subscription is `stale`, and a cancelled or completed subscription does not come back to life.
4. One D1 batch writes the subscription update, then the entitlement, in which every statement after the first only takes effect if the subscription update did. The outcome (`applied`, `duplicate`, `stale`, `ignored`) is stored on the event row.
5. A payment from `subscription.charged` is recorded **even when the event is stale**: the money was taken whatever order the events arrived in, and its receipt is sent.
6. Reply 2xx quickly; email goes out in the background.

**Idempotency of email.** Every email key is built from an event or payment id (`receipt:<payment id>`, `payment-failed:<event id>`, `lapsed:<user>:<period end>`), so a replay sends nothing twice. A receipt whose first send failed is retried by the daily job. No tax invoice is produced.

Events used: `subscription.authenticated`, `activated`, `charged`, `pending`, `halted`, `cancelled`, `completed`, `updated`, `resumed`, and `refund.processed` (a refund is recorded as the absolute total refunded on the payment, so a replay changes nothing). `subscription.paused` and everything else are `ignored`. **Checked against real Razorpay on staging (2026-11-28):** a first purchase delivers `subscription.authenticated`, `subscription.activated` and `subscription.charged`; the `authenticated` event carried an earlier time and was correctly recorded as `stale`. **Still unconfirmed:** the exact event names for pending and halted (Razorpay's documentation search did not confirm them), and that `subscription.updated` carries the new `plan_id`.

## Plan change and cancel

- **Cancel** (`POST /v1/billing/cancel`) is always at the **end of the paid period**: AI keeps working until then and nothing is refunded. A subscription whose payment is failing cannot be kept to the end, so it is cancelled now. A "subscription cancelled" email goes out once. Dates in emails and messages are written in India time (`Asia/Kolkata`), because Razorpay ends a period at midnight India time (a real test period ended at 18:30 UTC, which is the 28th in India) and the page and the app show the viewer's own time zone; UTC wording put the same day on the 27th in one place and the 28th in another.
- **There is no undo.** Razorpay refuses to reverse a cancellation set for the period end: on staging (2026-11-28) `cancel_scheduled_changes` answered that there was nothing it could remove, so a "Keep my plan" button was built, tried against real Razorpay, and **removed**. The plans page says before the button is pressed that cancelling cannot be undone; the plan then runs to the end of the paid period and the person chooses a plan again after it ends. (`subscription.resumed` from Razorpay is still handled, for a subscription Razorpay itself resumes.)
- **Plan change rule.** Every change, upgrade or downgrade, monthly to yearly or one plan to another, is sent as `PATCH /v1/subscriptions/{id}` with `schedule_change_at: "cycle_end"` (no `remaining_count`: the first staging attempt, 2026-11-28, was refused with a 400 whose reason was not logged, and a count of 120 on a subscription that had already used a cycle was the likeliest cause of my own making; Razorpay's error text is now logged as `razorpay_plan_change_refused`). The person keeps what they paid for until the renewal, the new price starts then, **no proration is calculated and nothing is charged today.** The page says so in these words: "Your plan changes to AI Plus (monthly) on <date>. Until then you keep AI Key. From <date> you pay ₹449 a month. Nothing is charged today and nothing is refunded." The `subscription.updated` event moves the entitlement and clears the waiting change. If Razorpay refuses the change the person is told so and that nothing was changed, and to cancel at the end of the period and choose the new plan. **Found on staging (2026-11-28): Razorpay refused the change with "Only offers can be updated for subscriptions when payment mode is domestic card."** Plan changes are therefore refused for subscriptions paid with an Indian (domestic) card, and third-party documentation says UPI and e-mandate are refused too, so for most of the people this is sold to the in-place plan change will not work. The page warns of this before the button is pressed. The way to switch is to cancel at the end of the period and choose the new plan after it ends; the 7-day grace period keeps AI on through the gap. **Not verified:** that path end to end (it needs a billing period to run out), and a plan change that Razorpay accepts (it probably needs an international card). The message blames the payment method only when Razorpay's own text names a card, payment mode, UPI or e-mandate; any other refusal says "Razorpay did not accept this plan change". `schedule_change_at: "now"` is not used because its proration behaviour could not be verified.
- **Payment method.** For a failed payment, `GET /v1/billing/payment-method` returns Razorpay's own hosted page (`short_url`) when it is a Razorpay address.

## Student verification

`apps/api/src/billing/student-domains.ts` is a short, readable list of academic suffixes (`.edu`, `.ac.in`, `.edu.in`, `.ac.uk`, …) and a few exact domains; public mailbox providers are never matched. No documents are ever asked for.

1. `POST /v1/billing/student/start` with a school or university address. A listed domain gets a six-digit code by email (kept as a hash, good for 10 minutes and 5 tries; asking again closes the older one; 3 requests an hour). Any other domain becomes `pending_review` with no email, to be decided from the admin page (5.13; `decideReview` exists and is tested).
2. `POST /v1/billing/student/confirm` with the code. Five wrong tries (counted in one statement so racing guesses cannot do more) or ten minutes close it.
3. Approval lasts **one year**. Only the **domain** is stored, never the address.
4. The daily job emails the person 30 days before it ends. If it ends unrenewed, a Student subscription is set to cancel at the end of the period already paid for, with an email offering AI Plus (P-20); nothing is cut short or refunded.

## The entitlement token

`POST /v1/entitlement/token` (signed in from the desktop app; a browser session gets 403). It returns `{ plan, token, expiresAt, hosted }`, or **`{ plan: "free", token: null }`** for a person with no paid plan (including a lapsed one). The device is the one the session belongs to, never a value from the request.

**Format.** `base64url(payload).base64url(signature)`. The payload is JSON: `ver` (1), `kid` (key id), `uid` (opaque account id), `plan`, `hosted`, `did` (device id), `iat` and `exp` (Unix seconds). The signature is **Ed25519** over the label `notebarn-entitlement-v1\n` followed by the exact payload bytes (the label keeps the signature from being valid for anything else).

**Expiry is the earlier of 30 days after issue and the end of the paid period plus the 7-day grace.** A lapse therefore reaches an offline computer at the period end plus grace without a refresh (P-14). A tested property: no token ever outlives the paid period plus grace. Cost: a monthly subscriber who is offline across a renewal has AI off until the app next reaches the server.

**On the desktop** (`apps/desktop/src-tauri/src/entitlement/`) the token is checked offline with `ed25519-dalek` 3.0.0 (BSD-3-Clause, dalek-cryptography, released 2026-07-06; verification only, no default features): signature first, then key id, version, **this computer's device id** and the dates. A token for another computer is refused. A system clock more than a day earlier than the newest time this computer has seen counts as expired (`clockSetBack`). The token is stored in the OS keychain next to the session and removed with it (sign-out, signed out elsewhere, or a "free" answer). `ai_access() -> Off(reason) | OwnKey | Hosted` is the one function **Phase 6 must call before any AI action**; nothing in this phase calls an AI provider. When signed in, the app asks for a new token on launch and then daily if the current one ends within 7 days; a failure is silent. A signed-out app, and one with a fresh token, send nothing.

**Shared fixtures.** `packages/core/src/api/fixtures/entitlement-token-cases.json` (made by `tools/make-token-fixtures.mjs` with a **test** key derived from a public phrase) is read by the Worker tests and the Rust tests, so the two cannot drift. A debug or test build of the desktop trusts the fixture key; a release build trusts only `NOTEBARN_ENTITLEMENT_PUBLIC_KEYS` and, with none set, trusts nothing, so AI stays off.

### Keys and rotation

**Staging public key (2026-11-30):** `k1:0K1azeOFD6S3rGAfKE53xX7NhgLRkFJ4mOXTE3ODrgA=`. It is public, not a secret. A debug desktop build trusts only a key given in `NOTEBARN_ENTITLEMENT_PUBLIC_KEYS` at build time (and a built-in test key), so a build that points at staging needs this value, or it silently drops every real token. Production has no signing key until live billing.

The signing key is the Wrangler secret `ENTITLEMENT_SIGNING_KEY` (PKCS8 base64). Nobody but the founder should ever see it. To make one:

```sh
node tools/make-entitlement-key.mjs k1 "$HOME/notebarn-entitlement-k1.key"
pnpm --filter @notebarn/api exec wrangler secret put ENTITLEMENT_SIGNING_KEY --env staging < "$HOME/notebarn-entitlement-k1.key"
# then delete the file
```

The tool writes the private key to the file (readable by you only, outside the repository, never overwritten) and prints only the public key as `NOTEBARN_ENTITLEMENT_PUBLIC_KEYS=k1:<base64>`. Set `ENTITLEMENT_KID` (a plain variable in `wrangler.jsonc`) to the same key id.

**Rotating a key.** (1) Make `k2` as above. (2) Ship a desktop release that trusts both: `NOTEBARN_ENTITLEMENT_PUBLIC_KEYS=k1:…,k2:…`. (3) Wait until nearly everyone has it (a token lasts at most 30 days, so a computer that never updates keeps working on its current token until then). (4) Put the `k2` private key in the secret and set `ENTITLEMENT_KID=k2`; new tokens are now signed by `k2`, old `k1` tokens still verify. (5) After at least 30 days, ship a release that trusts only `k2`. If the private key leaks, skip the wait: do steps 1 to 4 at once and ship the `k2`-only release as soon as possible; every `k1` token dies on its own within 30 days.

## The AI kill switch and the hosted-AI proxy

Before any hosted request, the Phase 6 proxy must call `aiAllowed(db, userId)` from `apps/api/src/ai/control.ts` (see `docs/admin.md`). It answers allowed, or `global_off` (the founder switched hosted AI off for everyone) or `user_blocked`. Any error from it means not allowed. A plan only ever says whether hosted AI is included; this switch says whether it may run right now. Own-key mode never reaches the Worker, so it is not affected by the switch.

## Lapse behaviour

When a plan lapses, expires or is missing: AI is off and the Account screen says so ("AI is off on the Free plan", "AI is off because the plan on this computer has run out", …). **Reading, editing, search, export and backup all keep working,** tested in the desktop Playwright suite (`apps/desktop/e2e/ai-plan.spec.ts`) with the mock in lapsed, expired-token and never-signed-in states, which also fails on any request that leaves the app.

## Account deletion

Deleting an account first cancels its Razorpay subscriptions **at once**, records it (`billing.cancel_for_deletion` in the security log), and **never refunds automatically** (a refund is a person's decision in the Razorpay dashboard). If Razorpay cannot be reached the deletion is not done: the request goes to `failed` and the daily job tries again. A person with live subscriptions and no Razorpay settings in the environment is not deleted either, on purpose: deleting around a live subscription would keep charging. Payments are kept with the person removed (`docs/account-data.md`).

## The daily job

Runs at 03:17 UTC (the cron in `wrangler.jsonc`) after the deletions: sends "plan ended" emails, retries receipts that did not send, sends student renewal reminders, and ends a Student subscription whose check ran out.

## Environment

| Name | Kind | Purpose |
|---|---|---|
| `RAZORPAY_KEY_ID` | secret | **test** key id; billing is off for anything else |
| `RAZORPAY_KEY_SECRET` | secret | test key secret |
| `RAZORPAY_WEBHOOK_SECRET` | secret | checks every webhook |
| `RAZORPAY_PLAN_IDS` | var | JSON of the six test plan ids; made by `billing:create-plans` |
| `ENTITLEMENT_SIGNING_KEY` | secret | Ed25519 private key for tokens |
| `ENTITLEMENT_KID` | var | key id that signs (`k1`) |
| `BILLING_GRACE_SECONDS` | var, optional | staging only: shorten the 7-day grace |

Names only are in `.env.example` and `apps/api/.dev.vars.example`. Desktop build: `NOTEBARN_ENTITLEMENT_PUBLIC_KEYS` (public keys, not a secret).

## Test-mode runbook (founder, staging)

1. Razorpay dashboard, **Test mode**: Subscriptions on; create the key pair and the webhook (URL `https://account-staging.example/webhooks/razorpay`, events: all `subscription.*` and `refund.processed`; a secret you choose).
2. Secrets, one by one, typing the value at the prompt (never into chat or a file in the repo): `wrangler secret put RAZORPAY_KEY_ID --env staging` (and `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `ENTITLEMENT_SIGNING_KEY`).
3. Plans: `RAZORPAY_KEY_ID=rzp_test_… RAZORPAY_KEY_SECRET=… pnpm --filter @notebarn/api billing:create-plans` (key in your shell only). Copy the printed JSON into `RAZORPAY_PLAN_IDS` for staging in `wrangler.jsonc` and deploy. It refuses a non-test key.
4. Signing key as above; put the public key in the desktop build (`NOTEBARN_ENTITLEMENT_PUBLIC_KEYS`).
5. Optional, to watch a lapse in minutes: deploy with `--var BILLING_GRACE_SECONDS:300`, and remove it afterwards.
6. Run each check in "Try it yourself" in the pull request: buy each plan with a Razorpay test card, renew with Razorpay's test tools, fail a payment into the grace period, cancel (there is no undo), change plan, resend a webhook three times (one receipt, one entitlement), delete the test account (the subscription is cancelled first).

## What changes at go-live (Phase 9)

Live keys and live plan ids; the live webhook; the legal pages (terms, privacy, refunds, retention) and the lawyer's answer on how long payment records are kept (F-11); the decision on GST registration and invoices (a chartered accountant); removing the `rzp_live_` guard deliberately, in one reviewed change, never by an environment variable; the contract migration that drops the old `entitlement` columns and the `workspace` table; public pricing; and the updater (9.4) so the trusted public keys can be rotated in the field.
