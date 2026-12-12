// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate, gather } from './repo-settings.mjs';

const good = () => ({
  repository: {
    has_discussions: false,
    security_and_analysis: {
      secret_scanning: { status: 'enabled' },
      secret_scanning_push_protection: { status: 'enabled' },
      dependabot_security_updates: { status: 'enabled' },
    },
  },
  protection: {
    required_pull_request_reviews: { required_approving_review_count: 0 },
    allow_force_pushes: { enabled: false },
    allow_deletions: { enabled: false },
    required_conversation_resolution: { enabled: true },
    enforce_admins: { enabled: true },
  },
  workflow: { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false },
  approval: { approval_policy: 'first_time_contributors' },
  alerts: true,
  reporting: { enabled: true },
  secrets: { total_count: 0 },
  environment: {
    protection_rules: [{ type: 'required_reviewers', reviewers: [{ type: 'User' }] }],
    deployment_branch_policy: { custom_branch_policies: true },
  },
  environmentPolicies: { branch_policies: [{ name: 'v*', type: 'tag' }] },
  rulesets: [{ target: 'tag', enforcement: 'active' }],
});

const failing = (facts) => evaluate(facts, 'o/r').filter((row) => !row.ok).map((row) => row.id);

test('a repository set up as docs/maintainers.md asks has nothing missing', () => {
  assert.deepEqual(failing(good()), []);
});

test('each missing setting is named', () => {
  const cases = [
    [(f) => (f.protection = null), ['pull-request', 'no-force-push', 'no-delete', 'conversations']],
    [(f) => (f.protection.allow_force_pushes.enabled = true), ['no-force-push']],
    [(f) => (f.protection.required_conversation_resolution.enabled = false), ['conversations']],
    [(f) => (f.rulesets = []), ['tag-rules']],
    [(f) => (f.workflow.default_workflow_permissions = 'write'), ['workflow-read']],
    [(f) => (f.workflow.can_approve_pull_request_reviews = true), ['workflow-approve']],
    [(f) => (f.approval = { approval_policy: 'none' }), ['first-time']],
    [(f) => (f.repository.security_and_analysis.secret_scanning_push_protection.status = 'disabled'), ['secret-scanning']],
    [(f) => (f.alerts = false), ['alerts']],
    [(f) => (f.repository.security_and_analysis.dependabot_security_updates.status = 'disabled'), ['security-updates']],
    [(f) => (f.reporting = { enabled: false }), ['private-reporting']],
    [(f) => (f.secrets = { total_count: 1 }), ['no-repository-secrets']],
    [(f) => (f.environment = null), ['release-environment']],
    [(f) => (f.environment.protection_rules = []), ['release-environment']],
    [(f) => (f.environmentPolicies.branch_policies = [{ name: 'main', type: 'branch' }]), ['release-environment']],
  ];
  for (const [change, expected] of cases) {
    const facts = good();
    change(facts);
    assert.deepEqual(failing(facts), expected);
  }
});

test('a secret at repository level is reported but never fixed by the script', () => {
  const facts = good();
  facts.secrets = { total_count: 2 };
  const row = evaluate(facts, 'o/r').find((r) => r.id === 'no-repository-secrets');
  assert.equal(row.fix, undefined);
  assert.equal(row.detail, '2 found');
});

test('who may merge is shown as a decision and the script has no way to change it', () => {
  const rows = evaluate(good(), 'o/r').filter((r) => r.id.startsWith('decide-'));
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.ok && r.fix === undefined));
});

test('gather asks GitHub for the repository, once per setting, and treats "not found" as off', () => {
  const asked = [];
  const facts = gather((path) => {
    asked.push(path);
    return path.endsWith('/vulnerability-alerts') ? null : { path };
  }, 'o/r');
  assert.equal(facts.alerts, false);
  assert.ok(asked.every((path) => path.startsWith('repos/o/r')));
  assert.equal(new Set(asked).size, asked.length);
});
