> **ARCHIVED, NOT USED (2026-12-09).** Notebarn is open source and **nothing is paid** (`docs/adr/0010-open-source.md`). It runs no server for the app and has no accounts, plans or hosted AI. This document describes sign-in with Better Auth, sessions and passkeys of the hosted service. That code was removed in stage O1 and is recoverable from the tag `archive/hosted-api`. Kept as a record of the decisions; do not follow it as instructions. Moved from `docs/auth.md`.

# Accounts and sign-in

> **Descoped on 2026-12-09 (`docs/adr/0010-open-source.md`):** nothing is paid, so this hosted part of Notebarn (accounts, billing, hosted AI, the admin panel or the API) is removed in stage O1 (see `docs/open-source-tracker.md`). Kept only as a historical record; do not build from it.

Notebarn works fully without an account. An account is only for billing and hosted AI (Phase 5; there is no online sync or cloud storage, see ADR 0009 and ADR 0010). This document covers how accounts are built: the library, the plugins, the flows, how the desktop app signs in, and what is stored and logged.

Code: `apps/api/src/auth/`, `apps/api/src/routes/{auth,desktop,account,pages}.ts`, account pages in `apps/api/web/`. Desktop side: `apps/desktop/src-tauri/src/account/` and `src/components/settings/AccountSettings.tsx` (see "The desktop app" below).

## Library and version

| | |
|---|---|
| Library | Better Auth (`better-auth`, `@better-auth/passkey`, `@better-auth/drizzle-adapter`) |
| Pinned version | **1.7.27**, all three the same exact version (the 1.8 beta is not used) |
| Licence | MIT |
| Maintenance | very active: 1.7.27 was published 2026-11-20 |
| Schema generator | `auth` 1.7.27 (the official CLI; `@better-auth/cli` is deprecated) as a dev dependency, run by `pnpm --filter @notebarn/api auth:schema` |

A test (`test/node/auth-config.test.ts`) fails if the three packages are not the same exact 1.7.x version of 1.7.27 or later.

### Advisory review log

Reviewed against the GitHub advisory database (`gh api /advisories?ecosystem=npm&affects=<package>@<version>`) for `better-auth`, `@better-auth/passkey` and `@better-auth/drizzle-adapter`.

| Date | Version | Result |
|---|---|---|
| 2026-11-22 (before install, 5.2 start) | 1.7.27 | **No advisory affects 1.7.27** in any of the three packages. The newest advisories (published 2026-10-27) are fixed in 1.7.7: GHSA-965c-763c-88jm (OAuth state used as a magic link, critical), GHSA-r4xp-prcw-77qf (OAuth Proxy, high), GHSA-q84f-53jg-9ppm (device authorization, high), GHSA-44jh-23m7-hpcf (drizzle adapter rate limits on PostgreSQL, low). The two high ones are in features Notebarn does not enable (below). |
| 2026-11-22 (end of Stage A) | 1.7.27 | **Repeated: still no advisory affects 1.7.27** in `better-auth`, `@better-auth/passkey`, `@better-auth/drizzle-adapter` or the `auth` CLI, and no Better Auth advisory is newer than 2026-10-27. The other pinned API packages (hono 4.13.19, zod, drizzle-orm, drizzle-kit, wrangler, esbuild) have none either. The new Rust crates (`tauri-plugin-opener`, `open`, `getrandom`) have none in the GitHub advisory database. |
| 2026-11-30 (Phase 5 exit, 5.15) | 1.7.27 | **Repeated: no advisory affects 1.7.27** in `better-auth`, `@better-auth/passkey` or `@better-auth/drizzle-adapter`; the newest Better Auth advisories are still the ones published on 2026-10-27 (fixed in 1.7.7 or earlier). The other 15 direct API packages have none either, and neither do the Rust crates added since Stage A (`ed25519-dalek` 3.0.0, `curve25519-dalek` 5.0.0 and their three small dependencies). `pnpm audit` reports one moderate `esbuild` issue (GHSA-67mh-4wv8-2f99) reached only through the `drizzle-kit` development tool, which is not exploitable here; details and handling in `tools/phase5-exit-check.md`. A newer version, 1.7.29, exists and is not applied here. `cargo audit` was not run (not installed). |

The review is repeated at the end of Stage A and again at the Phase 5 exit (5.15). Add a row each time, with the version and the date.

## Plugins and features

Enabled (the allow-list lives in `apps/api/src/auth/options.ts` and a test compares it with this list):

| Plugin id | Why |
|---|---|
| `two-factor` | TOTP authenticator app with backup codes |
| `passkey` | WebAuthn sign-in and a second way in. Relying-party id `notebarn.in` in staging and production (`localhost` locally), with a different display name per environment |
| `bearer` | the desktop app sends its session as `Authorization: Bearer`. **`requireSignature: true`**: a raw session token read from the database is not enough |

Built in to Better Auth and used: email and password with required email verification and password reset, Google (scopes `openid email profile` only), sessions with list and revoke.

**Not enabled, on purpose:** `oauthProxy`, `magicLink`, `emailOTP`, `oidcProvider` and `@better-auth/oauth-provider`, `mcp`, `deviceAuthorization`, `organization`, `sso`, `apiKey`, `admin`, `anonymous`, `multiSession`. Most of the advisories since 2024 are in these. The test also fails if any other `better-auth` import appears in `apps/api/src`.

### Options set on purpose

| Option | Value | Reason |
|---|---|---|
| `emailAndPassword.requireEmailVerification` | true | no sign-in before the address is proven |
| `emailAndPassword.minPasswordLength` | 10 | |
| `emailAndPassword.revokeSessionsOnPasswordReset` | true | a reset signs every other session out, including desktops |
| `session.cookieCache` | off | GHSA-xg6x-h9c9-2m83 (2FA bypass) involved the cookie cache |
| `account.accountLinking` | enabled, `trustedProviders: []`, `allowDifferentEmails: false` | Google links to an existing account only when the email is verified on both sides. Tests: an unverified password account is not linked to a Google login, and Google saying "not verified" is not linked |
| `telemetry` | `{ enabled: false }` | AGENTS non-negotiable 3. A test asserts no outbound request during sign-up, sign-in and 2FA |
| Google `disableDefaultScope` | true | the scopes are requested once: exactly `openid email profile` |
| cookies | HttpOnly, SameSite=Lax, Secure everywhere except plain-HTTP local development | |
| `rateLimit` | on, stored in D1 | in addition to the Workers limit in front of every `/api/auth/*` route. Better Auth's is stricter for sign-in (3 per 10 s) |
| `trustedOrigins` | the exact `AUTH_BASE_URL` origin | |
| `advanced.ipAddress` | `cf-connecting-ip` | |
| the auth instance | created per request | Workers share no state between requests |

If `BETTER_AUTH_SECRET` or `AUTH_BASE_URL` is missing, auth refuses to run (a 500 `internal_error`) rather than running unprotected. Staging and production leave `AUTH_BASE_URL` empty until the founder confirms hostnames (F-4).

### Error formats

`/api/auth/*` answers in Better Auth's own format (`{ "code": "...", "message": "..." }`). The Workers rate limit in front of it, and every `/v1/*` route, answer in the standard envelope (`docs/api.md`). Every response carries `x-request-id`.

## Flows

Browser sign-up and sign-in (account pages, same origin as the API):

```text
sign-up page            Worker /api/auth             Mailer
  | POST sign-up/email --->|                             |
  |                        |-- create user (unverified)  |
  |                        |-- send verify-email ------->|
  |<-- 200 (same reply whether or not the address existed)|
  |   ... person opens the emailed link ...
  | GET verify-email?token ->|-- mark verified, redirect to /verify-email
  | POST sign-in/email ---->|-- 403 until verified; then session cookie
  |                        |   (and a `set-auth-token` header, used by the desktop path)
```

Two-step verification: `POST two-factor/enable` (password) returns the setup key and backup codes; `POST two-factor/verify-totp` with a code turns it on. At the next sign-in the reply is `twoFactorRedirect: true` with no session until a valid TOTP or backup code is sent.

Passkeys: `passkey/generate-register-options` and `verify-registration` while signed in; `generate-authenticate-options` and `verify-authentication` to sign in. Tested in a real browser with Chrome's virtual authenticator (`apps/api/e2e/account.spec.ts`).

Google: `POST sign-in/social` returns Google's authorize URL; Google calls back to `<AUTH_BASE_URL>/api/auth/callback/google`. Tested with a mocked provider (no network).

Password reset: `request-password-reset` (same reply for any address) emails a one-hour link; `reset-password` sets the password and signs every other session out.

### Desktop sign-in (P-4 default: a code bound to a verifier)

A `notebarn://` link can be read by any program that registers the scheme, so the link alone never carries a usable credential.

```text
App (Rust)                Browser                       Worker
  | make verifier V (32 random bytes)
  | challenge C = base64url(SHA-256(V)); state S random; device id D
  | open https://<account>/desktop/sign-in?challenge=C&state=S&device=D&name=..&platform=..
  |                        | sign in (or already signed in)
  |                        | page shows: "Notebarn on <name> (<platform>) is asking to sign in as <email>. Only continue
  |                        |   if you just started this from the Notebarn app."   [Allow] [Cancel]
  |                        | POST /v1/desktop/authorize {C, S, device} (cookie, same-origin only)
  |                        |------------------------------>| store SHA-256(code), C, D, expiry +3 min
  |                        |<-- { redirectUrl: notebarn://auth/callback?code=X&state=S }
  |<-- deep link ----------|
  | check S equals the one it made; else stop
  | POST /v1/desktop/token {code X, verifier V, deviceId D} ------------>|
  |                        claim the code in one conditional UPDATE (works once, even if requests race)
  |                        check device id and SHA-256(V) == C (constant time); a wrong verifier still spends the code
  |                        one live session per device; create session with deviceId; sign the token
  |<-- { token, expiresAt, user, deviceId } ---------------------------|
  | keep the token in the OS keychain
```

Why the confirmation screen exists: without it, an attacker could start the flow from their own app, send the link to a victim, and receive a session when the victim signs in. The page names the device and says to continue only if the person started it.

Server properties, each with a test in `apps/api/test/workers/auth-desktop.test.ts`: the code is stored hashed; it expires after 3 minutes; it works once and a race lets exactly one request win; it is bound to the device id and to the verifier; a request without the verifier is refused; a cross-site `Origin` is refused; the bearer token needs its signature.

## Devices

A device is one desktop install. Its id (a random UUIDv7) is made once by the app. `device` (D1) records id, owner, name, platform, last seen and `revoked_at`. A session carries `deviceId` (a Better Auth session field that clients cannot set). One live session per device: signing in again on the same install replaces the old session.

- `GET /v1/devices` lists devices that have a live session (so a device signed out everywhere disappears).
- `POST /v1/devices/:id/revoke` deletes that device's sessions and records `revoked_at` and an audit event (`device.revoke`, actor and target ids only). The next request from that device is refused with `unauthorized`. Revoking another person's device and a missing device give the same `not_found`.
- "Sign out everywhere" is Better Auth's `revoke-sessions`.
- Revoking never touches the library on that computer: the app only loses its connection to the account.

## Account pages

Served by the Worker from `apps/api/public` (built by `pnpm --filter @notebarn/api build:web`; the folder is not committed): `/sign-in`, `/sign-up`, `/verify-email`, `/forgot-password`, `/reset-password`, `/account`, `/desktop/sign-in`, and from 5.9 `/delete-account`, `/cancel-deletion` and `/export` (deleting an account and downloading its data: `docs/account-data.md`). Plain HTML and one script. Design tokens and self-hosted Inter, light and dark, no third-party script, style, font or image. Strict `Content-Security-Policy` (`default-src 'none'`, scripts, styles, fonts and connections only from this origin, no framing), `nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`. Copy is in `web/src/messages.ts`. Turnstile is not used (P-9 default): Workers rate limits and Better Auth's limiter protect sign-up instead.

The client bundle is about 510 KB minified (the Better Auth client and its passkey library, Zod for the shared contract). It loads only on these pages, never in the desktop app.

## Secrets and variables

| Name | Where | Notes |
|---|---|---|
| `BETTER_AUTH_SECRET` | secret | at least 32 random characters, different per environment; changing it signs everyone out |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | secrets | founder creates the Google OAuth client (F-6); redirect URI `<AUTH_BASE_URL>/api/auth/callback/google` |
| `AUTH_BASE_URL` | var | the origin serving the pages and `/api/auth` |
| `PASSKEY_RP_ID`, `PASSKEY_RP_NAME` | vars | a passkey is bound to the relying-party id; do not change it after people register passkeys |
| `LOG_HASH_SALT` | secret | see `docs/api.md` |

Local development: copy `apps/api/.dev.vars.example` to `.dev.vars` and fill in `BETTER_AUTH_SECRET` (`openssl rand -base64 32`). Verification and reset links are printed by the local mailer in the `wrangler dev` output (local only; see `docs/email-deliverability.md`).

## What is stored and what is logged

Stored in D1: Better Auth's `user`, `session`, `account`, `verification`, `two_factor`, `passkey` and `rate_limit` tables; Notebarn's `device`, `desktop_login_code` (hash only), `audit_event`, `mail_message` and `mail_suppression` (hashes of addresses), and from 5.9 `account_deletion` and `account_export` (token hashes only). Passwords are hashed by Better Auth; TOTP secrets are stored by its two-factor plugin.

Logged: the request log line from `docs/api.md` (route pattern, status, timing, hashed ids). Never a password, token, code, link, email address or email body. Better Auth's own warnings (for example "User not found") carry no address.

## The desktop app

**Nothing runs and nothing is sent until the person presses Sign in.** `AccountService` is built at start-up without reading the keychain or making a request. A signed-out app makes no request to our servers (tests: `a_signed_out_app_makes_no_request` in Rust, and `e2e/no-network.spec.ts` plus the account spec for the webview). The Sign in button is only offered when the build has a server address: `NOTEBARN_API_BASE_URL` is set at build time (https only; `http` is accepted for `localhost`), debug builds default to `http://localhost:8787`, and a release build with no value has none and so cannot reach any server.

### Token storage

The session token is stored in the OS keychain (Windows Credential Manager, macOS Keychain, Secret Service) under the service `in.notebarn.account`, key `session_token`, and nowhere else: not in SQLite, settings, logs or the webview. **There is no file fallback.** If the keychain cannot keep it, sign-in fails with "Notebarn couldn't save your sign-in securely...", and the session that was just made is ended on the server so none is left dangling (test: `if_the_keychain_cannot_keep_the_token_...`). The sign-in secrets (verifier, state) are made from the operating system's random source (`getrandom`) and live in memory only; a sign-in attempt lasts 10 minutes.

This differs on purpose from the browser connector's pairing token (`connector/token.rs`), which keeps a file copy as a fallback and generates its token with `fastrand`, which is not a cryptographic generator. That is out of scope for 5.2 and is noted in the pull request.

### Device identity

A random UUIDv7, made once and kept in the keychain (`device_id`) with a copy in `<app data>/security/device_id` so it survives a reset keychain. It is an identifier, not a secret. The name is the computer's name (up to 80 characters) and the platform is `windows`, `macos` or `linux`. The entitlement token (5.11) is bound to this id, so a token copied to another computer is refused.

### Sign-out, offline and revoked devices

- **Sign out** deletes the local token first, whatever happens next, so the computer is signed out even offline. If the server cannot be told, the token moves to the keychain key `pending_revocation` and the session is ended the next time the app is online and signed in. The library is not touched.
- **Offline** keeps showing the last known account (kept in memory only) and says "Couldn't reach Notebarn. Your library works as normal".
- **Revoked**: the next account check gets `unauthorized`, the token is deleted and the screen says "This device was signed out from another device. Your library is still here." The notice stays until the person signs in again.
- A callback link that does not match a sign-in this app started (wrong or missing `state`) changes nothing and does not cancel the real attempt.

### Deep links on Windows

`tauri-plugin-single-instance` is registered first and with its `deep-link` feature, so a `notebarn://` link opened while the app is running is forwarded to that process instead of starting a second one that drops it. Before this change the order was wrong and the feature was missing (audit C-2.4).

**Verified 2026-11-22 on Windows 11 with the real debug app and a throwaway library:** a second launch carrying `notebarn://auth/callback?code=...&state=...` exited at once, and the running app logged `Deep link received: auth` and that the link did not match a sign-in in progress, with neither the code nor the state in the log. Later the same day the founder ran the whole browser-to-app sign-in on Windows against staging (see below). Still not verified: an installed (non-dev) build's own registration, and anything on macOS (founder, F-12).

**Dev runs register themselves.** An installed build registers `notebarn://` through its installer. A `tauri dev` run has no installer, so debug builds on Windows and Linux call the deep-link plugin's `register_all()` at start-up (current user only, `HKCU\Software\Classes\notebarn`) and point the scheme at the running build. Found 2026-11-22: the registry held an entry for `temp-install\notebarn.exe`, which no longer existed, so pressing Allow launched nothing and the page stayed on "Opening Notebarn". If a link ever opens nothing, check `HKCU:\Software\Classes\notebarn\shell\open\command` points at an executable that exists.

**Verified by the founder 2026-11-22 (Windows, `tauri dev` build, staging, Google sign-in):** pressing Allow in the browser opened the running app, which showed the account email, plan and this computer. That also exercised the real Windows Credential Manager through `KeyringStore`, since sign-in fails when the token cannot be kept.

Only the kind of link (`auth`, `item`, `attachment`, `other`) is logged. The old logging of full URLs in `lib.rs` and `App.tsx`, and of the second launch's arguments, is removed.

**Known limit (differs from the wording of prompt 5.2 R6).** `tauri-plugin-deep-link` announces every link with an app-wide event, so the webview's deep-link listener also receives `notebarn://auth/callback?...`. `App.tsx` returns early for any `notebarn://auth` link and never logs one, and the Rust core is what acts on it. The code in that event cannot be redeemed without the verifier, which never leaves Rust memory.

### IPC

Commands (typed wrappers and a network-free browser mock in `lib/ipc.ts` and `lib/accountMock.ts`): `get_account`, `start_sign_in`, `cancel_sign_in`, `sign_out`, `list_devices`, `revoke_device`, and from 5.9 `open_account_page` (`export` or `delete`: Rust opens that page of the account site in the system browser and sends nothing else). `get_account` also reports `deletionScheduledFor` (a date, or none), and the status `accountDeleted` once the server has deleted the account (the next request is refused after the stored deletion date has passed; the token and the date are removed and the screen says "Your account was deleted. Your library is still on this computer."). Events from Rust: `account-changed` (an `AccountState`) and `account-sign-in-failed` (a message). `start_sign_in` opens the system browser through `tauri-plugin-opener` from Rust only; the webview is not granted the opener plugin. If the browser cannot be opened, the message shows the sign-in address (it holds only the public challenge) so it can be opened by hand.

## Plans, the signed-out text and the entitlement token (5.11)

The desktop's Settings, Account says, when signed out: "Sign in to buy or manage an AI plan. Notebarn works fully without an account." (the older text, which talked about syncing, was wrong once sync was dropped). Signed in, it shows the plan, its dates and whether AI is on, and "Choose a plan" and "Manage billing" open the account site in the system browser; nothing is bought from the app.

The signed token that proves a plan offline is requested with the same bearer session (`POST /v1/entitlement/token`), stored in the keychain next to it under `entitlement_token`, and deleted with it: signing out, being signed out from another computer, or an account deletion all remove it. A signed-out app never asks for one. Format, expiry, device binding, the clock rule and key rotation are in `docs/billing.md`.
