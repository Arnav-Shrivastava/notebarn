// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type Annotation, HIGHLIGHT_DRAG_MIME, highlightPayloadOf } from '@notebarn/core';
import { GripVertical, MessageSquare } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ANNOTATION_COLORS, type AnnotationColor, parsePositionData } from './types';

interface HighlightOverlayProps {
  annotations: Annotation[];
  /** Needed to make a highlight draggable to a canvas: the paper it belongs to. */
  attachmentId?: string;
  referenceId?: string;
  pageNumber: number;
  activeAnnotationId: string | null;
  onSelectAnnotation: (annotation: Annotation, rect?: DOMRect) => void;
}

/**
 * A small handle at the corner of the selected highlight. Dragging it carries the highlight to a
 * canvas. It sits beside the highlight, not over it, so selecting text on the page still works.
 */
function DragGrip({
  annotation,
  left,
  top,
  attachmentId,
  referenceId,
}: {
  annotation: Annotation;
  left: string;
  top: string;
  attachmentId: string;
  referenceId?: string;
}) {
  return (
    <div
      draggable
      data-testid="highlight-drag-grip"
      role="img"
      aria-label={t('reader.drag_highlight')}
      title={t('reader.drag_highlight')}
      className="absolute z-20 flex h-6 w-5 -translate-y-1/2 translate-x-1 cursor-grab items-center justify-center rounded border border-border bg-[var(--bg-elevated)] text-text-secondary shadow-sm pointer-events-auto active:cursor-grabbing"
      style={{ left, top }}
      onClick={(e) => e.stopPropagation()}
      onDragStart={(e) => {
        e.dataTransfer.setData(
          HIGHLIGHT_DRAG_MIME,
          JSON.stringify(
            highlightPayloadOf(annotation, {
              attachmentId,
              referenceId: referenceId ?? null,
              citationKey: null,
            }),
          ),
        );
        e.dataTransfer.effectAllowed = 'copyMove';
      }}
    >
      <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
    </div>
  );
}

export const HighlightOverlay: React.FC<HighlightOverlayProps> = ({
  annotations,
  attachmentId,
  referenceId,
  pageNumber,
  activeAnnotationId,
  onSelectAnnotation,
}) => {
  const pageAnnotations = React.useMemo(() => {
    return annotations.filter((a) => a.pageNumber === pageNumber && !a.deletedAt);
  }, [annotations, pageNumber]);

  return (
    <div
      className="reader-highlight-overlay absolute inset-0 pointer-events-none"
      style={{
        zIndex: 1, // Under text layer (z: 2) so text selection continues to work cleanly
        mixBlendMode: 'multiply',
      }}
    >
      {/* 1. Freehand Ink Overlay (SVG) */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ zIndex: 1 }}>
        <title>{t('highlightOverlay.freehand_ink_annotations')}</title>
        {pageAnnotations
          .filter((a) => a.annotationType === 'ink')
          .map((a) => {
            const pos = parsePositionData(a.positionData);
            if (!pos.strokes || pos.strokes.length === 0) return null;
            const colorKey = (a.color as AnnotationColor) || 'yellow';
            const theme = ANNOTATION_COLORS[colorKey] ?? ANNOTATION_COLORS.yellow;
            const isSelected = a.id === activeAnnotationId;

            return pos.strokes.map((stroke) => {
              if (stroke.points.length < 2) return null;
              const firstPt = stroke.points[0];
              const d = stroke.points.reduce((acc, pt, idx) => {
                const cmd = idx === 0 ? 'M' : 'L';
                return `${acc} ${cmd} ${pt.x * 100}% ${pt.y * 100}%`;
              }, '');

              return (
                <path
                  data-pointer-shortcut
                  key={`${a.id}-stroke-${firstPt?.x ?? 0}-${firstPt?.y ?? 0}`}
                  d={d}
                  stroke={isSelected ? '#3b82f6' : stroke.color || theme.hex}
                  strokeWidth={stroke.width || 3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  className="pointer-events-auto cursor-pointer transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = (e.target as Element).getBoundingClientRect();
                    onSelectAnnotation(a, rect);
                  }}
                />
              );
            });
          })}
      </svg>

      {/* 2. Text Highlights & Underlines */}
      {pageAnnotations
        .filter((a) => a.annotationType === 'highlight' || a.annotationType === 'underline')
        .map((a) => {
          const pos = parsePositionData(a.positionData);
          const rects = pos.normalizedRects || [];
          const colorKey = (a.color as AnnotationColor) || 'yellow';
          const theme = ANNOTATION_COLORS[colorKey] ?? ANNOTATION_COLORS.yellow;
          const isSelected = a.id === activeAnnotationId;
          const isUnderline = a.annotationType === 'underline';

          return (
            <React.Fragment key={a.id}>
              {rects.map((rect) => (
                <div
                  key={`${a.id}-rect-${rect.x}-${rect.y}-${rect.width}`}
                  data-pointer-shortcut
                  className="absolute pointer-events-auto cursor-pointer rounded-xs transition-all duration-150"
                  style={{
                    left: `${rect.x * 100}%`,
                    top: `${rect.y * 100}%`,
                    width: `${rect.width * 100}%`,
                    height: `${rect.height * 100}%`,
                    backgroundColor: isUnderline
                      ? 'transparent'
                      : isSelected
                        ? 'rgba(59, 130, 246, 0.45)'
                        : theme.pdfBg,
                    borderBottom: isUnderline
                      ? `2.5px solid ${isSelected ? '#3b82f6' : theme.hex}`
                      : undefined,
                    boxShadow: isSelected
                      ? '0 0 0 2px #3b82f6'
                      : isUnderline
                        ? undefined
                        : `0 0 0 1px ${theme.border} inset`,
                  }}
                  title={
                    a.comment
                      ? t('highlightOverlay.note', { value: a.text || '', comment: a.comment })
                      : a.text || ''
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    const clientRect = (e.target as HTMLElement).getBoundingClientRect();
                    onSelectAnnotation(a, clientRect);
                  }}
                />
              ))}

              {isSelected && attachmentId && rects[0] ? (
                <DragGrip
                  annotation={a}
                  attachmentId={attachmentId}
                  referenceId={referenceId}
                  left={`${(rects[0].x + rects[0].width) * 100}%`}
                  top={`${(rects[0].y + rects[0].height / 2) * 100}%`}
                />
              ) : null}

              {/* Note indicator badge if comment exists */}
              {a.comment && rects.length > 0 && rects[0] && (
                <div
                  data-pointer-shortcut
                  className="absolute pointer-events-auto cursor-pointer flex items-center justify-center -translate-y-1/2 translate-x-1"
                  style={{
                    left: `${(rects[0].x + rects[0].width) * 100}%`,
                    top: `${rects[0].y * 100}%`,
                    zIndex: 10,
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    const clientRect = (e.target as HTMLElement).getBoundingClientRect();
                    onSelectAnnotation(a, clientRect);
                  }}
                >
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[9px] font-bold text-[var(--text-on-accent)] shadow-xs hover:scale-110 transition-transform">
                    <MessageSquare className="h-2.5 w-2.5" />
                  </span>
                </div>
              )}
            </React.Fragment>
          );
        })}

      {/* 3. Area / Figure Capture Rectangles */}
      {pageAnnotations
        .filter((a) => a.annotationType === 'area')
        .map((a) => {
          const pos = parsePositionData(a.positionData);
          const rect = pos.boundingRect || pos.normalizedRects?.[0];
          if (!rect) return null;
          const colorKey = (a.color as AnnotationColor) || 'blue';
          const theme = ANNOTATION_COLORS[colorKey] ?? ANNOTATION_COLORS.blue;
          const isSelected = a.id === activeAnnotationId;

          return (
            <div
              key={a.id}
              data-pointer-shortcut
              className="absolute pointer-events-auto cursor-pointer rounded-xs transition-all duration-150"
              style={{
                left: `${rect.x * 100}%`,
                top: `${rect.y * 100}%`,
                width: `${rect.width * 100}%`,
                height: `${rect.height * 100}%`,
                backgroundColor: isSelected
                  ? 'rgba(59, 130, 246, 0.15)'
                  : 'rgba(59, 130, 246, 0.08)',
                border: `2px dashed ${isSelected ? '#3b82f6' : theme.hex}`,
                boxShadow: isSelected ? '0 0 0 2px #3b82f6' : undefined,
              }}
              title={
                a.comment
                  ? t('highlightOverlay.area_capture_note', { comment: a.comment })
                  : t('highlightOverlay.area_capture')
              }
              onClick={(e) => {
                e.stopPropagation();
                const clientRect = (e.target as HTMLElement).getBoundingClientRect();
                onSelectAnnotation(a, clientRect);
              }}
            >
              <div className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-background/90 text-[10px] font-medium text-text-secondary border border-border shadow-xs">
                {t('highlightOverlay.figure_area')}
              </div>
              {isSelected && attachmentId ? (
                <DragGrip
                  annotation={a}
                  attachmentId={attachmentId}
                  referenceId={referenceId}
                  left="100%"
                  top="50%"
                />
              ) : null}
            </div>
          );
        })}

      {/* 4. Sticky Notes */}
      {pageAnnotations
        .filter((a) => a.annotationType === 'note')
        .map((a) => {
          const pos = parsePositionData(a.positionData);
          const pt = pos.notePosition || pos.normalizedRects?.[0] || { x: 0.1, y: 0.1 };
          const colorKey = (a.color as AnnotationColor) || 'yellow';
          const theme = ANNOTATION_COLORS[colorKey] ?? ANNOTATION_COLORS.yellow;
          const isSelected = a.id === activeAnnotationId;

          return (
            <div
              key={a.id}
              data-pointer-shortcut
              className="absolute pointer-events-auto cursor-pointer -translate-x-1/2 -translate-y-1/2 hover:scale-110 transition-transform"
              style={{
                left: `${pt.x * 100}%`,
                top: `${pt.y * 100}%`,
                zIndex: 10,
              }}
              onClick={(e) => {
                e.stopPropagation();
                const clientRect = (e.target as HTMLElement).getBoundingClientRect();
                onSelectAnnotation(a, clientRect);
              }}
            >
              <div
                className="flex h-6 w-6 items-center justify-center rounded shadow-sm border"
                style={{
                  backgroundColor: theme.hex,
                  borderColor: isSelected ? '#1e40af' : theme.border,
                  color: '#ffffff',
                }}
              >
                <MessageSquare className="h-3.5 w-3.5" />
              </div>
            </div>
          );
        })}
    </div>
  );
};
