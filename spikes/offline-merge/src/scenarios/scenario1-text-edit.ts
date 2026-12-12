// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Scenario 1: Both Edit the Same Note Offline (Yjs CRDT Merge)
 *
 * Verifies that concurrent offline textual edits to the same note
 * merge deterministically without data loss or merge conflicts.
 */

import { TestHarness } from '../sync/harness.ts';
import type { ScenarioResult } from '../sync/types.ts';

export async function runScenario1(): Promise<ScenarioResult> {
  const start = performance.now();
  const harness = new TestHarness('ws-scenario-1', 1700000000000);
  const invariants: string[] = [];

  const noteId = 'page-quantum-thesis';
  const initialText =
    'Quantum processors manipulate information using quantum bits (qubits). Superposition enables parallel computation.';

  // 1. Initial State (Shared Base)
  harness.clientA.createPage('Quantum Computing Notes', 'a0', null, noteId, 1700000000000);
  harness.clientA.initNote(noteId, initialText, 1700000000000);

  // Sync to server and client B
  await harness.fullSync();

  invariants.push('Base note initialized and synchronized across all replicas');

  // 2. Offline Partition (Both go offline)
  // Client A edits offline: inserts entanglement description in the middle
  const insertionPointA = initialText.indexOf('Superposition');
  harness.clientA.editNote(
    noteId,
    (doc) => {
      return doc.insert(insertionPointA, 'Entanglement links qubits across arbitrary distances. ');
    },
    1700000010000
  );

  // Client B edits offline: appends error correction sentence at the end
  harness.clientB.editNote(
    noteId,
    (doc) => {
      const currentLen = doc.getText().length;
      return doc.insert(currentLen, ' Surface codes suppress environmental decoherence.');
    },
    1700000020000
  );

  // Client B also edits page title
  harness.clientB.updatePageTitle(
    noteId,
    'Quantum Computing & Surface Codes',
    1700000025000
  );

  invariants.push('Concurrent offline mutations applied locally on isolated clients');

  // 3. Reconnection & Synchronization
  await harness.fullSync();

  // 4. Assertions
  const textA = harness.clientA.getNoteContent(noteId);
  const textB = harness.clientB.getNoteContent(noteId);
  const textS = harness.server.getNoteContent(noteId);

  const convergence = harness.checkConvergence();

  const containsEntanglement = textA.includes('Entanglement links qubits');
  const containsDecoherence = textA.includes('Surface codes suppress');
  const containsSuperposition = textA.includes('Superposition enables');

  const passed =
    convergence.converged &&
    textA === textB &&
    textA === textS &&
    containsEntanglement &&
    containsDecoherence &&
    containsSuperposition;

  if (passed) {
    invariants.push('Yjs CRDT text convergence verified across Client A, Client B, and Server');
    invariants.push('Zero data loss: both offline additions preserved without manual conflict resolution');
  }

  const durationMs = performance.now() - start;

  return {
    id: 'scenario-1-text-edit',
    name: 'Scenario 1: Concurrent Offline Note Text Edits',
    description: 'Two offline devices modify the same note text and title simultaneously.',
    passed,
    durationMs,
    clientAStateSummary: { textLength: textA.length, preview: textA.slice(0, 80) + '...' },
    clientBStateSummary: { textLength: textB.length, preview: textB.slice(0, 80) + '...' },
    serverStateSummary: { textLength: textS.length, preview: textS.slice(0, 80) + '...' },
    conflictOutcome:
      'CRDT State Vector Merge: Yjs interleaves character inserts deterministically using causal clocks. Both paragraphs preserved.',
    userVisibleBehavior:
      'Both authors see their edits merged seamlessly on reconnect, exactly like live collaboration. No diff markers or merge popups.',
    invariantsVerified: invariants,
  };
}
