// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Randomized Property-Based Testing Runner
 *
 * Executes thousands of pseudo-randomized offline operations across partitions,
 * injects intermittent network drops, and verifies replica convergence.
 */

import { TestHarness } from '../sync/harness.ts';
import { PRNG, SAMPLE_TAGS, SAMPLE_WORDS } from './generator.ts';
import { verifyAllInvariants, type InvariantReport } from './invariants.ts';
import { FractionalIndex } from '../sync/fractional-index.ts';

export interface PropertyTestConfig {
  seed: number;
  totalOps: number;
  partitionBatchSize: number;
  faultDropProbability: number;
  onProgress?: (progress: PropertyTestProgress) => void;
}

export interface PropertyTestProgress {
  opsCompleted: number;
  totalOps: number;
  syncRounds: number;
  faultDropsRecovered: number;
  currentEntities: {
    references: number;
    pages: number;
    tags: number;
  };
}

export interface PropertyTestResult {
  seed: number;
  totalOps: number;
  syncRounds: number;
  faultDropsRecovered: number;
  durationMs: number;
  opsPerSecond: number;
  allInvariantsPassed: boolean;
  convergenceRate: number; // 100.0%
  finalEntityCounts: {
    references: number;
    pages: number;
    tags: number;
    collectionItems: number;
    yjsDocs: number;
  };
  invariantReport: InvariantReport;
}

export async function runPropertyTest(config: PropertyTestConfig): Promise<PropertyTestResult> {
  const start = performance.now();
  const prng = new PRNG(config.seed);
  const harness = new TestHarness(`ws-prop-${config.seed}`, 1700000000000);

  const refPool: string[] = [];
  const pagePool: string[] = [];
  let opsExecuted = 0;
  let syncRounds = 0;
  let faultDropsRecovered = 0;

  // Seed initial base data
  for (let i = 0; i < 5; i++) {
    const refId = `ref-init-${i}`;
    harness.clientA.createReference({ id: refId, title: `Initial Ref #${i}`, item_type: 'book' });
    refPool.push(refId);

    const pageId = `page-init-${i}`;
    harness.clientA.createPage(`Initial Note #${i}`, `a${i}`, null, pageId);
    harness.clientA.initNote(pageId, `Initial seed content for note #${i}.`);
    pagePool.push(pageId);
  }
  await harness.fullSync();

  while (opsExecuted < config.totalOps) {
    const batchSize = Math.min(
      config.partitionBatchSize,
      config.totalOps - opsExecuted
    );

    // --- Offline Partition Phase ---
    for (let b = 0; b < batchSize; b++) {
      const client = prng.boolean(0.5) ? harness.clientA : harness.clientB;
      const opCategory = prng.nextInt(1, 6);

      switch (opCategory) {
        case 1: {
          // Reference Creation
          const refId = `ref-gen-${prng.nextInt(1000, 999999)}`;
          const title = `Research on ${prng.pick(SAMPLE_WORDS)} in ${prng.pick(SAMPLE_TAGS)}`;
          client.createReference({
            id: refId,
            title,
            abstract: `Analyzes ${prng.pick(SAMPLE_WORDS)} properties.`,
            publication_title: 'ACM Trans. Comput. Syst.',
            doi: `10.1145/${prng.nextInt(100000, 999999)}`,
          });
          refPool.push(refId);
          break;
        }

        case 2: {
          // Reference Field Update (LWW)
          if (refPool.length > 0) {
            const targetId = prng.pick(refPool);
            const fields = ['title', 'abstract', 'publication_title', 'date', 'doi'];
            const field = prng.pick(fields);
            const val = `Updated ${field} ${prng.pick(SAMPLE_WORDS)} @ ${Date.now()}`;
            client.updateReferenceField(targetId, field, val);
          }
          break;
        }

        case 3: {
          // Soft-Delete Reference (Tombstone vs Edit)
          if (refPool.length > 0 && prng.boolean(0.15)) {
            const targetId = prng.pick(refPool);
            client.deleteReference(targetId);
          }
          break;
        }

        case 4: {
          // Page Creation or Reordering (Fractional Indexing)
          if (prng.boolean(0.4) || pagePool.length < 2) {
            const pageId = `page-gen-${prng.nextInt(1000, 999999)}`;
            client.createPage(`Note ${prng.pick(SAMPLE_WORDS)}`, 'a0', null, pageId);
            client.initNote(pageId, `Initial text for ${pageId}`);
            pagePool.push(pageId);
          } else {
            // Reorder existing page
            const targetId = prng.pick(pagePool);
            const allPages = client.storage.getAllPages(false);
            if (allPages.length >= 2) {
              const idx1 = prng.nextInt(0, allPages.length - 2);
              const p1 = allPages[idx1];
              const p2 = allPages[idx1 + 1];
              if (p1 && p2 && p1.position < p2.position) {
                const mid = FractionalIndex.midpoint(p1.position, p2.position);
                client.updatePagePosition(targetId, mid);
              }
            }
          }
          break;
        }

        case 5: {
          // Yjs Text CRDT Mutation (Concurrent char insert/delete)
          if (pagePool.length > 0) {
            const pageId = prng.pick(pagePool);
            client.editNote(pageId, (doc) => {
              const currentLen = doc.getText().length;
              if (currentLen > 10 && prng.boolean(0.3)) {
                // Delete text
                const delStart = prng.nextInt(0, Math.floor(currentLen / 2));
                const delLen = prng.nextInt(1, 5);
                return doc.delete(delStart, delLen);
              } else {
                // Insert text
                const insertPos = prng.nextInt(0, currentLen);
                return doc.insert(insertPos, ` ${prng.pick(SAMPLE_WORDS)}`);
              }
            });
          }
          break;
        }

        case 6: {
          // Natural Key Collisions (Tags and Join Table)
          if (prng.boolean(0.5)) {
            const tagName = prng.pick(SAMPLE_TAGS);
            client.createTag(tagName);
          } else if (refPool.length > 0) {
            const refId = prng.pick(refPool);
            client.addToCollection('col-default', refId);
          }
          break;
        }
      }

      opsExecuted++;
    }

    // --- Sync Phase ---
    // Simulate potential mid-transfer drop with configured probability
    if (config.faultDropProbability > 0 && prng.boolean(config.faultDropProbability)) {
      harness.server.failAfterNOps = prng.nextInt(1, 5);
      try {
        await harness.syncClient(harness.clientA);
      } catch (err: any) {
        if (err.message.includes('CONNECTION_RESET_MID_TRANSFER')) {
          faultDropsRecovered++;
        }
      }
      harness.server.failAfterNOps = null;
    }

    // Full bidirectional sync to reconcile
    await harness.fullSync();
    syncRounds++;

    if (config.onProgress) {
      config.onProgress({
        opsCompleted: opsExecuted,
        totalOps: config.totalOps,
        syncRounds,
        faultDropsRecovered,
        currentEntities: {
          references: harness.server.storage.getAllReferences(true).length,
          pages: harness.server.storage.getAllPages(true).length,
          tags: harness.server.storage.getAllTags(true).length,
        },
      });
    }
  }

  // Final Sync pass to ensure complete convergence
  await harness.fullSync();

  const invariantReport = verifyAllInvariants(harness);
  const durationMs = performance.now() - start;
  const opsPerSecond = Math.round((opsExecuted / (durationMs / 1000)));

  const finalRefs = harness.server.storage.getAllReferences(true);
  const finalPages = harness.server.storage.getAllPages(true);
  const finalTags = harness.server.storage.getAllTags(true);
  const finalJoins = harness.server.storage.getAllCollectionItems(true);

  return {
    seed: config.seed,
    totalOps: opsExecuted,
    syncRounds,
    faultDropsRecovered,
    durationMs,
    opsPerSecond,
    allInvariantsPassed: invariantReport.passed,
    convergenceRate: invariantReport.passed ? 100.0 : 0.0,
    finalEntityCounts: {
      references: finalRefs.length,
      pages: finalPages.length,
      tags: finalTags.length,
      collectionItems: finalJoins.length,
      yjsDocs: harness.server.docs.size,
    },
    invariantReport,
  };
}
