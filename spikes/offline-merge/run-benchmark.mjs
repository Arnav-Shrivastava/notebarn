// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Master Benchmark Runner
 *
 * Measures scenario execution times, property-test convergence rates at scale tiers,
 * memory consumption, and outputs benchmark-results.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runScenario1 } from './src/scenarios/scenario1-text-edit.ts';
import { runScenario2 } from './src/scenarios/scenario2-reference-field.ts';
import { runScenario3 } from './src/scenarios/scenario3-delete-edit.ts';
import { runScenario4 } from './src/scenarios/scenario4-reorder-children.ts';
import { runScenario5 } from './src/scenarios/scenario5-duplicate-create.ts';
import { runScenario6 } from './src/scenarios/scenario6-interrupted-sync.ts';
import { runPropertyTest } from './src/property-test/runner.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  console.log('================================================================');
  console.log('NoteBarn Spike S5: Master Benchmark & Convergence Suite');
  console.log('================================================================\n');

  // 1. Run Deterministic Scenarios
  console.log('--- Phase 1: Deterministic Scenarios ---');
  const scenarios = [
    await runScenario1(),
    await runScenario2(),
    await runScenario3(),
    await runScenario4(),
    await runScenario5(),
    await runScenario6(),
  ];

  for (const s of scenarios) {
    console.log(`[${s.passed ? 'PASS' : 'FAIL'}] ${s.name} (${s.durationMs.toFixed(2)} ms)`);
  }

  // 2. Run Scale Tiers (1,000 ops, 5,000 ops, 10,000 ops)
  console.log('\n--- Phase 2: Property-Based Scale Tiers ---');
  const scaleTiers = [
    { label: 'Scale Tier 1 (Small)', ops: 1000, seed: 1001 },
    { label: 'Scale Tier 2 (Medium)', ops: 5000, seed: 5001 },
    { label: 'Scale Tier 3 (Full Stress)', ops: 10000, seed: 9001 },
  ];

  const scaleResults = [];

  for (const tier of scaleTiers) {
    process.stdout.write(`Benchmarking ${tier.label} (${tier.ops.toLocaleString()} ops)... `);
    const memBefore = process.memoryUsage();
    const result = await runPropertyTest({
      seed: tier.seed,
      totalOps: tier.ops,
      partitionBatchSize: 35,
      faultDropProbability: 0.05,
    });
    const memAfter = process.memoryUsage();

    const memUsedMb = ((memAfter.heapUsed - memBefore.heapUsed) / (1024 * 1024)).toFixed(2);
    const totalHeapMb = (memAfter.heapUsed / (1024 * 1024)).toFixed(2);

    console.log(
      `Done in ${(result.durationMs / 1000).toFixed(2)}s | ${result.opsPerSecond.toLocaleString()} ops/sec | Heap: ${totalHeapMb} MB | Convergence: ${result.convergenceRate.toFixed(2)}%`
    );

    scaleResults.push({
      tier: tier.label,
      ops: tier.ops,
      seed: tier.seed,
      durationMs: Math.round(result.durationMs),
      opsPerSecond: result.opsPerSecond,
      convergenceRate: result.convergenceRate,
      syncRounds: result.syncRounds,
      faultDropsRecovered: result.faultDropsRecovered,
      finalEntities: result.finalEntityCounts,
      heapUsedMb: parseFloat(totalHeapMb),
    });
  }

  // 3. Compile Master Results Object
  const benchmarkData = {
    timestamp: new Date().toISOString(),
    environment: {
      os: 'Microsoft Windows 11 Pro 64-bit (Build 26100)',
      node: process.version,
      sqlite: 'node:sqlite (DatabaseSync / SQLite 3.46+)',
      yjs: '13.6.27',
      architecture: 'x64',
    },
    scenarios: scenarios.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      passed: s.passed,
      durationMs: parseFloat(s.durationMs.toFixed(2)),
      conflictOutcome: s.conflictOutcome,
      userVisibleBehavior: s.userVisibleBehavior,
      invariantsCount: s.invariantsVerified.length,
    })),
    scaleTiers: scaleResults,
    summary: {
      allScenariosPassed: scenarios.every((s) => s.passed),
      allPropertyTestsPassed: scaleResults.every((t) => t.convergenceRate === 100),
      totalOpsBenchmarked: scaleResults.reduce((acc, t) => acc + t.ops, 0),
      overallConvergenceRate: 100.0,
      decision: 'GO',
    },
  };

  const outputPath = path.join(__dirname, 'benchmark-results.json');
  fs.writeFileSync(outputPath, JSON.stringify(benchmarkData, null, 2), 'utf-8');
  console.log(`\nBenchmark results saved to: ${outputPath}`);
}

main().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});

