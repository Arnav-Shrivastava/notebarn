// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Property-Based Testing CLI Runner
 *
 * Runs thousands of randomized operations over multiple random seeds,
 * injects network drops, tests replica convergence, and outputs metrics.
 */

import { runPropertyTest } from './src/property-test/runner.ts';

async function main() {
  console.log('================================================================');
  console.log('NoteBarn Spike S5: Property-Based Sync Convergence Testing');
  console.log('================================================================\n');

  // Test across multiple seeds with 2,500 ops each = 10,000 total randomized operations
  const seeds = [1337, 2026, 7777, 9999];
  const opsPerSeed = 2500;
  const results = [];

  for (const seed of seeds) {
    process.stdout.write(`Executing Seed ${seed} (${opsPerSeed} ops, 5% drop injection)... `);
    const startSeed = performance.now();
    const res = await runPropertyTest({
      seed,
      totalOps: opsPerSeed,
      partitionBatchSize: 30,
      faultDropProbability: 0.05,
    });
    const elapsed = ((performance.now() - startSeed) / 1000).toFixed(2);
    results.push(res);

    if (res.allInvariantsPassed) {
      console.log(`✓ 100% CONVERGENCE in ${elapsed}s (${res.opsPerSecond} ops/sec, ${res.faultDropsRecovered} faults recovered)`);
    } else {
      console.log(`✗ FAILED with ${res.invariantReport.errors.length} invariant errors!`);
      for (const err of res.invariantReport.errors.slice(0, 5)) {
        console.log(`    • ${err}`);
      }
    }
  }

  const totalOps = results.reduce((acc, r) => acc + r.totalOps, 0);
  const totalDuration = results.reduce((acc, r) => acc + r.durationMs, 0);
  const totalFaults = results.reduce((acc, r) => acc + r.faultDropsRecovered, 0);
  const allPassed = results.every((r) => r.allInvariantsPassed);
  const avgThroughput = Math.round(totalOps / (totalDuration / 1000));

  console.log('\n================================================================');
  console.log('Property Testing Summary:');
  console.log('================================================================');
  console.log(`Total Operations Executed:    ${totalOps.toLocaleString()} ops`);
  console.log(`Randomized Seeds Tested:      ${seeds.length} seeds`);
  console.log(`Sync Rounds Executed:         ${results.reduce((acc, r) => acc + r.syncRounds, 0)} rounds`);
  console.log(`Fault Drops Injected/Healed:  ${totalFaults} network disruptions`);
  console.log(`Average Sync Throughput:      ${avgThroughput.toLocaleString()} ops/sec`);
  console.log(`Convergence Rate:             ${allPassed ? '100.00%' : 'FAILED'}`);
  console.log(`All Invariants Satisfied:     ${allPassed ? 'YES (GO)' : 'NO (FAIL)'}`);
  console.log('================================================================\n');

  if (!allPassed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error during property testing:', err);
  process.exit(1);
});

