// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type DatabaseRow, REFERENCE_DRAG_MIME, type ReferenceDragPayload } from '@notebarn/core';
import * as React from 'react';

/** Says what dragging a row carries, or `null` for a row that cannot be dragged to a canvas. */
export type RowDragSource = (row: DatabaseRow) => ReferenceDragPayload | null;

/**
 * The Library is a database whose rows are papers. It tells its table, board and gallery what a
 * dragged row means (a paper for a canvas); other databases leave this unset and nothing changes.
 */
export const RowDragContext = React.createContext<RowDragSource | null>(null);

/** The attributes that make one row or card a drag source, or none. */
export function useRowDragProps(row: DatabaseRow | null | undefined): {
  draggable?: true;
  onDragStart?: (e: React.DragEvent) => void;
} {
  const source = React.useContext(RowDragContext);
  const payload = React.useMemo(() => (source && row ? source(row) : null), [source, row]);
  if (!payload) return {};
  return {
    draggable: true,
    onDragStart: (e) => {
      e.dataTransfer.setData(REFERENCE_DRAG_MIME, JSON.stringify(payload));
      e.dataTransfer.effectAllowed = 'copy';
    },
  };
}
