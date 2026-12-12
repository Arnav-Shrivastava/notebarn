// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import type { RichCardData, ConnectorData } from '../data';
import { CardSpatialIndex } from '../spatialIndex';
import { RichCard } from './RichCard';

interface CustomVirtualizedCanvasProps {
  cards: RichCardData[];
  connectors: ConnectorData[];
  onCardUpdate?: (card: RichCardData) => void;
  onFpsTick?: (fps: number) => void;
}

export interface ViewportState {
  x: number;
  y: number;
  zoom: number;
}

export const CustomVirtualizedCanvas: React.FC<CustomVirtualizedCanvasProps> = ({
  cards,
  connectors,
  onCardUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Viewport transform state
  const [viewport, setViewport] = useState<ViewportState>({ x: 100, y: 100, zoom: 0.8 });
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  // Local card state & spatial index
  const [cardList, setCardList] = useState<RichCardData[]>(cards);
  useEffect(() => {
    setCardList(cards);
  }, [cards]);

  const spatialIndex = useMemo(() => {
    return new CardSpatialIndex(cardList);
  }, [cardList]);

  const cardMap = useMemo(() => {
    const map = new Map<string, RichCardData>();
    for (const c of cardList) {
      map.set(c.id, c);
    }
    return map;
  }, [cardList]);

  // Dimensions
  const [containerSize, setContainerSize] = useState({ width: 1200, height: 800 });

  useEffect(() => {
    const updateSize = () => {
      if (containerRef.current) {
        const { clientWidth, clientHeight } = containerRef.current;
        setContainerSize({ width: clientWidth, height: clientHeight });
      }
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  // Compute visible cards via Spatial Index (R-tree)
  const visibleCards = useMemo(() => {
    const { x, y, zoom } = viewport;
    const { width, height } = containerSize;

    // Overscan margin (world units) to buffer rapid panning
    const overscan = Math.min(400, 300 / Math.max(0.2, zoom));

    const minX = -x / zoom - overscan;
    const minY = -y / zoom - overscan;
    const maxX = (-x + width) / zoom + overscan;
    const maxY = (-y + height) / zoom + overscan;

    return spatialIndex.query({ minX, minY, maxX, maxY });
  }, [viewport, containerSize, spatialIndex]);

  // Visible card IDs for fast connector culling
  const visibleCardIdSet = useMemo(() => {
    return new Set(visibleCards.map((c) => c.id));
  }, [visibleCards]);

  // Draw connectors on HTML5 canvas
  const drawConnectors = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = containerSize.width;
    const height = containerSize.height;

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    // Apply viewport transform to canvas
    const { x, y, zoom } = viewportRef.current;
    ctx.translate(x, y);
    ctx.scale(zoom, zoom);

    // Render connectors
    ctx.lineWidth = 1.5 / Math.max(0.5, zoom);
    ctx.strokeStyle = '#94a3b8';
    ctx.fillStyle = '#64748b';

    for (let i = 0; i < connectors.length; i++) {
      const conn = connectors[i]!;
      // Cull connectors if neither endpoint is visible
      if (!visibleCardIdSet.has(conn.sourceId) && !visibleCardIdSet.has(conn.targetId)) {
        continue;
      }

      const source = cardMap.get(conn.sourceId);
      const target = cardMap.get(conn.targetId);
      if (!source || !target) continue;

      const sx = source.x + source.width;
      const sy = source.y + source.height / 2;
      const tx = target.x;
      const ty = target.y + target.height / 2;

      const dx = Math.abs(tx - sx) * 0.5;

      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.bezierCurveTo(sx + dx, sy, tx - dx, ty, tx, ty);
      ctx.stroke();

      // Draw arrow head
      const arrowSize = 6;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - arrowSize, ty - arrowSize * 0.6);
      ctx.lineTo(tx - arrowSize, ty + arrowSize * 0.6);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }, [connectors, cardMap, visibleCardIdSet, containerSize]);

  useEffect(() => {
    drawConnectors();
  }, [drawConnectors, viewport]);

  // Pan interaction
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, vpX: 0, vpY: 0 });

  // Dragging a card
  const draggingCardRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origCardX: number;
    origCardY: number;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent) => {
    // If clicking background, start pan
    if (e.target === containerRef.current || e.target === canvasRef.current) {
      isPanningRef.current = true;
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        vpX: viewport.x,
        vpY: viewport.y,
      };
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isPanningRef.current) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      setViewport((prev) => ({
        ...prev,
        x: panStartRef.current.vpX + dx,
        y: panStartRef.current.vpY + dy,
      }));
    } else if (draggingCardRef.current) {
      const drag = draggingCardRef.current;
      const dx = (e.clientX - drag.startX) / viewport.zoom;
      const dy = (e.clientY - drag.startY) / viewport.zoom;

      const newCardX = Math.round(drag.origCardX + dx);
      const newCardY = Math.round(drag.origCardY + dy);

      setCardList((prev) =>
        prev.map((c) => (c.id === drag.id ? { ...c, x: newCardX, y: newCardY } : c))
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isPanningRef.current) {
      isPanningRef.current = false;
      try {
        (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
    }
    if (draggingCardRef.current) {
      const drag = draggingCardRef.current;
      draggingCardRef.current = null;
      const updatedCard = cardList.find((c) => c.id === drag.id);
      if (updatedCard) {
        spatialIndex.updateCardPosition(updatedCard);
        onCardUpdate?.(updatedCard);
      }
    }
  };

  // Zoom interaction via wheel
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.87;
    const newZoom = Math.min(2.0, Math.max(0.05, viewport.zoom * zoomFactor));

    // Keep world coordinate under cursor invariant
    const worldX = (cursorX - viewport.x) / viewport.zoom;
    const worldY = (cursorY - viewport.y) / viewport.zoom;

    const newX = cursorX - worldX * newZoom;
    const newY = cursorY - worldY * newZoom;

    setViewport({ x: newX, y: newY, zoom: newZoom });
  };

  const handleCardHeaderPointerDown = (e: React.PointerEvent, cardId: string) => {
    e.stopPropagation();
    const card = cardMap.get(cardId);
    if (!card) return;

    draggingCardRef.current = {
      id: cardId,
      startX: e.clientX,
      startY: e.clientY,
      origCardX: card.x,
      origCardY: card.y,
    };
  };

  const handleCardUpdate = (updated: RichCardData) => {
    setCardList((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    spatialIndex.updateCardPosition(updated);
    onCardUpdate?.(updated);
  };

  return (
    <div
      ref={containerRef}
      data-testid="custom-canvas-container"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onWheel={handleWheel}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: '#f7f6f3',
        cursor: isPanningRef.current ? 'grabbing' : 'default',
        touchAction: 'none',
      }}
    >
      {/* Background Grid Pattern */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          backgroundImage: 'radial-gradient(#cbd5e1 1.2px, transparent 1.2px)',
          backgroundSize: `${24 * viewport.zoom}px ${24 * viewport.zoom}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
          opacity: 0.7,
        }}
      />

      {/* HTML5 Canvas for Connectors */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        }}
      />

      {/* Virtualized DOM Cards Viewport */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          transform: `translate3d(${viewport.x}px, ${viewport.y}px, 0px) scale(${viewport.zoom})`,
          transformOrigin: '0 0',
          willChange: 'transform',
        }}
      >
        {visibleCards.map((card) => (
          <div
            key={card.id}
            style={{
              position: 'absolute',
              left: `${card.x}px`,
              top: `${card.y}px`,
              width: `${card.width}px`,
              willChange: 'transform',
            }}
          >
            <RichCard
              card={card}
              onUpdate={handleCardUpdate}
              onPointerDownHeader={handleCardHeaderPointerDown}
            />
          </div>
        ))}
      </div>

      {/* Virtualization Stats Overlay */}
      <div
        style={{
          position: 'absolute',
          bottom: '12px',
          left: '12px',
          backgroundColor: 'rgba(255, 255, 255, 0.92)',
          padding: '6px 12px',
          borderRadius: '6px',
          fontSize: '11px',
          color: '#475569',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          pointerEvents: 'none',
          display: 'flex',
          gap: '12px',
        }}
      >
        <span>
          <strong>Total Cards:</strong> {cardList.length}
        </span>
        <span>
          <strong>Mounted DOM Nodes:</strong> {visibleCards.length} (
          {((visibleCards.length / cardList.length) * 100).toFixed(1)}%)
        </span>
        <span>
          <strong>Zoom:</strong> {(viewport.zoom * 100).toFixed(0)}%
        </span>
      </div>
    </div>
  );
};

