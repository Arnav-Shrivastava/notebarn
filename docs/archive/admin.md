> **ARCHIVED, NOT USED (2026-12-09).** Notebarn is open source and **nothing is paid** (`docs/adr/0010-open-source.md`). It runs no server for the app and has no accounts, plans or hosted AI. This document describes the admin panel, kill switches and spend alarm of the hosted service. That code was removed in stage O1 and is recoverable from the tag `archive/hosted-api`. Kept as a record of the decisions; do not follow it as instructions. Moved from `docs/admin.md`.

# Admin page and the AI kill switch (prompt 5.13)

> **Descoped on 2026-12-09 (`docs/adr/0010-open-source.md`):** nothing is paid, so this hosted part of Notebarn (accounts, billing, hosted AI, the admin panel or the API) is removed in stage O1 (see `docs/open-source-tracker.md`). Kept only as a historical record; do not build from it.

The admin page is for the founder only. It looks up an account, its plan, its subscription and its hosted-AI usage, takes a small set of support actions that are all recorded, and holds the switch that can turn hosted AI off. The server holds no library content, so nothing here can show a document, a highlight or a note, and the usage figures are totals, never what was asked or answered.

## How it is reached, and why that is safe

There is one host per environment (`account-staging.example`, `account.example`, F-4), so the admin page lives at **`/admin`** on that host, with its API under `/admin/api/` and its script under `/admin/assets/`. Everything under `/admin` is guarded twice:

1. **Cloudflare Access** sits in front of the path and only lets the founder's identity through.
2. **The Worker checks the Access token itself** on every `/admin` request, so a request that reaches the Worker some other way (for example the `workers.dev` address) is refused. It checks the RS256 signature against the team's published keys, the issuer (`https://<team domain>`), the audience (`ADMIN_ACCESS_AUD`), the expiry, and that the token names a person (a service token has no email and is refused). It accepts nothing else: not `alg: none`, not a shared-secret algorithm, not a key the team never published.

The check runs before any route, so a path that matches no route (and would otherwise fall through to the static pages) is guarded too. A test walks `/admin`, `/admin/api/...` and `/admin/assets/...` and proves each answers 401 without a valid token.

Two credentials, never mixed:

- A signed-in account session is not read on admin paths. A person's cookie on `/admin/api/session` gets 401.
- The Access token is not read on any other path. It on `/v1/account` or `/v1/entitlement/token` gets 401.

Admin POSTs also pass the same-origin check the account pages use, so another website cannot make the founder's browser send one.

**Where Access is not set up, the admin pages do not exist:** with `ACCESS_TEAM_DOMAIN` or `ADMIN_ACCESS_AUD` empty, every `/admin` path answers 404. That is the state of production and of local development until the founder sets Access up. There is no bypass and no local admin login.

The page has no third-party script, font or request. It uses the same strict Content Security Policy as the account pages (`default-src 'none'`, `script-src 'self'`).

## Founder setup (once per environment)

These steps are in Cloudflare's dashboard. Nothing secret goes in this repository or in a chat.

1. **Zero Trust team.** In the Cloudflare dashboard open Zero Trust and, if there is no team yet, create one. Note the **team domain** (`<name>.cloudflareaccess.com`).
2. **Access application.** Zero Trust, Access, Applications, Add, **Self-hosted**. Add the destination `account-staging.example` with path `admin*` (a second destination for `/admin/*` if the dashboard asks for it). Do the same for `account.example` when production is set up.
3. **Policy.** One Allow policy, include **Emails**, only the founder's address. No "everyone" rule, no bypass rule.
4. **Audience tag.** Open the application, Overview, copy the **Application Audience (AUD) Tag**.
5. **Set the audience as a secret**, per environment, from `apps/api`:
   ```powershell
   pnpm --filter @notebarn/api exec wrangler secret put ADMIN_ACCESS_AUD --env staging
   ```
   Paste the tag at the prompt. It is not shown again and is not stored in the repository.
6. **Set the team domain** in `apps/api/wrangler.jsonc` (`ACCESS_TEAM_DOMAIN`, a plain variable, not a secret) for that environment, and deploy.
7. **Switch off the `workers.dev` route** for the Worker (Workers and Pages, the Worker, Settings, Domains and Routes), so the only way in is the custom domain. The Worker's own check would refuse it anyway; this removes the open door.

Rotating the audience tag means creating a new Access application (or regenerating the tag), putting the new value in `ADMIN_ACCESS_AUD` and redeploying. The team's signing keys rotate by themselves; the Worker re-reads them once a minute at most when a token names a key it has not seen.

## What the page shows

- **Find an account.** Search by user id, exact email or the start of an email. The account view shows when it was created, whether the email is verified, which sign-in methods exist (never their secrets), computers, the plan and its state, the subscription, the payments (Razorpay ids, amounts, refunds), a scheduled deletion, the student check, and hosted-AI usage this month as totals against the cap.
- **Student requests.** Requests for an unlisted school or university domain wait here. Approving gives one year and emails the person; rejecting emails them too. A request that was already decided cannot be decided again.
- **AI controls.** The global switch, and everyone who is blocked.
- **Audit log.** Filter by action or target, page back through older events, export a date range as CSV.

Every answer is built from a fixed list of fields and checked against a strict schema (`packages/core/src/api/admin.ts`) before it is sent: a field that is not on the list makes the request fail instead of leaking. Tests seed secrets in the database (a session token, a password value, a code hash, a two-factor secret) and fail if any appears in a response.

## Actions

Each action needs a **reason** (at least five characters, written by a person), an explicit **confirmation**, and writes **exactly one audit event** in the same D1 batch as the change, so a change never exists without its record and a record never exists for a change that did not happen. Where a lost race could otherwise leave a record for nothing (cancelling a deletion, deciding a student request), the audit row is only written if the change took effect.

| Action | Route | Audit action | Notes |
|---|---|---|---|
| Give or extend a plan | `POST /admin/api/accounts/:id/grant-plan` | `admin.grant_plan` | `source = manual`. Adds days from the end of a manual plan of the same kind, otherwise from now. Refused (409) for a person who pays through Razorpay: change that in Razorpay |
| Set hosted spend this month | `.../adjust-usage` | `admin.adjust_usage` | Records spend for the current UTC month; zero resets it |
| Sign out everywhere | `.../revoke-sessions` | `admin.revoke_sessions` | Removes every session; computers stay listed |
| Resend verification | `.../resend-verification` | `admin.resend_verification` | Only for an unverified address |
| Cancel a scheduled deletion | `.../cancel-deletion` | `admin.cancel_deletion` | Only a waiting deletion that is not yet due; emails the person |
| Approve or reject a student request | `POST /admin/api/students/:id/decision` | `admin.student_decision` | Emails the person (`student-decision`) |
| Switch hosted AI on or off | `POST /admin/api/ai/global` | `admin.ai_global` | Target `global` |
| Block or unblock one person | `.../ai-block` | `admin.ai_block`, `admin.ai_unblock` | |
| Export the audit log | `POST /admin/api/audit/export` | `admin.audit_export` | A POST so a link or a prefetch cannot trigger it; at most one year and 10,000 events per file |

An audit row holds `actor` (`admin:<email from the Access token>`), `action`, `target`, the request id and `details`: the reason and the values before and after (ids, plan names, dates, counts), never personal content.

## The audit log

`audit_event` is **append-only from the application**. The code has no statement that updates or deletes a row and no route that could, and a test (`test/node/admin-contracts.test.ts`) fails if any source file gains one. (Rows leave only when the founder removes them directly in the database; `audit_event` is `keep` in `docs/account-data.md`.) The CSV export neutralises any cell that starts with `=`, `+`, `-`, `@` or a tab so a spreadsheet cannot run it as a formula.

## The AI kill switch

Table `ai_control` (migration `0007`, additive): one **global** row, `enabled` (seeded on), and one row per **blocked person** (the row's existence is the block). `apps/api/src/ai/control.ts` is the only code that reads or writes it, and a contract test fails if any other file mentions the table.

```ts
aiAllowed(db, userId): Promise<{ allowed: true } | { allowed: false; reason: 'global_off' | 'user_blocked' }>
```

**The Phase 6 hosted-AI proxy must call `aiAllowed` before every hosted request and must treat any error from it as "not allowed".** A database that cannot answer is not a reason to spend money. The function checks the global switch first. A missing global row reads as off: the switch fails closed.

**Own-key mode is not affected** and cannot be: it never reaches our servers. The admin page says so next to the switch.

**Using it in an incident (runaway hosted spend, abuse, a provider problem):**

1. Open `/admin`, go to AI controls, give the reason ("Incident: runaway spend, see the OpenAI usage page"), tick the confirmation and press **Switch hosted AI off**.
2. Check the audit log shows `admin.ai_global` with your reason and `enabled: false`.
3. Hosted AI stops for everyone on the next request; own-key AI and every non-AI feature carry on. People on AI Plus keep their plan and their own-key option.
4. When it is safe, switch it back on with a reason. To stop only one person, open their account and use **Block from hosted AI**.

## The usage month

Hosted usage is counted per **calendar month in UTC** (`usagePeriodStart` in `src/ai/period.ts`). The admin page and the Phase 6 proxy must use that one function so both mean the same month.

## Environment names

| Name | Kind | Where |
|---|---|---|
| `ACCESS_TEAM_DOMAIN` | variable (not secret) | `wrangler.jsonc`, per environment; empty means no admin pages |
| `ADMIN_ACCESS_AUD` | **secret** | `wrangler secret put ADMIN_ACCESS_AUD --env <env>` |

The Worker makes one new outgoing request for this page: `GET https://<team domain>/cdn-cgi/access/certs`, to read the team's public signing keys (kept in memory for an hour). Nothing about a person is sent.
