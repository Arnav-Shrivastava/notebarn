// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useMemo, useCallback } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  type Node,
  type Edge,
  type NodeProps,
  applyNodeChanges,
  applyEdgeChanges,
  type OnNodesChange,
  type OnEdgesChange,
  ReactFlowProvider,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { RichCardData, ConnectorData } from '../data';
import { RichCard } from './RichCard';

interface XYFlowCanvasProps {
  cards: RichCardData[];
  connectors: ConnectorData[];
  onCardUpdate?: (card: RichCardData) => void;
  onFpsTick?: (fps: number) => void;
  viewportRef?: React.MutableRefObject<{
    panTo: (x: number, y: number, zoom: number) => void;
    getViewport: () => { x: number; y: number; zoom: number };
  } | null>;
}

const RichCardNode: React.FC<NodeProps> = ({ data, selected }) => {
  const cardData = data as unknown as RichCardData;
  return <RichCard card={cardData} isSelected={selected} />;
};

const nodeTypes = {
  richCard: RichCardNode,
};

export const XYFlowCanvas: React.FC<XYFlowCanvasProps> = ({
  cards,
  connectors,
  onCardUpdate,
  viewportRef,
}) => {
  const initialNodes: Node[] = useMemo(() => {
    return cards.map((c) => ({
      id: c.id,
      type: 'richCard',
      position: { x: c.x, y: c.y },
      data: c as unknown as Record<string, unknown>,
      width: c.width,
      height: c.height,
    }));
  }, [cards]);

  const initialEdges: Edge[] = useMemo(() => {
    return connectors.map((conn) => ({
      id: conn.id,
      source: conn.sourceId,
      target: conn.targetId,
      type: 'smoothstep',
      animated: false,
      style: { stroke: '#94a3b8', strokeWidth: 1.5 },
    }));
  }, [connectors]);

  const [nodes, setNodes] = React.useState<Node[]>(initialNodes);
  const [edges, setEdges] = React.useState<Edge[]>(initialEdges);

  React.useEffect(() => {
    setNodes(initialNodes);
    setEdges(initialEdges);
  }, [initialNodes, initialEdges]);

  const onNodesChange: OnNodesChange = useCallback(
    (changes) => setNodes((nds) => applyNodeChanges(changes, nds)),
    []
  );

  const onEdgesChange: OnEdgesChange = useCallback(
    (changes) => setEdges((eds) => applyEdgeChanges(changes, eds)),
    []
  );

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          nodeTypes={nodeTypes}
          onlyRenderVisibleElements={true}
          minZoom={0.05}
          maxZoom={2}
          defaultViewport={{ x: 100, y: 100, zoom: 0.8 }}
          attributionPosition="bottom-right"
          fitViewOptions={{ padding: 0.2 }}
        >
          <Background color="#cbd5e1" gap={24} size={1} />
          <Controls />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  );
};

