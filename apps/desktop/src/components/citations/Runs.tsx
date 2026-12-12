// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Run } from '@notebarn/core';
import * as React from 'react';

/**
 * Formatted citation text. Links are shown as their address and not made clickable, so that a
 * click inside a page never leaves the app.
 */
export function Runs({ runs }: { runs: readonly Run[] }) {
  return runs.map((run, i) => {
    let node: React.ReactNode = run.text;
    if (run.italic) node = <em>{node}</em>;
    if (run.bold) node = <strong>{node}</strong>;
    if (run.smallCaps) node = <span style={{ fontVariant: 'small-caps' }}>{node}</span>;
    if (run.underline) node = <span className="underline">{node}</span>;
    if (run.superscript) node = <sup>{node}</sup>;
    if (run.subscript) node = <sub>{node}</sub>;
    // biome-ignore lint/suspicious/noArrayIndexKey: runs are positional and never reordered
    return <React.Fragment key={i}>{node}</React.Fragment>;
  });
}
