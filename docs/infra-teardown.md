# Infrastructure teardown checklist

**For the founder to run by hand. Nothing in this file has been run by an agent, and no step is automated.**

Notebarn is free and open source, runs no server for the app, and sells nothing (`docs/adr/0010-open-source.md`). Stage O1 removed the code that needed the old account service. This checklist removes the things that code ran on, so nothing keeps costing money or holding people's data.

**Do this only after the stage is merged and tagged.** Both must be true before step 1:

- The O1 pull request is merged into `main`.
- The merge commit carries a tag (named under `docs/05-git-workflow.md`), and the tags `backup/before-remove-paid` and `archive/hosted-api` are on the remote. They are the only way back to the old service's code, so confirm them first:
  `gh api repos/<owner>/<repo>/git/matching-refs/tags/archive` and `.../tags/backup`.

Resource names below are the patterns the old configuration used. Identifiers (database ids, plan ids, team domains, tokens) are deliberately not repeated here: read them from the dashboards.

## What stays

| Keep | Why |
| --- | --- |
| The domain registration and its DNS zone | It is the project's address. |
| The static website (`apps/landing`) and its hosting | The public site stays. |
| Cloudflare Email Routing for a security contact address | People need a way to report a security problem. Check it still forwards after step 12. |
| The records the site and Email Routing need (the apex, `www`, the MX and verification records Email Routing created) | Removing them breaks the site or the security address. |
| The desktop release signing secrets in GitHub | Release engineering is stage O7. None of them is part of the account service. |

## Before you start

1. Write down, in a private note (not in this repository), which of the three environments you used: `local` needs nothing; **staging** and **production** are the two to remove.
2. Decide what you need to keep for your own records. Nothing here has to be kept for the app. You may need, for accounting or tax, the payment records of the payment provider (step 2). Export them first: closing an account can remove access to them.
3. Decide what happens to personal data in the old database and the backups. They hold email addresses, sign-in records and payment status. Deleting them is the intended end state. If you keep an export for any reason, keep it private, encrypted, and delete it on a date you write down.

## The order

The order is the safest one: stop money first, then stop traffic, then delete data, then delete what is left. Each step lists what to check afterwards.

### 1. Freeze the old service (stops any new activity)

- [ ] In the Cloudflare dashboard, open the staging and production Workers (`notebarn-api-staging`, `notebarn-api-production`) and note whether either has recent requests. Nothing should be calling them: the desktop app no longer does.
- [ ] If an old desktop build is still installed somewhere, expect its sign-in to stop working after this. That is intended.

### 2. Payments: Razorpay

Live payments were never switched on for customers (the live account was activated, then left unused), but check, do not assume.

- [ ] In the Razorpay dashboard, open **Subscriptions** in **live** mode and in **test** mode. Cancel every active or created subscription (cancel immediately, not at cycle end). Expected number of live subscriptions: none.
- [ ] Refund any live payment that should not stand (expected: none).
- [ ] Export the payment and settlement reports you need for accounting.
- [ ] Delete or deactivate the **plans** (the six AI plans, monthly and yearly) in both modes.
- [ ] Delete the **webhook** that pointed at the account host, in both modes.
- [ ] Regenerate then delete the **API keys** (key id and key secret) in both modes, so the old values are dead.
- [ ] Close or disable the account: Razorpay may require a request to their support to deactivate a live account. Settle any balance first.
- [ ] Check afterwards: no active subscription, no webhook, no API key in either mode.

### 3. Sign-in providers and keys the Worker used

- [ ] **Google sign-in:** in Google Cloud, delete the OAuth client the account service used, remove its redirect addresses, and delete the OAuth consent screen's account-host links if nothing else uses them.
- [ ] **OpenAI (hosted AI):** in the OpenAI dashboard, revoke the key the Worker used for hosted AI. Revoke it even though you believe it is not set in production. Your own personal OpenAI key is separate and stays.
- [ ] **Cloudflare API token for backups:** revoke the token that was allowed to export the database (the `BACKUP_API_TOKEN` secret).

### 4. Cloudflare Access (protects the old admin page)

- [ ] In Cloudflare Zero Trust, open **Access, Applications** and delete the application that protected `/admin` on the account host, together with its policies.
- [ ] If that was the only application, you may also delete the Zero Trust team. Check nothing else uses it first.
- [ ] Check afterwards: the Access applications list has no entry for the account host.

### 5. Delete the Workers

- [ ] Delete **`notebarn-api-production`**, then **`notebarn-api-staging`**. (Deleting a Worker also removes its secrets, its cron trigger and its bindings. Do not run `wrangler delete` from a checkout of `main`: the config is gone there. Use the dashboard, or check out the tag `archive/hosted-api` in a separate folder.)
- [ ] The two **custom domains** (`account.` and `account-staging.` on your domain) are released with the Worker. Confirm in **Workers, Domains and routes** that neither is still attached.
- [ ] Check afterwards: both account hostnames stop answering (a request fails or returns the "not found" of an empty hostname).

### 6. Delete the queues

- [ ] Remove the Email Service **event subscription** that sends bounces and complaints to the events queue (dashboard: **Queues**, the events queue, **Subscriptions**).
- [ ] Delete the four queues: `notebarn-mail-retry-staging`, `notebarn-mail-events-staging`, `notebarn-mail-retry-production`, `notebarn-mail-events-production`.

### 7. Delete the D1 databases

- [ ] Optional: take a final export of each (`wrangler d1 export`, from the archive tag) **only** if you need one, and follow "Before you start", item 3.
- [ ] Delete **`notebarn-staging`** and **`notebarn-prod`** in **Storage and databases, D1**. D1 Time Travel history goes with them.
- [ ] Check afterwards: the D1 list has no Notebarn database.

### 8. Delete the R2 buckets

- [ ] The backup buckets hold database exports with account data. Empty each bucket (every object under `backups/d1/...`), then delete **`notebarn-backups-staging`** and **`notebarn-backups-production`**. Keep a file only if "Before you start", item 3 says so.
- [ ] Check afterwards: the R2 list has no Notebarn bucket, and the R2 usage shows zero.

### 9. Remove the remaining secrets and variables

- [ ] Workers secrets went with the Workers in step 5. Confirm no Cloudflare **account-level** secret store holds the old names (`BETTER_AUTH_SECRET`, `RAZORPAY_*`, `ENTITLEMENT_SIGNING_KEY`, `ADMIN_ACCESS_AUD`, `CF_ACCOUNT_ID`, `BACKUP_API_TOKEN`, `ALERT_EMAIL`, `OPENAI_API_KEY`).
- [ ] In the GitHub repository settings, delete any **repository or environment secrets and variables** with those names, and the `staging` and `production` environments if they exist only for the Worker. Do not delete the release signing secrets.
- [ ] Delete the private entitlement signing key file you keep outside the repository, if any. The public half is no longer in the app.
- [ ] Remove anything you copied from the dashboards into a password manager for this service.

### 10. Remove the email sending setup

- [ ] Remove the **`send_email` binding** use: it went with the Workers. In **Email Service** (sending), remove the sending domain you onboarded for the Worker (the `mail.` subdomain) and its address.
- [ ] Delete the DNS records that onboarding added for that subdomain (SPF, DKIM and any verification or return-path records). Do **not** touch the records Email Routing created for your security address.

### 11. Workers Paid plan

- [ ] After steps 5 to 8, open **Billing** and look at what is still in use: Workers requests, D1, R2, Queues. If nothing in the account needs the paid plan (the static site and Email Routing do not), downgrade to the free plan or cancel the Workers Paid subscription.
- [ ] If something else still needs it, keep it and write down what.
- [ ] Check afterwards: the next invoice preview shows no Workers, D1, R2 or Queues line.

### 12. DNS records for the account hostnames

- [ ] In the DNS zone, delete the records for `account`, `account-staging` and any `api`, `admin` or `releases` host that was created for the old service. (Custom-domain records for a deleted Worker normally disappear on their own; confirm.)
- [ ] Do **not** delete the apex, `www`, or the Email Routing records.
- [ ] Check afterwards: `nslookup account.<your domain>` returns nothing, the website loads, and an email sent to the security contact address arrives where it is forwarded.

### 13. Final check and record

- [ ] Search Cloudflare, Razorpay, Google Cloud, OpenAI and GitHub for the word "notebarn" and confirm only the kept items remain: the domain, the site, Email Routing, the repository.
- [ ] Confirm the monthly bills (Cloudflare, Razorpay, OpenAI) show no recurring charge for the old service.
- [ ] Record the date you finished in `docs/open-source-tracker.md` under the go-public steps, and add a line to the changelog if you want the removal to be public.

## If something goes wrong

- Nothing in the desktop app depends on any of this. Deleting a resource by mistake cannot break the app or anyone's library.
- If you delete the wrong DNS record (the site or the security address stops working), restore it from the zone's DNS record history or the zone file export you took before step 12. Take that export first: **DNS, Records, Export**.
- The old service's code is in the tag `archive/hosted-api`. It is there for reference. Do not redeploy it: it would bring back accounts and payments.
