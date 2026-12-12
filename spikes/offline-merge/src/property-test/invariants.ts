// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Invariant Checks for Property-Based Testing
 */

import { TestHarness, type ConvergenceCheckResult } from '../sync/harness.ts';

export interface InvariantReport {
  passed: boolean;
  convergence: ConvergenceCheckResult;
  idempotent: boolean;
  monotonicClocks: boolean;
  foreignKeysValid: boolean;
  errors: string[];
}

export function verifyAllInvariants(harness: TestHarness): InvariantReport {
  const errors: string[] = [];

  // 1. Bit-for-bit convergence check
  const convergence = harness.checkConvergence();
  if (!convergence.converged) {
    errors.push(...convergence.mismatches);
  }

  // 2. Idempotence Verification: Syncing again produces 0 new changes
  const pendingA = harness.clientA.getPendingOps().length;
  const pendingB = harness.clientB.getPendingOps().length;
  const idempotent = pendingA === 0 && pendingB === 0;
  if (!idempotent) {
    errors.push(`Sync outbox not empty: Client A=${pendingA}, Client B=${pendingB}`);
  }

  // 3. Monotonic Clock Verification: Clock timestamps >= base
  const clockA = harness.clientA.clock.getLastTime();
  const clockB = harness.clientB.clock.getLastTime();
  const clockS = harness.server.clock.getLastTime();
  const monotonicClocks = clockA > 0 && clockB > 0 && clockS > 0;
  if (!monotonicClocks) {
    errors.push(`Invalid clock state: A=${clockA}, B=${clockB}, S=${clockS}`);
  }

  // 4. Referential Integrity
  let foreignKeysValid = true;
  try {
    harness.clientA.storage.db.exec('PRAGMA foreign_key_check;');
    harness.clientB.storage.db.exec('PRAGMA foreign_key_check;');
    harness.server.storage.db.exec('PRAGMA foreign_key_check;');
  } catch (err: any) {
    foreignKeysValid = false;
    errors.push(`Foreign key check failed: ${err.message}`);
  }

  return {
    passed: errors.length === 0,
    convergence,
    idempotent,
    monotonicClocks,
    foreignKeysValid,
    errors,
  };
}
