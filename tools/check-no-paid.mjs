#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Fails when a tracked file asks for money, or names a service that did. Notebarn is free and open
// source: no accounts, no sign-in, no plans, no billing, no hosted AI, no server of ours for the
// app (docs/adr/0010-open-source.md, stage O1 of docs/open-source-tracker.md).
//
// Run: `pnpm check:no-paid`. It reads `git ls-files`, so untracked and ignored files are not
// searched. Where a word is allowed on purpose, it is listed below with the reason, so a stranger
// reading this file sees every exception.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Words and phrases that mean money, an account or a service Notebarn no longer has. */
export const FORBIDDEN = [
  { name: 'Razorpay', pattern: /razorpay/i },
  { name: 'Better Auth', pattern: /better[- ]?auth/i },
  { name: 'entitlement', pattern: /entitlement/i },
  { name: 'upgrade prompt', pattern: /\bupgrade\b/i },
  { name: 'subscribe', pattern: /\bsubscribe\b(?!\s*[(:,=)])(?! (a component|to several|to the))/i },
  {
    name: 'subscription',
    pattern: /\bsubscription (plan|fee|price|tier|renewal|status)\b|\b(cancel|manage|your|a paid) subscriptions?\b/i,
  },
  { name: 'premium', pattern: /\bpremium\b/i },
  { name: 'pro plan', pattern: /\b(pro|pro\+) (plan|tier|version|account|features?)\b|\bgo pro\b/i },
  { name: 'pricing', pattern: /\bpricing\b(?!-hosted-ai)|\bprice (table|list|page|tag)\b|\bour prices?\b/i },
  { name: 'billing', pattern: /\bbilling\b(?! page of your OpenAI)|\bcheckout (session|page|flow|link)\b/i },
  { name: 'paid plan', pattern: /\b(free|paid|student|ai plus|ai key|monthly|yearly|annual) plans?\b/i },
  { name: 'a plan to buy', pattern: /\b(choose|pick|change|cancel|your|my) (a |the |your )?plans?\b/i },
  { name: 'AI Plus', pattern: /\bai[ _-]?plus\b|\bai[ _-]?key plan\b/i },
  { name: 'hosted AI', pattern: /\bhosted (ai|mode|route|proxy)\b|\bnotebarn hosted\b/i },
  { name: 'sign-in', pattern: /\bsign[ -]?in\b|\bsigned[ -]?(in|out)\b|\bsign[ -]?out\b/i },
  {
    name: 'a Notebarn account',
    pattern: /\bnotebarn account\b|\bcreate (an|your) account\b|\bsign[ -]?up\b|\bcontinue with google\b/i,
  },
  { name: 'Cloudflare Worker', pattern: /\bwrangler\b|\bworkerd\b|\bdrizzle\b|cloudflare workers?\b/i },
  { name: 'D1 database', pattern: /\bD1\b(?= (database|migration|table))|\bd1_databases\b/ },
  {
    name: 'a price',
    pattern:
      /[\u20b9\u20ac\u00a3]\s?\d|\bRs\.?\s?\d|\$\s?\d+(\.\d+)?\s?(\/|per |a )(mo|month|yr|year|user|seat)|\b\d+(\.\d+)?\s?(USD|INR|EUR|GBP)\b/,
  },
];

/**
 * Paths where these words are allowed, and why. A path ending in `/` is a folder.
 * Add to this list only with a reason a stranger would accept.
 */
export const ALLOWED = [
  ['docs/archive/', 'the record of the hosted service and its pricing, kept on purpose and bannered'],
  ['CHANGELOG.md', 'history: it says what was removed and when'],
  ['docs/adr/', 'decision records, including the ones that were superseded'],
  ['docs/decisions/', 'decision records, including the ones that were superseded'],
  ['docs/removal-inventory.md', 'the inventory of everything this check looks for'],
  ['docs/infra-teardown.md', 'the founder checklist for closing the old service'],
  ['docs/open-source-tracker.md', 'the tracker names what was descoped, and why'],
  ['docs/license-audit.md', 'names the removed dependencies so the audit is complete'],
  ['docs/secret-scan-report.md', 'names the identifiers that were scanned for'],
  ['docs/public-export-review.md', 'names the kinds of identifier that were searched for and the hosted-service documents kept as a record'],
  ['packages/guide-content/src/content.test.ts', 'the test that proves the guide never uses these words'],
  ['tools/check-no-paid.mjs', 'this file: it has to spell out every pattern it looks for'],
  ['tools/site/site.test.mjs', 'the test that proves the website check rejects a price, a form and these words'],
  ['AGENTS.md', 'its non-negotiables say "no account, no plan"'],
  ['prompts/', 'the instructions that built the earlier stages; each is bannered as superseded'],
  ['docs/phase-3-', 'the record of a stage already built'],
  ['docs/phase-4-', 'the record of a stage already built'],
  ['docs/phase-', 'audits, retros and trackers of stages built while the hosted service existed; they are history, and the stage O2 tracker work rewrites the live Phase 7 rows'],
  ['docs/phase-7-', 'the record of a stage already built'],
  ['apps/desktop/src-tauri/src/secrets.rs', 'names the old sign-in keychain entries it deletes at start-up'],
  ['apps/desktop/src-tauri/src/ai/settings.rs', 'explains the legacy "hosted" value an old library may hold'],
  ['apps/desktop/src-tauri/src/ai/gateway/tests.rs', 'tests that a legacy "hosted" Don\'t-ask-again is not consent'],
  ['apps/desktop/src-tauri/tests/real_library_tests.rs', 'tests that a library made while hosted AI existed still opens'],
  ['apps/desktop/e2e/ai-settings.spec.ts', 'asserts that Settings, AI contains none of these words'],
  ['apps/desktop/src-tauri/tests/ai_eval/', 'evaluation questions and the model token prices of the evaluation budget'],
  ['apps/desktop/src-tauri/src/retraction/', 'tests that a login page is not read as the retraction list'],
  ['apps/extension/SAFARI.md', 'Apple\'s macOS app sandbox entitlements, which the Safari extension needs'],
  ['docs/spikes/tectonic.md', 'Apple\'s macOS entitlements for a signed helper program'],
  ['docs/ci-and-launch.md', 'GitHub\'s own billing of Actions minutes'],
  ['docs/deploy-landing.md', 'the static site is deployed with Cloudflare Pages and its Wrangler tool'],
  ['packages/citations/src/requiredFields.ts', 'a publisher page behind a sign-in'],
];

/** File types that are not text, or are generated, and are not searched. */
const SKIPPED_EXTENSIONS = /\.(png|jpe?g|gif|webp|ico|icns|pdf|woff2?|ttf|otf|zip|gz|onnx|json\.gz|svg|min\.m?js|csv)$/i;

function trackedFiles() {
  const out = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return out.split('\0').filter(Boolean);
}

export function isAllowed(path) {
  return ALLOWED.some(([prefix]) => path === prefix || path.startsWith(prefix));
}

/** The hits in one file's text: `{ line, name, text }`. */
export function scan(text) {
  const hits = [];
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    for (const { name, pattern } of FORBIDDEN) {
      if (pattern.test(line)) {
        hits.push({ line: index + 1, name, text: line.trim().slice(0, 140) });
      }
    }
  });
  return hits;
}

function main() {
  const problems = [];
  for (const path of trackedFiles()) {
    if (isAllowed(path) || SKIPPED_EXTENSIONS.test(path)) continue;
    let text;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      continue;
    }
    if (text.includes('\0')) continue;
    for (const hit of scan(text)) {
      problems.push(`${path}:${hit.line}  [${hit.name}]  ${hit.text}`);
    }
  }
  if (problems.length > 0) {
    console.error(`Nothing in Notebarn is paid, and it needs no account. Found ${problems.length} line(s) that say otherwise:\n`);
    console.error(problems.join('\n'));
    console.error(
      '\nReword or remove them. If a word is correct where it is, add the path to ALLOWED in tools/check-no-paid.mjs with the reason.',
    );
    process.exit(1);
  }
  console.log('check-no-paid: no payment, account, plan or price wording outside the allowed records.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
