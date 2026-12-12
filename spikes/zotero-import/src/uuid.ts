// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import crypto from 'node:crypto';

let lastTimestamp = 0;
let sequence = 0;

/**
 * Generate a monotonic RFC 9562 UUIDv7.
 * Format: 48 bits unix ms timestamp, 12 bits sequence/sub-ms, 4 bits version (7), 62 bits random + variant (10xx).
 */
export function generateUUIDv7(): string {
  const now = Date.now();
  if (now === lastTimestamp) {
    sequence = (sequence + 1) & 0x0fff;
  } else {
    lastTimestamp = now;
    sequence = crypto.randomInt(0, 0x1000);
  }

  const bytes = new Uint8Array(16);

  // 48-bit timestamp (ms)
  bytes[0] = Math.floor(now / 0x10000000000) & 0xff;
  bytes[1] = Math.floor(now / 0x100000000) & 0xff;
  bytes[2] = Math.floor(now / 0x1000000) & 0xff;
  bytes[3] = Math.floor(now / 0x10000) & 0xff;
  bytes[4] = Math.floor(now / 0x100) & 0xff;
  bytes[5] = now & 0xff;

  // 4-bit version (0111) + 12-bit sequence
  bytes[6] = 0x70 | ((sequence >> 8) & 0x0f);
  bytes[7] = sequence & 0xff;

  // Variant (10xxxxxx) + random bytes
  const random = crypto.randomBytes(8);
  bytes[8] = 0x80 | ((random[0] ?? 0) & 0x3f);
  bytes[9] = random[1] ?? 0;
  bytes[10] = random[2] ?? 0;
  bytes[11] = random[3] ?? 0;
  bytes[12] = random[4] ?? 0;
  bytes[13] = random[5] ?? 0;
  bytes[14] = random[6] ?? 0;
  bytes[15] = random[7] ?? 0;

  // Format as standard UUID string
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

let hlcCounter = 0;
export function generateHLC(nodeId = 'desktop-importer'): string {
  hlcCounter += 1;
  const iso = new Date().toISOString();
  return `${iso}-${String(hlcCounter).padStart(4, '0')}-${nodeId}`;
}
