// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useState, memo, useCallback } from 'react';
import type { RichCardData } from '../data';

interface RichCardProps {
  card: RichCardData;
  onUpdate?: (updated: RichCardData) => void;
  onPointerDownHeader?: (e: React.PointerEvent, cardId: string) => void;
  isSelected?: boolean;
}

export const RichCard: React.FC<RichCardProps> = memo(({
  card,
  onUpdate,
  onPointerDownHeader,
  isSelected,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState(card.title);
  const [body, setBody] = useState(card.body);

  const handleSave = useCallback(() => {
    setIsEditing(false);
    if (onUpdate && (title !== card.title || body !== card.body)) {
      onUpdate({ ...card, title, body });
    }
  }, [card, title, body, onUpdate]);

  const handleHeaderPointerDown = (e: React.PointerEvent) => {
    if (isEditing) return; // Allow text selection when editing
    if (onPointerDownHeader) {
      onPointerDownHeader(e, card.id);
    }
  };

  return (
    <div
      data-testid={`card-${card.id}`}
      style={{
        width: `${card.width}px`,
        minHeight: `${card.height}px`,
        backgroundColor: '#ffffff',
        borderRadius: '8px',
        border: isSelected ? '2px solid #2563eb' : '1px solid #e2e8f0',
        boxShadow: isSelected
          ? '0 10px 15px -3px rgba(37, 99, 235, 0.15), 0 4px 6px -4px rgba(0, 0, 0, 0.1)'
          : '0 1px 3px 0 rgba(0, 0, 0, 0.08), 0 1px 2px -1px rgba(0, 0, 0, 0.04)',
        display: 'flex',
        flexDirection: 'column',
        boxSizing: 'border-box',
        overflow: 'hidden',
        userSelect: isEditing ? 'text' : 'none',
        transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
      }}
    >
      {/* Header bar (Drag handle) */}
      <div
        onPointerDown={handleHeaderPointerDown}
        style={{
          padding: '8px 12px',
          borderBottom: '1px solid #f1f5f9',
          backgroundColor: '#fafbfc',
          cursor: isEditing ? 'default' : 'grab',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
          <span
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: card.color,
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontSize: '11px',
              fontWeight: 600,
              color: '#64748b',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {card.tag}
          </span>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (isEditing) {
              handleSave();
            } else {
              setIsEditing(true);
            }
          }}
          style={{
            fontSize: '11px',
            padding: '2px 6px',
            background: isEditing ? '#2563eb' : '#f1f5f9',
            color: isEditing ? '#ffffff' : '#475569',
            border: 'none',
            borderRadius: '4px',
            cursor: 'pointer',
            fontWeight: 500,
          }}
        >
          {isEditing ? 'Save' : 'Edit'}
        </button>
      </div>

      {/* Card Content */}
      <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
        {/* Title */}
        {isEditing ? (
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            style={{
              fontSize: '13px',
              fontWeight: 600,
              padding: '4px 6px',
              border: '1px solid #cbd5e1',
              borderRadius: '4px',
              width: '100%',
              boxSizing: 'border-box',
              outline: 'none',
            }}
          />
        ) : (
          <h4
            style={{
              margin: 0,
              fontSize: '13px',
              fontWeight: 600,
              color: '#0f172a',
              lineHeight: 1.35,
            }}
          >
            {card.title}
          </h4>
        )}

        {/* Citation Chip */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            backgroundColor: '#f1f5f9',
            borderRadius: '12px',
            padding: '2px 8px',
            fontSize: '10px',
            color: '#334155',
            fontWeight: 500,
            alignSelf: 'flex-start',
            maxWidth: '100%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            border: '1px solid #e2e8f0',
          }}
        >
          📄 {card.citation}
        </div>

        {/* Optional Diagram / Image */}
        {card.hasImage && card.imageUrl && (
          <div
            style={{
              width: '100%',
              height: '80px',
              borderRadius: '4px',
              overflow: 'hidden',
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <img
              src={card.imageUrl}
              alt="Diagram preview"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              loading="lazy"
            />
          </div>
        )}

        {/* Body Text */}
        {isEditing ? (
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
            style={{
              fontSize: '11px',
              padding: '6px',
              border: '1px solid #cbd5e1',
              borderRadius: '4px',
              width: '100%',
              boxSizing: 'border-box',
              resize: 'vertical',
              lineHeight: 1.45,
              color: '#334155',
              outline: 'none',
              fontFamily: 'inherit',
            }}
          />
        ) : (
          <p
            style={{
              margin: 0,
              fontSize: '11px',
              lineHeight: 1.45,
              color: '#475569',
              overflow: 'hidden',
              display: '-webkit-box',
              WebkitLineClamp: card.hasImage ? 3 : 5,
              WebkitBoxOrient: 'vertical',
            }}
          >
            {card.body}
          </p>
        )}
      </div>
    </div>
  );
});
RichCard.displayName = 'RichCard';

