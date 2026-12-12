// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Scenario 5: Duplicate Create with Same Natural Key
 *
 * Verifies that concurrent offline creation of entities sharing a unique/natural key
 * (e.g. tag workspace_id + name, or collection_item collection_id + reference_id)
 * resolves through deterministic deduplication rather than crashing with SQLite unique constraint errors.
 */

import { TestHarness } from '../sync/harness.ts';
import type { ScenarioResult } from '../sync/types.ts';

export async function runScenario5(): Promise<ScenarioResult> {
  const start = performance.now();
  const harness = new TestHarness('ws-scenario-5', 1700000000000);
  const invariants: string[] = [];

  // Seed a shared reference and collection
  const refId = 'ref-shared-ml-paper';
  const colId = 'col-deep-learning';
  harness.clientA.createReference({ id: refId, title: 'Attention Is All You Need' }, 1700000000000);

  await harness.fullSync();
  invariants.push('Shared reference and workspace initialized');

  // 1. Concurrent Offline Creation of Identical Tag Name
  // Client A creates tag "Machine Learning" with id "tag-client-a"
  harness.clientA.createTag('Machine Learning', '#3b82f6', 'tag-client-a', 1700000010000);

  // Client B creates tag "Machine Learning" with id "tag-client-b"
  harness.clientB.createTag('Machine Learning', '#10b981', 'tag-client-b', 1700000020000);

  // 2. Concurrent Offline Insertion into Join Table (collection_item)
  // Both clients concurrently add the reference to the collection
  harness.clientA.addToCollection(colId, refId, 'join-client-a', 1700000015000);
  harness.clientB.addToCollection(colId, refId, 'join-client-b', 1700000025000);

  invariants.push('Both clients generated conflicting natural keys independently while offline');

  // 3. Reconnection & Synchronization (Must NOT throw SQLITE_CONSTRAINT_UNIQUE)
  await harness.fullSync();

  // 4. Assertions
  const convergence = harness.checkConvergence();

  const tagsA = harness.clientA.storage.getAllTags(false);
  const tagsB = harness.clientB.storage.getAllTags(false);
  const tagsS = harness.server.storage.getAllTags(false);

  // Exactly one "Machine Learning" tag must exist across all replicas
  const tagCountMatches = tagsA.length === 1 && tagsB.length === 1 && tagsS.length === 1;
  const tagNameMatches = tagsA[0]?.name === 'Machine Learning' && tagsB[0]?.name === 'Machine Learning';

  const itemsA = harness.clientA.storage.getAllCollectionItems(false);
  const itemsB = harness.clientB.storage.getAllCollectionItems(false);
  const itemsS = harness.server.storage.getAllCollectionItems(false);

  // Exactly one collection_item join record
  const joinCountMatches = itemsA.length === 1 && itemsB.length === 1 && itemsS.length === 1;

  const passed = convergence.converged && tagCountMatches && tagNameMatches && joinCountMatches;

  if (passed) {
    invariants.push('Deterministic tag deduplication merged duplicate creates into a single canonical record');
    invariants.push('Join table unique constraint handled idempotently via upsert semantics');
    invariants.push('Zero SQLITE_CONSTRAINT_UNIQUE exceptions raised during ingestion');
  }

  const durationMs = performance.now() - start;

  return {
    id: 'scenario-5-duplicate-create',
    name: 'Scenario 5: Duplicate Create with Same Natural Key',
    description: 'Two offline devices independently create tags with the same name and duplicate join links.',
    passed,
    durationMs,
    clientAStateSummary: { tagCount: tagsA.length, tag: tagsA[0], joinCount: itemsA.length },
    clientBStateSummary: { tagCount: tagsB.length, tag: tagsB[0], joinCount: itemsB.length },
    serverStateSummary: { tagCount: tagsS.length, tag: tagsS[0], joinCount: itemsS.length },
    conflictOutcome:
      'Natural Key Deduplication & Upsert: Existing natural key (workspace_id, name) absorbed duplicate with higher HLC.',
    userVisibleBehavior:
      'A single deduplicated tag appears in the tag list. No duplicate "Machine Learning" tags or sync errors.',
    invariantsVerified: invariants,
  };
}

