// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { EditorContent } from '@tiptap/react';
import * as React from 'react';
import './editor.css';
import { registerPageEditor } from '../../lib/openPageEditors';
import { EditorHostContext } from './EditorHostContext';
import { KeyboardShortcuts } from './extensions/KeyboardShortcuts';
import { PasteHandler } from './extensions/PasteHandler';
import { SlashCommand, type SlashMenuState } from './extensions/SlashCommand';
import { WikiLinkTrigger } from './links/WikiLinkTrigger';
import { BlockDropIndicator } from './menus/BlockDropIndicator';
import { BlockHandle } from './menus/BlockHandle';
import { FloatingToolbar } from './menus/FloatingToolbar';
import { MentionMenu } from './menus/MentionMenu';
import { SlashMenu } from './menus/SlashMenu';
import { TableControls } from './menus/TableControls';
import { NODE_EXTENSIONS } from './nodeExtensions';
import { FootnoteArea } from './research/Footnotes';
import { type MentionMenuState, MentionTrigger } from './research/MentionTrigger';
import {
  createQuoteAttrs,
  HIGHLIGHT_DRAG_MIME,
  type HighlightDragPayload,
} from './research/QuoteBlock';
import { ResearchIndexExtension } from './research/ResearchIndexExtension';
import type { BlockEditorProps } from './types';
import { useBlockEditor } from './useBlockEditor';
import { WritingHelp } from './writing/WritingHelp';

export function BlockEditor({
  pageId,
  workspaceId,
  isLocked = false,
  pageFont = 'sans',
  width = 'default',
  onEditorReady,
  onOpenPdf,
  onOpenItem,
  onOpenPage,
}: BlockEditorProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [slashMenuState, setSlashMenuState] = React.useState<SlashMenuState | null>(null);
  const [mentionMenuState, setMentionMenuState] = React.useState<MentionMenuState | null>(null);
  const [wikiLinkMenuState, setWikiLinkMenuState] = React.useState<MentionMenuState | null>(null);
  const [dropTarget, setDropTarget] = React.useState<{
    top: number;
    left: number;
    width: number;
    pos: number;
  } | null>(null);

  const additionalExtensions = React.useMemo(() => {
    return [
      ...NODE_EXTENSIONS,
      ResearchIndexExtension,
      WikiLinkTrigger.configure({
        onStateChange: setWikiLinkMenuState,
      }),
      SlashCommand.configure({
        onStateChange: setSlashMenuState,
      }),
      MentionTrigger.configure({
        onStateChange: setMentionMenuState,
      }),
      KeyboardShortcuts,
      PasteHandler,
    ];
  }, []);

  const { editor, isLoaded } = useBlockEditor({
    pageId,
    workspaceId,
    isLocked,
    additionalExtensions,
    onReady: () => {
      if (editor) onEditorReady?.(editor);
    },
  });

  React.useEffect(() => {
    if (editor && onEditorReady) {
      onEditorReady(editor);
    }
  }, [editor, onEditorReady]);

  // Lets the pre-submission checklist read what is typed and jump to a place in it.
  React.useEffect(
    () => (editor && isLoaded ? registerPageEditor(pageId, editor) : undefined),
    [editor, isLoaded, pageId],
  );

  // Handle block drag over the editor container
  const handleDragOver = (e: React.DragEvent) => {
    if (!editor) return;
    const isBlockDrag = e.dataTransfer.types.includes('application/notebarn-block-pos');
    const isHighlightDrag = e.dataTransfer.types.includes(HIGHLIGHT_DRAG_MIME);
    if (!isBlockDrag && !isHighlightDrag) return;

    e.preventDefault();
    e.dataTransfer.dropEffect = isHighlightDrag ? 'copy' : 'move';

    const container = containerRef.current;
    if (!container) return;

    const target = document.elementFromPoint(e.clientX, e.clientY);
    const proseMirrorEl = container.querySelector('.ProseMirror');
    if (!target || !proseMirrorEl || !container.contains(target)) return;

    let el: HTMLElement | null = target as HTMLElement;
    while (el && el.parentElement !== proseMirrorEl && el !== proseMirrorEl) {
      el = el.parentElement;
    }

    if (!el || el === proseMirrorEl) return;

    try {
      const pos = editor.view.posAtDOM(el, 0);
      const resolved = editor.state.doc.resolve(pos);
      const rect = el.getBoundingClientRect();
      const isBelow = e.clientY > rect.top + rect.height / 2;

      const targetPos = isBelow ? resolved.after(1) : resolved.before(1);
      const indicatorTop = isBelow ? rect.bottom : rect.top;

      setDropTarget({
        top: indicatorTop,
        left: rect.left,
        width: rect.width,
        pos: targetPos,
      });
    } catch {
      // safe fallback
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!containerRef.current?.contains(e.relatedTarget as Node)) {
      setDropTarget(null);
    }
  };

  const insertQuoteFromHighlight = async (payload: HighlightDragPayload, pos: number | null) => {
    if (!editor) return;
    const attrs = await createQuoteAttrs(workspaceId, pageId, payload);
    const target = pos ?? editor.state.doc.content.size;
    editor.chain().focus().insertContentAt(target, { type: 'quoteBlock', attrs }).run();
  };

  const handleDrop = (e: React.DragEvent) => {
    const rawHighlight = e.dataTransfer.getData(HIGHLIGHT_DRAG_MIME);
    if (rawHighlight && editor && !isLocked) {
      e.preventDefault();
      const pos = dropTarget?.pos ?? null;
      setDropTarget(null);
      try {
        void insertQuoteFromHighlight(JSON.parse(rawHighlight) as HighlightDragPayload, pos);
      } catch (err) {
        console.error('Failed to read dropped highlight:', err);
      }
      return;
    }

    const rawPos = e.dataTransfer.getData('application/notebarn-block-pos');
    if (!rawPos || !dropTarget || !editor) return;

    e.preventDefault();
    const sourcePos = Number.parseInt(rawPos, 10);
    const targetPos = dropTarget.pos;
    setDropTarget(null);

    if (Number.isNaN(sourcePos) || sourcePos === targetPos) return;

    try {
      const state = editor.state;
      const resolved = state.doc.resolve(sourcePos);
      const node = state.doc.child(resolved.index(0));
      const nodeSize = node.nodeSize;

      const tr = state.tr;
      if (sourcePos < targetPos) {
        tr.delete(sourcePos, sourcePos + nodeSize);
        tr.insert(targetPos - nodeSize, node);
      } else {
        tr.delete(sourcePos, sourcePos + nodeSize);
        tr.insert(targetPos, node);
      }
      editor.view.dispatch(tr);
    } catch (err) {
      console.error('Failed to move block on drop:', err);
    }
  };

  const host = React.useMemo(
    () => ({ workspaceId, pageId, onOpenPdf, onOpenItem, onOpenPage }),
    [workspaceId, pageId, onOpenPdf, onOpenItem, onOpenPage],
  );

  const widthClass =
    width === 'wide' ? 'max-w-[1100px]' : width === 'full' ? 'max-w-full px-6' : 'max-w-[720px]';

  const fontClass =
    pageFont === 'serif' ? 'font-serif' : pageFont === 'mono' ? 'font-mono' : 'font-sans';

  if (!isLoaded) {
    return (
      <div className={`mx-auto w-full ${widthClass} py-6 space-y-3`}>
        <div className="h-4 w-3/4 animate-pulse rounded bg-border/40" />
        <div className="h-4 w-full animate-pulse rounded bg-border/40" />
        <div className="h-4 w-5/6 animate-pulse rounded bg-border/40" />
      </div>
    );
  }

  return (
    <EditorHostContext.Provider value={host}>
      <div
        ref={containerRef}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`notebarn-editor mx-auto w-full ${widthClass} ${fontClass} relative transition-all duration-150`}
        data-font={pageFont}
      >
        {editor && !isLocked && (
          <BlockHandle
            editor={editor}
            containerRef={containerRef}
            onDropTargetChange={setDropTarget}
          />
        )}

        <BlockDropIndicator
          top={dropTarget?.top ?? null}
          left={dropTarget?.left ?? null}
          width={dropTarget?.width ?? null}
        />

        {editor && slashMenuState?.isOpen && !isLocked && (
          <SlashMenu
            editor={editor}
            query={slashMenuState.query}
            range={slashMenuState.range}
            position={slashMenuState.position}
            onClose={() => setSlashMenuState(null)}
          />
        )}

        {editor && mentionMenuState?.isOpen && !isLocked && (
          <MentionMenu
            editor={editor}
            workspaceId={workspaceId}
            query={mentionMenuState.query}
            range={mentionMenuState.range}
            position={mentionMenuState.position}
            onClose={() => setMentionMenuState(null)}
          />
        )}

        {editor && wikiLinkMenuState?.isOpen && !isLocked && (
          <MentionMenu
            mode="wikilink"
            editor={editor}
            workspaceId={workspaceId}
            query={wikiLinkMenuState.query}
            range={wikiLinkMenuState.range}
            position={wikiLinkMenuState.position}
            onClose={() => setWikiLinkMenuState(null)}
          />
        )}

        {editor && !isLocked && <FloatingToolbar editor={editor} />}

        {editor && !isLocked && <WritingHelp editor={editor} />}

        {editor && !isLocked && <TableControls editor={editor} />}

        <EditorContent editor={editor} data-tour="page-editor" />
        {editor && <FootnoteArea editor={editor} />}
      </div>
    </EditorHostContext.Provider>
  );
}
