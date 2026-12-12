// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Scenario 3: One Deletes a Row the Other Edits (Tombstone vs Edit Resolution)
 *
 * Verifies deterministic conflict resolution when one client deletes an entity
 * while another edits it offline concurrently.
 *
 * Evaluates both causal directions:
 * Case 1: Edit HLC > Delete HLC (Edit resurrects record to avoid data loss)
 * Case 2: Delete HLC > Edit HLC (Delete dominates; item remains tombstoned in Trash)
 */

import { TestHarness } from '../sync/harness.ts';
import type { ScenarioResult } from '../sync/types.ts';

export async function runScenario3(): Promise<ScenarioResult> {
  const start = performance.now();
  const harness = new TestHarness('ws-scenario-3', 1700000000000);
  const invariants: string[] = [];

  const ref1 = 'ref-resurrected-edit';
  const ref2 = 'ref-tombstone-wins';

  // 1. Initial State (Both exist on all replicas)
  harness.clientA.createReference(
    { id: ref1, title: 'Foundational Paper 1', item_type: 'book' },
    1700000000000
  );
  harness.clientA.createReference(
    { id: ref2, title: 'Obsolete Draft 2', item_type: 'book' },
    1700000000000
  );

  await harness.fullSync();
  invariants.push('Initial references seeded and synchronized across all replicas');

  // 2. Offline Partition
  // Case 1: Client A deletes ref1 at T1 = 1700000010000
  harness.clientA.deleteReference(ref1, 1700000010000);
  // Client B edits ref1 at T2 = 1700000020000 (T2 > T1: Edit occurred after delete)
  const editedTitle1 = 'Foundational Paper 1 (Revised & Expanded Edition)';
  harness.clientB.updateReferenceField(ref1, 'title', editedTitle1, 1700000020000);

  // Case 2: Client B edits ref2 at T2 = 1700000020000
  harness.clientB.updateReferenceField(ref2, 'title', 'Draft with Typo Fixed', 1700000020000);
  // Client A deletes ref2 at T3 = 1700000030000 (T3 > T2: Delete occurred after edit)
  harness.clientA.deleteReference(ref2, 1700000030000);

  invariants.push('Applied concurrent Delete vs Edit in both temporal directions');

  // 3. Reconnection & Synchronization
  await harness.fullSync();

  // 4. Assertions
  const convergence = harness.checkConvergence();

  // Case 1 Checks (Edit > Delete => Resurrected with edited content)
  const finalRef1A = harness.clientA.storage.getReference(ref1)!;
  const finalRef1B = harness.clientB.storage.getReference(ref1)!;
  const finalRef1S = harness.server.storage.getReference(ref1)!;

  const ref1Resurrected =
    finalRef1A.deleted_at === null &&
    finalRef1B.deleted_at === null &&
    finalRef1S.deleted_at === null &&
    finalRef1A.title === editedTitle1 &&
    finalRef1B.title === editedTitle1;

  // Case 2 Checks (Delete > Edit => Stays Tombstoned)
  const finalRef2A = harness.clientA.storage.getReference(ref2)!;
  const finalRef2B = harness.clientB.storage.getReference(ref2)!;
  const finalRef2S = harness.server.storage.getReference(ref2)!;

  const ref2Tombstoned =
    finalRef2A.deleted_at !== null &&
    finalRef2B.deleted_at !== null &&
    finalRef2S.deleted_at !== null;

  const passed = convergence.converged && ref1Resurrected && ref2Tombstoned;

  if (passed) {
    invariants.push('Case 1 verified: Subsequent offline edit resurrected record (No Data Loss principle)');
    invariants.push('Case 2 verified: Subsequent offline delete tombstoned record to Trash');
    invariants.push('All 3 replicas converged identically without orphaned foreign keys');
  }

  const durationMs = performance.now() - start;

  return {
    id: 'scenario-3-delete-edit',
    name: 'Scenario 3: Delete vs Concurrent Edit Conflict',
    description: 'One device deletes an item while another device edits it offline.',
    passed,
    durationMs,
    clientAStateSummary: {
      ref1_deleted_at: finalRef1A.deleted_at,
      ref1_title: finalRef1A.title,
      ref2_deleted_at: finalRef2A.deleted_at,
    },
    clientBStateSummary: {
      ref1_deleted_at: finalRef1B.deleted_at,
      ref1_title: finalRef1B.title,
      ref2_deleted_at: finalRef2B.deleted_at,
    },
    serverStateSummary: {
      ref1_deleted_at: finalRef1S.deleted_at,
      ref1_title: finalRef1S.title,
      ref2_deleted_at: finalRef2S.deleted_at,
    },
    conflictOutcome:
      'HLC Causal Arbitration: If Edit HLC > Delete HLC, record is resurrected with edits. If Delete HLC > Edit HLC, deletion holds as a tombstone.',
    userVisibleBehavior:
      'Device B’s subsequent edits are rescued from deletion and flagged with a toast. Where deletion was subsequent, item is placed in Trash.',
    invariantsVerified: invariants,
  };
}
