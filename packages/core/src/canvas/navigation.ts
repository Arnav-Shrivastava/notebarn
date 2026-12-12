// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { IndexedRect } from './spatial-index';

/**
 * Items in reading order: top to bottom, then left to right. Items whose tops are within half
 * the height of the row's first item count as one row, so cards placed by hand at slightly
 * different heights still read left to right. Deterministic: equal positions fall back to id.
 */
export function readingOrder<T extends IndexedRect>(items: readonly T[]): T[] {
  const byTop = [...items].sort((a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1));
  const rows: T[][] = [];
  let row: T[] = [];
  let rowTop = Number.NEGATIVE_INFINITY;
  let rowReach = 0;
  for (const item of byTop) {
    if (row.length === 0 || item.y > rowTop + rowReach) {
      if (row.length) rows.push(row);
      row = [item];
      rowTop = item.y;
      rowReach = Math.max(1, item.height / 2);
    } else {
      row.push(item);
    }
  }
  if (row.length) rows.push(row);
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x || a.y - b.y || (a.id < b.id ? -1 : 1)));
}
