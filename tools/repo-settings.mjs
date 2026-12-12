#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Reads the settings of the GitHub repository that docs/maintainers.md asks for, says which are
 * missing, and with `--apply` sets the ones that are safe to set by script. It needs the GitHub CLI
 * logged in as an administrator of the repository. It never prints a secret, and it never changes
 * who may merge: those choices are listed as "decide" and are left to the maintainer.
 *
 *   node tools/repo-settings.mjs            read only: a table of what is set and what is not
 *   node tools/repo-settings.mjs --apply    set what is missing and safe to set
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { REPO_SLUG } from './repository.mjs';

/** Runs `gh api` and returns the parsed answer, or null when GitHub answers "not found" or "not enabled". */
export function ghApi(path, { method = 'GET', body } = {}) {
  const args = ['api', '-X', method, path];
  if (body !== undefined) args.push('--input', '-');
  try {
    const out = execFileSync('gh', args, {
      encoding: 'utf8',
      input: body === undefined ? undefined : JSON.stringify(body),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return out.trim() ? JSON.parse(out) : {};
  } catch (error) {
    if (/HTTP 404|Not Found/.test(`${error.stderr}`)) return null;
    throw error;
  }
}

/** What the repository has now, read once. */
export function gather(api = ghApi, slug = REPO_SLUG) {
  const repo = `repos/${slug}`;
  return {
    repository: api(repo),
    protection: api(`${repo}/branches/main/protection`),
    workflow: api(`${repo}/actions/permissions/workflow`),
    approval: api(`${repo}/actions/permissions/fork-pr-contributor-approval`),
    alerts: api(`${repo}/vulnerability-alerts`) !== null,
    reporting: api(`${repo}/private-vulnerability-reporting`),
    secrets: api(`${repo}/actions/secrets`),
    environment: api(`${repo}/environments/release`),
    environmentPolicies: api(`${repo}/environments/release/deployment-branch-policies`),
    rulesets: api(`${repo}/rulesets`) ?? [],
  };
}

const status = (value) => value?.status === 'enabled';

/**
 * One row per setting: `ok` says whether it is as docs/maintainers.md asks, `fix` is what
 * `--apply` does (absent when only a person should change it).
 */
export function evaluate(f, slug = REPO_SLUG) {
  const repo = `repos/${slug}`;
  const p = f.protection;
  const analysis = f.repository?.security_and_analysis;
  const rows = [];
  const add = (id, label, ok, detail, fix) => rows.push({ id, label, ok: Boolean(ok), detail, fix });

  add('pull-request', 'Changes to main need a pull request', p?.required_pull_request_reviews, p ? 'protection is on' : 'main is not protected');
  add('no-force-push', 'No force-push to main', p && p.allow_force_pushes?.enabled === false, '');
  add('no-delete', 'main cannot be deleted', p && p.allow_deletions?.enabled === false, '');
  add(
    'conversations',
    'Review conversations must be resolved before merging',
    p?.required_conversation_resolution?.enabled,
    '',
    p && (() => setProtection(slug, p, { conversations: true })),
  );
  add(
    'tag-rules',
    'Release tags (v*) cannot be moved or deleted',
    f.rulesets.some((r) => r.target === 'tag' && r.enforcement === 'active'),
    '',
    () =>
      ghApi(`${repo}/rulesets`, {
        method: 'POST',
        body: {
          name: 'Release tags',
          target: 'tag',
          enforcement: 'active',
          conditions: { ref_name: { include: ['refs/tags/v*'], exclude: [] } },
          rules: [{ type: 'update' }, { type: 'deletion' }, { type: 'non_fast_forward' }],
          bypass_actors: [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }],
        },
      }),
  );
  add('workflow-read', 'Workflows get a read-only token by default', f.workflow?.default_workflow_permissions === 'read', '');
  add(
    'workflow-approve',
    'Workflows cannot approve pull requests',
    f.workflow?.can_approve_pull_request_reviews === false,
    '',
    () =>
      ghApi(`${repo}/actions/permissions/workflow`, {
        method: 'PUT',
        body: { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false },
      }),
  );
  add(
    'first-time',
    'First-time contributors need approval to run workflows',
    f.approval?.approval_policy && f.approval.approval_policy !== 'none',
    f.approval?.approval_policy ?? '',
    () => ghApi(`${repo}/actions/permissions/fork-pr-contributor-approval`, { method: 'PUT', body: { approval_policy: 'first_time_contributors' } }),
  );
  add(
    'secret-scanning',
    'Secret scanning and push protection',
    status(analysis?.secret_scanning) && status(analysis?.secret_scanning_push_protection),
    '',
    () =>
      ghApi(repo, {
        method: 'PATCH',
        body: { security_and_analysis: { secret_scanning: { status: 'enabled' }, secret_scanning_push_protection: { status: 'enabled' } } },
      }),
  );
  add('alerts', 'Dependabot alerts', f.alerts, '', () => ghApi(`${repo}/vulnerability-alerts`, { method: 'PUT' }));
  add(
    'security-updates',
    'Dependabot security updates',
    status(analysis?.dependabot_security_updates),
    '',
    () => ghApi(`${repo}/automated-security-fixes`, { method: 'PUT' }),
  );
  add(
    'private-reporting',
    'Private vulnerability reporting',
    f.reporting?.enabled === true,
    '',
    () => ghApi(`${repo}/private-vulnerability-reporting`, { method: 'PUT' }),
  );
  add(
    'no-repository-secrets',
    'No secret at repository level',
    (f.secrets?.total_count ?? 0) === 0,
    `${f.secrets?.total_count ?? 0} found`,
  );
  const env = f.environment;
  const reviewers = env?.protection_rules?.some((r) => r.type === 'required_reviewers' && r.reviewers?.length > 0);
  const tagsOnly =
    env?.deployment_branch_policy?.custom_branch_policies === true &&
    f.environmentPolicies?.branch_policies?.length > 0 &&
    f.environmentPolicies.branch_policies.every((r) => r.type === 'tag');
  add('release-environment', 'The release environment needs a reviewer and allows only tags', reviewers && tagsOnly, env ? '' : 'there is no release environment');

  // Choices that belong to the maintainer: shown, never changed by the script.
  add('decide-bypass', 'Decide: may administrators bypass the main rules? (now: ' + (p?.enforce_admins?.enabled ? 'no' : 'yes') + ')', true, 'see docs/maintainers.md');
  add('decide-discussions', 'Decide: Discussions (now: ' + (f.repository?.has_discussions ? 'on' : 'off') + ')', true, 'see docs/maintainers.md');
  return rows;
}

/** The full protection body for main, with one change, because GitHub replaces it as a whole. */
function setProtection(slug, current, { conversations }) {
  const pr = current.required_pull_request_reviews;
  return ghApi(`repos/${slug}/branches/main/protection`, {
    method: 'PUT',
    body: {
      required_status_checks: current.required_status_checks
        ? { strict: current.required_status_checks.strict, contexts: current.required_status_checks.contexts }
        : null,
      enforce_admins: current.enforce_admins?.enabled ?? false,
      required_pull_request_reviews: pr && {
        dismiss_stale_reviews: pr.dismiss_stale_reviews,
        require_code_owner_reviews: pr.require_code_owner_reviews,
        required_approving_review_count: pr.required_approving_review_count,
        require_last_push_approval: pr.require_last_push_approval,
      },
      restrictions: null,
      allow_force_pushes: false,
      allow_deletions: false,
      required_conversation_resolution: conversations ?? current.required_conversation_resolution?.enabled ?? false,
    },
  });
}

function main() {
  const apply = process.argv.includes('--apply');
  const rows = evaluate(gather());
  for (const row of rows) {
    const mark = row.ok ? 'ok     ' : row.fix ? 'missing' : 'ASK    ';
    console.log(`${mark} ${row.label}${row.detail ? ` (${row.detail})` : ''}`);
  }
  const missing = rows.filter((row) => !row.ok);
  if (apply) {
    for (const row of missing.filter((r) => r.fix)) {
      row.fix();
      console.log(`set     ${row.label}`);
    }
    const left = evaluate(gather()).filter((row) => !row.ok);
    if (left.length > 0) {
      console.log(`\n${left.length} left for a person (docs/maintainers.md): ${left.map((r) => r.id).join(', ')}`);
      process.exitCode = 1;
    }
    return;
  }
  if (missing.length > 0) {
    console.log(`\n${missing.length} not as docs/maintainers.md asks. Run again with --apply to set what can be set by script.`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
