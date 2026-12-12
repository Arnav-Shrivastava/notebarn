// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Scenario 2: Both Edit the Same Reference Field Offline (Field-Level LWW)
 *
 * Verifies that field-level Last-Writer-Wins (LWW) using HLC deterministically
 * resolves conflicting field edits while preserving orthogonal field updates.
 */

import { TestHarness } from '../sync/harness.ts';
import type { ScenarioResult } from '../sync/types.ts';

export async function runScenario2(): Promise<ScenarioResult> {
  const start = performance.now();
  const harness = new TestHarness('ws-scenario-2', 1700000000000);
  const invariants: string[] = [];

  const refId = 'ref-resnet-2016';

  // 1. Initial State (Shared Base)
  harness.clientA.createReference(
    {
      id: refId,
      item_type: 'journalArticle',
      title: 'Deep Residual Learning for Image Recognition',
      abstract: 'Original abstract text.',
      publication_title: 'IEEE CVPR',
      date: '2016',
      doi: null,
      citation_key: 'he2016deep',
    },
    1700000000000
  );

  await harness.fullSync();
  invariants.push('Base reference record synchronized to Client A, Client B, and Server');

  // 2. Offline Concurrent Edits
  // Client A updates title and abstract at T1 = 1700000010000
  const titleA = 'Deep Residual Learning for Image Recognition (CVPR Best Paper)';
  const abstractA = 'Presents residual shortcut connections enabling 152-layer networks.';
  harness.clientA.updateReferenceField(refId, 'title', titleA, 1700000010000);
  harness.clientA.updateReferenceField(refId, 'abstract', abstractA, 1700000010000);

  // Client B updates title (conflicting) and DOI (orthogonal) at T2 = 1700000020000 (T2 > T1)
  const titleB = 'Deep Residual Learning for Visual Tasks (He et al. 2016)';
  const doiB = '10.1109/CVPR.2016.90';
  harness.clientB.updateReferenceField(refId, 'title', titleB, 1700000020000);
  harness.clientB.updateReferenceField(refId, 'doi', doiB, 1700000020000);

  invariants.push('Client A and Client B executed conflicting and orthogonal field edits offline');

  // 3. Reconnect & Bidirectional Sync
  await harness.fullSync();

  // 4. Assertions
  const convergence = harness.checkConvergence();
  const finalA = harness.clientA.storage.getReference(refId)!;
  const finalB = harness.clientB.storage.getReference(refId)!;
  const finalS = harness.server.storage.getReference(refId)!;

  // Verification Rules:
  // Title conflict: T2 (Client B) > T1 (Client A) => titleB must win on all 3 replicas
  const titleWins = finalA.title === titleB && finalB.title === titleB && finalS.title === titleB;
  // Orthogonal field: Abstract updated only by Client A => abstractA must survive on all 3 replicas
  const abstractSurvives = finalA.abstract === abstractA && finalB.abstract === abstractA && finalS.abstract === abstractA;
  // Orthogonal field: DOI updated only by Client B => doiB must survive on all 3 replicas
  const doiSurvives = finalA.doi === doiB && finalB.doi === doiB && finalS.doi === doiB;

  const passed = convergence.converged && titleWins && abstractSurvives && doiSurvives;

  if (passed) {
    invariants.push('Field-level LWW resolved conflicting title to Client B (higher HLC)');
    invariants.push('Orthogonal field updates (abstract from A, DOI from B) merged without data loss');
  }

  const durationMs = performance.now() - start;

  return {
    id: 'scenario-2-reference-field',
    name: 'Scenario 2: Concurrent Reference Field Edits (LWW)',
    description: 'Both devices modify the same reference field offline, along with independent orthogonal fields.',
    passed,
    durationMs,
    clientAStateSummary: { title: finalA.title, abstract: finalA.abstract, doi: finalA.doi },
    clientBStateSummary: { title: finalB.title, abstract: finalB.abstract, doi: finalB.doi },
    serverStateSummary: { title: finalS.title, abstract: finalS.abstract, doi: finalS.doi },
    conflictOutcome:
      'Field-Level Last-Writer-Wins (HLC): Client B’s title won (later timestamp). Client A’s abstract and Client B’s DOI both merged cleanly.',
    userVisibleBehavior:
      'The reference displays the newer title. Both authors’ non-conflicting field additions are preserved with zero data loss.',
    invariantsVerified: invariants,
  };
}

