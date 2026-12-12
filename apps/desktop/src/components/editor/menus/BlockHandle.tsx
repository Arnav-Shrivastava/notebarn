// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Editor } from '@tiptap/core';
import {
  CheckSquare,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Plus,
  Quote,
  Trash2,
  Type,
} from 'lucide-react';
import * as React from 'react';
import { t } from '../../../lib/i18n';

interface BlockHandleProps {
  editor: Editor;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onDragStateChange?: (isDragging: boolean) => void;
  onDropTargetChange?: (
    target: { top: number; left: number; width: number; pos: number } | null,
  ) => void;
}

export function BlockHandle({
  editor,
  containerRef,
  onDragStateChange,
  onDropTargetChange,
}: BlockHandleProps) {
  const [handlePosition, setHandlePosition] = React.useState<{
    top: number;
    left: number;
  } | null>(null);
  const [activeBlock, setActiveBlock] = React.useState<{
    pos: number;
    node: unknown;
    dom: HTMLElement;
  } | null>(null);
  const [isOpenMenu, setIsOpenMenu] = React.useState(false);
  const [isHovered, setIsHovered] = React.useState(false);
  const isDraggingRef = React.useRef(false);

  // Track block under cursor on mousemove within editor container
  React.useEffect(() => {
    const container = containerRef.current;
    if (!container || !editor) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingRef.current || isOpenMenu) return;

      const target = document.elementFromPoint(e.clientX, e.clientY);
      if (!target || !container.contains(target)) {
        if (!isHovered) {
          setHandlePosition(null);
          setActiveBlock(null);
        }
        return;
      }

      // Find top-level child under .ProseMirror
      const proseMirrorEl = container.querySelector('.ProseMirror');
      if (!proseMirrorEl) return;

      let el: HTMLElement | null = target as HTMLElement;
      while (el && el.parentElement !== proseMirrorEl && el !== proseMirrorEl) {
        el = el.parentElement;
      }

      if (!el || el === proseMirrorEl) return;

      try {
        const pos = editor.view.posAtDOM(el, 0);
        const resolved = editor.state.doc.resolve(pos);
        // Find depth 1 node
        const depth = Math.min(1, resolved.depth);
        const blockNode = resolved.node(depth);
        const blockStartPos = depth > 0 ? resolved.before(depth) : 0;

        const rect = el.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();

        setHandlePosition({
          top: rect.top - containerRect.top + 2,
          left: -38,
        });

        setActiveBlock({
          pos: blockStartPos,
          node: blockNode,
          dom: el,
        });
      } catch {
        // Position lookup failed safely
      }
    };

    container.addEventListener('mousemove', handleMouseMove);
    return () => container.removeEventListener('mousemove', handleMouseMove);
  }, [containerRef, editor, isHovered, isOpenMenu]);

  // Insert block below
  const handleAddBlockBelow = () => {
    if (!activeBlock || !editor) return;
    try {
      const resolved = editor.state.doc.resolve(activeBlock.pos);
      const insertPos = resolved.after(1);
      editor
        .chain()
        .focus()
        .insertContentAt(insertPos, { type: 'paragraph' })
        .setTextSelection(insertPos + 1)
        .run();
    } catch {
      editor.chain().focus().run();
    }
  };

  // Turn into transformation
  const handleTurnInto = (type: string, _options?: Record<string, unknown>) => {
    if (!activeBlock || !editor) return;
    setIsOpenMenu(false);

    try {
      // Set selection to current block
      editor
        .chain()
        .focus()
        .setTextSelection(activeBlock.pos + 1)
        .run();

      switch (type) {
        case 'paragraph':
          editor.chain().focus().setParagraph().run();
          break;
        case 'h1':
          editor.chain().focus().setHeading({ level: 1 }).run();
          break;
        case 'h2':
          editor.chain().focus().setHeading({ level: 2 }).run();
          break;
        case 'h3':
          editor.chain().focus().setHeading({ level: 3 }).run();
          break;
        case 'bulletList':
          editor.chain().focus().toggleBulletList().run();
          break;
        case 'orderedList':
          editor.chain().focus().toggleOrderedList().run();
          break;
        case 'taskList':
          editor.chain().focus().toggleTaskList().run();
          break;
        case 'blockquote':
          editor.chain().focus().toggleBlockquote().run();
          break;
        case 'callout':
          editor.chain().focus().setNode('callout', { icon: '💡', color: 'blue' }).run();
          break;
        case 'delete': {
          const resolved = editor.state.doc.resolve(activeBlock.pos);
          const from = activeBlock.pos;
          const to = resolved.after(1);
          editor.chain().focus().deleteRange({ from, to }).run();
          setHandlePosition(null);
          setActiveBlock(null);
          break;
        }
      }
    } catch (err) {
      console.error('Turn into error:', err);
    }
  };

  // Drag-and-drop reordering
  const handleDragStart = (e: React.DragEvent) => {
    if (!activeBlock) return;
    isDraggingRef.current = true;
    onDragStateChange?.(true);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(activeBlock.pos));
    e.dataTransfer.setData('application/notebarn-block-pos', String(activeBlock.pos));
  };

  const handleDragEnd = () => {
    isDraggingRef.current = false;
    onDragStateChange?.(false);
    onDropTargetChange?.(null);
  };

  if (!handlePosition || !activeBlock) return null;

  return (
    <div
      style={{
        top: `${handlePosition.top}px`,
        left: `${handlePosition.left}px`,
      }}
      className={`absolute z-30 flex items-center gap-0.5 select-none transition-opacity duration-100 ease-in-out ${
        isHovered || isOpenMenu ? 'opacity-100' : 'opacity-70 hover:opacity-100'
      }`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => {
        setIsHovered(false);
        if (!isOpenMenu) {
          setHandlePosition(null);
          setActiveBlock(null);
        }
      }}
    >
      {/* Plus button to add block below */}
      <button
        type="button"
        onClick={handleAddBlockBelow}
        className="flex h-5 w-5 items-center justify-center rounded text-text-tertiary hover:bg-hover hover:text-text-primary transition-colors"
        title={t('blockHandle.click_to_add_block_below')}
        aria-label={t('blockHandle.add_block_below')}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>

      {/* Six-dot handle for drag and drop & Turn Into menu */}
      <div className="relative">
        <button
          type="button"
          draggable
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onClick={() => setIsOpenMenu((prev) => !prev)}
          className="flex h-5 w-5 cursor-grab active:cursor-grabbing items-center justify-center rounded text-text-tertiary hover:bg-hover hover:text-text-primary transition-colors"
          title={t('blockHandle.drag_to_move_click_to_turn')}
          aria-label={t('blockHandle.block_actions')}
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>

        {/* "Turn into" Dropdown Popover */}
        {isOpenMenu && (
          <div
            className="absolute left-6 top-0 z-50 w-48 rounded-lg border border-border bg-surface p-1 shadow-xl text-xs space-y-0.5"
            onMouseLeave={() => setIsOpenMenu(false)}
          >
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-text-tertiary">
              {t('blockHandle.turn_into')}
            </div>

            <button
              type="button"
              onClick={() => handleTurnInto('paragraph')}
              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-text hover:bg-hover transition-colors"
            >
              <Type className="h-3.5 w-3.5 text-text-secondary" />
              <span>{t('blockHandle.text')}</span>
            </button>

            <button
              type="button"
              onClick={() => handleTurnInto('h1')}
              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-text hover:bg-hover transition-colors"
            >
              <Heading1 className="h-3.5 w-3.5 text-text-secondary" />
              <span>{t('blockHandle.heading_1')}</span>
            </button>

            <button
              type="button"
              onClick={() => handleTurnInto('h2')}
              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-text hover:bg-hover transition-colors"
            >
              <Heading2 className="h-3.5 w-3.5 text-text-secondary" />
              <span>{t('blockHandle.heading_2')}</span>
            </button>

            <button
              type="button"
              onClick={() => handleTurnInto('h3')}
              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-text hover:bg-hover transition-colors"
            >
              <Heading3 className="h-3.5 w-3.5 text-text-secondary" />
              <span>{t('blockHandle.heading_3')}</span>
            </button>

            <button
              type="button"
              onClick={() => handleTurnInto('bulletList')}
              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-text hover:bg-hover transition-colors"
            >
              <List className="h-3.5 w-3.5 text-text-secondary" />
              <span>{t('blockHandle.bulleted_list')}</span>
            </button>

            <button
              type="button"
              onClick={() => handleTurnInto('orderedList')}
              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-text hover:bg-hover transition-colors"
            >
              <ListOrdered className="h-3.5 w-3.5 text-text-secondary" />
              <span>{t('blockHandle.numbered_list')}</span>
            </button>

            <button
              type="button"
              onClick={() => handleTurnInto('taskList')}
              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-text hover:bg-hover transition-colors"
            >
              <CheckSquare className="h-3.5 w-3.5 text-text-secondary" />
              <span>{t('blockHandle.to_do_list')}</span>
            </button>

            <button
              type="button"
              onClick={() => handleTurnInto('blockquote')}
              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-text hover:bg-hover transition-colors"
            >
              <Quote className="h-3.5 w-3.5 text-text-secondary" />
              <span>{t('blockHandle.quote')}</span>
            </button>

            <div className="border-t border-border my-1" />

            <button
              type="button"
              onClick={() => handleTurnInto('delete')}
              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-danger hover:bg-danger/10 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('blockHandle.delete_block')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
