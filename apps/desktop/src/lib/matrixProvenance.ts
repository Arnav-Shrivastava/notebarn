// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Whether a cell still holds the value the AI wrote. Numbers compare by value; empty is empty. */
export function sameValue(a: unknown, b: unknown): boolean {
  const empty = (v: unknown) => v === null || v === undefined || v === '';
  if (empty(a) && empty(b)) return true;
  return a === b;
}

export function cellKey(rowId: string, propertyId: string): string {
  return `${rowId}:${propertyId}`;
}
