// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Extension } from '@tiptap/core';
import Placeholder from '@tiptap/extension-placeholder';
import { EditorContent, useEditor } from '@tiptap/react';
import * as React from 'react';
import { redo, undo, ySyncPlugin, ySyncPluginKey, yUndoPlugin } from 'y-prosemirror';
import * as Y from 'yjs';
import { t } from '../../lib/i18n';
import { canvasCardDocumentStore } from '../../lib/yjsDocumentStore';
import { createStarterKit } from '../editor/nodeExtensions';
import { useYjsDocument } from '../editor/useYjsDocument';
import { cardDoc } from './cardDocs';

interface CardEditorProps {
  workspaceId: string;
  itemId: string;
  /** Text shown before this card had its own document; copied in the first time. */
  initialText: string;
  label: string;
  onTextChange: (plainText: string) => void;
  onDone: () => void;
}

/**
 * The editor for one canvas card: the same editor core as pages with a reduced block set
 * (paragraphs, headings, lists, quotes, marks), bound to the card's own Yjs document. Only the
 * card being edited mounts one. Undo inside it is the card's own history.
 */
export function CardEditor({
  workspaceId,
  itemId,
  initialText,
  label,
  onTextChange,
  onDone,
}: CardEditorProps) {
  const entry = React.useMemo(() => cardDoc(itemId), [itemId]);
  const yDoc = entry.yDoc;
  const editorRef = React.useRef<ReturnType<typeof useEditor> | null>(null);
  const store = React.useMemo(
    () => canvasCardDocumentStore(workspaceId, itemId),
    [workspaceId, itemId],
  );
  const seededText = React.useRef(initialText);

  const extensions = React.useMemo(() => {
    const fragment = yDoc.getXmlFragment('prosemirror');
    const undoManager = new Y.UndoManager(fragment, {
      trackedOrigins: new Set([ySyncPluginKey]),
      captureTransaction: () => true,
    });
    // The card keeps its history while the editor is closed: a new manager takes over the
    // stacks of the last one (closing the editor stops the old one watching, nothing more).
    if (entry.stacks) {
      undoManager.undoStack = entry.stacks.undo;
      undoManager.redoStack = entry.stacks.redo;
    }
    entry.stacks = { undo: undoManager.undoStack, redo: undoManager.redoStack };
    const Binding = Extension.create({
      name: 'canvas-card-yjs',
      addKeyboardShortcuts() {
        return {
          'Mod-z': () => undo(this.editor.state),
          'Mod-y': () => redo(this.editor.state),
          'Shift-Mod-z': () => redo(this.editor.state),
        };
      },
      addProseMirrorPlugins() {
        return [ySyncPlugin(fragment), yUndoPlugin({ undoManager })];
      },
    });
    return [
      createStarterKit(),
      Placeholder.configure({ placeholder: t('cardEditor.write_something') }),
      Binding,
    ];
  }, [yDoc, entry]);

  const editor = useEditor({
    extensions,
    editorProps: {
      attributes: {
        class: 'canvas-card-editor h-full p-3 text-sm leading-5 focus:outline-none',
        'aria-label': label,
      },
    },
    onUpdate: ({ editor: e }) => onTextChange(e.getText()),
  });
  React.useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  const { isLoaded } = useYjsDocument({
    store,
    yDoc,
    getPlainText: () => editorRef.current?.getText() ?? '',
  });

  // A card that so far only had a plain-text preview (for example one made by an import or a
  // benchmark) gets that text as its first content, so editing never starts from a blank card.
  React.useEffect(() => {
    if (!editor || !isLoaded) return;
    if (yDoc.getXmlFragment('prosemirror').length === 0 && seededText.current.trim()) {
      const paragraphs = seededText.current
        .split(/\n+/)
        .map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }));
      editor.commands.setContent({ type: 'doc', content: paragraphs });
    }
    editor.commands.focus('end');
  }, [editor, isLoaded, yDoc]);

  return (
    <div
      className="h-full overflow-auto bg-[var(--bg-elevated)] cursor-text"
      data-testid="canvas-card-editor"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onDone();
        }
      }}
    >
      <EditorContent editor={editor} className="h-full" />
    </div>
  );
}
