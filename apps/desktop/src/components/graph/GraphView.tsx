// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type GraphNode, neighbourhood } from '@notebarn/core';
import { Maximize2, Search } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { GraphCanvas, type GraphCanvasHandle, nodeColor } from './GraphCanvas';
import { type GraphNavigation, openGraphNode } from './openGraphNode';
import { useGraphData, useSelectionGraph } from './useGraphData';

/** Show the graph of some canvas items instead of the workspace graph (prompt 4.6, R2). */
export interface GraphSelection {
  canvasId: string;
  canvasName: string;
  /** The ids selected when the graph was opened. */
  itemIds: string[];
  /** Shows an item on its canvas. */
  onReveal: (itemId: string) => void;
}

interface GraphViewProps extends GraphNavigation {
  workspaceId: string;
  selection?: GraphSelection;
}

type NodeType = 'page' | 'reference' | 'highlight_card' | 'canvas_item';

const TYPE_LABELS: Record<NodeType, string> = {
  page: t('graphView.pages'),
  reference: t('graphView.references'),
  highlight_card: t('graphView.highlights'),
  canvas_item: t('graphView.canvas_items'),
};

/** The types the filter offers for the workspace graph. */
const FILTER_TYPES: NodeType[] = ['page', 'reference', 'highlight_card'];

const TYPE_SWATCH: Record<NodeType, string> = {
  page: '#b4372e',
  reference: '#2563eb',
  highlight_card: '#d97706',
  canvas_item: '#6b7280',
};

const DEPTH_LABELS = [
  t('graphView.all_2'),
  t('graphView.1_hop'),
  t('graphView.2_hops'),
  t('graphView.3_hops'),
];

/** The workspace graph: every page, reference and highlight card with the links between them. */
export function GraphView({ workspaceId, selection, ...navigation }: GraphViewProps) {
  const workspaceGraph = useGraphData(workspaceId, !selection);
  const selectionGraph = useSelectionGraph(selection);
  const { data, loading } = selection ? selectionGraph : workspaceGraph;
  const canvasRef = React.useRef<GraphCanvasHandle>(null);
  const [types, setTypes] = React.useState<Record<NodeType, boolean>>({
    page: true,
    reference: true,
    highlight_card: true,
    canvas_item: true,
  });
  const [group, setGroup] = React.useState('all');
  const [query, setQuery] = React.useState('');
  const [focusId, setFocusId] = React.useState<string | null>(null);
  const [depth, setDepth] = React.useState(0);
  const [hover, setHover] = React.useState<{ node: GraphNode; x: number; y: number } | null>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const groups = React.useMemo(
    () =>
      [...new Set(data.nodes.map((n) => n.group).filter((g): g is string => Boolean(g)))].sort(),
    [data.nodes],
  );

  const { nodes, edges } = React.useMemo(() => {
    let keptNodes = data.nodes.filter((n) => {
      if (!types[n.nodeType as NodeType]) return false;
      if (group !== 'all' && n.nodeType !== 'page' && n.group !== group) return false;
      return true;
    });
    let keptEdges = data.edges;

    const focusIndex = focusId ? keptNodes.findIndex((n) => n.id === focusId) : -1;
    if (focusIndex >= 0 && depth > 0) {
      const index = new Map(keptNodes.map((n, i) => [n.id, i]));
      const pairs: Array<[number, number]> = [];
      for (const edge of data.edges) {
        const a = index.get(edge.source);
        const b = index.get(edge.target);
        if (a !== undefined && b !== undefined) pairs.push([a, b]);
      }
      const reachable = neighbourhood(keptNodes.length, pairs, focusIndex, depth);
      keptNodes = keptNodes.filter((_, i) => reachable.has(i));
    }

    const ids = new Set(keptNodes.map((n) => n.id));
    keptEdges = keptEdges.filter((e) => ids.has(e.source) && ids.has(e.target));
    return { nodes: keptNodes, edges: keptEdges };
  }, [data, types, group, focusId, depth]);

  const results = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return data.nodes.filter((n) => n.label.toLowerCase().includes(q)).slice(0, 8);
  }, [data.nodes, query]);

  const choose = (node: GraphNode) => {
    // Searching reveals the node even if a filter had hidden its type.
    setTypes((prev) => ({ ...prev, [node.nodeType as NodeType]: true }));
    setFocusId(node.id);
    setQuery('');
    requestAnimationFrame(() => canvasRef.current?.centerOn(node.id));
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="graph-view">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2 text-xs">
        <h1 className="m-0 text-sm font-semibold text-text-primary">
          {selection
            ? t('graphView.graph_of_the_selection_from', { canvasName: selection.canvasName })
            : t('graphView.workspace_graph')}
        </h1>

        <div className="relative">
          <label className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-text-tertiary"
              aria-hidden
            />
            <input
              type="search"
              data-testid="graph-search"
              aria-label={t('graphView.find_a_node')}
              value={query}
              placeholder={t('graphView.find_a_node_2')}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && results[0]) {
                  e.preventDefault();
                  choose(results[0]);
                }
              }}
              className="w-52 rounded border border-border bg-page py-1 pl-7 pr-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            />
          </label>
          {results.length > 0 && (
            <ul
              aria-label={t('graphView.matching_nodes')}
              className="absolute left-0 top-full z-20 mt-1 w-72 rounded-md border border-border bg-surface p-1 shadow-lg"
            >
              {results.map((node) => (
                <li key={node.id}>
                  <button
                    type="button"
                    data-testid="graph-search-result"
                    onClick={() => choose(node)}
                    className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-hover"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: nodeColor(node) }}
                      aria-hidden
                    />
                    <span className="truncate">{node.label || t('graphView.untitled')}</span>
                    <span className="ml-auto text-[10px] text-text-tertiary">
                      {node.nodeType === 'canvas_item'
                        ? node.group
                        : TYPE_LABELS[node.nodeType as NodeType]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <fieldset
          className="m-0 flex items-center gap-3 border-0 p-0"
          style={selection ? { display: 'none' } : undefined}
        >
          <legend className="sr-only">{t('graphView.show_node_types')}</legend>
          {FILTER_TYPES.map((type) => (
            <label key={type} className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                data-testid={`graph-type-${type}`}
                checked={types[type]}
                onChange={(e) => setTypes((prev) => ({ ...prev, [type]: e.target.checked }))}
              />
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ background: TYPE_SWATCH[type] }}
                aria-hidden
              />
              {TYPE_LABELS[type]}
            </label>
          ))}
        </fieldset>

        {groups.length > 0 && !selection && (
          <label className="flex items-center gap-1.5">
            {t('graphView.collection')}
            <select
              data-testid="graph-group"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              className="rounded border border-border bg-page px-1 py-0.5"
            >
              <option value="all">{t('graphView.all')}</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="flex items-center gap-1.5">
          {t('graphView.depth')}
          <input
            type="range"
            data-testid="graph-depth"
            min={0}
            max={3}
            step={1}
            value={depth}
            disabled={!focusId}
            onChange={(e) => setDepth(Number(e.target.value))}
            aria-valuetext={DEPTH_LABELS[depth]}
            aria-describedby="graph-depth-hint"
          />
          <span className="w-12 text-text-secondary">{DEPTH_LABELS[depth]}</span>
        </label>
        <span id="graph-depth-hint" className="sr-only">
          {t('graphView.select_a_node_to_limit_the')}
        </span>

        <button
          type="button"
          data-testid="graph-fit"
          onClick={() => canvasRef.current?.fit()}
          className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-hover"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden /> {t('graphView.fit_view')}
        </button>
        {focusId && (
          <button
            type="button"
            onClick={() => {
              setFocusId(null);
              setDepth(0);
            }}
            className="rounded border border-border px-2 py-1 hover:bg-hover"
          >
            {t('graphView.clear_selection')}
          </button>
        )}

        {selection && nodes.length > 0 && edges.length === 0 ? (
          <span data-testid="graph-no-edges" className="text-text-secondary">
            {t('graphView.these_items_have_no_connectors_or')}
          </span>
        ) : null}
        <span data-testid="graph-stats" className="ml-auto text-text-tertiary">
          {t('graphView.nodes_links', {
            count: nodes.length.toLocaleString(),
            count2: edges.length.toLocaleString(),
          })}
        </span>
      </div>

      <div ref={containerRef} className="relative min-h-0 flex-1 bg-page">
        {nodes.length === 0 ? (
          <div className="flex h-full items-center justify-center p-8 text-center text-sm text-text-tertiary">
            {loading
              ? t('graphView.loading_graph')
              : selection
                ? t('graphView.none_of_the_selected_items_is')
                : t('graphView.nothing_to_show_yet_link_pages')}
          </div>
        ) : (
          <GraphCanvas
            ref={canvasRef}
            nodes={nodes}
            edges={edges}
            focusId={focusId}
            ariaLabel={
              selection
                ? t('graphView.graph_of_the_selected_canvas_items')
                : t('graphView.workspace_graph_of_pages_references_and')
            }
            className="h-full w-full"
            onOpenNode={(node) =>
              selection ? selection.onReveal(node.id) : void openGraphNode(node, navigation)
            }
            onHoverNode={(node, x, y) => setHover(node ? { node, x, y } : null)}
          />
        )}

        {hover && containerRef.current && (
          <div
            role="tooltip"
            data-testid="graph-hover-card"
            style={{
              left: Math.min(
                hover.x - containerRef.current.getBoundingClientRect().left + 14,
                containerRef.current.clientWidth - 250,
              ),
              top: hover.y - containerRef.current.getBoundingClientRect().top + 14,
            }}
            className="pointer-events-none absolute z-10 w-60 rounded-md border border-border bg-surface p-2 text-xs shadow-lg"
          >
            <p className="m-0 font-semibold text-text-primary">
              {hover.node.label || t('graphView.untitled')}
            </p>
            <p className="m-0 mt-0.5 text-text-secondary">
              {hover.node.nodeType === 'canvas_item'
                ? hover.node.group
                : TYPE_LABELS[hover.node.nodeType as NodeType]}
              {hover.node.group && hover.node.nodeType !== 'canvas_item'
                ? ` · ${hover.node.group}`
                : ''}{' '}
              · {t('count.links', { count: hover.node.degree })}
            </p>
            <p className="m-0 mt-1 text-text-tertiary">
              {selection ? t('graphView.click_to_show_it_on_the') : t('graphView.click_to_open')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
