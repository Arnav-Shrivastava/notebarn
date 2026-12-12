// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { GraphEdge, GraphNode } from '@notebarn/core';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { GraphCanvas } from './GraphCanvas';
import { type GraphNavigation, openGraphNode } from './openGraphNode';
import { useGraphData } from './useGraphData';

interface LocalGraphProps extends GraphNavigation {
  workspaceId: string;
  /** The page or reference whose immediate neighbours are shown. */
  centerId: string;
}

/** A small embedded graph of everything directly linked to the current page. */
export function LocalGraph({ workspaceId, centerId, ...navigation }: LocalGraphProps) {
  const { data } = useGraphData(workspaceId);

  const { nodes, edges } = React.useMemo(() => {
    const keep = new Set<string>([centerId]);
    const edgeList: GraphEdge[] = [];
    for (const edge of data.edges) {
      if (edge.source === centerId || edge.target === centerId) {
        keep.add(edge.source);
        keep.add(edge.target);
        edgeList.push(edge);
      }
    }
    const nodeList: GraphNode[] = data.nodes.filter((n) => keep.has(n.id));
    return { nodes: nodeList, edges: edgeList };
  }, [data, centerId]);

  if (nodes.length <= 1) {
    return (
      <p className="text-xs text-text-tertiary" data-testid="local-graph-empty">
        {t('localGraph.links_to_and_from_this_page')}
      </p>
    );
  }

  return (
    <div
      data-testid="local-graph"
      className="overflow-hidden rounded-md border border-border bg-surface/50"
    >
      <GraphCanvas
        nodes={nodes}
        edges={edges}
        focusId={centerId}
        ariaLabel={t('localGraph.local_graph_of_linked_pages_and')}
        className="h-48 w-full"
        onOpenNode={(node) => {
          if (node.id !== centerId) void openGraphNode(node, navigation);
        }}
      />
    </div>
  );
}
