// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Scenario Runner Script
 * Executes all 6 scenarios, verifies assertions, and prints a formatted report.
 */

import { runScenario1 } from './src/scenarios/scenario1-text-edit.ts';
import { runScenario2 } from './src/scenarios/scenario2-reference-field.ts';
import { runScenario3 } from './src/scenarios/scenario3-delete-edit.ts';
import { runScenario4 } from './src/scenarios/scenario4-reorder-children.ts';
import { runScenario5 } from './src/scenarios/scenario5-duplicate-create.ts';
import { runScenario6 } from './src/scenarios/scenario6-interrupted-sync.ts';

async function main() {
  console.log('================================================================');
  console.log('NoteBarn Spike S5: Offline Merge - Deterministic Scenario Suite');
  console.log('================================================================\n');

  const runners = [
    runScenario1,
    runScenario2,
    runScenario3,
    runScenario4,
    runScenario5,
    runScenario6,
  ];

  const results = [];
  let allPassed = true;

  for (const runner of runners) {
    const res = await runner();
    results.push(res);
    const status = res.passed ? '✓ PASS' : '✗ FAIL';
    console.log(`${status} [${res.durationMs.toFixed(2)}ms] ${res.name}`);
    console.log(`  Conflict Outcome: ${res.conflictOutcome}`);
    console.log(`  User-Visible:     ${res.userVisibleBehavior}`);
    for (const inv of res.invariantsVerified) {
      console.log(`    • ${inv}`);
    }
    console.log('');
    if (!res.passed) {
      allPassed = false;
    }
  }

  console.log('================================================================');
  console.log(`Summary: ${results.filter(r => r.passed).length} / ${results.length} Scenarios Passed`);
  console.log('================================================================');

  if (!allPassed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error during scenario execution:', err);
  process.exit(1);
});

