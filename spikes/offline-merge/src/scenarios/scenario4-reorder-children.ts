// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Scenario 4: Reorder Children Concurrently (Fractional Indexing)
 *
 * Verifies that concurrent offline reordering of sibling items (pages/blocks)
 * results in a deterministic, collision-free total order across all replicas.
 */

import { TestHarness } from '../sync/harness.ts';
import { FractionalIndex } from '../sync/fractional-index.ts';
import type { ScenarioResult } from '../sync/types.ts';

export async function runScenario4(): Promise<ScenarioResult> {
  const start = performance.now();
  const harness = new TestHarness('ws-scenario-4', 1700000000000);
  const invariants: string[] = [];

  // 1. Initial State: 4 ordered pages in a thesis sidebar
  const p1 = 'page-1-intro';
  const p2 = 'page-2-methods';
  const p3 = 'page-3-results';
  const p4 = 'page-4-discussion';

  harness.clientA.createPage('1. Introduction', 'a0', null, p1, 1700000000000);
  harness.clientA.createPage('2. Methods', 'b0', null, p2, 1700000000000);
  harness.clientA.createPage('3. Results', 'c0', null, p3, 1700000000000);
  harness.clientA.createPage('4. Discussion', 'd0', null, p4, 1700000000000);

  await harness.fullSync();
  invariants.push('Ordered pages initialized: [Intro (a0), Methods (b0), Results (c0), Discussion (d0)]');

  // 2. Concurrent Offline Reordering
  // Client A moves Discussion (p4) between Intro ('a0') and Methods ('b0')
  const posA = FractionalIndex.midpoint('a0', 'b0');
  harness.clientA.updatePagePosition(p4, posA, 1700000010000);

  // Client B moves Results (p3) between Intro ('a0') and Methods ('b0')
  const posB = FractionalIndex.midpoint('a0', 'b0');
  harness.clientB.updatePagePosition(p3, posB, 1700000020000);

  invariants.push(`Client A and Client B both inserted siblings between 'a0' and 'b0' (positions: ${posA}, ${posB})`);

  // 3. Reconnection & Synchronization
  await harness.fullSync();

  // 4. Assertions
  const convergence = harness.checkConvergence();

  const pagesA = harness.clientA.storage.getAllPages(false);
  const pagesB = harness.clientB.storage.getAllPages(false);
  const pagesS = harness.server.storage.getAllPages(false);

  const orderA = pagesA.map((p) => p.id);
  const orderB = pagesB.map((p) => p.id);
  const orderS = pagesS.map((p) => p.id);

  // Total order check: all 3 replicas have bit-for-bit identical page ordering
  const ordersIdentical =
    JSON.stringify(orderA) === JSON.stringify(orderB) &&
    JSON.stringify(orderA) === JSON.stringify(orderS);

  // Intro must still be first, Methods must come after both inserted items
  const introFirst = orderA[0] === p1;
  const methodsAfterBoth = orderA.indexOf(p2) > orderA.indexOf(p3) && orderA.indexOf(p2) > orderA.indexOf(p4);

  const passed = convergence.converged && ordersIdentical && introFirst && methodsAfterBoth;

  if (passed) {
    invariants.push(`Replicas converged to identical total order: [${orderA.join(', ')}]`);
    invariants.push('Deterministic tie-breaking (position, id) resolved identical midpoints without collision');
  }

  const durationMs = performance.now() - start;

  return {
    id: 'scenario-4-reorder-children',
    name: 'Scenario 4: Concurrent Child Reordering (Fractional Indexing)',
    description: 'Two offline devices move different child pages between the same adjacent siblings.',
    passed,
    durationMs,
    clientAStateSummary: { orderedPageIds: orderA, count: orderA.length },
    clientBStateSummary: { orderedPageIds: orderB, count: orderB.length },
    serverStateSummary: { orderedPageIds: orderS, count: orderS.length },
    conflictOutcome:
      'Fractional Position Ordering: Items place between target siblings; ties break deterministically by unique entity ID.',
    userVisibleBehavior:
      'Both moved pages appear between Introduction and Methods. Page ordering is consistent on all devices without jumping.',
    invariantsVerified: invariants,
  };
}

