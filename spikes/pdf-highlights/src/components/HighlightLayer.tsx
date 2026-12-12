// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import type { Highlight } from '../types';

interface HighlightLayerProps {
  highlights: Highlight[];
  pageNumber: number;
}

const COLOR_MAP: Record<string, { bg: string; border: string }> = {
  yellow: { bg: 'rgba(250, 204, 21, 0.38)', border: 'rgba(234, 179, 8, 0.6)' },
  green: { bg: 'rgba(74, 222, 128, 0.38)', border: 'rgba(34, 197, 94, 0.6)' },
  blue: { bg: 'rgba(96, 165, 250, 0.38)', border: 'rgba(59, 130, 246, 0.6)' },
  purple: { bg: 'rgba(192, 132, 252, 0.38)', border: 'rgba(168, 85, 247, 0.6)' },
};

export const HighlightLayer: React.FC<HighlightLayerProps> = ({ highlights, pageNumber }) => {
  const pageHighlights = highlights.filter((h) => h.pageNumber === pageNumber);

  return (
    <div
      className="highlight-layer"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 1, // Beneath textLayer (z: 2) so text selection works, above canvas (z: 0)
        mixBlendMode: 'multiply',
      }}
    >
      {pageHighlights.map((hl) => {
        const theme = COLOR_MAP[hl.color] ?? COLOR_MAP['yellow']!;
        return (
          <React.Fragment key={hl.id}>
            {hl.normalizedRects.map((rect, rIdx) => (
              <div
                key={`${hl.id}-r${rIdx}`}
                className="highlight-rect"
                title={`"${hl.textAnchor.exact}"`}
                style={{
                  position: 'absolute',
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.width * 100}%`,
                  height: `${rect.height * 100}%`,
                  backgroundColor: theme.bg,
                  boxShadow: `0 0 0 1px ${theme.border} inset`,
                  borderRadius: '2px',
                  transition: 'opacity 0.15s ease',
                }}
              />
            ))}
          </React.Fragment>
        );
      })}
    </div>
  );
};
