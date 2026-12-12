// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** A file size a person can read: whole KB, then MB and GB with one decimal. */
export function readableSize(bytes: bigint | number): string {
  const num = Number(bytes);
  if (num < 1024 * 1024) return `${Math.max(1, Math.round(num / 1024))} KB`;
  if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  return `${(num / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
