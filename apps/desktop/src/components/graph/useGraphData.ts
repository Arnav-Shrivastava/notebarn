// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { GraphData } from '@notebarn/core';
import * as React from 'react';
import { usePageDirectory } from '../../lib/entityDirectory';
import { ipc } from '../../lib/ipc';

const EMPTY: GraphData = { nodes: [], edges: [] };

/** Loads the workspace graph and refreshes it when links, titles or references change. */
export function useGraphData(
  workspaceId: string,
  enabled = true,
): { data: GraphData; loading: boolean } {
  const pages = usePageDirectory();
  const [data, setData] = React.useState<GraphData>(EMPTY);
  const [loading, setLoading] = React.useState(true);
  const [version, setVersion] = React.useState(0);

  React.useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener('notebarn:links-changed', bump);
    window.addEventListener('notebarn:references-changed', bump);
    return () => {
      window.removeEventListener('notebarn:links-changed', bump);
      window.removeEventListener('notebarn:references-changed', bump);
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: pages and version trigger reloads
  React.useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    ipc
      .getGraphData(workspaceId)
      .then((next) => {
        if (!cancelled) {
          setData(next);
          setLoading(false);
        }
      })
      .catch((err) => {
        console.error('Failed to load graph data:', err);
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, pages, version, enabled]);

  return { data, loading };
}

/** Loads the graph of some canvas items and reloads it when the canvas, its sources or links change. */
export function useSelectionGraph(selection: { canvasId: string; itemIds: string[] } | undefined): {
  data: GraphData;
  loading: boolean;
} {
  const [data, setData] = React.useState<GraphData>(EMPTY);
  const [loading, setLoading] = React.useState(Boolean(selection));
  const [version, setVersion] = React.useState(0);

  React.useEffect(() => {
    const events = [
      'notebarn:canvases-changed',
      'notebarn:links-changed',
      'notebarn:references-changed',
      'notebarn:selection-graph-changed',
    ];
    const bump = () => setVersion((v) => v + 1);
    for (const e of events) window.addEventListener(e, bump);
    return () => {
      for (const e of events) window.removeEventListener(e, bump);
    };
  }, []);

  const canvasId = selection?.canvasId;
  const itemIds = selection?.itemIds;
  // biome-ignore lint/correctness/useExhaustiveDependencies: version triggers reloads
  React.useEffect(() => {
    if (!canvasId || !itemIds) return;
    let cancelled = false;
    ipc
      .getCanvasSelectionGraph(canvasId, itemIds)
      .then((next) => {
        if (!cancelled) {
          setData(next);
          setLoading(false);
        }
      })
      .catch((err) => {
        console.error('Failed to load the graph of a selection:', err);
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canvasId, itemIds, version]);

  return { data, loading };
}
